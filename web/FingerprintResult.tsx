import { useState } from "react";
import { CaretDown } from "@phosphor-icons/react";
import type { TargetResult } from "../src/types";
import { localize, stateLabel, type Text } from "./text";
import { VendorMark } from "./VendorMark";

type Candidate = NonNullable<TargetResult["analysis"]>["results"][number];

const fingerprintMark = new URL("./fingerprint-mark.svg", import.meta.url).href;

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function sampleNumbers(text: string, expectedCount: number) {
  const limit = isFiniteNumber(expectedCount)
    ? Math.max(0, expectedCount)
    : 355;
  return (text.match(/-?\d+/g) || [])
    .slice(0, Math.min(limit, 355))
    .map(Number)
    .filter((number) => number >= 1 && number <= 355);
}

function previewNumbers(numbers: number[]) {
  if (numbers.length <= 64) return numbers;
  return Array.from(
    { length: 64 },
    (_, index) => numbers[Math.round((index * (numbers.length - 1)) / 63)],
  );
}

function sampleColor(number: number) {
  const progress = (number - 1) / 354;
  const start = [229, 237, 255];
  const end = [28, 67, 186];
  const color = start.map((value, index) =>
    Math.round(value + ((end[index] ?? value) - value) * progress),
  );
  return "rgb(" + color.join(" ") + ")";
}

function FingerprintGrid({
  sample,
  name,
  t,
}: {
  sample: TargetResult["samples"][number];
  name: string;
  t: Text;
}) {
  const values = previewNumbers(
    sampleNumbers(sample.text, sample.expected_count),
  );
  const label =
    name +
    " · " +
    stateLabel(t, sample.state) +
    " · " +
    sample.count +
    "/" +
    sample.expected_count;

  return (
    <div className="fingerprint-sample" role="group" aria-label={label}>
      <header className="fingerprint-sample-head">
        <strong>{name}</strong>
        <span className={"fingerprint-sample-state is-" + sample.state}>
          {stateLabel(t, sample.state)}
        </span>
      </header>
      <div
        className={"fingerprint-pixels" + (values.length ? "" : " is-empty")}
        role="img"
        aria-label={label}
      >
        {Array.from({ length: 64 }, (_, index) => {
          const number = values[index];
          return (
            <i
              key={index}
              className="fingerprint-pixel"
              title={
                number === undefined
                  ? localize(t, "没有数字", "沒有數字", "No number")
                  : index + 1 + " · " + number
              }
              style={
                number === undefined
                  ? undefined
                  : { backgroundColor: sampleColor(number) }
              }
              aria-hidden="true"
            />
          );
        })}
      </div>
      <footer className="fingerprint-sample-count">
        <span>
          {localize(t, "数字量", "數字量", "Numbers")} {sample.count}/
          {sample.expected_count}
        </span>
        {values.length > 0 && values.length < sample.count && (
          <span>
            {localize(t, "64 格预览", "64 格預覽", "64-cell preview")}
          </span>
        )}
      </footer>
    </div>
  );
}

export function FingerprintResult({
  result,
  t,
  uid,
  demo,
}: {
  result: TargetResult;
  t: Text;
  uid: string;
  demo: boolean;
}) {
  const [showAll, setShowAll] = useState(false);
  const analysis = result.analysis;
  const candidates = analysis?.results ?? [];
  const hasCandidates =
    candidates.length > 0 &&
    (analysis?.decision === "scored" || analysis?.decision === "partial");
  const top = hasCandidates ? candidates[0] : null;
  const showProbability =
    analysis?.probability_status === "reference_calibrated" &&
    analysis.decision === "scored" &&
    candidates.some((candidate) => isFiniteNumber(candidate.probability));
  const topProbability =
    showProbability && top && isFiniteNumber(top.probability)
      ? top.probability
      : null;
  const scores = candidates
    .map((candidate) => candidate.score)
    .filter(isFiniteNumber);
  const minimumScore = scores.length ? Math.min(...scores) : 0;
  const maximumScore = scores.length ? Math.max(...scores) : 0;
  const sampleCount = result.samples.length;
  const usableCount = isFiniteNumber(analysis?.used_outputs)
    ? analysis.used_outputs
    : result.samples.filter((sample) => sample.state === "complete").length;
  const rows = showAll ? candidates : candidates.slice(0, 3);
  const topName = top
    ? top.display_name ||
      top.model ||
      analysis?.prediction_name ||
      result.target.model
    : result.target.model;
  const topModel = top?.model ?? "";
  const topFamily = top?.family_name || top?.family || "";
  const status = stateLabel(t, analysis?.decision || result.state);
  const statusTone =
    analysis?.decision === "scored"
      ? "is-complete"
      : analysis?.decision === "partial" ||
          analysis?.decision === "unscorable" ||
          analysis?.decision === "not_model"
        ? "is-partial"
        : result.state === "failed" || result.state === "cancelled"
          ? "is-failed"
          : "is-idle";

  const barWidth = (candidate: Candidate) => {
    if (showProbability) {
      return isFiniteNumber(candidate.probability)
        ? Math.min(1, Math.max(0, candidate.probability)) * 100
        : 0;
    }
    if (!isFiniteNumber(candidate.score)) return 0;
    if (maximumScore === minimumScore) return 100;
    return (
      Math.min(
        1,
        Math.max(
          0,
          (candidate.score - minimumScore) / (maximumScore - minimumScore),
        ),
      ) * 100
    );
  };

  const valueFor = (candidate: Candidate) =>
    showProbability && isFiniteNumber(candidate.probability)
      ? (candidate.probability * 100).toFixed(1) + "%"
      : isFiniteNumber(candidate.score)
        ? candidate.score.toFixed(3)
        : "—";

  const failed = statusTone === "is-failed";

  return (
    <section
      className="fingerprint-result"
      aria-labelledby={uid + "-fingerprint-title"}
    >
      <header className="fingerprint-result-head">
        <div className="fingerprint-result-identity">
          <img src={fingerprintMark} width={22} height={22} alt="" />
          <h3 id={uid + "-fingerprint-title"}>
            {localize(t, "检测结果", "檢測結果", "Detection result")}
          </h3>
        </div>
        <div className="fingerprint-head-status">
          {demo && <span className="fingerprint-demo">{t.demo}</span>}
          <span className={"fingerprint-status " + statusTone}>{status}</span>
        </div>
      </header>

      <div className="fingerprint-summary">
        <section
          className={"fingerprint-conclusion" + (failed ? " is-failed" : "")}
        >
          <span className="fingerprint-eyebrow">
            {top
              ? localize(t, "最接近候选", "最接近候選", "Closest candidate")
              : localize(t, "目标模型", "目標模型", "Target model")}
          </span>
          <div className="fingerprint-conclusion-main">
            <h4 className="fingerprint-candidate-name" title={topName}>
              <VendorMark
                family={topFamily}
                model={top?.model || result.target.model}
              />
              <span>{topName}</span>
            </h4>
            <div className="fingerprint-result-value">
              {top ? (
                <>
                  <strong>
                    {topProbability !== null
                      ? (topProbability * 100).toFixed(1) + "%"
                      : valueFor(top)}
                  </strong>
                  <span>
                    {localize(
                      t,
                      topProbability !== null ? "参考库内概率" : "排名分数",
                      topProbability !== null ? "參考庫內機率" : "排名分數",
                      topProbability !== null
                        ? "Within-bank probability"
                        : "Ranking score",
                    )}
                  </span>
                </>
              ) : (
                <span
                  className={
                    "fingerprint-empty-value" + (failed ? " is-failed" : "")
                  }
                >
                  {localize(t, "暂无排名", "暫無排名", "No ranking")}
                </span>
              )}
            </div>
          </div>
          {top && topModel !== topName && (
            <code className="fingerprint-model-id">{topModel}</code>
          )}
          <div
            className="fingerprint-sample-health"
            role="img"
            aria-label={
              usableCount +
              "/" +
              sampleCount +
              " " +
              localize(t, "条有效样本", "條有效樣本", "usable samples")
            }
          >
            <span>{localize(t, "有效样本", "有效樣本", "Usable samples")}</span>
            <span className="fingerprint-meter" aria-hidden="true">
              {result.samples.map((sample, index) => (
                <i
                  key={index}
                  className={
                    sample.state === "complete"
                      ? "is-valid"
                      : sample.state === "failed" ||
                          sample.state === "cancelled"
                        ? "is-failed"
                        : ""
                  }
                />
              ))}
            </span>
            <strong>
              {usableCount}/{sampleCount}
            </strong>
          </div>
        </section>

        {hasCandidates ? (
          <section
            className="fingerprint-chart"
            aria-labelledby={uid + "-fingerprint-chart-title"}
          >
            <div className="fingerprint-chart-head">
              <h4 id={uid + "-fingerprint-chart-title"}>
                {localize(t, "候选匹配", "候選匹配", "Candidate matches")}
              </h4>
              <span>
                {showProbability
                  ? localize(
                      t,
                      "参考库概率",
                      "參考庫機率",
                      "Reference probability",
                    )
                  : localize(t, "排名分数", "排名分數", "Ranking score")}
              </span>
            </div>
            <ol className="fingerprint-chart-list">
              {candidates.slice(0, 3).map((candidate, index) => (
                <li
                  className={index === 0 ? "is-top" : ""}
                  key={candidate.model + "-" + index}
                >
                  <span className="fingerprint-chart-name">
                    <VendorMark
                      family={candidate.family_name || candidate.family || ""}
                      model={candidate.model}
                    />
                    <span title={candidate.display_name || candidate.model}>
                      {candidate.display_name || candidate.model}
                    </span>
                  </span>
                  <span className="fingerprint-chart-track" aria-hidden="true">
                    <i style={{ width: barWidth(candidate) + "%" }} />
                  </span>
                  <span className="fingerprint-chart-value">
                    {valueFor(candidate)}
                  </span>
                </li>
              ))}
            </ol>
            {!showProbability && (
              <p className="fingerprint-chart-note">
                {localize(
                  t,
                  "条形按本组候选归一化，不代表概率",
                  "條形按本組候選歸一化，不代表機率",
                  "Bars are normalized within this candidate set and do not represent probability",
                )}
              </p>
            )}
          </section>
        ) : (
          <div
            className={"fingerprint-no-ranking" + (failed ? " is-failed" : "")}
            role={result.error ? "alert" : "status"}
          >
            {result.error ||
              analysis?.evidence?.reason ||
              localize(
                t,
                "暂无可用候选排名",
                "暫無可用候選排名",
                "No candidate ranking is available",
              )}
          </div>
        )}
      </div>

      <details className="fingerprint-details">
        <summary>
          <span>{localize(t, "分析详情", "分析詳情", "Analysis details")}</span>
          <span>
            {candidates.length > 0 &&
              candidates.length +
                " " +
                localize(t, "个候选", "個候選", "candidates") +
                " · "}
            {sampleCount +
              " " +
              localize(t, "组指纹", "組指紋", "fingerprints")}
          </span>
          <CaretDown size={14} aria-hidden="true" />
        </summary>

        <div className="fingerprint-details-content">
          {hasCandidates && (
            <section
              className="fingerprint-ranking"
              aria-labelledby={uid + "-fingerprint-ranking-title"}
            >
              <header className="fingerprint-section-head">
                <h4 id={uid + "-fingerprint-ranking-title"}>
                  {localize(t, "候选排名", "候選排名", "Candidate ranking")}
                </h4>
                <span>{candidates.length}</span>
              </header>
              <ol>
                {rows.map((candidate, index) => (
                  <li
                    className={index === 0 ? "is-top" : ""}
                    key={candidate.model + "-" + index}
                  >
                    <span className="fingerprint-rank-index" aria-hidden="true">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span
                      className="fingerprint-rank-name"
                      title={candidate.display_name || candidate.model}
                    >
                      <VendorMark
                        family={candidate.family_name || candidate.family || ""}
                        model={candidate.model}
                      />
                      <span>{candidate.display_name || candidate.model}</span>
                    </span>
                    <span
                      className="fingerprint-rank-track"
                      role="img"
                      aria-label={
                        candidate.display_name + " " + valueFor(candidate)
                      }
                    >
                      <i style={{ width: barWidth(candidate) + "%" }} />
                    </span>
                    <span className="fingerprint-rank-value">
                      {valueFor(candidate)}
                    </span>
                  </li>
                ))}
              </ol>
              {candidates.length > 3 && (
                <button
                  className="fingerprint-expand"
                  type="button"
                  aria-expanded={showAll}
                  onClick={() => setShowAll((value) => !value)}
                >
                  {showAll
                    ? localize(
                        t,
                        "收起候选",
                        "收起候選",
                        "Show fewer candidates",
                      )
                    : localize(
                        t,
                        "更多候选",
                        "更多候選",
                        "Show all candidates",
                      )}
                  <CaretDown
                    className={showAll ? "is-open" : ""}
                    size={12}
                    aria-hidden="true"
                  />
                </button>
              )}
            </section>
          )}

          <section
            className="fingerprint-samples"
            aria-labelledby={uid + "-fingerprint-samples-title"}
          >
            <header className="fingerprint-section-head">
              <h4 id={uid + "-fingerprint-samples-title"}>
                {localize(t, "数字指纹", "數字指紋", "Numeric fingerprints")}
              </h4>
              <span>
                {usableCount}/{sampleCount}
              </span>
            </header>
            <div className="fingerprint-sample-grid">
              {result.samples.map((sample, index) => (
                <FingerprintGrid
                  key={index}
                  sample={sample}
                  name={
                    localize(t, "样本", "樣本", "Sample") + " " + (index + 1)
                  }
                  t={t}
                />
              ))}
            </div>
          </section>

          {(result.error ||
            result.provenance.some((entry) => entry.mismatch)) && (
            <div
              className={
                "fingerprint-message" + (result.error ? " is-error" : "")
              }
              role={result.error ? "alert" : "status"}
            >
              {result.error ||
                localize(
                  t,
                  "至少一条回答的实际路由与请求模型不一致。",
                  "至少一條回答的實際路由與請求模型不一致。",
                  "At least one response was routed to a model other than the requested model.",
                )}
            </div>
          )}
        </div>
      </details>
    </section>
  );
}
