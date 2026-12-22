import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowClockwise,
  ArrowSquareOut,
  CaretDown,
  Check,
  CircleNotch,
  Clipboard,
  ClockCounterClockwise,
  Database,
  DownloadSimple,
  GithubLogo,
  Monitor,
  Moon,
  Play,
  Sun,
  Translate,
  Trash,
  WarningCircle,
} from "@phosphor-icons/react";
import type {
  BankDownload,
  BankModelRef,
  BankUpdate,
  Bootstrap,
  Job,
  RunConfig,
} from "../src/types";
import { embedded, subscribeTheme } from "./magpie";
import { localeFor, type Locale } from "./locale";
import {
  agentProfileLabel,
  hueprintLocale,
  hueprintPresetLabel,
  hueprintRequestCount,
  integerInRange,
  localize,
  methodLabel,
  stateLabel,
  terminal,
  textFor,
  type Text,
} from "./text";
import { RunSettings, type SettingsConfig } from "./RunSettings";
import { IdleSamples, JobView } from "./JobView";
import { IdleHuePrint } from "./HuePrintResult";
import { VendorMark } from "./VendorMark";
import { useWorkbench } from "./useWorkbench";
import "./style.css";

const brandMark = new URL("./fingerprint-mark.svg", import.meta.url).href;
const views = ["detect", "history", "about"] as const;
type View = (typeof views)[number];
type Theme = "light" | "dark" | "system";
const configAgent = (config: RunConfig) => config.agent ?? "default";
const formatBytes = (bytes: number) => {
  if (!Number.isFinite(bytes) || bytes < 0) return null;
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value.toFixed(value >= 10 ? 0 : 1)} ${units[unit]}`;
};
function App() {
  const [lang, setLang] = useState<Locale>(() => {
    try {
      const saved = !embedded ? localStorage.getItem("fp-lang") : null;
      return localeFor(window.__FINGERPRINT__?.lang || saved || "zh-Hans");
    } catch {
      return localeFor(window.__FINGERPRINT__?.lang || "zh-Hans");
    }
  });
  const t = textFor(lang);
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const value =
        window.__FINGERPRINT__?.theme ||
        (!embedded && localStorage.getItem("fp-theme"));
      return value === "light" || value === "dark" ? value : "system";
    } catch {
      return "system";
    }
  });
  const [section, setSection] = useState<View>("detect");
  const [provider, setProvider] = useState(
    window.__FINGERPRINT__?.initialProvider || "all",
  );
  const [selected, setSelected] = useState("");
  const [account, setAccount] = useState("");
  const [config, setConfig] = useState<SettingsConfig>({
    method: "numeric",
    preset: "quick",
    api: "auto",
    agent: "default",
    effort: "",
    serviceTier: "default",
    strict: false,
    stream: true,
    sampleParallel: 3,
    deadlineSeconds: 300,
  });
  const workbench = useWorkbench({
    onModelsLoaded: (models) =>
      setSelected((current) =>
        models.some((model) => model.id === current) ? current : "",
      ),
  });
  const {
    boot,
    refreshing,
    error,
    job,
    history,
    starting,
    bankDownload,
    bankDownloadRunning,
    bankUpdate,
    bankUpdateChecking,
    downloadBank,
    checkBankUpdate,
    load,
    startJob,
    cancelJob: cancel,
    retrySample,
    downloadJob: download,
    deleteJob,
  } = workbench;
  const hueprint = config.method === "hueprint";
  const requests = hueprint ? hueprintRequestCount(config.preset) : 3;
  const configValid =
    integerInRange(config.sampleParallel, 1, 3) &&
    integerInRange(config.deadlineSeconds, 10, 900);
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const paint = () => {
      document.documentElement.dataset.theme =
        theme === "system" ? (media.matches ? "dark" : "light") : theme;
    };
    paint();
    media.addEventListener("change", paint);
    try {
      if (!embedded) localStorage.setItem("fp-theme", theme);
    } catch {}
    return () => media.removeEventListener("change", paint);
  }, [theme]);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = t.appName;
    try {
      if (!embedded) localStorage.setItem("fp-lang", lang);
    } catch {}
  }, [lang, t.appName]);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== window.parent) return;
      const m = e.data;
      if (m?.magpie === 1 && m.event === "action" && m.data?.provider?.id) {
        setProvider(m.data.provider.id);
        setSelected("");
        setAccount("");
        setSection("detect");
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  useEffect(
    () =>
      subscribeTheme((next) => {
        setTheme(next.dark ? "dark" : "light");
        const locale = localeFor(next.lang);
        document.documentElement.lang = locale;
        setLang(locale);
      }),
    [],
  );
  const models = boot?.models || [];
  const selectedModel = models.find((model) => model.id === selected);
  const effortChoices = selectedModel?.efforts || [];
  const effort = effortChoices.includes(config.effort) ? config.effort : "";
  const canStart =
    !!boot?.gateway.reachable &&
    !!selectedModel &&
    configValid &&
    !starting &&
    !refreshing &&
    (hueprint || !bankDownloadRunning) &&
    !history.some((j) => !terminal(j.state));
  const start = async () => {
    if (!canStart || !selectedModel || (bankDownloadRunning && !hueprint)) return;
    const base: RunConfig = {
      targets: [
        {
          model: selectedModel.id,
          ...(account ? { account } : {}),
        },
      ],
      api: config.api,
      agent: config.agent,
      effort,
      serviceTier: config.serviceTier,
      strict: hueprint ? false : config.strict,
      stream: config.stream,
      targetParallel: 1,
      sampleParallel: Number(config.sampleParallel),
      deadlineSeconds: Number(config.deadlineSeconds),
    };
    const cfg: RunConfig = hueprint
      ? {
          ...base,
          method: "hueprint",
          preset: config.preset,
          locale: hueprintLocale(t),
        }
      : base;
    await startJob(cfg);
  };
  const actions = (
    <div className="run-actions">
      <p>
        {selectedModel
          ? hueprint
            ? localize(
                t,
                `1 个模型 · HuePrint ${config.preset === "standard" ? "标准" : "快速"} · 共 ${requests} 个请求`,
                `1 個模型 · HuePrint ${config.preset === "standard" ? "標準" : "快速"} · 共 ${requests} 個請求`,
                `1 model · HuePrint ${config.preset === "standard" ? "Standard" : "Quick"} · ${requests} requests`,
              )
            : localize(
                t,
                "1 个模型 · 3 条样本 · 共 3 个请求",
                "1 個模型 · 3 條樣本 · 共 3 個請求",
                "1 model · 3 samples · 3 requests",
              )
          : hueprint
            ? localize(
                t,
                `选择一个模型，HuePrint 将发送 ${requests} 个光谱取样请求。`,
                `選擇一個模型，HuePrint 將傳送 ${requests} 個光譜取樣請求。`,
                `Select a model to send ${requests} HuePrint spectral-sample requests.`,
              )
            : localize(
                t,
                "选择一个模型，检测将发送 3 个取样请求。",
                "選擇一個模型，檢測將傳送 3 個取樣請求。",
                "Select a model to run three sample requests.",
              )}
      </p>
      <button
        className="primary-button run-button"
        type="button"
        disabled={!canStart}
        onClick={start}
      >
        {starting ? (
          <CircleNotch size={16} className="spin" />
        ) : (
          <Play size={16} weight="fill" />
        )}
        {starting
          ? localize(t, "正在准备检测…", "正在準備檢測…", "Preparing run…")
          : t.start}
      </button>
    </div>
  );
  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <img src={brandMark} width="32" height="32" alt="" />
            <b>{t.appName}</b>
          </div>
          <nav
            role="tablist"
            className="view-tabs"
            aria-label={localize(t, "插件页面", "外掛頁面", "Plugin views")}
            onKeyDown={(event) => {
              const index = views.indexOf(section);
              const next =
                event.key === "Home"
                  ? views[0]
                  : event.key === "End"
                    ? views[2]
                    : event.key === "ArrowLeft"
                      ? views[(index + 2) % 3]
                      : event.key === "ArrowRight"
                        ? views[(index + 1) % 3]
                        : undefined;
              if (!next) return;
              event.preventDefault();
              setSection(next);
              document.getElementById("tab-" + next)?.focus();
            }}
          >
            {views.map((view) => (
              <button
                key={view}
                id={"tab-" + view}
                type="button"
                role="tab"
                aria-selected={view === section}
                tabIndex={view === section ? 0 : -1}
                aria-controls="fingerprint-panel"
                onClick={() => setSection(view)}
              >
                {t[view]}
                {view === "history" && history.length > 0 && (
                  <span className="tab-count">{history.length}</span>
                )}
              </button>
            ))}
          </nav>
          <div className="topbar-tools">
            <span
              className="connection"
              role="status"
              title={boot?.gateway.url}
            >
              <i
                data-state={
                  boot?.gateway.reachable
                    ? "ready"
                    : !boot && !error
                      ? "pending"
                      : "offline"
                }
              />
              {!boot && !error
                ? localize(t, "连接中", "連線中", "Connecting")
                : boot?.gateway.reachable
                  ? t.ready
                  : t.offline}
            </span>
            <button
              type="button"
              className="icon-button"
              disabled={refreshing}
              onClick={load}
              aria-label={localize(
                t,
                "刷新模型与检测历史",
                "重新整理模型與檢測歷史",
                "Refresh models and history",
              )}
              title={localize(t, "刷新", "重新整理", "Refresh")}
            >
              <ArrowClockwise size={17} className={refreshing ? "spin" : ""} />
            </button>
            {!embedded && (
              <>
                <button
                  type="button"
                  className="icon-button"
                  title={
                    lang === "en"
                      ? "简体中文"
                      : lang === "zh-Hans"
                        ? "繁體中文"
                        : "English"
                  }
                  aria-label={localize(
                    t,
                    "切换到繁体中文",
                    "切換至英文",
                    "Switch to Simplified Chinese",
                  )}
                  onClick={() =>
                    setLang(
                      lang === "en"
                        ? "zh-Hans"
                        : lang === "zh-Hans"
                          ? "zh-Hant"
                          : "en",
                    )
                  }
                >
                  <Translate size={17} />
                </button>
                <button
                  type="button"
                  className="icon-button"
                  title={localize(
                    t,
                    "切换主题",
                    "切換佈景主題",
                    "Change theme",
                  )}
                  aria-label={localize(
                    t,
                    "切换主题",
                    "切換佈景主題",
                    "Change theme",
                  )}
                  onClick={() =>
                    setTheme(
                      theme === "system"
                        ? "light"
                        : theme === "light"
                          ? "dark"
                          : "system",
                    )
                  }
                >
                  {theme === "system" ? (
                    <Monitor size={17} />
                  ) : theme === "dark" ? (
                    <Moon size={17} />
                  ) : (
                    <Sun size={17} />
                  )}
                </button>
              </>
            )}
          </div>
        </div>
      </header>
      <main
        id="fingerprint-panel"
        role="tabpanel"
        aria-labelledby={"tab-" + section}
        className="page"
      >
        {section !== "detect" && (
          <div className="page-heading">
            <h1>{t[section]}</h1>
          </div>
        )}
        {error && (
          <div className="notice error" role="alert">
            <WarningCircle size={18} />
            <span>{error}</span>
            <button
              type="button"
              className="icon-button"
              onClick={load}
              disabled={refreshing}
              aria-label={localize(t, "重新连接", "重新連線", "Reconnect")}
            >
              <ArrowClockwise size={16} />
            </button>
          </div>
        )}
        {section === "history" ? (
          <History
            history={history}
            t={t}
            onCancel={cancel}
            onDownload={download}
            onDelete={deleteJob}
            onRetrySample={retrySample}
          />
        ) : section === "about" ? (
          <About t={t} version={boot?.version} />
        ) : (
          <>
            <ReferenceInfo
              t={t}
              boot={boot}
              method={config.method}
              bankDownload={bankDownload}
              bankUpdate={bankUpdate}
              checkingUpdate={bankUpdateChecking}
              starting={starting}
              onDownload={downloadBank}
              onCheckUpdate={checkBankUpdate}
            />
            <RunSettings
              t={t}
              models={models}
              accounts={boot?.accounts || []}
              ready={!!boot?.gateway.reachable}
              provider={provider}
              onProvider={setProvider}
              selected={selected}
              onSelect={setSelected}
              account={account}
              onAccount={setAccount}
              config={config}
              onConfig={setConfig}
              runId={job?.id}
            />
            {job ? (
              <JobView
                key={job.id}
                job={job}
                t={t}
                onCancel={() => cancel(job.id)}
                onDownload={() => download(job.id)}
                onRetrySample={(resultId, sampleIndex) =>
                  void retrySample(job.id, resultId, sampleIndex)
                }
                actions={actions}
              />
            ) : (
              <>
                {actions}
                {hueprint ? (
                  <IdleHuePrint t={t} preset={config.preset} />
                ) : (
                  <IdleSamples t={t} />
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

function ReferenceInfo({
  t,
  boot,
  method,
  bankDownload,
  bankUpdate,
  checkingUpdate,
  starting,
  onDownload,
  onCheckUpdate,
}: {
  t: Text;
  boot: Bootstrap | null;
  method: SettingsConfig["method"];
  bankDownload?: BankDownload;
  bankUpdate?: BankUpdate;
  checkingUpdate: boolean;
  starting: boolean;
  onDownload: () => void;
  onCheckUpdate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const hueprint = method === "hueprint";
  const downloading = !hueprint && bankDownload?.state === "running";
  const bank = boot?.bank;
  const downloaded =
    boot?.bankStatus?.state === "cached" ||
    boot?.bankStatus?.state === "ready" ||
    Boolean(bank);
  const updateAvailable = !hueprint && bankUpdate?.state === "available";
  const remoteDate =
    bankUpdate?.state === "available" &&
    /^\d{4}-\d{2}-\d{2}$/.test(bankUpdate.remote.builtAt.slice(0, 10))
      ? bankUpdate.remote.builtAt.slice(0, 10)
      : "";
  const pendingAdded =
    bankUpdate?.state === "available" ? bankUpdate.remote.added : undefined;
  const pendingUpdated =
    bankUpdate?.state === "available" ? bankUpdate.remote.updated : undefined;
  const pendingRemoved =
    bankUpdate?.state === "available" ? bankUpdate.remote.removed : undefined;
  const pendingRecent =
    bankUpdate?.state === "available"
      ? bankUpdate.remote.recentModels
      : undefined;
  const showUpdatePreview =
    !hueprint &&
    updateAvailable &&
    !downloading &&
    Boolean(
      pendingAdded?.length ||
        pendingUpdated?.length ||
        pendingRemoved?.length ||
        pendingRecent?.length,
    );
  const renderModelChips = (
    models: BankModelRef[],
    tone?: "added" | "updated" | "removed",
  ) => (
    <ul className="reference-model-list">
      {models.map((model) => (
        <li
          key={model.id}
          className={`reference-model-chip${tone ? ` is-${tone}` : ""}`}
          title={model.family ? `${model.family} · ${model.id}` : model.id}
        >
          <VendorMark
            family={model.family || ""}
            model={model.id}
            size={13}
            fallback={false}
          />
          <span>{model.name}</span>
        </li>
      ))}
    </ul>
  );
  const formatDateTag = (value?: string) => {
    if (!value) return "";
    const date = value.slice(0, 10);
    return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : "";
  };
  let status = !boot
    ? "…"
    : downloaded
      ? localize(t, "已下载", "已下載", "Downloaded")
      : localize(t, "尚未下载", "尚未下載", "Not downloaded");
  if (bank) {
    const date = bank.builtAt.slice(0, 10);
    status =
      [
        bank.modelCount != null &&
          localize(
            t,
            bank.modelCount + " 个模型",
            bank.modelCount + " 個模型",
            bank.modelCount + " models",
          ),
        /^\d{4}-\d{2}-\d{2}$/.test(date) && date,
      ]
        .filter(Boolean)
        .join(" · ") || localize(t, "已就绪", "已就緒", "Ready");
  }
  let phaseLabel = "";
  let percent: number | null = null;
  let byteText = "";
  let partsText = "";
  if (!hueprint && bankDownload?.state === "running") {
    phaseLabel =
      bankDownload.phase === "checking"
        ? localize(t, "正在检查参考源", "正在檢查參考來源", "Checking source")
        : bankDownload.phase === "verifying"
          ? localize(
              t,
              "正在校验参考数据",
              "正在校驗參考資料",
              "Verifying reference data",
            )
          : bankDownload.phase === "installing"
            ? localize(
                t,
                "正在安装参考数据",
                "正在安裝參考資料",
                "Installing reference data",
              )
            : localize(
                t,
                "正在下载参考数据",
                "正在下載參考資料",
                "Downloading reference data",
              );
    const byteRatio =
      bankDownload.totalBytes != null && bankDownload.totalBytes > 0
        ? (bankDownload.downloadedBytes / bankDownload.totalBytes) * 100
        : null;
    const partRatio =
      bankDownload.totalParts > 0
        ? (bankDownload.completedParts / bankDownload.totalParts) * 100
        : null;
    const rawPercent = byteRatio ?? partRatio;
    if (rawPercent != null && Number.isFinite(rawPercent)) {
      percent = Math.max(0, Math.min(100, Math.floor(rawPercent)));
    }
    const downloaded = formatBytes(bankDownload.downloadedBytes);
    const total = formatBytes(bankDownload.totalBytes ?? -1);
    if (
      bankDownload.totalBytes != null &&
      bankDownload.totalBytes > 0 &&
      total
    ) {
      byteText = `${downloaded ?? "0 B"} / ${total}`;
    } else if (bankDownload.downloadedBytes > 0 && downloaded) {
      byteText = downloaded;
    }
    if (bankDownload.totalParts > 0) {
      const completed = Number.isFinite(bankDownload.completedParts)
        ? Math.max(
            0,
            Math.min(bankDownload.completedParts, bankDownload.totalParts),
          )
        : 0;
      partsText = localize(
        t,
        `${completed} / ${bankDownload.totalParts} 个分片`,
        `${completed} / ${bankDownload.totalParts} 個分片`,
        `${completed} / ${bankDownload.totalParts} parts`,
      );
    } else if (bankDownload.completedParts > 0) {
      partsText = localize(
        t,
        `${bankDownload.completedParts} 个分片`,
        `${bankDownload.completedParts} 個分片`,
        `${bankDownload.completedParts} parts`,
      );
    }
  }
  const downloadError =
    !hueprint && bankDownload?.state === "failed"
      ? bankDownload.error ||
        boot?.bankError ||
        localize(
          t,
          "参考数据下载失败。",
          "參考資料下載失敗。",
          "Reference data download failed.",
        )
      : "";
  const showDownloadStatus =
    !hueprint &&
    bankDownload &&
    (bankDownload.state === "running" || bankDownload.state === "failed");
  return (
    <section
      className="reference"
      aria-label={
        hueprint
          ? localize(t, "光谱参考库", "光譜參考庫", "Spectral library")
          : localize(t, "参考库", "參考庫", "Reference bank")
      }
      aria-busy={downloading}
    >
      <div className="reference-line">
        <button
          type="button"
          className="reference-summary"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          aria-controls="reference-source"
        >
          <Database aria-hidden="true" size={18} />
          <strong>
            {hueprint
              ? localize(t, "光谱参考库", "光譜參考庫", "Spectral library")
              : localize(t, "指纹参考库", "指紋參考庫", "Reference bank")}
          </strong>
          <span
            className="reference-version"
            title={hueprint ? undefined : bank?.builtAt}
          >
            {hueprint
              ? localize(t, "内置就绪", "內建就緒", "Built-in ready")
              : status}
          </span>
          <CaretDown size={13} className={open ? "rotate" : ""} />
        </button>
        {hueprint ? (
          <span className="reference-static">
            <Check size={14} aria-hidden="true" />
            {localize(t, "无需下载", "無需下載", "No download needed")}
          </span>
        ) : (
          <div className="reference-actions">
            {downloading ? (
              <button
                type="button"
                className="ghost-button reference-download"
                disabled
              >
                <CircleNotch className="spin" size={15} />
                {downloaded
                  ? localize(t, "更新中…", "更新中…", "Updating…")
                  : localize(t, "下载中…", "下載中…", "Downloading…")}
              </button>
            ) : !downloaded ? (
              <button
                type="button"
                className="ghost-button reference-download"
                onClick={onDownload}
                disabled={!boot || starting}
              >
                <DownloadSimple size={15} />
                {localize(
                  t,
                  "下载参考数据",
                  "下載參考資料",
                  "Download reference data",
                )}
              </button>
            ) : updateAvailable ? (
              <>
                <span
                  className="reference-update-badge"
                  role="status"
                  aria-live="polite"
                >
                  <WarningCircle size={14} aria-hidden="true" />
                  {pendingAdded?.length
                    ? localize(
                        t,
                        `有可用更新 · 新增 ${pendingAdded.length} 个模型`,
                        `有可用更新 · 新增 ${pendingAdded.length} 個模型`,
                        `Update available · +${pendingAdded.length} models`,
                      )
                    : remoteDate
                      ? localize(
                          t,
                          `有可用更新 · ${remoteDate}`,
                          `有可用更新 · ${remoteDate}`,
                          `Update available · ${remoteDate}`,
                        )
                      : localize(
                          t,
                          "有可用更新",
                          "有可用更新",
                          "Update available",
                        )}
                </span>
                <button
                  type="button"
                  className="ghost-button reference-download"
                  onClick={onDownload}
                  disabled={!boot || starting}
                >
                  <DownloadSimple size={15} />
                  {localize(
                    t,
                    "更新参考数据",
                    "更新參考資料",
                    "Update reference data",
                  )}
                </button>
              </>
            ) : (
              <>
                <span className="reference-done" role="status" aria-live="polite">
                  <Check size={14} weight="bold" aria-hidden="true" />
                  {bankUpdate?.state === "up-to-date"
                    ? localize(t, "已是最新", "已是最新", "Up to date")
                    : bankDownload?.state === "completed"
                      ? localize(t, "下载完成", "下載完成", "Download complete")
                      : localize(t, "已下载", "已下載", "Downloaded")}
                </span>
                <button
                  type="button"
                  className="ghost-button reference-check"
                  onClick={onCheckUpdate}
                  disabled={!boot || checkingUpdate || starting}
                >
                  <ArrowClockwise
                    size={15}
                    className={checkingUpdate ? "spin" : ""}
                  />
                  {checkingUpdate
                    ? localize(t, "检查中…", "檢查中…", "Checking…")
                    : localize(t, "检查更新", "檢查更新", "Check updates")}
                </button>
              </>
            )}
          </div>
        )}
      </div>
      {showDownloadStatus && (
        <div
          className="reference-download-status"
          data-state={bankDownload.state}
          role="status"
          aria-live="polite"
          aria-busy={downloading}
        >
          <div className="reference-download-heading">
            {downloading ? (
              <CircleNotch className="spin" size={15} aria-hidden="true" />
            ) : (
              <WarningCircle size={15} aria-hidden="true" />
            )}
            <span className="reference-download-label">
              {downloading
                ? phaseLabel
                : localize(t, "下载失败", "下載失敗", "Download failed")}
            </span>
            {downloading && percent != null && (
              <span className="reference-download-percent">{percent}%</span>
            )}
          </div>
          {downloading && (
            <div
              className="reference-progress"
              role="progressbar"
              aria-label={phaseLabel}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={percent ?? undefined}
              aria-valuetext={percent != null ? `${percent}%` : phaseLabel}
            >
              <span
                className={percent == null ? "indeterminate" : undefined}
                style={percent == null ? undefined : { width: `${percent}%` }}
              />
            </div>
          )}
          {downloading && (byteText || partsText) && (
            <div className="reference-download-meta">
              {byteText && <span>{byteText}</span>}
              {partsText && <span>{partsText}</span>}
            </div>
          )}
          {bankDownload.state === "failed" && (
            <p className="reference-download-error">{downloadError}</p>
          )}
        </div>
      )}
      {showUpdatePreview && (
        <div className="reference-update-preview">
          <div className="reference-models-head">
            <strong>
              {localize(t, "待更新的模型", "待更新的模型", "Models in update")}
            </strong>
            {remoteDate && (
              <span className="reference-models-meta">{remoteDate}</span>
            )}
          </div>
          {pendingAdded?.length ? (
            <div className="reference-model-group">
              <span className="reference-model-group-label">
                {localize(
                  t,
                  `新增 ${pendingAdded.length} 个`,
                  `新增 ${pendingAdded.length} 個`,
                  `Added (${pendingAdded.length})`,
                )}
              </span>
              {renderModelChips(pendingAdded, "added")}
            </div>
          ) : null}
          {pendingUpdated?.length ? (
            <div className="reference-model-group">
              <span className="reference-model-group-label">
                {localize(
                  t,
                  `样本更新 ${pendingUpdated.length} 个`,
                  `樣本更新 ${pendingUpdated.length} 個`,
                  `Updated (${pendingUpdated.length})`,
                )}
              </span>
              {renderModelChips(pendingUpdated, "updated")}
            </div>
          ) : null}
          {pendingRemoved?.length ? (
            <div className="reference-model-group">
              <span className="reference-model-group-label">
                {localize(
                  t,
                  `移除 ${pendingRemoved.length} 个`,
                  `移除 ${pendingRemoved.length} 個`,
                  `Removed (${pendingRemoved.length})`,
                )}
              </span>
              {renderModelChips(pendingRemoved, "removed")}
            </div>
          ) : null}
          {!pendingAdded?.length &&
            !pendingUpdated?.length &&
            !pendingRemoved?.length &&
            pendingRecent?.length ? (
              <div className="reference-model-group">
                <span className="reference-model-group-label">
                  {localize(t, "最新模型", "最新模型", "Latest models")}
                </span>
                {renderModelChips(pendingRecent)}
              </div>
            ) : null}
        </div>
      )}
      <div id="reference-source" className="reference-details" hidden={!open}>
        {!hueprint && (bank?.lastUpdate || bank?.recentModels?.length) ? (
          <div className="reference-models">
            {bank.lastUpdate ? (
              <>
                <div className="reference-models-head">
                  <strong>
                    {localize(
                      t,
                      "最近更新的模型",
                      "最近更新的模型",
                      "Recently updated models",
                    )}
                  </strong>
                  {(() => {
                    const prev = formatDateTag(bank.lastUpdate.previousBuiltAt);
                    const next = formatDateTag(bank.lastUpdate.builtAt);
                    const meta = prev && next ? `${prev} → ${next}` : next;
                    return meta ? (
                      <span className="reference-models-meta">{meta}</span>
                    ) : null;
                  })()}
                </div>
                {bank.lastUpdate.added.length > 0 && (
                  <div className="reference-model-group">
                    <span className="reference-model-group-label">
                      {localize(
                        t,
                        `新增 ${bank.lastUpdate.added.length} 个`,
                        `新增 ${bank.lastUpdate.added.length} 個`,
                        `Added (${bank.lastUpdate.added.length})`,
                      )}
                    </span>
                    {renderModelChips(bank.lastUpdate.added, "added")}
                  </div>
                )}
                {bank.lastUpdate.updated.length > 0 && (
                  <div className="reference-model-group">
                    <span className="reference-model-group-label">
                      {localize(
                        t,
                        `样本更新 ${bank.lastUpdate.updated.length} 个`,
                        `樣本更新 ${bank.lastUpdate.updated.length} 個`,
                        `Updated (${bank.lastUpdate.updated.length})`,
                      )}
                    </span>
                    {renderModelChips(bank.lastUpdate.updated, "updated")}
                  </div>
                )}
                {bank.lastUpdate.removed?.length ? (
                  <div className="reference-model-group">
                    <span className="reference-model-group-label">
                      {localize(
                        t,
                        `移除 ${bank.lastUpdate.removed.length} 个`,
                        `移除 ${bank.lastUpdate.removed.length} 個`,
                        `Removed (${bank.lastUpdate.removed.length})`,
                      )}
                    </span>
                    {renderModelChips(bank.lastUpdate.removed, "removed")}
                  </div>
                ) : null}
              </>
            ) : bank.recentModels?.length ? (
              <>
                <div className="reference-models-head">
                  <strong>
                    {localize(
                      t,
                      "最近收录的模型",
                      "最近收錄的模型",
                      "Recently added models",
                    )}
                  </strong>
                  <span className="reference-models-meta">
                    {localize(
                      t,
                      `按收录顺序显示最新 ${bank.recentModels.length} 个`,
                      `依收錄順序顯示最新 ${bank.recentModels.length} 個`,
                      `Latest ${bank.recentModels.length} in bank`,
                    )}
                  </span>
                </div>
                {renderModelChips(bank.recentModels)}
              </>
            ) : null}
          </div>
        ) : null}
        <p className="reference-source-note">
          {hueprint
            ? localize(
                t,
                "使用插件内置的 ModelPrism 光谱参考库，无需下载 Dubias 数字参考数据；严格模式固定关闭，界面语言同步用于提示词与报告。",
                "使用外掛內建的 ModelPrism 光譜參考庫，無需下載 Dubias 數字參考資料；嚴格模式固定關閉，介面語言同步用於提示詞與報告。",
                "Uses the built-in ModelPrism spectral reference library, so no Dubias numeric data download is needed. Strict mode stays off, and the interface language is used for prompts and the report.",
              )
            : localize(
                t,
                "数据来自 lm.ikale.io，备用源为 cdn.jsdmirror.com。只有手动下载或检查更新时插件会连接参考源；检测只使用已有快照。参考源可见客户端 IP，模型请求和回答经 Magpie 网关传输。",
                "資料來自 lm.ikale.io，備用來源為 cdn.jsdmirror.com。只有手動下載或檢查更新時外掛會連線至參考來源；檢測只使用已有快照。參考來源可見用戶端 IP，模型請求與回答經 Magpie 閘道傳輸。",
                "The default source is lm.ikale.io, with cdn.jsdmirror.com as a mirror. Only an explicit download or update check contacts the source; detection uses an existing snapshot. The source sees your IP. Model requests and replies go through the Magpie gateway.",
              )}
        </p>
      </div>
      {!hueprint && !showDownloadStatus && bankUpdate?.state === "failed" && (
        <p className="reference-error" role="alert">
          {bankUpdate.error}
        </p>
      )}
      {!hueprint && boot?.bankError && !downloadError && (
        <p className="reference-error" role="alert">
          {boot.bankError}
        </p>
      )}
    </section>
  );
}
function History({
  history,
  t,
  onCancel,
  onDownload,
  onDelete,
  onRetrySample,
}: {
  history: Job[];
  t: Text;
  onCancel: (id: string) => void;
  onDownload: (id: string) => void;
  onDelete: (id: string) => void;
  onRetrySample: (jobId: string, resultId: string, sampleIndex: number) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div className="history-page">
      <div className="history-tools">
        <p>
          {localize(
            t,
            `本地保存了 ${history.length} 次检测`,
            `本機儲存了 ${history.length} 次檢測`,
            `${history.length} runs saved locally`,
          )}
        </p>
      </div>
      <div className="history-list">
        {history.length ? (
          history.map((j) => (
            <div className="history-item" key={j.id}>
              <div className="history-row">
                <button
                  aria-expanded={open === j.id}
                  aria-controls={`history-${j.id}`}
                  onClick={() => {
                    setOpen(open === j.id ? null : j.id);
                  }}
                >
                  <span className={`history-state ${j.state}`} />
                  <span>
                    <strong className="history-model-title">
                      <VendorMark
                        family=""
                        model={j.config.targets[0]?.model || ""}
                        size={15}
                        fallback={false}
                      />
                      <span>
                        {j.config.targets[0]?.model || j.id.slice(0, 12)}
                        {j.config.targets.length > 1
                          ? ` +${j.config.targets.length - 1}`
                          : ""}
                      </span>
                    </strong>
                    <small>
                      {new Date(j.createdAt).toLocaleString(t.locale)} ·{" "}
                      {methodLabel(t, j.config.method)}
                      {j.config.method === "hueprint"
                        ? ` ${hueprintPresetLabel(t, j.config.preset)} · `
                        : " · "}
                      {j.config.targets.length}{" "}
                      {localize(t, "个模型", "個模型", "models")} · {t.stream}{" "}
                      {j.config.stream !== false
                        ? localize(t, "开", "開", "On")
                        : localize(t, "关", "關", "Off")}{" "}
                      {j.config.method === "hueprint"
                        ? ""
                        : `· ${t.agent} ${agentProfileLabel(t, configAgent(j.config))} `}
                      · {j.id.slice(0, 8)}
                    </small>
                  </span>
                  <CaretDown
                    className={
                      open === j.id ? "history-caret open" : "history-caret"
                    }
                    size={15}
                  />
                </button>
                <span className={`status ${j.state}`}>
                  {j.demo ? t.demo : stateLabel(t, j.state)}
                </span>
                <button
                  className="icon-button danger-icon"
                  title={localize(t, "删除", "刪除", "Delete")}
                  aria-label={`${localize(t, "删除检测记录", "刪除檢測紀錄", "Delete run")} ${j.id.slice(0, 8)}`}
                  onClick={() => {
                    if (open === j.id) setOpen(null);
                    onDelete(j.id);
                  }}
                >
                  <Trash size={17} />
                </button>
              </div>
              {open === j.id && (
                <div className="history-detail" id={`history-${j.id}`}>
                  <JobView
                    key={j.id}
                    job={j}
                    t={t}
                    onCancel={() => onCancel(j.id)}
                    onDownload={() => onDownload(j.id)}
                    onRetrySample={(resultId, sampleIndex) =>
                      onRetrySample(j.id, resultId, sampleIndex)
                    }
                  />
                </div>
              )}
            </div>
          ))
        ) : (
          <div className="empty-history">
            <ClockCounterClockwise size={32} />
            <p>
              {localize(
                t,
                "还没有检测记录",
                "還沒有檢測紀錄",
                "No detection history yet",
              )}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function About({ t, version }: { t: Text; version?: string }) {
  const [copied, setCopied] = useState("");
  const [copyFailed, setCopyFailed] = useState("");
  const capabilities = [
    "OpenAI Responses",
    "Chat Completions",
    "Anthropic Messages",
    "Gemini generateContent",
    localize(
      t,
      "本地历史与 JSON 导出",
      "本機歷史與 JSON 匯出",
      "Local history & JSON export",
    ),
  ];
  const links = [
    {
      label: localize(
        t,
        "Dubias 检测方法与界面设计",
        "Dubias 檢測方法與介面設計",
        "Dubias detection method and interface",
      ),
      url: "https://github.com/Ikaleio/dubias",
    },
    {
      label: localize(
        t,
        "ModelPrism HuePrint 光谱指纹方法",
        "ModelPrism HuePrint 光譜指紋方法",
        "ModelPrism HuePrint spectral fingerprint method",
      ),
      url: "https://github.com/SoraStr/ModelPrism",
    },
    {
      label: localize(
        t,
        "HuePrint 预印本论文",
        "HuePrint 預印本論文",
        "HuePrint preprint paper",
      ),
      url: "https://doi.org/10.5281/zenodo.24340930",
    },
  ];
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = async (url: string, index: number) => {
    setCopyFailed("");
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      const address = document.getElementById(`about-address-${index}`);
      const selection = window.getSelection();
      if (address && selection) {
        const range = document.createRange();
        range.selectNodeContents(address);
        selection.removeAllRanges();
        selection.addRange(range);
      }
      let success = false;
      try {
        success = document.execCommand("copy");
      } catch {
        // Leave the address selected so it can be copied manually.
      }
      if (success) {
        selection?.removeAllRanges();
        setCopied(url);
      } else {
        setCopied("");
        setCopyFailed(url);
      }
    }
  };
  return (
    <div className="about-page">
      <section className="about-hero">
        <div className="about-hero-head">
          <img src={brandMark} width="36" height="36" alt="" />
          <div className="about-hero-copy">
            <div className="about-hero-title">
              <h2>{t.appName}</h2>
              {version && <span className="about-version">v{version}</span>}
            </div>
            <p>{t.appDescription}</p>
          </div>
        </div>
        <ul
          className="about-chips"
          aria-label={localize(
            t,
            "支持的协议与能力",
            "支援的協定與能力",
            "Supported protocols and features",
          )}
        >
          {capabilities.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>

      <section
        className="about-section"
        aria-label={localize(t, "检测方法", "檢測方法", "Detection methods")}
      >
        <h3 className="about-section-title">
          {localize(t, "检测方法", "檢測方法", "Detection methods")}
        </h3>
        <div className="about-methods">
          <article className="about-method">
            <div className="about-method-head">
              <strong>{t.methodNumeric}</strong>
              <span className="about-method-badge">
                {localize(
                  t,
                  "Dubias · 3 次请求",
                  "Dubias · 3 次請求",
                  "Dubias · 3 requests",
                )}
              </span>
            </div>
            <p>
              {localize(
                t,
                "发送 3 条数字取样，与 Dubias 数字指纹参考库比对候选排名，可手动下载参考数据。",
                "傳送 3 條數字取樣，與 Dubias 數字指紋參考庫比對候選排名，可手動下載參考資料。",
                "Sends three numeric samples and ranks candidates against the Dubias numeric reference bank, which can be downloaded manually.",
              )}
            </p>
            <dl className="about-method-specs">
              <div>
                <dt>
                  {localize(t, "参考数据", "參考資料", "Reference data")}
                </dt>
                <dd>
                  {localize(
                    t,
                    "手动下载 / 本地快照",
                    "手動下載 / 本機快照",
                    "Manual download / local snapshot",
                  )}
                </dd>
              </div>
              <div>
                <dt>{localize(t, "采样方式", "取樣方式", "Sampling")}</dt>
                <dd>
                  {localize(
                    t,
                    "3 条多语言数字挑战",
                    "3 條多語言數字挑戰",
                    "3 multilingual numeric challenges",
                  )}
                </dd>
              </div>
            </dl>
          </article>

          <article className="about-method">
            <div className="about-method-head">
              <strong>{t.methodHueprint}</strong>
              <span className="about-method-badge">
                {localize(
                  t,
                  "ModelPrism · 30 / 60 次请求",
                  "ModelPrism · 30 / 60 次請求",
                  "ModelPrism · 30 / 60 requests",
                )}
              </span>
            </div>
            <p>
              {localize(
                t,
                "发送 HuePrint 光谱题，与内置光谱参考库比对并生成完整验证报告。快速预设 30 次请求（英文），标准预设 60 次请求（中英文），无需下载 Dubias 参考数据。",
                "傳送 HuePrint 光譜題，與內建光譜參考庫比對並產生完整驗證報告。快速預設 30 次請求（英文），標準預設 60 次請求（中英文），無需下載 Dubias 參考資料。",
                "Sends HuePrint spectral prompts, compares them with the built-in spectral reference library, and produces a full verification report. Quick uses 30 requests in English; Standard uses 60 requests in Chinese and English. No Dubias data download is needed.",
              )}
            </p>
            <dl className="about-method-specs">
              <div>
                <dt>
                  {localize(t, "参考数据", "參考資料", "Reference data")}
                </dt>
                <dd>
                  {localize(
                    t,
                    "内置光谱参考库（无需下载）",
                    "內建光譜參考庫（無需下載）",
                    "Built-in library (no download)",
                  )}
                </dd>
              </div>
              <div>
                <dt>{localize(t, "预设档位", "預設檔位", "Presets")}</dt>
                <dd>
                  {localize(
                    t,
                    "快速 30 题（英文）/ 标准 60 题（中英文）",
                    "快速 30 題（英文）/ 標準 60 題（中英文）",
                    "Quick 30 (EN) / Standard 60 (ZH & EN)",
                  )}
                </dd>
              </div>
            </dl>
          </article>
        </div>
      </section>

      <section
        className="about-section"
        aria-label={localize(
          t,
          "参考与项目链接",
          "參考與專案連結",
          "References & links",
        )}
      >
        <h3 className="about-section-title">
          {localize(
            t,
            "参考与项目链接",
            "參考與專案連結",
            "References & links",
          )}
        </h3>
        <ul className="about-links">
          {links.map((link, index) => (
            <li className="about-link" key={link.url}>
              <div className="about-link-head">
                {link.url.includes("github.com") ? (
                  <GithubLogo
                    className="about-github"
                    size={18}
                    aria-hidden="true"
                  />
                ) : (
                  <ArrowSquareOut
                    className="about-github"
                    size={18}
                    aria-hidden="true"
                  />
                )}
                <strong>{link.label}</strong>
                {embedded && (
                  <div className="about-copy">
                    {copied === link.url && (
                      <span className="about-copy-status" role="status">
                        {localize(t, "已复制", "已複製", "Copied")}
                      </span>
                    )}
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => void copy(link.url, index)}
                      aria-label={localize(
                        t,
                        `复制${link.label}地址`,
                        `複製${link.label}網址`,
                        `Copy ${link.label} URL`,
                      )}
                      title={
                        copied === link.url
                          ? localize(t, "已复制", "已複製", "Copied")
                          : localize(t, "复制地址", "複製網址", "Copy URL")
                      }
                    >
                      {copied === link.url ? (
                        <Check size={16} />
                      ) : (
                        <Clipboard size={16} />
                      )}
                    </button>
                  </div>
                )}
              </div>
              {embedded ? (
                <span className="about-url" id={`about-address-${index}`}>
                  {link.url}
                </span>
              ) : (
                <a
                  className="about-url"
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {link.url}
                  <ArrowSquareOut size={14} aria-hidden="true" />
                </a>
              )}
              {embedded && copyFailed === link.url && (
                <span className="about-copy-error" role="status">
                  {localize(
                    t,
                    "请复制选中的地址",
                    "請複製選取的網址",
                    "Copy the selected address",
                  )}
                </span>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
