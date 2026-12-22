import { randomBytes } from "node:crypto";
import { basename, join, resolve } from "node:path";
import { options, type Options } from "./config";
import { createJob, retrySample, runJob } from "./detector";
import { Gateway } from "./gateway";
import { BodyTooLargeError, boundedText } from "./http";
import { interfaceResponse } from "./interface-files";
import { JobEvents, terminalJob } from "./job-events";
import { ReferenceBank } from "./reference-bank";
import { SampleTransport, secretMatches } from "./sample-transport";
import { serviceIdentity, VERSION } from "./service-identity";
import { Store } from "./store";
import type { Job, RunConfig, TargetResult } from "./types";
import type { Detector } from "../vendor/lmfpd-sdk/index.js";
import { getHueprintLibrary, scoreHueprint } from "./hueprint/index.js";

const reply = (value: unknown, status = 200) =>
  Response.json(value, { status });
const rejected = (error: string, status = 400) => reply({ error }, status);
type Work = (
  signal: AbortSignal,
  engine: Detector | undefined,
  route: ReturnType<SampleTransport["route"]>,
) => Promise<void>;

class PluginService {
  private config;
  private gateway: Gateway;
  private bank: ReferenceBank;
  private history: Store;
  private events = new JobEvents();
  private transport: SampleTransport;
  private auth = randomBytes(32).toString("hex");
  private running = new Map<
    string,
    { controller: AbortController; completion: Promise<void> }
  >();
  private admission = false;
  private stopped = false;
  private closing?: Promise<void>;
  private listener!: ReturnType<typeof Bun.serve>;
  private initialized: Promise<void> = Promise.resolve();
  private ui: string;

  constructor(input: Options) {
    this.config = options(input);
    this.gateway = new Gateway(this.config.gateway, this.config.apiKey);
    this.history = new Store(join(this.config.dataDir, "jobs"));
    this.bank = new ReferenceBank(
      this.config.dataDir,
      this.config.bankSource,
      (error) => this.gateway.redact(error),
    );
    this.ui =
      this.config.uiDir ||
      resolve(
        import.meta.dir,
        basename(import.meta.dir) === "src" ? "../dist/ui" : "ui",
      );
    this.transport = new SampleTransport(this.gateway, (job) =>
      this.events.publish(job),
    );
  }

  async listen() {
    try {
      this.listener = Bun.serve({
        hostname: "127.0.0.1",
        port: this.config.port,
        idleTimeout: 0,
        fetch: (request) => this.handle(request),
      });
      // Bind first: a second host must never repair the owner's active jobs.
      this.initialized = this.history.load();
      await this.initialized;
    } catch (error) {
      this.listener?.stop(true);
      this.transport.stop();
      throw error;
    }
    return {
      port: this.listener.port!,
      demo: false,
      close: () => this.close(),
    };
  }

  private async catalog() {
    try {
      return { ...(await this.gateway.catalog()), error: "" };
    } catch (error) {
      return { models: [], accounts: [], error: this.gateway.redact(error) };
    }
  }

  private async bankState() {
    return {
      bank: await this.bank.inspect(),
      bankStatus: await this.bank.status(),
      bankDownload: this.bank.downloadInfo,
      ...(this.bank.updateInfo ? { bankUpdate: this.bank.updateInfo } : {}),
    };
  }

  private async persist(job: Job) {
    this.events.publish(job);
    await this.history.save(job);
  }

  private begin(job: Job, engine: Detector | undefined, work: Work) {
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new Error("Job deadline exceeded")),
      job.config.deadlineSeconds * 1000,
    );
    // Install the running marker before executing work, including sync failures.
    let operation: Promise<void>;
    try {
      operation = work(
        controller.signal,
        engine,
        this.transport.route(job, controller),
      );
    } catch (error) {
      operation = Promise.reject(error);
    }
    const completion = operation
      .catch((error) => {
        job.state = controller.signal.aborted ? "cancelled" : "failed";
        job.error = this.gateway.redact(error);
        job.finishedAt = new Date().toISOString();
      })
      .finally(async () => {
        clearTimeout(timer);
        this.transport.release(job);
        if (controller.signal.aborted && !job.error)
          job.error = this.gateway.redact(
            controller.signal.reason || "Cancelled",
          );
        for (const result of job.results) {
          if (result.state !== "queued" && result.state !== "running") continue;
          result.state = "cancelled";
          result.analysis = null;
        }
        await this.persist(job);
      })
      .catch((error) => {
        job.state = "failed";
        job.error =
          "Could not save task history: " + this.gateway.redact(error);
        this.events.publish(job);
      })
      .finally(() => {
        this.running.delete(job.id);
      });
    this.running.set(job.id, { controller, completion });
  }

  private async create(request: Request): Promise<Response> {
    if (this.running.size || this.admission)
      return rejected("A detection batch is already running.", 409);
    this.admission = true;
    try {
      if (this.history.jobs.size >= 200)
        return rejected(
          "History limit reached (200 batches). Export and delete older batches first.",
          409,
        );
      const config = JSON.parse(await boundedText(request, 16384)) as RunConfig;
      const catalog = await this.catalog();
      const job = createJob(config, catalog.models, "", catalog.accounts);
      const hueprint = job.config.method === "hueprint";
      if (!hueprint && (await this.bank.status()).state === "missing")
        return rejected(
          "Reference data is not loaded. Download reference data before starting a detection.",
          409,
        );
      const detector = hueprint ? undefined : await this.bank.open();
      if (!hueprint && !detector)
        return rejected(this.bank.error || "Reference data unavailable", 503);
      job.bank.builtAt = hueprint
        ? (await getHueprintLibrary()).version
        : detector!.builtAt;
      this.history.jobs.set(job.id, job);
      await this.history.save(job);
      this.begin(job, detector, (signal, engine, route) =>
        runJob(job, {
          signal,
          detector: engine,
          ...route,
          onUpdate: () => this.persist(job),
        }),
      );
      return reply(job, 202);
    } finally {
      this.admission = false;
    }
  }

  private async retry(
    job: Job,
    result: TargetResult,
    rawIndex: string,
  ): Promise<Response> {
    const index = Number(rawIndex);
    if (
      !/^\d+$/.test(rawIndex) ||
      !Number.isSafeInteger(index) ||
      index >= job.challenges.length ||
      index >= result.samples.length
    )
      return rejected("Invalid sample index");
    if (this.running.size || this.admission)
      return rejected("Another detection batch is running.", 409);
    if (!terminalJob(job)) return rejected("Job is still running.", 409);
    if (!["failed", "truncated"].includes(result.samples[index].state))
      return rejected("Only failed or truncated samples can be retried.", 409);
    this.admission = true;
    try {
      const hueprint = job.config.method === "hueprint";
      if (!hueprint && (await this.bank.status()).state === "missing")
        return rejected(
          "Reference data is not loaded. Download reference data before retrying a sample.",
          409,
        );
      const detector = hueprint ? undefined : await this.bank.open();
      if (!hueprint && !detector)
        return rejected(this.bank.error || "Reference data unavailable", 503);
      if (this.history.jobs.get(job.id) !== job)
        return rejected("Job not found", 404);
      this.begin(job, detector, (signal, engine, route) =>
        retrySample(job, result, index, {
          signal,
          detector: engine,
          ...route,
          onUpdate: () => this.persist(job),
        }),
      );
      return reply(job, 202);
    } finally {
      this.admission = false;
    }
  }

  private async api(request: Request, path: string): Promise<Response> {
    const method = request.method;
    const endpoint = method + " " + path;
    switch (endpoint) {
      case "GET /api/bootstrap": {
        const { models, accounts, error } = await this.catalog();
        return reply({
          version: VERSION,
          demo: false,
          models,
          accounts,
          jobs: this.history.list(),
          ...(await this.bankState()),
          gateway: {
            url: this.config.gateway,
            reachable: !error,
            ...(error ? { error } : {}),
          },
          ...(this.bank.error ? { bankError: this.bank.error } : {}),
        });
      }
      case "GET /api/models": {
        const { models, accounts } = await this.catalog();
        return reply({ models, accounts });
      }
      case "GET /api/bank/status":
        return reply({
          ...(await this.bankState()),
          error: this.bank.error || null,
        });
      case "POST /api/bank/check": {
        const bankUpdate = await this.bank.checkUpdate();
        return reply(
          {
            ...(await this.bankState()),
            bankUpdate,
            ...(bankUpdate.state === "failed" ? { error: bankUpdate.error } : {}),
          },
          bankUpdate.state === "failed" ? 503 : 200,
        );
      }
      case "POST /api/bank/download":
      case "POST /api/reload-data":
        await this.bank.download();
        return reply(
          { ...(await this.bankState()), error: this.bank.error || undefined },
          this.bank.error ? 503 : 200,
        );
      case "GET /api/jobs":
        return reply(this.history.list());
      case "POST /api/jobs":
        return this.create(request);
    }
    const parts = path.split("/");
    if (
      parts[1] !== "api" ||
      parts[2] !== "jobs" ||
      !/^[\w-]+$/.test(parts[3] || "")
    )
      return rejected("Job not found", 404);
    const job = this.history.jobs.get(parts[3]);
    if (!job) return rejected("Job not found", 404);
    if (
      parts.length === 9 &&
      parts[4] === "results" &&
      parts[6] === "samples" &&
      parts[8] === "retry"
    ) {
      if (method !== "POST") return rejected("Method not allowed", 405);
      const result = job.results.find((item) => item.id === parts[5]);
      return result
        ? this.retry(job, result, parts[7])
        : rejected("Result not found", 404);
    }
    if (parts.length > 5) return rejected("Job not found", 404);
    if (parts[4] && !["cancel", "events", "export"].includes(parts[4]))
      return rejected("Job not found", 404);
    switch (method + " " + (parts[4] || "")) {
      case "GET ":
        return reply(job);
      case "POST cancel":
        this.running
          .get(job.id)
          ?.controller.abort(new Error("Cancelled by user"));
        return reply(job);
      case "DELETE ":
        if (this.running.has(job.id))
          return rejected("Cancel the running batch before deleting it.", 409);
        await this.history.remove(job.id);
        return reply({ ok: true });
      case "GET events":
        return this.events.response(job, request.signal);
      case "GET export":
        return new Response(
          JSON.stringify({ schema: "magpie-fingerprint/v1", ...job }, null, 2),
          {
            headers: {
              "content-type": "application/json",
              "content-disposition":
                'attachment; filename="fingerprint-' + job.id + '.json"',
            },
          },
        );
      default:
        return rejected("Method not allowed", 405);
    }
  }

  private async handle(request: Request): Promise<Response> {
    const own = "127.0.0.1:" + this.listener.port;
    const local = "localhost:" + this.listener.port;
    const host = request.headers.get("host");
    if (host !== own && host !== local)
      return new Response("Invalid host", { status: 403 });
    const origin = request.headers.get("origin");
    if (
      origin &&
      origin !== "null" &&
      origin !== "http://" + own &&
      origin !== "http://" + local
    )
      return new Response("Invalid origin", { status: 403 });
    const headers: Record<string, string> = {
      "access-control-allow-origin": origin || "*",
      "access-control-allow-headers": "Authorization, Content-Type",
      "access-control-allow-methods": "GET, POST, DELETE, OPTIONS",
      vary: "Origin",
      "cache-control": "no-store",
    };
    const attach = (response: Response) => {
      for (const [name, value] of Object.entries(headers))
        response.headers.set(name, value);
      return response;
    };
    if (request.method === "OPTIONS")
      return new Response(null, { status: 204, headers });
    if (this.stopped) return attach(rejected("Service is shutting down.", 503));
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/_fingerprint/health")
      return attach(reply(serviceIdentity(this.config)));
    try {
      await this.initialized;
      if (!url.pathname.startsWith("/api/"))
        return await interfaceResponse(request, this.ui, this.auth);
      const supplied =
        request.headers.get("authorization")?.replace(/^Bearer /, "") || "";
      if (!secretMatches(supplied, this.auth))
        return attach(rejected("Unauthorized", 401));
      return attach(await this.api(request, url.pathname));
    } catch (error) {
      return attach(
        rejected(
          this.gateway.redact(error),
          error instanceof BodyTooLargeError ? 413 : 400,
        ),
      );
    }
  }

  private close(): Promise<void> {
    return (this.closing ??= (async () => {
      this.stopped = true;
      for (const task of this.running.values())
        task.controller.abort(new Error("Plugin service stopped"));
      await Promise.all(
        [...this.running.values()].map((task) => task.completion),
      );
      await this.history.flush();
      this.listener.stop(true);
      this.transport.stop();
    })());
  }
}

export async function startServer(input: Options = {}) {
  return new PluginService(input).listen();
}
