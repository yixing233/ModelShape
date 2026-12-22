import {
  access,
  mkdir,
  readFile,
  rename,
  rm,
  writeFile,
} from "node:fs/promises";
import { join } from "node:path";
import { loadDetector, type Detector } from "../vendor/lmfpd-sdk/index.js";
import type {
  BankDownload,
  BankModelRef,
  BankStatus,
  BankUpdate,
  BankUpdateDiff,
} from "./types";

const DATA_SCHEMA = "lmfpd-data-v1";
const DETECTOR_SCHEMA = "shared-detector-v2";
const DETECTOR_FILE = "shared_detector.bin";
const RECENT_MODEL_LIMIT = 8;
const DEFAULT_DATA_URLS = [
  "https://lm.ikale.io/data/",
  "https://cdn.jsdmirror.com/npm/lmfpd-data@latest/",
];

type RawModelEntry = {
  id?: unknown;
  display_name?: unknown;
  family_name?: unknown;
  family?: unknown;
  response_count?: unknown;
};

type ParsedModel = BankModelRef & {
  responseCount?: number;
};

type LocalBankMeta = {
  builtAt: string;
  modelCount?: number;
  sha256?: string;
  models: ParsedModel[];
  recentModels: BankModelRef[];
};

type BundleMetadata = {
  schema?: unknown;
  detector_schema?: unknown;
  built_at?: unknown;
  models?: unknown;
  files?: Record<string, { sha256?: unknown } | undefined>;
};

function toModelRef(model: ParsedModel): BankModelRef {
  return {
    id: model.id,
    name: model.name,
    ...(model.family ? { family: model.family } : {}),
  };
}

function parseModels(raw: unknown): ParsedModel[] {
  if (!Array.isArray(raw)) return [];
  const models: ParsedModel[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const entry = item as RawModelEntry;
    if (typeof entry.id !== "string" || !entry.id) continue;
    const name =
      typeof entry.display_name === "string" && entry.display_name
        ? entry.display_name
        : entry.id;
    const family =
      typeof entry.family_name === "string" && entry.family_name
        ? entry.family_name
        : typeof entry.family === "string" && entry.family
          ? entry.family
          : undefined;
    const responseCount =
      typeof entry.response_count === "number" &&
      Number.isFinite(entry.response_count)
        ? entry.response_count
        : undefined;
    models.push({
      id: entry.id,
      name,
      ...(family ? { family } : {}),
      ...(responseCount != null ? { responseCount } : {}),
    });
  }
  return models;
}

function parseMeta(raw: unknown): LocalBankMeta | null {
  if (!raw || typeof raw !== "object") return null;
  const meta = raw as BundleMetadata;
  if (typeof meta.built_at !== "string" || !meta.built_at) return null;
  const file = meta.files?.[DETECTOR_FILE];
  const models = parseModels(meta.models);
  const recentModels = models
    .slice(-RECENT_MODEL_LIMIT)
    .reverse()
    .map(toModelRef);
  return {
    builtAt: meta.built_at,
    ...(Array.isArray(meta.models) ? { modelCount: meta.models.length } : {}),
    ...(typeof file?.sha256 === "string" && file.sha256
      ? { sha256: file.sha256 }
      : {}),
    models,
    recentModels,
  };
}

function diffModels(previous: ParsedModel[], next: ParsedModel[]) {
  const prevById = new Map(previous.map((model) => [model.id, model]));
  const nextIds = new Set(next.map((model) => model.id));
  const added: BankModelRef[] = [];
  const updated: BankModelRef[] = [];
  const removed: BankModelRef[] = [];

  for (const model of next) {
    const prev = prevById.get(model.id);
    if (!prev) {
      added.push(toModelRef(model));
    } else if (
      model.responseCount != null &&
      prev.responseCount != null &&
      model.responseCount !== prev.responseCount
    ) {
      updated.push(toModelRef(model));
    }
  }
  for (const model of previous) {
    if (!nextIds.has(model.id)) removed.push(toModelRef(model));
  }
  added.reverse();
  return { added, updated, removed };
}

function isValidModelRef(value: unknown): value is BankModelRef {
  return Boolean(
    value &&
      typeof value === "object" &&
      typeof (value as BankModelRef).id === "string" &&
      (value as BankModelRef).id &&
      typeof (value as BankModelRef).name === "string",
  );
}

/** Local snapshots are opened offline; only download() and checkUpdate() may contact a source. */
export class ReferenceBank {
  private engine?: Detector;
  private pending?: Promise<Detector | undefined>;
  private checking?: Promise<BankUpdate>;
  private progress: BankDownload = { state: "idle" };
  private updateState?: BankUpdate;
  private count?: number;
  private sha256?: string;
  private recentModels: BankModelRef[] = [];
  error = "";

  constructor(
    private directory: string,
    private source: string | undefined,
    private redact: (error: unknown) => string,
  ) {}

  private get cache() {
    return join(this.directory, "reference.bin");
  }

  private get updateLog() {
    return join(this.directory, "reference-update.json");
  }

  private get isLocalSource() {
    return Boolean(this.source && !/^https?:\/\//i.test(this.source));
  }

  get info() {
    return this.engine
      ? {
          builtAt: this.engine.builtAt,
          ...(this.count != null ? { modelCount: this.count } : {}),
        }
      : null;
  }

  get downloadInfo(): BankDownload {
    return { ...this.progress };
  }

  get updateInfo(): BankUpdate | undefined {
    return this.updateState ? { ...this.updateState } : undefined;
  }

  private async readLocalMeta(): Promise<LocalBankMeta | null> {
    try {
      if (this.isLocalSource && this.source) {
        const text = await readFile(
          join(this.source, "unified_bank.json"),
          "utf8",
        );
        return parseMeta(JSON.parse(text));
      }
      const bytes = await readFile(this.cache);
      if (bytes.length < 4) return null;
      const length = bytes.readUInt32LE(0);
      if (length <= 0 || 4 + length > bytes.length) return null;
      const metadata = JSON.parse(
        bytes.subarray(4, 4 + length).toString("utf8"),
      );
      return parseMeta(metadata);
    } catch {
      return null;
    }
  }

  private async readLastUpdate(
    currentBuiltAt: string,
  ): Promise<BankUpdateDiff | undefined> {
    try {
      const raw = JSON.parse(await readFile(this.updateLog, "utf8"));
      if (!raw || typeof raw !== "object") return undefined;
      const data = raw as Partial<BankUpdateDiff>;
      if (data.builtAt !== currentBuiltAt) return undefined;
      const added = Array.isArray(data.added)
        ? data.added.filter(isValidModelRef)
        : [];
      const updated = Array.isArray(data.updated)
        ? data.updated.filter(isValidModelRef)
        : [];
      const removed = Array.isArray(data.removed)
        ? data.removed.filter(isValidModelRef)
        : [];
      if (!added.length && !updated.length && !removed.length) return undefined;
      return {
        ...(typeof data.previousBuiltAt === "string" && data.previousBuiltAt
          ? { previousBuiltAt: data.previousBuiltAt }
          : {}),
        builtAt: currentBuiltAt,
        added,
        updated,
        ...(removed.length ? { removed } : {}),
      };
    } catch {
      return undefined;
    }
  }

  async inspect(): Promise<{
    builtAt: string;
    modelCount?: number;
    recentModels?: BankModelRef[];
    lastUpdate?: BankUpdateDiff;
  } | null> {
    const localMeta = await this.readLocalMeta();
    const builtAt = this.engine ? this.engine.builtAt : localMeta?.builtAt;
    if (!builtAt) return null;
    const modelCount = this.engine
      ? (this.count ?? localMeta?.modelCount)
      : localMeta?.modelCount;
    const recentModels = this.engine
      ? this.recentModels.length
        ? this.recentModels
        : (localMeta?.recentModels ?? [])
      : (localMeta?.recentModels ?? []);
    const lastUpdate = await this.readLastUpdate(builtAt);
    return {
      builtAt,
      ...(modelCount != null ? { modelCount } : {}),
      ...(recentModels.length ? { recentModels } : {}),
      ...(lastUpdate ? { lastUpdate } : {}),
    };
  }

  async status(): Promise<BankStatus> {
    if (this.engine) return { state: "ready" };
    const file =
      this.isLocalSource && this.source
        ? join(this.source, "unified_bank.json")
        : this.cache;
    try {
      await access(file);
      return { state: "cached" };
    } catch {
      return { state: "missing" };
    }
  }

  open(): Promise<Detector | undefined> {
    return this.engine ? Promise.resolve(this.engine) : this.load(false);
  }

  download(): Promise<Detector | undefined> {
    return this.load(true);
  }

  checkUpdate(): Promise<BankUpdate> {
    if (this.checking) return this.checking;
    const task = this.fetchUpdateStatus();
    this.checking = task;
    void task.finally(() => {
      if (this.checking === task) this.checking = undefined;
    });
    return task;
  }

  private async fetchUpdateStatus(): Promise<BankUpdate> {
    this.updateState = { state: "checking" };
    const localMeta = await this.readLocalMeta();
    const local = this.engine
      ? {
          builtAt: this.engine.builtAt,
          modelCount: this.count ?? localMeta?.modelCount,
          sha256: this.sha256 ?? localMeta?.sha256,
          models: localMeta?.models ?? [],
          recentModels: this.recentModels.length
            ? this.recentModels
            : (localMeta?.recentModels ?? []),
        }
      : localMeta;
    const sources = this.source ? [this.source] : DEFAULT_DATA_URLS;
    const failures: string[] = [];

    for (const source of sources) {
      try {
        let raw: unknown;
        if (!/^https?:\/\//i.test(source)) {
          raw = JSON.parse(
            await readFile(join(source, "unified_bank.json"), "utf8"),
          );
        } else {
          const base = source.endsWith("/") ? source : `${source}/`;
          const response = await fetch(`${base}bundle.json`, {
            signal: AbortSignal.timeout(10_000),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          raw = await response.json();
        }
        const meta = raw as BundleMetadata;
        if (
          meta?.schema !== DATA_SCHEMA ||
          meta?.detector_schema !== DETECTOR_SCHEMA
        ) {
          throw new Error(
            `data schema ${String(meta?.schema)}/${String(meta?.detector_schema)} is not supported by this SDK version. Upgrade lmfpd.`,
          );
        }
        const remoteMeta = parseMeta(meta);
        if (!remoteMeta) {
          throw new Error("Invalid reference bank metadata.");
        }
        const hasUpdate = !local
          ? true
          : remoteMeta.sha256 && local.sha256
            ? remoteMeta.sha256 !== local.sha256
            : remoteMeta.builtAt !== local.builtAt;
        const diff =
          hasUpdate && local ? diffModels(local.models, remoteMeta.models) : null;
        const hasDiff = Boolean(
          diff && (diff.added.length || diff.updated.length || diff.removed.length),
        );
        const remote = {
          builtAt: remoteMeta.builtAt,
          ...(remoteMeta.modelCount != null
            ? { modelCount: remoteMeta.modelCount }
            : {}),
          ...(hasDiff && diff
            ? {
                ...(diff.added.length ? { added: diff.added } : {}),
                ...(diff.updated.length ? { updated: diff.updated } : {}),
                ...(diff.removed.length ? { removed: diff.removed } : {}),
              }
            : hasUpdate && remoteMeta.recentModels.length
              ? { recentModels: remoteMeta.recentModels }
              : {}),
        };
        const next: BankUpdate = {
          state: hasUpdate ? "available" : "up-to-date",
          checkedAt: new Date().toISOString(),
          remote,
        };
        this.updateState = next;
        return next;
      } catch (error) {
        failures.push(`${source} (${this.redact(error)})`);
      }
    }

    const failed: BankUpdate = {
      state: "failed",
      checkedAt: new Date().toISOString(),
      error: this.redact(
        new Error(
          `lmfpd: cannot check reference data updates from ${failures.join(", ")}`,
        ),
      ),
    };
    this.updateState = failed;
    return failed;
  }

  private load(network: boolean): Promise<Detector | undefined> {
    if (this.pending) return this.pending;
    const task = this.replaceSnapshot(network);
    this.pending = task;
    void task.finally(() => {
      if (this.pending === task) this.pending = undefined;
    });
    return task;
  }

  private async replaceSnapshot(
    network: boolean,
  ): Promise<Detector | undefined> {
    this.error = "";
    this.progress = {
      state: "running",
      phase: "checking",
      completedParts: 0,
      totalParts: 0,
      downloadedBytes: 0,
      totalBytes: null,
    };
    const previousMeta = network ? await this.readLocalMeta() : null;
    const temporary = network && !this.isLocalSource;
    const location = temporary
      ? join(
          this.directory,
          "reference-refresh-" + crypto.randomUUID() + ".bin",
        )
      : this.cache;
    try {
      await mkdir(this.directory, { recursive: true, mode: 0o700 });
      const next = await loadDetector({
        ...(this.source ? { source: this.source } : {}),
        cache: location,
        ttl: Infinity,
        offline: !network,
        onProgress: (progress) => {
          this.progress = { state: "running", ...progress };
        },
      });
      if (temporary) await rename(location, this.cache);
      this.engine = next;
      this.count = undefined;
      this.sha256 = undefined;
      this.recentModels = [];
      const meta = await this.readLocalMeta();
      if (meta) {
        this.count = meta.modelCount;
        this.sha256 = meta.sha256;
        this.recentModels = meta.recentModels;
      }
      if (network && previousMeta && meta) {
        if (
          previousMeta.builtAt !== meta.builtAt ||
          previousMeta.sha256 !== meta.sha256
        ) {
          const diff = diffModels(previousMeta.models, meta.models);
          if (diff.added.length || diff.updated.length || diff.removed.length) {
            const payload: BankUpdateDiff = {
              previousBuiltAt: previousMeta.builtAt,
              builtAt: meta.builtAt,
              added: diff.added,
              updated: diff.updated,
              ...(diff.removed.length ? { removed: diff.removed } : {}),
            };
            await writeFile(
              this.updateLog,
              JSON.stringify(payload, null, 2),
              "utf8",
            ).catch(() => {});
          } else {
            await rm(this.updateLog, { force: true }).catch(() => {});
          }
        }
      }
      this.updateState = undefined;
      this.progress = { state: "completed" };
      return next;
    } catch (error) {
      this.error = this.redact(error);
      this.progress = { state: "failed", error: this.error };
      return undefined;
    } finally {
      if (temporary) await rm(location, { force: true }).catch(() => {});
    }
  }
}
