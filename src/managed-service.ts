import { options, type Options } from "./config";
import { boundedText } from "./http";
import { startServer } from "./server";
import { serviceIdentity } from "./service-identity";

type ServiceServer = Awaited<ReturnType<typeof startServer>>;
type HealthIdentity = {
  app?: unknown;
  protocol?: unknown;
  configuration?: unknown;
};

const HEALTH_PATH = "/_fingerprint/health";
const PROBE_TIMEOUT_MS = 1000;
const HEALTH_BODY_LIMIT = 4096;

export async function startManagedService(input: Options = {}, pollMs = 1000) {
  const opt = options(input);
  const identity = serviceIdentity(opt);
  const healthUrl = `http://127.0.0.1:${opt.port}${HEALTH_PATH}`;

  let ownedServer: ServiceServer | undefined;
  let stopped = false;
  let shutdown: Promise<void> | undefined;
  let reconciliation: Promise<void> | undefined;
  let reportedError = "";

  const probe = async (): Promise<boolean> => {
    if (!opt.port) return false;

    let response: Response;
    try {
      response = await fetch(healthUrl, {
        signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
        redirect: "manual",
      });
    } catch {
      return false;
    }

    try {
      const peer = JSON.parse(
        await boundedText(response, HEALTH_BODY_LIMIT),
      ) as HealthIdentity | null;
      if (
        response.ok &&
        peer &&
        typeof peer === "object" &&
        peer.app === identity.app &&
        peer.protocol === identity.protocol &&
        peer.configuration === identity.configuration
      ) {
        return true;
      }
    } catch {}

    throw new Error(
      `Port ${opt.port} is occupied by an incompatible service or another application.`,
    );
  };

  const acquireListener = async (): Promise<void> => {
    if (stopped || ownedServer) return;
    if (await probe()) return;
    if (stopped || ownedServer) return;

    let candidate: ServiceServer;
    try {
      candidate = await startServer(opt);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE" || stopped) {
        throw error;
      }
      if (await probe()) return;
      throw error;
    }

    if (stopped) {
      await candidate.close();
      return;
    }
    ownedServer = candidate;
  };

  const reconcile = (): Promise<void> => {
    if (stopped) return Promise.resolve();
    if (reconciliation) return reconciliation;

    let current!: Promise<void>;
    current = acquireListener().finally(() => {
      if (reconciliation === current) reconciliation = undefined;
    });
    reconciliation = current;
    return current;
  };

  await reconcile();

  const timer = setInterval(() => {
    void reconcile().then(
      () => {
        reportedError = "";
      },
      (error) => {
        const message = error instanceof Error ? error.message : String(error);
        if (message !== reportedError) {
          console.warn(`Fingerprint service recovery: ${message}`);
        }
        reportedError = message;
      },
    );
  }, pollMs);
  timer.unref();

  const close = (): Promise<void> => {
    if (shutdown) return shutdown;
    shutdown = (async () => {
      stopped = true;
      clearInterval(timer);
      if (reconciliation) await reconciliation.catch(() => {});
      const active = ownedServer;
      if (!active) return;
      await active.close();
      if (ownedServer === active) ownedServer = undefined;
    })();
    return shutdown;
  };

  return {
    get port() {
      return ownedServer?.port ?? opt.port;
    },
    get role() {
      return ownedServer ? ("owner" as const) : ("attached" as const);
    },
    close,
  };
}
