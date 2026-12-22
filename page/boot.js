(() => {
  const MESSAGES = {
    en: {
      title: "ModelShape",
      connecting: "Connecting to ModelShape…",
      remote:
        "Upgrade Magpie for remote plugin services, or forward the service port to this computer over SSH.",
      invalidPort: "Invalid ModelShape service port.",
      failed: "Could not connect",
      fallback:
        "If the page does not open, copy this address into a browser on this computer:",
    },
    "zh-Hans": {
      title: "ModelShape",
      connecting: "正在连接 ModelShape 服务…",
      remote:
        "请升级 Magpie 以支持远程插件服务，或将服务器的服务端口通过 SSH 转发到本机。",
      invalidPort: "ModelShape 服务端口无效。",
      failed: "连接失败",
      fallback: "如果页面未打开，请将此地址复制到本机浏览器：",
    },
    "zh-Hant": {
      title: "ModelShape",
      connecting: "正在連線至 ModelShape 服務…",
      remote:
        "請升級 Magpie 以支援遠端外掛服務，或透過 SSH 將伺服器的服務連接埠轉送至本機。",
      invalidPort: "ModelShape 服務連接埠無效。",
      failed: "連線失敗",
      fallback: "如果頁面未開啟，請將此網址複製到本機瀏覽器：",
    },
    ja: {
      title: "ModelShape",
      connecting: "ModelShape サービスに接続中…",
      remote:
        "リモートプラグインサービスを利用するには、Magpie を更新するか、SSH でサービスポートをこのコンピューターに転送してください。",
      invalidPort: "ModelShape サービスのポートが無効です。",
      failed: "接続できませんでした",
      fallback:
        "ページが開かない場合は、このアドレスをこのコンピューターのブラウザーにコピーしてください：",
    },
    de: {
      title: "ModelShape",
      connecting: "Verbindung zum Dienst „ModelShape“ wird hergestellt…",
      remote:
        "Aktualisieren Sie Magpie für entfernte Plugin-Dienste oder leiten Sie den Dienstport per SSH an diesen Computer weiter.",
      invalidPort: "Ungültiger Port für den Dienst „ModelShape“.",
      failed: "Verbindung fehlgeschlagen",
      fallback:
        "Falls sich die Seite nicht öffnet, diese Adresse im Browser auf diesem Computer öffnen:",
    },
  };
  const DEFAULT_PORT = 4398;
  const FALLBACK_DELAY = 4000;
  const LOCAL_HOST = "127.0.0.1";

  let text = MESSAGES.en;
  const status = document.getElementById("status");

  function languageFrom(value) {
    const parts = String(value || "en")
      .toLowerCase()
      .replaceAll("_", "-")
      .split("-");
    let key = "en";
    if (parts[0] === "zh") {
      key =
        parts.includes("hant") ||
        (!parts.includes("hans") &&
          parts.some((part) => ["tw", "hk", "mo"].includes(part)))
          ? "zh-Hant"
          : "zh-Hans";
    } else if (Object.prototype.hasOwnProperty.call(MESSAGES, parts[0])) {
      key = parts[0];
    }
    return { key, copy: MESSAGES[key] };
  }

  function followLanguage(theme) {
    const { key, copy } = languageFrom(theme?.lang);
    text = copy;
    document.documentElement.lang = key;
    document.title = copy.title;
    const title = document.getElementById("title");
    if (title) title.textContent = copy.title;
    if (status) status.textContent = copy.connecting;
  }

  function bareHostname(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/^\[|\]$/g, "")
      .replace(/\.$/, "");
  }

  function isLoopbackIpv4(host) {
    const octets = host.split(".");
    if (octets.length !== 4 || octets[0] !== "127") return false;
    return octets.every((octet) => {
      if (!/^\d{1,3}$/.test(octet)) return false;
      return Number(octet) <= 255;
    });
  }

  function isLocalWindow(value) {
    const host = bareHostname(value);
    if (
      !host ||
      host === "localhost" ||
      host.endsWith(".localhost") ||
      host === "::1"
    ) {
      return true;
    }
    if (host.startsWith("::ffff:")) return isLoopbackIpv4(host.slice(7));
    return isLoopbackIpv4(host);
  }

  function destinationFor(service, theme, context) {
    const url = new URL(service, location.href);
    // Opaque Magpie web frames need the concrete proxy origin in connect-src.
    url.searchParams.set("uiOrigin", url.origin);
    if (theme) {
      url.searchParams.set("theme", theme.dark ? "dark" : "light");
      if (theme.lang) url.searchParams.set("lang", theme.lang);
    }
    const provider = context?.provider?.id;
    if (provider) url.searchParams.set("provider", provider);
    return url;
  }

  function showLocalFallback(address) {
    setTimeout(() => {
      if (status) status.textContent = text.fallback;
      const panel = document.getElementById("fallback");
      const field = document.getElementById("service-url");
      if (field) {
        field.value = address;
        field.onclick = () => field.select();
      }
      if (panel) panel.hidden = false;
    }, FALLBACK_DELAY);
  }

  return (async () => {
    const host = window.magpie;
    const theme = await host?.ready;
    followLanguage(theme);
    host?.onTheme?.(followLanguage);

    const config = (await host?.options?.get?.()) || {};
    const port = Number(config.port ?? DEFAULT_PORT);
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
      throw new Error(text.invalidPort);
    }

    let service = host?.service;
    let localFallback = "";
    if (!service) {
      // Wails uses wails://localhost on macOS/Linux and
      // http://wails.localhost on Windows (WebView2).
      if (!isLocalWindow(location.hostname)) {
        if (status) status.textContent = text.remote;
        return;
      }
      service = `http://${LOCAL_HOST}:${port}/`;
      localFallback = service;
    }

    const destination = destinationFor(service, theme, host?.context);
    let navigating = false;
    const navigate = () => {
      navigating = true;
      location.replace(destination.href);
    };
    if (typeof host?.onAction === "function") {
      host.onAction((action) => {
        const provider = action?.provider?.id;
        if (!provider) return;
        destination.searchParams.set("provider", provider);
        navigate();
      });
    }

    if (localFallback) showLocalFallback(localFallback);
    // A queued host action can run synchronously from onAction and already
    // start navigation with the selected provider.
    if (!navigating) navigate();
  })().catch((error) => {
    if (status) {
      status.textContent = `${text.failed}: ${String(error?.message || error)}`;
    }
  });
})();
