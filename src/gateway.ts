import { boundedText } from "./http";
import type { Account, AgentProfile, Model, Provenance } from "./types";

const AGENT_HEADERS: Readonly<
  Record<AgentProfile, Readonly<Record<string, string>>>
> = {
  default: {},
  codex: {
    "user-agent": "codex_cli_rs",
    originator: "codex_cli_rs",
  },
  antigravity: {
    "user-agent": "antigravity",
  },
  claude: {
    "user-agent": "claude-cli",
    "x-app": "cli",
  },
  "deepseek-harness": {
    "user-agent": "deepseek-harness",
  },
};

const ASCII_HEADER = /^[\x20-\x7e]*$/;
const ASCII_TEXT = /^[\x00-\x7f]*$/;
const NON_TEXT_MODEL = /^(embedding|image|audio)(_|$)/;
const NON_TEXT_ENDPOINT = /\/(images|embeddings|audio)\b/;
const utf8Decoder = new TextDecoder("utf-8", { fatal: true });

type JsonObject = Record<string, unknown>;

function objectValue(value: unknown): JsonObject | undefined {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : undefined;
}

export function accountHeader(account: string) {
  return ASCII_HEADER.test(account) ? account : encodeURIComponent(account);
}

export function decodeHeaderValue(value: string | null): string | undefined {
  if (!value) return undefined;
  if (ASCII_TEXT.test(value)) return value;

  const bytes = new Uint8Array(value.length);
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code > 0xff) return value;
    bytes[index] = code;
  }

  try {
    return utf8Decoder.decode(bytes);
  } catch {
    return value;
  }
}

export class Gateway {
  constructor(
    readonly url: string,
    private key = "",
  ) {}

  headers(
    extra: Record<string, string> = {},
    profile: AgentProfile = "default",
  ): Record<string, string> {
    return {
      ...(AGENT_HEADERS[profile] ?? {}),
      "content-type": "application/json",
      ...(this.key ? { authorization: `Bearer ${this.key}` } : {}),
      ...extra,
    };
  }

  redact(message: unknown) {
    const text = message instanceof Error ? message.message : String(message);
    const cleaned = this.key ? text.replaceAll(this.key, "[redacted]") : text;
    return cleaned.slice(0, 500);
  }

  async catalog(): Promise<{ models: Model[]; accounts: Account[] }> {
    const response = await fetch(`${this.url}/v1/models`, {
      headers: this.headers(),
      signal: AbortSignal.timeout(5000),
      redirect: "error",
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error(`Magpie model catalog returned HTTP ${response.status}.`);
    }

    const payload = objectValue(
      JSON.parse(await boundedText(response, 4 * 1024 * 1024)),
    );
    const rows = Array.isArray(payload?.data) ? payload.data : [];
    const models: Model[] = [];

    for (const raw of rows) {
      const item = objectValue(raw);
      if (!item) continue;

      const id = item.id;
      if (
        typeof id !== "string" ||
        !id.includes("/") ||
        id.startsWith("group/")
      )
        continue;
      if (typeof item.type === "string" && NON_TEXT_MODEL.test(item.type))
        continue;

      const modalities = objectValue(item.modalities);
      const outputModalities = Array.isArray(modalities?.output)
        ? modalities.output
        : undefined;
      if (outputModalities && !outputModalities.includes("text")) continue;

      const native = Array.isArray(item.native_endpoints)
        ? item.native_endpoints
        : [];
      if (
        native.length > 0 &&
        native.every(
          (endpoint) =>
            typeof endpoint === "string" && NON_TEXT_ENDPOINT.test(endpoint),
        )
      ) {
        continue;
      }

      const effortValues = Array.isArray(item.reasoning_levels)
        ? item.reasoning_levels
        : Array.isArray(item.supported_reasoning_levels)
          ? item.supported_reasoning_levels.map(
              (level) => objectValue(level)?.effort,
            )
          : [];

      models.push({
        id,
        name: String(item.display_name || item.name || id),
        provider: id.split("/")[0],
        efforts: effortValues.filter(
          (level): level is string => typeof level === "string",
        ),
        nativeEndpoints: native.filter(
          (endpoint): endpoint is string => typeof endpoint === "string",
        ),
      });
    }

    const accounts: Account[] = [];
    try {
      const quotas = await fetch(`${this.url}/v1/magpie/quotas?kept=1`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(2500),
        redirect: "error",
      });

      if (quotas.ok) {
        const report = objectValue(
          JSON.parse(await boundedText(quotas, 1024 * 1024)),
        );
        const quotaRows = Array.isArray(report?.data) ? report.data : [];
        const seen = new Set<string>();

        for (const raw of quotaRows) {
          const item = objectValue(raw);
          if (!item) continue;
          if (typeof item.provider !== "string") continue;
          if (typeof item.user !== "string" || !item.user) continue;
          if (item.kind && item.kind !== "subscription") continue;

          const identity = JSON.stringify([item.provider, item.user]);
          if (seen.has(identity)) continue;
          seen.add(identity);

          accounts.push({
            id: item.user,
            name: String(item.alias || item.user),
            provider: item.provider,
          });
        }
      } else {
        await quotas.body?.cancel();
      }
    } catch {}

    return { models, accounts };
  }

  async route(provenance: Provenance) {
    try {
      const response = await fetch(
        `${this.url}/v1/magpie/route?session=${encodeURIComponent(provenance.session)}`,
        {
          headers: this.headers(),
          signal: AbortSignal.timeout(2500),
          redirect: "error",
        },
      );
      if (!response.ok) {
        await response.body?.cancel();
        throw new Error(`Route metadata HTTP ${response.status}`);
      }

      const payload: unknown = JSON.parse(
        await boundedText(response, 256 * 1024),
      );
      provenance.route = payload;

      const envelope = objectValue(payload);
      const route = objectValue(envelope?.route ?? payload);
      const model = route?.model;
      if (typeof model === "string") {
        provenance.model ??= model;
        if (model !== provenance.requestedModel) provenance.mismatch = true;
      }
    } catch (error) {
      provenance.routeError = this.redact(error);
    }
  }
}
