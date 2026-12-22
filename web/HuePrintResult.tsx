import { useState } from "react";
import {
  ArrowClockwise,
  CaretDown,
  CheckCircle,
  CircleDashed,
  CircleNotch,
  WarningCircle,
  XCircle,
} from "@phosphor-icons/react";
import type {
  Job,
  Provenance,
  RunConfig,
  Sample,
  TargetResult,
} from "../src/types";
import {
  hueprintPresetLabel,
  hueprintRequestCount,
  localize,
  stateLabel,
  type Text,
} from "./text";
import { VendorMark } from "./VendorMark";
import "./fingerprint-result.css";
import "./hueprint-result.css";

type HueReport = NonNullable<TargetResult["hueprint"]>;
type HueCandidate = NonNullable<HueReport["topCandidate"]>;
type RetryQuestion = (resultId: string, sampleIndex: number) => void;

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function clampPercent(value: number) {
  return Math.min(100, Math.max(0, value));
}

function validHex(sample?: Sample | null) {
  if (!sample || sample.state !== "complete") return null;
  const value = sample.text?.trim() || "";
  return HEX_COLOR.test(value) ? value.toUpperCase() : null;
}

function formatScore(value: unknown) {
  return isFiniteNumber(value) ? value.toFixed(1) : "—";
}

function formatPValue(value: number | null | undefined) {
  if (!isFiniteNumber(value)) return null;
  if (value <= 0 || value < 0.001) return "< 0.001";
  return value.toFixed(3);
}

function hueSampleStatus(t: Text, state: string, sample?: Sample) {
  switch (state) {
    case "complete":
      return validHex(sample)
        ? localize(t, "有效颜色", "有效顏色", "Valid color")
        : localize(t, "解析无效", "解析無效", "Unparsed reply");
    case "truncated":
      return localize(t, "解析无效", "解析無效", "Unparsed reply");
    case "failed":
      return localize(t, "失败", "失敗", "Failed");
    case "cancelled":
      return localize(t, "已取消", "已取消", "Cancelled");
    case "queued":
      return localize(t, "排队中", "排隊中", "Queued");
    case "waiting":
      return localize(t, "等待响应", "等待回應", "Waiting");
    case "streaming":
      return localize(t, "接收中", "接收中", "Receiving");
    default:
      return stateLabel(t, state);
  }
}

function questionStatusLabel(t: Text, sample?: Sample) {
  if (validHex(sample)) {
    return localize(t, "有效", "有效", "Valid");
  }
  if (
    sample?.state === "failed" ||
    sample?.state === "truncated" ||
    sample?.state === "complete"
  ) {
    return localize(t, "错误", "錯誤", "Error");
  }
  return localize(t, "未生成", "未生成", "Not generated");
}

function questionLabel(t: Text, index: number) {
  return localize(
    t,
    `第 ${index + 1} 题`,
    `第 ${index + 1} 題`,
    `Question ${index + 1}`,
  );
}

function routeDiffers(result: TargetResult, provenance?: Provenance) {
  if (!provenance) return false;
  const requested = provenance.requestedModel || result.target.model;
  return Boolean(
    provenance.mismatch ||
    (provenance.model && requested && provenance.model !== requested),
  );
}

function QuestionSwatch({ sample }: { sample?: Sample }) {
  const hex = validHex(sample);
  return (
    <span
      className={"hueprint-question-swatch" + (hex ? "" : " is-empty")}
      style={hex ? { backgroundColor: hex } : undefined}
      aria-hidden="true"
    />
  );
}

function QuestionStatusIcon({ sample }: { sample?: Sample }) {
  if (validHex(sample)) {
    return (
      <CheckCircle
        className="hueprint-question-status is-valid"
        size={16}
        weight="fill"
        aria-hidden="true"
      />
    );
  }
  if (
    sample?.state === "failed" ||
    sample?.state === "truncated" ||
    sample?.state === "complete"
  ) {
    return (
      <XCircle
        className="hueprint-question-status is-error"
        size={16}
        weight="fill"
        aria-hidden="true"
      />
    );
  }
  return (
    <CircleDashed
      className="hueprint-question-status is-not-generated"
      size={16}
      weight="bold"
      aria-hidden="true"
    />
  );
}

function SpectrumBand({
  colors,
  name,
  t,
}: {
  colors: string[];
  name: string;
  t: Text;
}) {
  const palette = colors.filter((color) => HEX_COLOR.test(color)).slice(0, 6);
  const label =
    palette.length > 0
      ? name + " · " + palette.join(", ")
      : name +
        " · " +
        localize(t, "暂无光谱指纹", "暫無光譜指紋", "No spectral signature");
  return (
    <span
      className={"hueprint-spectrum-band" + (palette.length ? "" : " is-empty")}
      role="img"
      aria-label={label}
      title={label}
      style={
        palette.length > 0
          ? {
              background: "linear-gradient(90deg, " + palette.join(", ") + ")",
            }
          : undefined
      }
    />
  );
}

export function HuePrintWorkbench({
  job,
  result,
  t,
  uid,
  onRetrySample,
}: {
  job: Job;
  result: TargetResult;
  t: Text;
  uid: string;
  onRetrySample?: RetryQuestion;
}) {
  const [selected, setSelected] = useState<number | null>(null);
  const slots = Math.max(job.challenges.length, result.samples.length);
  const active = selected !== null && selected < slots ? selected : null;
  const activeSample = active !== null ? result.samples[active] : undefined;
  const detailId =
    active !== null ? `${uid}-hueprint-question-${active}` : undefined;

  return (
    <div className="job-sample-workbench hueprint-workbench">
      <div className="hueprint-question-head">
        <span className="job-pane-label">
          {localize(t, "题目颜色", "題目顏色", "Question colors")}
        </span>
        <span className="hueprint-question-hint">
          {localize(
            t,
            "点选题目查看颜色、原始回答与路由",
            "點選題目查看顏色、原始回答與路由",
            "Select a question to view its color, raw reply, and route",
          )}
        </span>
      </div>

      {slots > 0 ? (
        <div
          className="hueprint-question-grid"
          role="group"
          aria-label={localize(
            t,
            "HuePrint 题目",
            "HuePrint 題目",
            "HuePrint questions",
          )}
        >
          {Array.from({ length: slots }, (_, index) => {
            const sample = result.samples[index];
            const state = sample?.state || "queued";
            const hex = validHex(sample);
            const taskId =
              job.challenges[index]?.probe?.taskId || job.challenges[index]?.id;
            const label = [
              questionLabel(t, index),
              taskId,
              questionStatusLabel(t, sample),
              hex,
            ]
              .filter(Boolean)
              .join(" · ");
            const open = active === index;
            return (
              <button
                key={index}
                type="button"
                className={`hueprint-question is-${state}${open ? " is-open" : ""}`}
                aria-label={label}
                title={label}
                aria-expanded={open}
                aria-controls={open ? detailId : undefined}
                onClick={() =>
                  setSelected((current) => (current === index ? null : index))
                }
              >
                <QuestionSwatch sample={sample} />
                <QuestionStatusIcon sample={sample} />
              </button>
            );
          })}
        </div>
      ) : (
        <p className="job-missing">
          {localize(
            t,
            "此任务没有 HuePrint 题目。",
            "此任務沒有 HuePrint 題目。",
            "This run has no HuePrint questions.",
          )}
        </p>
      )}

      {active !== null && detailId && (
        <HueQuestionDetails
          id={detailId}
          index={active}
          challenge={job.challenges[active]}
          sample={activeSample}
          provenance={result.provenance[active]}
          result={result}
          t={t}
          onCollapse={() => setSelected(null)}
          onRetrySample={onRetrySample}
        />
      )}
    </div>
  );
}

function HueQuestionDetails({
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
  challenge?: Job["challenges"][number];
  sample?: Sample;
  provenance?: Provenance;
  result: TargetResult;
  t: Text;
  onCollapse: () => void;
  onRetrySample?: RetryQuestion;
}) {
  const probe = challenge?.probe;
  const state = sample?.state || "queued";
  const hex = validHex(sample);
  const rawOutput = sample?.raw_text || "";
  const busy = state === "waiting" || state === "streaming";
  const retryable =
    (state === "failed" || state === "truncated") && Boolean(onRetrySample);
  const title = questionLabel(t, index);
  const retryLabel = localize(t, "重试本题", "重試本題", "Retry question");
  const userPrompt = probe?.userPrompt || challenge?.prompt || "";
  const systemPrompt = probe?.systemPrompt || "";
  const changed = routeDiffers(result, provenance);
  const requested = provenance?.requestedModel || result.target.model;
  const taskId = probe?.taskId || challenge?.id;
  const missingColorCopy =
    state === "failed"
      ? localize(
          t,
          "请求失败，未取得颜色。",
          "請求失敗，未取得顏色。",
          "The request failed without returning a color.",
        )
      : state === "truncated" || state === "complete"
        ? localize(
            t,
            "解析无效，未取得有效颜色。",
            "解析無效，未取得有效顏色。",
            "The reply did not parse to a valid color.",
          )
        : state === "cancelled"
          ? localize(
              t,
              "本题已取消，未取得颜色。",
              "本題已取消，未取得顏色。",
              "This question was cancelled before a color was returned.",
            )
          : localize(
              t,
              "等待模型返回颜色。",
              "等待模型回應顏色。",
              "Waiting for the model to return a color.",
            );

  return (
    <section
      className="job-sample-detail hueprint-question-detail"
      id={id}
      aria-label={`${title} ${localize(t, "详情", "詳情", "details")}`}
    >
      <header className="job-detail-head">
        <div className="job-detail-title">
          <strong>{title}</strong>
          <span className={`status ${state}`}>
            {busy && (
              <CircleNotch className="spin" size={12} aria-hidden="true" />
            )}
            {hueSampleStatus(t, state, sample)}
          </span>
          {retryable && (
            <button
              type="button"
              className="ghost-button"
              onClick={() => onRetrySample?.(result.id, index)}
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
        <section className="job-detail-block hueprint-answer-block">
          <h4>
            {localize(
              t,
              "颜色与原始回答",
              "顏色與原始回答",
              "Color and raw reply",
            )}
          </h4>
          <div className={`hueprint-color-row${hex ? "" : " is-missing"}`}>
            {hex ? (
              <>
                <span
                  className="hueprint-color-chip"
                  style={{ backgroundColor: hex }}
                  aria-hidden="true"
                />
                <div className="hueprint-color-meta">
                  <span className="job-meta-label">
                    {localize(t, "解析颜色", "解析顏色", "Parsed color")}
                  </span>
                  <code className="hueprint-hex">{hex}</code>
                </div>
              </>
            ) : (
              <div
                className={`hueprint-color-missing is-${state}`}
                role="status"
              >
                <WarningCircle size={15} aria-hidden="true" />
                <span>{missingColorCopy}</span>
              </div>
            )}
          </div>

          <h4>{localize(t, "原始回答", "原始回答", "Raw reply")}</h4>
          {rawOutput ? (
            <pre tabIndex={0}>{rawOutput}</pre>
          ) : (
            <p className="job-missing">
              {localize(
                t,
                "未记录原始回答",
                "未記錄原始回答",
                "Raw reply not recorded",
              )}
            </p>
          )}
          {sample?.error && state === "failed" && (
            <div className="job-sample-error" role="alert">
              <WarningCircle size={15} aria-hidden="true" />
              <span>{sample.error}</span>
            </div>
          )}
        </section>

        <section className="job-detail-block hueprint-question-info">
          <h4>{localize(t, "题目信息", "題目資訊", "Question")}</h4>
          {(taskId ||
            probe?.lang ||
            probe?.format ||
            isFiniteNumber(probe?.rep)) && (
            <dl className="hueprint-question-meta">
              {taskId && (
                <div>
                  <dt>Task ID</dt>
                  <dd>
                    <code>{taskId}</code>
                  </dd>
                </div>
              )}
              {probe?.lang && (
                <div>
                  <dt>{localize(t, "语言", "語言", "Language")}</dt>
                  <dd>
                    <code>{probe.lang}</code>
                  </dd>
                </div>
              )}
              {probe?.format && (
                <div>
                  <dt>{localize(t, "格式", "格式", "Format")}</dt>
                  <dd>
                    <code>{probe.format}</code>
                  </dd>
                </div>
              )}
              {isFiniteNumber(probe?.rep) && (
                <div>
                  <dt>{localize(t, "重复", "重複", "Rep")}</dt>
                  <dd>
                    <code>{probe.rep}</code>
                  </dd>
                </div>
              )}
            </dl>
          )}
          <h4>{localize(t, "提示词", "提示詞", "Prompt")}</h4>
          {userPrompt ? (
            <pre tabIndex={0}>{userPrompt}</pre>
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
          {systemPrompt && (
            <details className="hueprint-prompt-details">
              <summary>
                {localize(t, "系统提示词", "系統提示詞", "System prompt")}
              </summary>
              <pre tabIndex={0}>{systemPrompt}</pre>
            </details>
          )}
        </section>

        <section className="job-detail-block job-detail-wide hueprint-route-block">
          <h4>{localize(t, "路由", "路由", "Route")}</h4>
          <dl className="job-detail-facts hueprint-route-facts">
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
              <dt>{t.protocol}</dt>
              <dd>
                <code>{result.api}</code>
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
            {provenance?.routeError && (
              <div className="job-detail-wide-row">
                <dt>{localize(t, "路由错误", "路由錯誤", "Route error")}</dt>
                <dd className="job-route-different">{provenance.routeError}</dd>
              </div>
            )}
          </dl>
        </section>
      </div>
    </section>
  );
}

function candidateName(candidate: HueCandidate, locale: HueReport["locale"]) {
  return locale === "zh-CN"
    ? candidate.displayNameZh || candidate.displayName || candidate.modelId
    : candidate.displayName || candidate.displayNameZh || candidate.modelId;
}

export function HuePrintResult({
  result,
  t,
  uid,
  demo,
  libraryVersion,
}: {
  result: TargetResult;
  t: Text;
  uid: string;
  demo: boolean;
  libraryVersion?: string;
}) {
  const [showAllCandidates, setShowAllCandidates] = useState(false);
  const report = result.hueprint ?? null;
  const titleId = `${uid}-hueprint-title`;

  if (!report) {
    const failed = result.state === "failed" || result.state === "cancelled";
    const statusTone = failed ? "is-failed" : "is-idle";
    const message =
      result.error ||
      (result.state === "cancelled"
        ? localize(
            t,
            "检测已取消，未生成报告。",
            "檢測已取消，未產生報告。",
            "The run was cancelled before a report was generated.",
          )
        : localize(
            t,
            "检测未生成 HuePrint 报告。",
            "檢測未產生 HuePrint 報告。",
            "This run did not produce a HuePrint report.",
          ));
    return (
      <section
        className="fingerprint-result hueprint-result"
        aria-labelledby={titleId}
      >
        <header className="fingerprint-result-head">
          <div className="fingerprint-result-identity">
            <h3 id={titleId}>
              {localize(
                t,
                "HuePrint 检测结果",
                "HuePrint 檢測結果",
                "HuePrint result",
              )}
            </h3>
          </div>
          <div className="fingerprint-head-status">
            {demo && <span className="fingerprint-demo">{t.demo}</span>}
            <span className={`fingerprint-status ${statusTone}`}>
              {stateLabel(t, result.state)}
            </span>
          </div>
        </header>
        <div
          className="hueprint-empty-report"
          role={result.error ? "alert" : "status"}
        >
          <p>{message}</p>
        </div>
      </section>
    );
  }

  const insufficientReference = Boolean(report.insufficientReference);
  const insufficientData = Boolean(report.insufficientData);
  const missingBaseline =
    report.verdict === "unknown" &&
    !report.claimedModelResolved &&
    !insufficientReference &&
    !insufficientData;
  const noNearestCandidate = missingBaseline && !report.topCandidate;
  const scoreUnavailable = insufficientReference || insufficientData;
  const hasScore =
    !scoreUnavailable &&
    !noNearestCandidate &&
    isFiniteNumber(report.matchScore);
  const scoreText = hasScore ? report.matchScore.toFixed(1) : "—";
  const scoreLabel = missingBaseline
    ? localize(
        t,
        "最近邻匹配分",
        "最近鄰匹配分",
        "Nearest-neighbor match score",
      )
    : localize(t, "匹配分", "匹配分", "Match score");
  const scoreNote = noNearestCandidate
    ? localize(
        t,
        "缺少可用基线，也没有最近邻候选，本次未计分。",
        "缺少可用基線，也沒有最近鄰候選，本次未計分。",
        "No usable baseline or nearest-neighbor candidate; no score was assigned.",
      )
    : scoreUnavailable
      ? insufficientReference
        ? localize(
            t,
            "参考基线不足，本次未计分。",
            "參考基線不足，本次未計分。",
            "Insufficient reference baseline; no score was assigned.",
          )
        : localize(
            t,
            "有效颜色不足，本次未计分。",
            "有效顏色不足，本次未計分。",
            "Insufficient valid colors; no score was assigned.",
          )
      : localize(
          t,
          "0–100 综合色彩贴合分，非概率。",
          "0–100 綜合色彩貼合分，非機率。",
          "0–100 composite color match score, not probability.",
        );

  let verdictText: string;
  let verdictTone: "is-complete" | "is-partial" | "is-failed" | "is-idle";
  if (insufficientReference) {
    verdictText = localize(
      t,
      "参考基线不足",
      "參考基線不足",
      "Insufficient baseline",
    );
    verdictTone = "is-partial";
  } else if (insufficientData) {
    verdictText = localize(
      t,
      "有效颜色不足",
      "有效顏色不足",
      "Insufficient valid colors",
    );
    verdictTone = "is-partial";
  } else {
    switch (report.verdict) {
      case "match":
        verdictText = localize(t, "一致", "一致", "Match");
        verdictTone = "is-complete";
        break;
      case "suspicious":
        verdictText = localize(t, "可疑", "可疑", "Suspicious");
        verdictTone = "is-partial";
        break;
      case "mismatch":
        verdictText = localize(t, "不符", "不符", "Mismatch");
        verdictTone = "is-failed";
        break;
      default:
        verdictText = missingBaseline
          ? localize(t, "缺少基线", "缺少基線", "No baseline")
          : localize(t, "未能定论", "未能定論", "Inconclusive");
        verdictTone = "is-idle";
        break;
    }
  }

  const callouts: Array<{
    tone: "warning" | "info" | "error";
    text: string;
  }> = [];
  if (insufficientReference) {
    callouts.push({
      tone: "warning",
      text: localize(
        t,
        "参考基线不足：已收录基线的覆盖或重复次数不够，本次未据此给出匹配结论。",
        "參考基線不足：已收錄基線的覆蓋或重複次數不夠，本次未據此給出匹配結論。",
        "Insufficient reference baseline: the enrolled baseline lacks enough overlapping coverage or repetition for a reliable conclusion.",
      ),
    });
  } else if (insufficientData) {
    callouts.push({
      tone: "warning",
      text: localize(
        t,
        "有效颜色不足：可解析的颜色或达标题组不够，本次未完成可靠核验。",
        "有效顏色不足：可解析的顏色或達標題組不夠，本次未完成可靠核驗。",
        "Insufficient valid colors: too few replies parsed into colors or qualified groups for reliable verification.",
      ),
    });
  } else if (missingBaseline) {
    callouts.push({
      tone: "info",
      text: localize(
        t,
        noNearestCandidate
          ? "缺少可用基线：当前没有可用于归因的参考基线。"
          : "缺少可用基线：该模型在当前检测条件下没有可用参考基线，以下候选仅为最近邻参考。",
        noNearestCandidate
          ? "缺少可用基線：目前沒有可用於歸因的參考基線。"
          : "缺少可用基線：該模型在目前檢測條件下沒有可用參考基線，以下候選僅為最近鄰參考。",
        noNearestCandidate
          ? "No usable reference baseline is available for attribution."
          : "No usable reference baseline for this model under the current detection conditions; the candidates below are nearest-neighbor references only.",
      ),
    });
  }
  if (result.error) {
    callouts.push({ tone: "error", text: result.error });
  }

  const stats = report.queryStats;
  const valid = isFiniteNumber(stats?.validResponses)
    ? stats.validResponses
    : result.samples.filter((sample) => sample.state === "complete").length;
  const planned =
    isFiniteNumber(stats?.plannedCalls) && stats.plannedCalls > 0
      ? stats.plannedCalls
      : Math.max(
          stats?.totalResponses ?? 0,
          result.samples.length,
          stats?.validResponses ?? 0,
        );
  const validPercent = planned > 0 ? clampPercent((valid / planned) * 100) : 0;
  const pValue = formatPValue(report.permutationPValue);
  const pText = pValue ?? localize(t, "未计算", "未計算", "Not computed");
  const library = report.libraryVersion || libraryVersion;
  const qualified = isFiniteNumber(stats?.qualifiedCells)
    ? stats.qualifiedCells
    : null;
  const requiredMin = isFiniteNumber(stats?.requiredMinCells)
    ? stats.requiredMinCells
    : null;
  const candidates = report.topCandidates?.length
    ? report.topCandidates
    : report.topCandidate
      ? [report.topCandidate]
      : [];
  const visibleCandidates = showAllCandidates
    ? candidates
    : candidates.slice(0, 3);
  const rankingTitle = missingBaseline
    ? localize(t, "最近邻候选", "最近鄰候選", "Nearest-neighbor candidates")
    : localize(t, "候选排名", "候選排名", "Candidate ranking");
  const anomalies = report.anomalies ?? [];
  const breakdown = report.scoreBreakdown;
  const hasVerdictDetails = anomalies.length > 0 || Boolean(breakdown);
  const verdictDetailsSummary = [
    anomalies.length > 0
      ? `${anomalies.length} ${localize(t, "条异常", "條異常", "anomalies")}`
      : "",
    breakdown
      ? localize(t, "含匹配分构成", "含匹配分構成", "with score breakdown")
      : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <section
      className="fingerprint-result hueprint-result"
      aria-labelledby={titleId}
    >
      <header className="fingerprint-result-head">
        <div className="fingerprint-result-identity">
          <h3 id={titleId}>
            {localize(
              t,
              "HuePrint 检测结果",
              "HuePrint 檢測結果",
              "HuePrint result",
            )}
          </h3>
        </div>
        <div className="fingerprint-head-status">
          {demo && <span className="fingerprint-demo">{t.demo}</span>}
          <span className={`fingerprint-status ${verdictTone}`}>
            {verdictText}
          </span>
        </div>
      </header>

      <div className="hueprint-summary">
        <section className="hueprint-conclusion">
          <span className="fingerprint-eyebrow">
            {localize(t, "HuePrint 结论", "HuePrint 結論", "HuePrint verdict")}
          </span>
          <h4 className="hueprint-headline">{report.headline}</h4>
          {report.summary && (
            <p className="hueprint-summary-text">{report.summary}</p>
          )}
          {callouts.map((callout, index) => (
            <div
              key={index}
              className={`hueprint-callout is-${callout.tone}`}
              role={callout.tone === "error" ? "alert" : "note"}
            >
              <WarningCircle size={14} aria-hidden="true" />
              <span>{callout.text}</span>
            </div>
          ))}
        </section>

        <section
          className="hueprint-score-panel"
          aria-label={localize(
            t,
            "匹配分与统计",
            "匹配分與統計",
            "Match score and statistics",
          )}
        >
          <div className="hueprint-score">
            <span className="hueprint-score-label">{scoreLabel}</span>
            <div
              className={`hueprint-score-value${hasScore ? "" : " is-unavailable"}`}
            >
              <strong>{scoreText}</strong>
              {hasScore && <span>/100</span>}
            </div>
            <p className="hueprint-score-note">{scoreNote}</p>
          </div>

          <div className="hueprint-validity">
            <div className="hueprint-validity-head">
              <span>{localize(t, "有效颜色", "有效顏色", "Valid colors")}</span>
              <strong>
                {valid}/{planned}
              </strong>
            </div>
            <span className="hueprint-validity-track" aria-hidden="true">
              <i style={{ width: `${validPercent}%` }} />
            </span>
          </div>

          <dl className="hueprint-facts">
            <div>
              <dt>
                {localize(
                  t,
                  "置换检验 p 值",
                  "置換檢驗 p 值",
                  "Permutation p-value",
                )}
              </dt>
              <dd>
                <code>{pText}</code>
              </dd>
            </div>
            {library && (
              <div>
                <dt>
                  {localize(t, "参考库版本", "參考庫版本", "Reference library")}
                </dt>
                <dd>
                  <code>{library}</code>
                </dd>
              </div>
            )}
            {qualified !== null && (
              <div>
                <dt>
                  {localize(t, "合格题组", "合格題組", "Qualified groups")}
                </dt>
                <dd>
                  <code>
                    {qualified}
                    {requiredMin !== null ? ` / ${requiredMin}` : ""}
                  </code>
                </dd>
              </div>
            )}
          </dl>
        </section>
      </div>

      <section
        className="hueprint-ranking-panel"
        aria-labelledby={`${uid}-hueprint-ranking-title`}
      >
        <header className="hueprint-ranking-head">
          <h4 id={`${uid}-hueprint-ranking-title`}>{rankingTitle}</h4>
          <span>
            {localize(
              t,
              "光谱指纹 · 匹配分",
              "光譜指紋 · 匹配分",
              "Spectral signature · match score",
            )}
          </span>
        </header>
        {candidates.length > 0 ? (
          <>
            <ol className="hueprint-rank-list">
              {visibleCandidates.map((candidate, index) => {
                const name = candidateName(candidate, report.locale);
                const score = isFiniteNumber(candidate.matchScore)
                  ? candidate.matchScore
                  : 0;
                const swatches = (candidate.signatureSwatches ?? [])
                  .filter((color) => HEX_COLOR.test(color))
                  .slice(0, 6);
                return (
                  <li
                    key={`${candidate.modelId}-${index}`}
                    className={index === 0 ? "is-top" : ""}
                  >
                    <span className="hueprint-rank-no" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span
                      className="hueprint-candidate"
                      title={`${name} · ${candidate.modelId}`}
                    >
                      <VendorMark
                        family={candidate.vendor || candidate.family}
                        model={candidate.modelId}
                      />
                      <span className="hueprint-candidate-name">{name}</span>
                    </span>
                    <SpectrumBand colors={swatches} name={name} t={t} />
                    <span className="hueprint-rank-track" aria-hidden="true">
                      <i style={{ width: `${clampPercent(score)}%` }} />
                    </span>
                    <span className="hueprint-rank-value">
                      {formatScore(candidate.matchScore)}
                    </span>
                  </li>
                );
              })}
            </ol>
            {candidates.length > 3 && (
              <button
                type="button"
                className="fingerprint-expand hueprint-expand"
                aria-expanded={showAllCandidates}
                onClick={() => setShowAllCandidates((current) => !current)}
              >
                {showAllCandidates
                  ? localize(t, "收起候选", "收起候選", "Show fewer candidates")
                  : localize(t, "更多候选", "更多候選", "Show all candidates")}
                <CaretDown
                  className={showAllCandidates ? "is-open" : ""}
                  size={12}
                  aria-hidden="true"
                />
              </button>
            )}
            <p className="hueprint-chart-note">
              {localize(
                t,
                "色带展示候选的光谱指纹，条形与数值为匹配分（0–100）。",
                "色帶展示候選的光譜指紋，條形與數值為匹配分（0–100）。",
                "Bands show candidate spectral signatures. Bars and values are match scores (0–100).",
              )}
            </p>
          </>
        ) : (
          <p className="hueprint-empty-ranking">
            {localize(
              t,
              "暂无可用候选排名",
              "暫無可用候選排名",
              "No candidate ranking is available",
            )}
          </p>
        )}
      </section>

      {hasVerdictDetails && (
        <details className="fingerprint-details hueprint-details">
          <summary>
            <span>
              {localize(t, "判定详情", "判定詳情", "Verdict details")}
            </span>
            <span>{verdictDetailsSummary}</span>
            <CaretDown size={14} aria-hidden="true" />
          </summary>
          <div className="hueprint-details-content">
            {breakdown && (
              <section className="hueprint-detail-block">
                <h4>
                  {localize(
                    t,
                    "匹配分构成",
                    "匹配分構成",
                    "Match score breakdown",
                  )}
                </h4>
                <dl className="hueprint-breakdown">
                  <div>
                    <dt>
                      {localize(
                        t,
                        "基础色彩分",
                        "基礎色彩分",
                        "Base color score",
                      )}
                    </dt>
                    <dd>
                      <code>{formatScore(breakdown.baseColorScore)}</code>
                    </dd>
                  </div>
                  {isFiniteNumber(breakdown.channelPenaltyApplied) &&
                    breakdown.channelPenaltyApplied > 0 && (
                      <div>
                        <dt>
                          {localize(
                            t,
                            "通道纯度扣分",
                            "通道純度扣分",
                            "Channel-purity deduction",
                          )}
                        </dt>
                        <dd>
                          <code>
                            -{formatScore(breakdown.channelPenaltyApplied)}
                          </code>
                        </dd>
                      </div>
                    )}
                  {isFiniteNumber(breakdown.effectiveCap) && (
                    <div>
                      <dt>
                        {localize(t, "生效上限", "生效上限", "Effective cap")}
                      </dt>
                      <dd>
                        <code>{formatScore(breakdown.effectiveCap)}</code>
                      </dd>
                    </div>
                  )}
                  <div>
                    <dt>
                      {localize(
                        t,
                        "最终匹配分",
                        "最終匹配分",
                        "Final match score",
                      )}
                    </dt>
                    <dd>
                      <code>{formatScore(breakdown.finalScore)}</code>
                    </dd>
                  </div>
                </dl>
              </section>
            )}
            {anomalies.length > 0 && (
              <section className="hueprint-detail-block">
                <h4>{localize(t, "异常提示", "異常提示", "Anomalies")}</h4>
                <ul className="hueprint-anomalies">
                  {anomalies.map((anomaly, index) => (
                    <li
                      key={`${anomaly.code}-${index}`}
                      className={`is-${anomaly.severity}`}
                    >
                      <strong>{anomaly.title}</strong>
                      {anomaly.detail}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </div>
        </details>
      )}

      <ReportJson
        report={report}
        summary={localize(
          t,
          "完整报告 JSON",
          "完整報告 JSON",
          "Full report JSON",
        )}
      />
    </section>
  );
}

export function IdleHuePrint({
  t,
  preset,
}: {
  t: Text;
  preset: NonNullable<RunConfig["preset"]>;
}) {
  const count = hueprintRequestCount(preset);
  const notStarted = localize(t, "未开始", "未開始", "Not started");
  return (
    <section
      className="job-view job-idle hueprint-idle-view"
      aria-label={t.methodHueprint}
    >
      <p className="job-idle-instruction">{t.hueprintIdleBody}</p>
      <div className="hueprint-idle-card">
        <header className="hueprint-idle-head">
          <div className="hueprint-idle-title-group">
            <strong className="job-sample-title">
              {localize(
                t,
                "光谱取样预览",
                "光譜取樣預覽",
                "Spectral probe preview",
              )}
            </strong>
            <span className="status idle">{notStarted}</span>
          </div>
          <span className="hueprint-idle-preset">
            {hueprintPresetLabel(t, preset)}
          </span>
        </header>
        <div
          className="hueprint-question-grid hueprint-idle-grid"
          aria-hidden="true"
        >
          {Array.from({ length: count }, (_, index) => (
            <span className="hueprint-question is-placeholder" key={index}>
              <span className="hueprint-question-swatch is-empty" />
              <span className="hueprint-question-index">{index + 1}</span>
            </span>
          ))}
        </div>
        <p className="hueprint-idle-meta">{t.builtinColorLibrary}</p>
      </div>
    </section>
  );
}

function ReportJson({
  report,
  summary,
}: {
  report: HueReport;
  summary: string;
}) {
  const [json, setJson] = useState<string | null>(null);
  return (
    <details
      className="fingerprint-json-details hueprint-report-json"
      onToggle={(event) => {
        if (event.currentTarget.open) {
          setJson(JSON.stringify(report, null, 2));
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
