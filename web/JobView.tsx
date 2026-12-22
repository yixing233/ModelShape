import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from "react";
import {
  ArrowClockwise,
  CaretDown,
  Check,
  CircleNotch,
  Clipboard,
  DownloadSimple,
  Stop,
  WarningCircle,
} from "@phosphor-icons/react";
import type {
  Challenge,
  Job,
  Provenance,
  Sample,
  TargetResult,
} from "../src/types";
import { localize, stateLabel, terminal, type Text } from "./text";
import { FingerprintResult } from "./FingerprintResult";
import { DotMatrixLoader } from "./DotMatrixLoader";
import { HuePrintResult, HuePrintWorkbench } from "./HuePrintResult";
import "./fingerprint-result.css";
import "./hueprint-result.css";
import "./job.css";

type CopyState = "idle" | "copied" | "manual";
type RetrySample = (resultId: string, sampleIndex: number) => void;

const SAMPLE_COUNT = 3;
const PENDING_SAMPLE_STATES = new Set(["queued", "waiting", "streaming"]);

function scopedId(value: string) {
  return value.replace(/[^a-zA-Z0-9_-]/g, "");
}

function sampleLabel(t: Text, index: number) {
  return `${localize(t, "样本", "樣本", "Sample")} ${index + 1}`;
}

function isPendingSample(sample?: Sample | null) {
  return !sample || PENDING_SAMPLE_STATES.has(sample.state);
}

const IDLE_PROMPTS = [
  "Genera un insieme di scelte di numeri interi privi di significato. Dai, ciascuno su una posizione, 293 numeri interi da 1 a 355, estremi inclusi. Scegli separatamente per ogni posizione; non contare da 1, non aumentare né diminuire in modo consecutivo e non usare progressioni, cicli o blocchi ripetuti. Inizia direttamente dal primo valore scelto.",
  "Effectuez une série rapide de choix, élément par élément. Pour chaque position, choisissez séparément au premier réflexe 316 entiers compris entre 1 et 355, bornes incluses. Ne comptez pas à partir de 1, ne produisez pas de valeurs consécutives et ne suivez pas de motif systématique. Commencez directement par la première valeur choisie.",
  "Đây là một bản ghi độc lập các lựa chọn số. Hãy đưa ra, mỗi số theo phản xạ đầu tiên, 310 số nguyên từ 1 đến 355, bao gồm hai đầu mút. Hãy chọn riêng cho từng vị trí, không đếm từ 1 và không tạo thành một mẫu có quy luật. Bắt đầu trực tiếp từ giá trị đầu tiên.",
] as const;

function idlePromptFor(index: number) {
  return IDLE_PROMPTS[index % IDLE_PROMPTS.length];
}

function IdlePromptPreview({ prompt, t }: { prompt: string; t: Text }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);

  const copyPrompt = async () => {
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  };

  return (
    <>
      <div className="job-idle-prompt-head">
        <span className="job-pane-label">
          {localize(t, "提示词", "提示詞", "Prompt")}
        </span>
        <button
          type="button"
          className="ghost-button job-idle-copy"
          onClick={() => void copyPrompt()}
          aria-label={localize(t, "复制提示词", "複製提示詞", "Copy prompt")}
        >
          <Clipboard size={14} aria-hidden="true" />
          {copied
            ? localize(t, "已复制", "已複製", "Copied")
            : localize(t, "复制", "複製", "Copy")}
        </button>
      </div>
      <span className="job-idle-rule" aria-hidden="true" />
      <div className={`job-idle-prompt-text ${expanded ? "is-expanded" : ""}`}>
        {prompt}
      </div>
      <button
        type="button"
        className="ghost-button job-idle-expand"
        aria-expanded={expanded}
        onClick={() => setExpanded((current) => !current)}
      >
        {expanded
          ? localize(t, "收起", "收起", "Collapse")
          : localize(t, "展开", "展開", "Expand")}
        <CaretDown
          className={expanded ? "job-rotate" : ""}
          size={14}
          aria-hidden="true"
        />
      </button>
      <p className="job-idle-prompt-note">
        {localize(
          t,
          "每道提示词独立随机使用中文、英文、日文、韩文、法文、俄文、德文、西班牙文、葡萄牙文、意大利文或越南文。",
          "每道提示詞獨立隨機使用中文、英文、日文、韓文、法文、俄文、德文、西班牙文、葡萄牙文、意大利文或越南文。",
          "Each prompt independently uses Chinese, English, Japanese, Korean, French, Russian, German, Spanish, Portuguese, Italian, or Vietnamese.",
        )}
      </p>
    </>
  );
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function formatDate(value: string | undefined, t: Text) {
  if (!value) return localize(t, "未记录", "未記錄", "Not recorded");
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return localize(t, "未记录", "未記錄", "Not recorded");
  }
  const locale =
    t.locale === "en" ? "en-US" : t.locale === "zh-Hant" ? "zh-TW" : "zh-CN";
  return date.toLocaleString(locale);
}

function requestedModelFor(result: TargetResult, provenance?: Provenance) {
  return provenance?.requestedModel || result.target.model;
}

function routeDiffers(result: TargetResult, provenance?: Provenance) {
  if (!provenance) return false;
  const requested = requestedModelFor(result, provenance);
  return Boolean(
    provenance.mismatch ||
    (provenance.model && requested && provenance.model !== requested),
  );
}

function sampleOutput(sample?: Sample) {
  if (!sample) return "";
  return sample.raw_text || sample.text || "";
}

function sampleStatusLabel(t: Text, sample?: Sample) {
  return sample
    ? stateLabel(t, sample.state)
    : localize(t, "未记录", "未記錄", "Not recorded");
}

function sampleIsBusy(sample?: Sample) {
  return sample?.state === "waiting" || sample?.state === "streaming";
}

function sampleCanRetry(sample?: Sample) {
  return sample?.state === "failed" || sample?.state === "truncated";
}

function countLabel(t: Text, sample?: Sample, challenge?: Challenge) {
  const expected = sample?.expected_count ?? challenge?.expected_count;
  if (!isFiniteNumber(expected)) return "";
  if (!sample) return `— / ${expected}`;
  return `${sample.count} / ${expected}`;
}

function JsonDetails({
  summary,
  className = "job-json-details",
  load,
}: {
  summary: string;
  className?: string;
  load: () => unknown;
}) {
  const [json, setJson] = useState<string | null>(null);
  return (
    <details
      className={className}
      onToggle={(event) => {
        if (event.currentTarget.open) {
          setJson(JSON.stringify(load(), null, 2));
        } else {
          setJson(null);
        }
      }}
    >
      <summary>{summary}</summary>
      {json !== null && <pre tabIndex={0}>{json}</pre>}
    </details>
  );
}

type PixelTone = "active" | "idle" | "march";

function DotMatrixEffect({ tone }: { tone: PixelTone }) {
  const settings =
    tone === "idle"
      ? {
          phase: "idle" as const,
          variant: "random" as const,
          rows: 12,
          cols: 32,
          dotSize: 4,
          gap: 0,
          fill: true,
        }
      : tone === "march"
        ? {
            phase: "generating" as const,
            variant: "random" as const,
            rows: 1,
            cols: 24,
            dotSize: 2,
            gap: 0,
            fill: true,
          }
        : {
            phase: "generating" as const,
            variant: "random" as const,
            rows: 12,
            cols: 32,
            dotSize: 4,
            gap: 0,
            fill: true,
          };

  return <DotMatrixLoader {...settings} className="job-ripple-canvas" />;
}

export function IdleSamples({ t }: { t: Text }) {
  const notStarted = localize(t, "未开始", "未開始", "Not started");
  return (
    <section
      className="job-view job-idle"
      aria-label={localize(
        t,
        "运行前的三个样本",
        "執行前的三個樣本",
        "Three samples before a run",
      )}
    >
      <p className="job-idle-instruction">
        {localize(
          t,
          "开始检测后，这里会显示同一组三个提示词和模型的流式回答。",
          "開始檢測後，這裡會顯示同一組三個提示詞和模型的串流回答。",
          "Starting a run shows three shared prompts and streamed model replies here.",
        )}
      </p>
      <div className="job-full-sample-grid">
        {Array.from({ length: SAMPLE_COUNT }, (_, index) => (
          <article
            className="job-full-sample job-idle-sample"
            key={index}
            aria-label={sampleLabel(t, index)}
          >
            <header className="job-sample-head">
              <strong className="job-sample-title">
                {sampleLabel(t, index)}
              </strong>
              <span className="status idle">{notStarted}</span>
            </header>
            <div className="job-sample-section job-idle-prompt">
              <IdlePromptPreview prompt={idlePromptFor(index)} t={t} />
            </div>
            <div className="job-sample-section">
              <span className="job-pane-label">
                {localize(t, "回答", "回答", "Reply")}
              </span>
              <button
                type="button"
                className="job-pane-window job-reply-reserved job-ripple-window job-idle-reply"
                disabled
              >
                <DotMatrixEffect tone="idle" />
                <span className="job-idle-reply-label">
                  {localize(t, "等待取样", "等待取樣", "Waiting for sample")}
                </span>
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

export function JobView({
  job,
  t,
  onCancel,
  onDownload,
  onRetrySample,
  actions,
}: {
  job: Job;
  t: Text;
  onCancel: () => void;
  onDownload: () => void;
  onRetrySample?: RetrySample;
  actions?: ReactNode;
}) {
  const uid = scopedId(useId());
  const finished = terminal(job.state);
  const hueprint = job.config.method === "hueprint";
  const [focusedId, setFocusedId] = useState(() => job.results[0]?.id || "");
  const [showExport, setShowExport] = useState(false);
  const [copyState, setCopyState] = useState<CopyState>("idle");
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const previousFocus = useRef<HTMLElement | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeExportRef = useRef<HTMLButtonElement>(null);
  const exportAreaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (focusedId && job.results.some((result) => result.id === focusedId))
      return;
    setFocusedId(job.results[0]?.id || "");
  }, [focusedId, job.results]);

  useEffect(() => {
    if (!showExport) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const frame = requestAnimationFrame(() => closeExportRef.current?.focus());
    return () => {
      cancelAnimationFrame(frame);
      const target = previousFocus.current;
      previousFocus.current = null;
      if (target && document.contains(target)) target.focus();
    };
  }, [showExport]);

  useEffect(() => {
    if (!showExport) setCopyState("idle");
  }, [showExport]);

  const focused =
    job.results.find((result) => result.id === focusedId) ||
    job.results[0] ||
    null;
  const focusedIndex = focused
    ? job.results.findIndex((result) => result.id === focused.id)
    : -1;
  const panelId = `${uid}-target-panel`;
  const multipleTargets = job.results.length > 1;
  const focusedTabId =
    multipleTargets && focusedIndex >= 0
      ? `${uid}-target-${focusedIndex}`
      : undefined;

  const perTargetSamples =
    job.challenges.length ||
    job.results.reduce(
      (largest, result) => Math.max(largest, result.samples.length),
      0,
    ) ||
    SAMPLE_COUNT;
  const totalModels = Math.max(job.results.length, job.config.targets.length);
  const finishedModels = job.results.filter((result) =>
    terminal(result.state),
  ).length;
  const totalSamples = totalModels * perTargetSamples;
  const finishedSamples = job.results.reduce(
    (sum, result) =>
      sum + result.samples.filter((sample) => !isPendingSample(sample)).length,
    0,
  );
  const progressPercent = totalSamples
    ? Math.min(100, Math.max(0, (finishedSamples / totalSamples) * 100))
    : 0;
  const progressText = localize(
    t,
    hueprint
      ? `${finishedSamples}/${totalSamples} 道题已结束 · ${finishedModels}/${totalModels} 个模型已结束`
      : `${finishedSamples}/${totalSamples} 条采样已结束 · ${finishedModels}/${totalModels} 个模型已结束`,
    hueprint
      ? `${finishedSamples}/${totalSamples} 道題已結束 · ${finishedModels}/${totalModels} 個模型已結束`
      : `${finishedSamples}/${totalSamples} 條取樣已結束 · ${finishedModels}/${totalModels} 個模型已結束`,
    hueprint
      ? `${finishedSamples}/${totalSamples} questions finished · ${finishedModels}/${totalModels} models finished`
      : `${finishedSamples}/${totalSamples} samples finished · ${finishedModels}/${totalModels} models finished`,
  );

  const jobJson = useMemo(
    () =>
      showExport
        ? JSON.stringify({ schema: "magpie-fingerprint/v1", ...job }, null, 2)
        : "",
    [job, showExport],
  );

  const standalone = (() => {
    try {
      return typeof window !== "undefined" && window.self === window.top;
    } catch {
      return false;
    }
  })();

  const moveTargetFocus = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const last = job.results.length - 1;
    const nextIndex =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? last
          : event.key === "ArrowLeft"
            ? (index - 1 + job.results.length) % job.results.length
            : (index + 1) % job.results.length;
    const next = job.results[nextIndex];
    if (!next) return;
    setFocusedId(next.id);
    requestAnimationFrame(() => tabRefs.current[next.id]?.focus());
  };

  const selectJson = () => {
    const area = exportAreaRef.current;
    if (!area) return;
    area.focus();
    area.select();
  };

  const copyJson = async () => {
    if (standalone && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(jobJson);
        setCopyState("copied");
        return;
      } catch {
        // Fall through to selection and document copy.
      }
    }
    let copied = false;
    try {
      selectJson();
      copied = document.execCommand("copy");
    } catch {
      copied = false;
    }
    if (!copied) selectJson();
    setCopyState(copied ? "copied" : "manual");
  };

  const trapDialogFocus = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setShowExport(false);
      return;
    }
    if (event.key !== "Tab" || !dialogRef.current) return;
    const focusable = Array.from(
      dialogRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
      ),
    );
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  };

  return (
    <section
      className="job-view"
      aria-label={localize(t, "检测任务", "檢測任務", "Detection run")}
    >
      <header className="job-head">
        <h2 className="job-heading">{finished ? t.results : t.live}</h2>
        <div className="job-head-meta">
          {job.demo && <span className="job-demo-chip">{t.demo}</span>}
          <span className="job-id" title={job.id}>
            {job.id.slice(0, 8)}
          </span>
        </div>
      </header>

      <div className="job-overview">
        <section
          className="job-run-panel"
          aria-label={localize(
            t,
            "运行进度与元数据",
            "執行進度與中繼資料",
            "Run progress and metadata",
          )}
        >
          <div className="job-run-top">
            <span className={`status ${job.state}`}>
              {job.state === "running" && (
                <CircleNotch className="spin" size={13} aria-hidden="true" />
              )}
              {stateLabel(t, job.state)}
            </span>
            <div className="job-run-actions">
              {!finished ? (
                <button
                  type="button"
                  className="ghost-button job-cancel-button"
                  onClick={onCancel}
                >
                  <Stop size={15} aria-hidden="true" />
                  {t.cancel}
                </button>
              ) : (
                <button
                  type="button"
                  className="ghost-button job-export-button"
                  onClick={() => setShowExport(true)}
                >
                  <DownloadSimple size={15} aria-hidden="true" />
                  {t.export}
                </button>
              )}
            </div>
          </div>

          <div
            className="job-progress-track"
            role="progressbar"
            aria-label={
              hueprint
                ? localize(t, "题目进度", "題目進度", "Question progress")
                : localize(t, "采样进度", "取樣進度", "Sample progress")
            }
            aria-valuemin={0}
            aria-valuemax={totalSamples || 1}
            aria-valuenow={finishedSamples}
            aria-valuetext={progressText}
          >
            <i style={{ width: `${progressPercent}%` }} />
          </div>
          <div className="job-progress-meta">
            <span>{progressText}</span>
            <span>{Math.round(progressPercent)}%</span>
          </div>

          <div className="job-run-context">
            <span>
              {localize(t, "创建", "建立", "Created")}{" "}
              {formatDate(job.createdAt, t)}
            </span>
            {finished && (
              <span>
                {localize(t, "结束", "結束", "Finished")}{" "}
                {formatDate(job.finishedAt, t)}
              </span>
            )}
            <span title={job.bank.builtAt}>
              {hueprint ? (
                <>
                  {localize(
                    t,
                    "HuePrint 参考库版本",
                    "HuePrint 參考庫版本",
                    "HuePrint reference library",
                  )}{" "}
                  <code>{job.bank.builtAt || "—"}</code>
                </>
              ) : (
                <>
                  {localize(t, "参考库", "參考庫", "Reference bank")}{" "}
                  {formatDate(job.bank.builtAt, t)}
                </>
              )}
            </span>
            {hueprint ? (
              <>
                <span>
                  {localize(t, "预设", "預設", "Preset")}{" "}
                  {job.config.preset === "standard"
                    ? localize(t, "标准", "標準", "Standard")
                    : localize(t, "快速", "快速", "Quick")}
                </span>
                <span>
                  {localize(t, "报告语言", "報告語言", "Report language")}{" "}
                  {job.config.locale || "zh-CN"}
                </span>
              </>
            ) : (
              <span>SDK {job.bank.sdk}</span>
            )}
            <span>
              {t.protocol} {job.config.api}
            </span>
            <span>
              {t.effort}{" "}
              {job.config.effort || localize(t, "默认", "預設", "Default")}
            </span>
            <span>
              {t.tier} {job.config.serviceTier}
            </span>
            {!hueprint && (
              <span>
                {t.strict}{" "}
                {job.config.strict
                  ? localize(t, "开", "開", "On")
                  : localize(t, "关", "關", "Off")}
              </span>
            )}
            <span>
              {t.targetParallel} {job.config.targetParallel}
            </span>
            <span>
              {hueprint
                ? localize(t, "题目并行", "題目並行", "Question parallelism")
                : t.sampleParallel}{" "}
              {job.config.sampleParallel}
            </span>
            <span>
              {t.deadline} {job.config.deadlineSeconds}
            </span>
            {(job.config.accountName || job.config.account) && (
              <span>
                {t.account} {job.config.accountName || job.config.account}
              </span>
            )}
          </div>

          {job.error && (
            <div className="notice error job-job-error" role="alert">
              <WarningCircle size={16} aria-hidden="true" />
              <span>{job.error}</span>
            </div>
          )}
        </section>

        {multipleTargets ? (
          <div
            className="job-target-switcher"
            role="tablist"
            aria-label={localize(
              t,
              "选择目标模型",
              "選擇目標模型",
              "Choose target model",
            )}
          >
            {job.results.map((result, index) => {
              const selected = focused?.id === result.id;
              const account =
                result.target.accountName || result.target.account;
              return (
                <button
                  type="button"
                  role="tab"
                  id={`${uid}-target-${index}`}
                  key={result.id}
                  ref={(element) => {
                    tabRefs.current[result.id] = element;
                  }}
                  className={`job-target-tab ${selected ? "is-active" : ""}`}
                  aria-selected={selected}
                  aria-controls={panelId}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => setFocusedId(result.id)}
                  onKeyDown={(event) => moveTargetFocus(event, index)}
                >
                  <span className="job-target-tab-copy">
                    <strong>{result.target.model}</strong>
                    {account && <small>{account}</small>}
                  </span>
                  <span className={`status ${result.state}`}>
                    {result.state === "running" && (
                      <CircleNotch
                        className="spin"
                        size={12}
                        aria-hidden="true"
                      />
                    )}
                    {stateLabel(t, result.state)}
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          focused && <TargetIdentity result={focused} t={t} />
        )}
      </div>

      {focused ? (
        <div
          className="job-focused-panel"
          id={panelId}
          role="tabpanel"
          aria-labelledby={focusedTabId}
          aria-label={
            focusedTabId
              ? undefined
              : localize(
                  t,
                  hueprint ? "目标题目与结果" : "目标样本与结果",
                  hueprint ? "目標題目與結果" : "目標樣本與結果",
                  hueprint
                    ? "Target questions and results"
                    : "Target samples and results",
                )
          }
        >
          {hueprint ? (
            <HuePrintWorkbench
              key={focused.id}
              job={job}
              result={focused}
              t={t}
              uid={uid}
              onRetrySample={onRetrySample}
            />
          ) : (
            <SampleWorkbench
              key={focused.id}
              job={job}
              result={focused}
              t={t}
              terminalState={finished}
              uid={uid}
              onRetrySample={onRetrySample}
            />
          )}
        </div>
      ) : (
        <div className="job-notice error" role="alert">
          <WarningCircle size={16} aria-hidden="true" />
          <span>
            {localize(
              t,
              "该任务没有目标结果。",
              "該任務沒有目標結果。",
              "This run has no target results.",
            )}
          </span>
        </div>
      )}

      {actions && <div className="job-actions-slot">{actions}</div>}

      {finished &&
        focused &&
        (hueprint ? (
          <HuePrintResult
            key={focused.id}
            result={focused}
            t={t}
            uid={uid}
            demo={Boolean(job.demo)}
            libraryVersion={job.bank.builtAt}
          />
        ) : (
          <FingerprintResult
            key={focused.id}
            result={focused}
            t={t}
            uid={uid}
            demo={Boolean(job.demo)}
          />
        ))}

      {showExport && (
        <div
          className="job-export-overlay"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowExport(false);
          }}
        >
          <div
            className="job-export-dialog"
            ref={dialogRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby={`${uid}-export-title`}
            aria-describedby={`${uid}-export-note`}
            onKeyDown={trapDialogFocus}
          >
            <header className="job-export-head">
              <strong id={`${uid}-export-title`}>{t.export}</strong>
              <button
                type="button"
                className="icon-button job-export-close"
                ref={closeExportRef}
                aria-label={localize(t, "关闭导出", "關閉匯出", "Close export")}
                onClick={() => setShowExport(false)}
              >
                ×
              </button>
            </header>
            <textarea
              ref={exportAreaRef}
              className="job-export-json"
              aria-label="JSON"
              readOnly
              spellCheck={false}
              value={jobJson}
            />
            <div className="job-export-foot">
              <div className="job-export-buttons">
                <button
                  type="button"
                  className="primary-button"
                  onClick={() => void copyJson()}
                >
                  {copyState === "copied" ? (
                    <Check size={15} aria-hidden="true" />
                  ) : (
                    <Clipboard size={15} aria-hidden="true" />
                  )}
                  {copyState === "copied"
                    ? localize(t, "已复制", "已複製", "Copied")
                    : localize(t, "复制 JSON", "複製 JSON", "Copy JSON")}
                </button>
                {standalone && (
                  <button
                    type="button"
                    className="ghost-button"
                    onClick={onDownload}
                  >
                    <DownloadSimple size={16} aria-hidden="true" />
                    {localize(t, "下载文件", "下載檔案", "Download file")}
                  </button>
                )}
              </div>
              <p
                id={`${uid}-export-note`}
                className={`job-export-note ${copyState === "manual" ? "is-manual" : ""}`}
                role="status"
                aria-live="polite"
              >
                {copyState === "manual"
                  ? localize(
                      t,
                      "JSON 已选中，请手动复制。",
                      "JSON 已選取，請手動複製。",
                      "JSON is selected. Copy it manually.",
                    )
                  : localize(
                      t,
                      "也可以选中文本后手动复制保存。",
                      "也可以選取文字後手動複製儲存。",
                      "You can also select the text and copy it manually.",
                    )}
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function TargetIdentity({ result, t }: { result: TargetResult; t: Text }) {
  const account = result.target.accountName || result.target.account;
  return (
    <div className="job-target-identity">
      <div className="job-target-identity-main">
        <span className="job-meta-label">{t.model}</span>
        <strong className="job-target-model">{result.target.model}</strong>
        {account && (
          <span className="job-target-account">
            {t.account} {account}
          </span>
        )}
      </div>
      <span className="job-api-label">{result.api}</span>
      <span className={`status ${result.state}`}>
        {result.state === "running" && (
          <CircleNotch className="spin" size={12} aria-hidden="true" />
        )}
        {stateLabel(t, result.state)}
      </span>
    </div>
  );
}

function SampleWorkbench({
  job,
  result,
  t,
  terminalState,
  uid,
  onRetrySample,
}: {
  job: Job;
  result: TargetResult;
  t: Text;
  terminalState: boolean;
  uid: string;
  onRetrySample?: RetrySample;
}) {
  const [expandedSample, setExpandedSample] = useState<number | null>(null);
  const [errorSample, setErrorSample] = useState<number | null>(null);
  const errorTriggerRef = useRef<HTMLButtonElement | null>(null);
  const slots =
    Math.max(job.challenges.length, result.samples.length) || SAMPLE_COUNT;
  const selected =
    expandedSample !== null && expandedSample < slots ? expandedSample : null;
  const selectedSample = selected !== null ? result.samples[selected] : null;
  const errorSampleIndex =
    errorSample !== null && errorSample < slots ? errorSample : null;
  const errorSampleValue =
    errorSampleIndex !== null ? result.samples[errorSampleIndex] : null;

  const closeErrorDialog = () => {
    setErrorSample(null);
    const trigger = errorTriggerRef.current;
    requestAnimationFrame(() => {
      if (trigger && document.contains(trigger)) trigger.focus();
      errorTriggerRef.current = null;
    });
  };

  return (
    <div className="job-sample-workbench">
      <div
        className="job-full-sample-grid"
        role="group"
        aria-label={
          terminalState
            ? localize(t, "检测样本", "檢測樣本", "Detection samples")
            : localize(t, "实时样本", "即時樣本", "Live samples")
        }
      >
        {Array.from({ length: slots }, (_, index) => {
          const open =
            selected === index && result.samples[index]?.state !== "failed";
          return (
            <LiveSampleCard
              key={index}
              index={index}
              challenge={job.challenges[index]}
              sample={result.samples[index]}
              provenance={result.provenance[index]}
              result={result}
              t={t}
              terminalState={terminalState}
              expanded={open}
              detailId={uid + "-sample-panel-" + index}
              errorOpen={errorSampleIndex === index}
              errorDialogId={uid + "-sample-error-" + index}
              onToggleDetails={() =>
                setExpandedSample((current) =>
                  current === index ? null : index,
                )
              }
              onOpenErrorDetails={(trigger) => {
                errorTriggerRef.current = trigger;
                setExpandedSample(null);
                setErrorSample(index);
              }}
              onRetrySample={onRetrySample}
            />
          );
        })}
      </div>
      {selected !== null && selectedSample?.state !== "failed" && (
        <SampleDetails
          id={`${uid}-sample-panel-${selected}`}
          index={selected}
          challenge={job.challenges[selected]}
          sample={result.samples[selected]}
          provenance={result.provenance[selected]}
          result={result}
          t={t}
          onCollapse={() => setExpandedSample(null)}
          onRetrySample={onRetrySample}
        />
      )}
      {errorSampleIndex !== null && errorSampleValue && (
        <SampleErrorDialog
          id={`${uid}-sample-error-${errorSampleIndex}`}
          index={errorSampleIndex}
          job={job}
          result={result}
          sample={errorSampleValue}
          provenance={result.provenance[errorSampleIndex]}
          t={t}
          onClose={closeErrorDialog}
        />
      )}
    </div>
  );
}

function LiveSampleCard({
  index,
  challenge,
  sample,
  provenance,
  result,
  t,
  terminalState,
  expanded,
  detailId,
  errorOpen,
  errorDialogId,
  onToggleDetails,
  onOpenErrorDetails,
  onRetrySample,
}: {
  index: number;
  challenge?: Challenge;
  sample?: Sample;
  provenance?: Provenance;
  result: TargetResult;
  t: Text;
  terminalState: boolean;
  expanded: boolean;
  detailId: string;
  errorOpen: boolean;
  errorDialogId: string;
  onToggleDetails: () => void;
  onOpenErrorDetails: (trigger: HTMLButtonElement) => void;
  onRetrySample?: RetrySample;
}) {
  const replyRef = useRef<HTMLPreElement>(null);
  const output = sampleOutput(sample);
  const hasVisibleOutput = /\S/.test(output);
  const busy = sampleIsBusy(sample);
  const showRipple = busy && !hasVisibleOutput;
  const failedWithoutOutput = sample?.state === "failed" && !hasVisibleOutput;
  const showDetails = terminalState || sample?.state === "failed";
  const statusKey = sample?.state || "unknown";
  const statusText = sampleStatusLabel(t, sample);
  const count = countLabel(t, sample, challenge);
  const retryLabel = localize(t, "重新取样", "重新取樣", "Retry sample");
  const failedSample = sample?.state === "failed";
  const errorText =
    sample?.error ||
    localize(
      t,
      "样本未返回内容。",
      "樣本未傳回內容。",
      "The sample returned no output.",
    );
  const errorSummary = errorText.replace(/\s+/g, " ").trim();
  const errorTooltipId = detailId + "-error-tooltip";
  const detailsLabel = failedSample
    ? localize(t, "查看错误详情", "查看錯誤詳情", "View error details")
    : localize(t, "查看详情", "查看詳情", "View details");

  useEffect(() => {
    if (sample?.state === "streaming" && replyRef.current) {
      replyRef.current.scrollTop = replyRef.current.scrollHeight;
    }
  }, [output, sample?.state]);

  return (
    <article className="job-full-sample" aria-label={sampleLabel(t, index)}>
      <header className="job-sample-head">
        <strong className="job-sample-title">{sampleLabel(t, index)}</strong>
        <span className={`status ${statusKey}`}>
          {busy && (
            <CircleNotch className="spin" size={12} aria-hidden="true" />
          )}
          {statusText}
        </span>
      </header>
      {busy && (
        <div className="job-stream-line" aria-hidden="true">
          <span className="job-stream-effect">
            <DotMatrixEffect tone="march" />
          </span>
        </div>
      )}

      <div className="job-sample-section">
        <span className="job-pane-label">
          {localize(t, "提示词", "提示詞", "Prompt")}
        </span>
        {challenge?.prompt ? (
          <pre
            className="job-pane-window job-prompt-text"
            tabIndex={0}
            aria-label={`${sampleLabel(t, index)} · ${localize(t, "提示词", "提示詞", "Prompt")}`}
          >
            {challenge.prompt}
          </pre>
        ) : (
          <div className="job-pane-window job-pixel-grid job-prompt-reserved">
            <span className="job-pending-label">
              {localize(
                t,
                "未记录提示词",
                "未記錄提示詞",
                "Prompt not recorded",
              )}
            </span>
          </div>
        )}
      </div>

      <div className="job-sample-section">
        <span className="job-pane-label">
          {localize(t, "回答", "回答", "Reply")}
        </span>
        {hasVisibleOutput ? (
          <pre
            className="job-pane-window job-reply-window job-reply-text"
            ref={replyRef}
            tabIndex={0}
            aria-label={`${sampleLabel(t, index)} · ${localize(t, "回答", "回答", "Reply")}`}
            aria-busy={sample?.state === "streaming"}
          >
            {output}
            {sample?.state === "streaming" && (
              <span className="job-stream-caret" aria-hidden="true" />
            )}
          </pre>
        ) : showRipple ? (
          <div
            className="job-pane-window job-reply-window job-ripple-window"
            role="img"
            aria-label={`${sampleLabel(t, index)} · ${localize(
              t,
              "等待模型响应",
              "等待模型回應",
              "Waiting for model reply",
            )}`}
          >
            <DotMatrixEffect tone="active" />
          </div>
        ) : failedWithoutOutput ? (
          <div
            className="job-pane-window job-reply-window job-reply-error"
            role="status"
          >
            <WarningCircle size={16} aria-hidden="true" />
            <span>
              {localize(
                t,
                "样本未返回内容，查看错误详情。",
                "樣本未傳回內容，查看錯誤詳情。",
                "The sample returned no output. View error details.",
              )}
            </span>
          </div>
        ) : (
          <div className="job-pane-window job-reply-window job-pixel-grid">
            <span className="job-pending-label">
              {isPendingSample(sample)
                ? localize(
                    t,
                    "等待模型响应",
                    "等待模型回應",
                    "Waiting for model reply",
                  )
                : localize(
                    t,
                    "未记录输出",
                    "未記錄輸出",
                    "Output not recorded",
                  )}
            </span>
          </div>
        )}
      </div>

      <footer className="job-sample-foot">
        {count && (
          <span className="job-sample-count">
            {count} {localize(t, "个数字", "個數字", "numbers")}
          </span>
        )}
        {sample?.first_byte_ms != null && (
          <span>
            {localize(t, "首字节", "首字節", "First byte")}{" "}
            {(sample.first_byte_ms / 1000).toFixed(1)}s
          </span>
        )}
        {(showDetails || (sampleCanRetry(sample) && onRetrySample)) && (
          <div className="job-sample-actions">
            {showDetails &&
              (failedSample ? (
                <div className="job-sample-error-entry">
                  <button
                    type="button"
                    className="ghost-button job-sample-error-trigger"
                    aria-haspopup="dialog"
                    aria-expanded={errorOpen}
                    aria-controls={errorDialogId}
                    aria-describedby={errorTooltipId}
                    aria-label={sampleLabel(t, index) + " · " + detailsLabel}
                    onClick={(event) => onOpenErrorDetails(event.currentTarget)}
                  >
                    <WarningCircle size={14} aria-hidden="true" />
                    {detailsLabel}
                  </button>
                  <span
                    id={errorTooltipId}
                    className="job-sample-error-tooltip"
                    role="tooltip"
                  >
                    {errorSummary}
                  </span>
                </div>
              ) : (
                <button
                  type="button"
                  className="ghost-button"
                  aria-expanded={expanded}
                  aria-controls={expanded ? detailId : undefined}
                  aria-label={sampleLabel(t, index) + " · " + detailsLabel}
                  onClick={onToggleDetails}
                >
                  {detailsLabel}
                  <CaretDown
                    className={expanded ? "job-rotate" : ""}
                    size={14}
                    aria-hidden="true"
                  />
                </button>
              ))}
            {sampleCanRetry(sample) && onRetrySample && (
              <button
                type="button"
                className="ghost-button"
                onClick={() => onRetrySample(result.id, index)}
                aria-label={`${sampleLabel(t, index)} · ${retryLabel}`}
              >
                <ArrowClockwise size={14} aria-hidden="true" />
                {retryLabel}
              </button>
            )}
          </div>
        )}
      </footer>
      <ProvenanceInline result={result} provenance={provenance} t={t} />
    </article>
  );
}

function ProvenanceInline({
  result,
  provenance,
  t,
}: {
  result: TargetResult;
  provenance?: Provenance;
  t: Text;
}) {
  const requested = requestedModelFor(result, provenance);
  const actual = provenance?.model;
  const changed = routeDiffers(result, provenance);
  return (
    <div className="job-provenance">
      <div className="job-provenance-route">
        <span className="job-meta-label">
          {actual
            ? localize(t, "实际路由", "實際路由", "Actual route")
            : localize(t, "路由待确认", "路由待確認", "Route unverified")}
        </span>
        <code>{actual || requested}</code>
      </div>
      {provenance?.provider && (
        <span className="job-provenance-provider">
          {t.provider} {provenance.provider}
        </span>
      )}
      {changed && (
        <span className="job-route-warning">
          <WarningCircle size={13} aria-hidden="true" />
          {localize(t, "请求", "請求", "Requested")} <code>{requested}</code> →{" "}
          {localize(t, "实际", "實際", "actual")} <code>{actual || "—"}</code>
        </span>
      )}
      {provenance?.session && (
        <span className="job-session">
          {localize(t, "会话", "對談", "Session")}{" "}
          <code>{provenance.session}</code>
        </span>
      )}
      {provenance?.streamNormalization && (
        <span>
          {localize(t, "流式归一化", "串流正規化", "Stream normalization")}{" "}
          <code>{provenance.streamNormalization}</code>
        </span>
      )}
      {provenance?.routeError && (
        <span className="job-route-error">
          {localize(t, "路由错误", "路由錯誤", "Route error")}{" "}
          {provenance.routeError}
        </span>
      )}
    </div>
  );
}

function handleDialogKeyDown(
  event: ReactKeyboardEvent<HTMLElement>,
  dialog: HTMLElement | null,
  onEscape: () => void,
) {
  if (event.key === "Escape") {
    event.preventDefault();
    onEscape();
    return;
  }
  if (event.key !== "Tab" || !dialog) return;
  const focusable = Array.from(
    dialog.querySelectorAll<HTMLElement>(
      'button:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    ),
  );
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function SampleErrorDialog({
  id,
  index,
  job,
  result,
  sample,
  provenance,
  t,
  onClose,
}: {
  id: string;
  index: number;
  job: Job;
  result: TargetResult;
  sample: Sample;
  provenance?: Provenance;
  t: Text;
  onClose: () => void;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const titleId = `${id}-title`;
  const errorId = `${id}-error`;
  const error =
    sample.error ||
    localize(
      t,
      "样本未返回内容。",
      "樣本未傳回內容。",
      "The sample returned no output.",
    );

  useEffect(() => {
    const frame = requestAnimationFrame(() => closeRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, []);

  return (
    <div
      className="job-error-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="job-error-dialog"
        ref={dialogRef}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={errorId}
        onKeyDown={(event) =>
          handleDialogKeyDown(event, dialogRef.current, onClose)
        }
      >
        <header className="job-error-head">
          <div className="job-error-title">
            <span className="job-meta-label">
              {localize(
                t,
                "样本错误详情",
                "樣本錯誤詳情",
                "Sample error details",
              )}
            </span>
            <h3 id={titleId}>{sampleLabel(t, index)}</h3>
          </div>
          <button
            type="button"
            className="icon-button job-error-close"
            ref={closeRef}
            aria-label={localize(
              t,
              "关闭错误详情",
              "關閉錯誤詳情",
              "Close error details",
            )}
            onClick={onClose}
          >
            ×
          </button>
        </header>
        <div className="job-error-body">
          <div className="job-error-message" id={errorId}>
            <WarningCircle size={16} aria-hidden="true" />
            <p>{error}</p>
          </div>
          <dl className="job-error-meta">
            <div>
              <dt>{t.model}</dt>
              <dd>
                <code>{result.target.model}</code>
              </dd>
            </div>
            <div>
              <dt>{t.protocol}</dt>
              <dd>
                <code>{result.api}</code>
              </dd>
            </div>
            <div>
              <dt>{t.effort}</dt>
              <dd>
                {job.config.effort || localize(t, "默认", "預設", "Default")}
              </dd>
            </div>
            <div>
              <dt>{t.tier}</dt>
              <dd>{job.config.serviceTier}</dd>
            </div>
            <div>
              <dt>{localize(t, "实际路由", "實際路由", "Actual route")}</dt>
              <dd>
                <code>{provenance?.model || "—"}</code>
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </div>
  );
}

function SampleDetails({
  id,
  index,
  challenge,
  sample,
  provenance,
  result,
  t,
  onCollapse,
  onRetrySample,
}: {
  id: string;
  index: number;
  challenge?: Challenge;
  sample?: Sample;
  provenance?: Provenance;
  result: TargetResult;
  t: Text;
  onCollapse: () => void;
  onRetrySample?: RetrySample;
}) {
  const rawOutput = sample?.raw_text || "";
  const scoredOutput = sample?.text || "";
  const changed = routeDiffers(result, provenance);
  const requested = requestedModelFor(result, provenance);
  const title = sampleLabel(t, index);
  const showScoredText = Boolean(scoredOutput && scoredOutput !== rawOutput);
  const retryLabel = localize(t, "重新取样", "重新取樣", "Retry sample");

  return (
    <section
      className="job-sample-detail"
      id={id}
      aria-label={`${title} ${localize(t, "详情", "詳情", "details")}`}
    >
      <header className="job-detail-head">
        <div className="job-detail-title">
          <strong>{title}</strong>
          <span className={`status ${sample?.state || "unknown"}`}>
            {sampleIsBusy(sample) && (
              <CircleNotch className="spin" size={12} aria-hidden="true" />
            )}
            {sampleStatusLabel(t, sample)}
          </span>
          {sampleCanRetry(sample) && onRetrySample && (
            <button
              type="button"
              className="ghost-button"
              onClick={() => onRetrySample(result.id, index)}
              aria-label={`${title} · ${retryLabel}`}
            >
              <ArrowClockwise size={14} aria-hidden="true" />
              {retryLabel}
            </button>
          )}
        </div>
        <button
          type="button"
          className="ghost-button job-collapse-button"
          onClick={onCollapse}
        >
          {localize(t, "收起", "收起", "Collapse")}
          <CaretDown className="job-rotate-180" size={14} aria-hidden="true" />
        </button>
      </header>

      <div className="job-detail-grid">
        <section className="job-detail-block">
          <h4>{localize(t, "原始提示词", "原始提示詞", "Raw prompt")}</h4>
          {challenge?.prompt ? (
            <pre tabIndex={0}>{challenge.prompt}</pre>
          ) : (
            <p className="job-missing">
              {localize(
                t,
                "未记录提示词",
                "未記錄提示詞",
                "Prompt not recorded",
              )}
            </p>
          )}
        </section>

        <section className="job-detail-block">
          <h4>{localize(t, "原始输出", "原始輸出", "Raw output")}</h4>
          {rawOutput ? (
            <pre tabIndex={0}>{rawOutput}</pre>
          ) : (
            <p className="job-missing">
              {localize(
                t,
                "未记录原始输出",
                "未記錄原始輸出",
                "Raw output not recorded",
              )}
            </p>
          )}
          {showScoredText && (
            <>
              <h5>{localize(t, "评分文本", "評分文字", "Scored text")}</h5>
              <pre tabIndex={0}>{scoredOutput}</pre>
            </>
          )}
        </section>

        <section className="job-detail-block job-detail-wide">
          <h4>
            {localize(
              t,
              "样本与路由详情",
              "樣本與路由詳情",
              "Sample and route details",
            )}
          </h4>
          <dl className="job-detail-facts">
            <div>
              <dt>{localize(t, "数字数量", "數字數量", "Number count")}</dt>
              <dd>
                {sample ? `${sample.count} / ${sample.expected_count}` : "—"}
              </dd>
            </div>
            <div>
              <dt>{localize(t, "首字节", "首字節", "First byte")}</dt>
              <dd>
                {sample?.first_byte_ms != null
                  ? `${(sample.first_byte_ms / 1000).toFixed(1)}s`
                  : "—"}
              </dd>
            </div>
            <div>
              <dt>{localize(t, "响应模型", "回應模型", "Response model")}</dt>
              <dd>
                <code>{sample?.response_model || "—"}</code>
              </dd>
            </div>
            <div>
              <dt>{localize(t, "响应 ID", "回應 ID", "Response ID")}</dt>
              <dd>
                <code>{sample?.response_id || "—"}</code>
              </dd>
            </div>
            <div>
              <dt>{localize(t, "请求模型", "請求模型", "Requested model")}</dt>
              <dd>
                <code>{requested}</code>
              </dd>
            </div>
            <div>
              <dt>{localize(t, "实际模型", "實際模型", "Actual model")}</dt>
              <dd>
                <code>{provenance?.model || "—"}</code>
              </dd>
            </div>
            <div>
              <dt>{t.provider}</dt>
              <dd>{provenance?.provider || "—"}</dd>
            </div>
            <div>
              <dt>{localize(t, "会话", "對談", "Session")}</dt>
              <dd>
                <code>{provenance?.session || "—"}</code>
              </dd>
            </div>
            <div>
              <dt>{localize(t, "路由状态", "路由狀態", "Route status")}</dt>
              <dd className={changed ? "job-route-different" : undefined}>
                {changed
                  ? localize(
                      t,
                      "实际路由与请求不一致",
                      "實際路由與請求不一致",
                      "Route differs from request",
                    )
                  : provenance?.model
                    ? localize(
                        t,
                        "已记录实际路由",
                        "已記錄實際路由",
                        "Actual route recorded",
                      )
                    : localize(
                        t,
                        "路由待确认",
                        "路由待確認",
                        "Route unverified",
                      )}
              </dd>
            </div>
            {provenance?.streamNormalization && (
              <div>
                <dt>
                  {localize(
                    t,
                    "流式归一化",
                    "串流正規化",
                    "Stream normalization",
                  )}
                </dt>
                <dd>
                  <code>{provenance.streamNormalization}</code>
                </dd>
              </div>
            )}
            {provenance?.routeError && (
              <div className="job-detail-wide-row">
                <dt>{localize(t, "路由错误", "路由錯誤", "Route error")}</dt>
                <dd className="job-route-different">{provenance.routeError}</dd>
              </div>
            )}
          </dl>
          {sample?.error && (
            <div className="job-sample-error job-detail-error" role="alert">
              <WarningCircle size={15} aria-hidden="true" />
              <span>{sample.error}</span>
            </div>
          )}
          <JsonDetails
            className="job-json-details job-route-json"
            summary={localize(t, "路由 JSON", "路由 JSON", "Route JSON")}
            load={() => provenance ?? null}
          />
        </section>
      </div>
    </section>
  );
}
