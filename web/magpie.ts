export type MagpieTheme = {
  dark: boolean;
  lang: string;
  tokens: Record<string, string>;
};

type ThemeListener = (theme: MagpieTheme) => void;

type MagpieBridge = {
  theme?: unknown;
  ready?: PromiseLike<unknown>;
  onTheme?: (listener: (theme: unknown) => void) => void;
};

declare global {
  interface Window {
    magpie?: MagpieBridge;
  }
}

/** True only when the page is hosted in Magpie's iframe. */
export const embedded =
  typeof window !== "undefined" && window.parent !== window;

/** Keep host data at the narrow boundary used by the page. */
export function normalizeTheme(value: unknown): MagpieTheme | null {
  if (!value || typeof value !== "object") return null;
  const candidate = value as {
    dark?: unknown;
    lang?: unknown;
    tokens?: unknown;
  };
  if (typeof candidate.dark !== "boolean") return null;

  const tokens: Record<string, string> = {};
  if (candidate.tokens && typeof candidate.tokens === "object") {
    for (const [key, token] of Object.entries(candidate.tokens)) {
      if (typeof token === "string") tokens[key] = token;
    }
  }

  return {
    dark: candidate.dark,
    lang:
      typeof candidate.lang === "string" && candidate.lang
        ? candidate.lang
        : "en",
    tokens,
  };
}

// The independently sourced Magpie bridge remains vendored at
// web/vendor/magpie-bridge.js and installs window.magpie as a side effect.
const bridgeLoaded: Promise<void> =
  embedded && typeof document !== "undefined"
    ? import("./vendor/magpie-bridge.js").then(
        () => undefined,
        () => undefined,
      )
    : Promise.resolve();

function currentBridge(): MagpieBridge | undefined {
  return typeof window === "undefined" ? undefined : window.magpie;
}

function markThemeConnected() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (root && root.dataset.magpie !== "connected") {
    root.dataset.magpie = "connected";
  }
}

function notify(listener: ThemeListener, theme: MagpieTheme) {
  try {
    listener(theme);
  } catch {
    // One page listener must not interrupt delivery to the others.
  }
}

class HostThemeChannel {
  private readonly listeners = new Set<ThemeListener>();
  private latest: MagpieTheme | null = null;
  private connectionAttempted = false;

  subscribe(listener: ThemeListener): () => void {
    if (!embedded) return () => undefined;

    this.listeners.add(listener);
    if (this.latest) notify(listener, this.latest);
    this.connect();

    return () => {
      this.listeners.delete(listener);
    };
  }

  private connect() {
    if (this.connectionAttempted) return;
    this.connectionAttempted = true;
    void bridgeLoaded.then(() => this.attach());
  }

  private attach() {
    const bridge = currentBridge();
    if (!bridge) return;

    bridge.onTheme?.((value) => this.receive(value));
    // Standalone frames may never answer `ready`; observing it without
    // awaiting keeps subscriptions active when no host is listening.
    bridge.ready?.then(
      (value) => this.receive(value),
      () => undefined,
    );
    if (bridge.theme) this.receive(bridge.theme);
  }

  private receive(value: unknown) {
    const theme = normalizeTheme(value);
    if (!theme) return;

    this.latest = theme;
    markThemeConnected();
    for (const listener of this.listeners) notify(listener, theme);
  }
}

const themeChannel = new HostThemeChannel();

/** Subscribe to host theme changes. Returns a cleanup function. */
export function subscribeTheme(listener: ThemeListener): () => void {
  return themeChannel.subscribe(listener);
}
