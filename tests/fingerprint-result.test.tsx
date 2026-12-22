import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { TargetResult } from "../src/types";
import { FingerprintResult } from "../web/FingerprintResult";
import { textFor } from "../web/text";

const text = textFor("zh-Hans");

function makeSample(
  index: number,
  overrides: Partial<TargetResult["samples"][number]> = {},
): TargetResult["samples"][number] {
  return {
    state: "complete",
    text: Array.from({ length: 96 }, (_, value) => value + 1).join(" "),
    raw_text: "",
    count: 96,
    expected_count: 96,
    first_byte_ms: 120 + index,
    response_model: null,
    response_id: null,
    error: null,
    ...overrides,
  };
}

function makeResult(overrides: Partial<TargetResult> = {}): TargetResult {
  return {
    id: "target-1",
    target: { model: "anthropic/claude-3-5-sonnet" },
    api: "messages",
    state: "completed",
    samples: [makeSample(1), makeSample(2), makeSample(3)],
    provenance: [],
    analysis: {
      decision: "scored",
      prediction: "claude-3-5-sonnet",
      prediction_name: "Claude Sonnet 3.5",
      family_prediction: "claude",
      family_prediction_name: "Anthropic",
      results: [
        {
          model: "claude-3-5-sonnet",
          display_name: "Claude Sonnet 3.5",
          family: "claude",
          family_name: "Anthropic",
          score: 0.92,
          probability: 0.91,
        },
        {
          model: "gpt-4.1",
          display_name: "GPT-4.1",
          family: "openai",
          family_name: "OpenAI",
          score: 0.68,
          probability: 0.07,
        },
        {
          model: "gemini-2.5-pro",
          display_name: "Gemini 2.5 Pro",
          family: "gemini",
          family_name: "Google",
          score: 0.44,
          probability: 0.02,
        },
        {
          model: "deepseek-v3",
          display_name: "DeepSeek V3",
          family: "deepseek",
          family_name: "DeepSeek",
          score: 0.25,
          probability: 0,
        },
      ],
      ranking_score: 0.92,
      probability: 0.91,
      probability_status: "reference_calibrated",
      probability_scope: "Reference candidates",
      calibration: null,
      used_outputs: 3,
      diagnostics: [],
      sequence: null,
      method: "test",
      model_version: { base_sha256: "fixture" },
      evidence: {
        insufficient: false,
        label: "scored",
        reason: "",
        threshold: null,
        method: "test",
      },
    },
    error: null,
    ...overrides,
  };
}

function render(result: TargetResult) {
  return renderToStaticMarkup(
    <FingerprintResult
      result={result}
      t={text}
      uid="test-result"
      demo={false}
    />,
  );
}

test("compact result shows Magpie vendor icons, calibrated probability, and sample grids", () => {
  const html = render(makeResult());

  expect(html).toContain("Claude Sonnet 3.5");
  expect(html).toContain("provider-icons/claude-color.svg");
  expect(html).toContain("provider-icons/openai.svg");
  expect(html).toContain("provider-icons/gemini-color.svg");
  expect(html).toContain("91.0%");
  expect(html).toContain("参考库内概率");
  expect((html.match(/class="fingerprint-pixel"/g) ?? []).length).toBe(192);
  expect(html).toContain("fingerprint-pixels");
  expect((html.match(/class="fingerprint-rank-name"/g) ?? []).length).toBe(3);
  expect(html).toContain("更多候选");
  expect(html).not.toContain("copyResult");
  expect(html).not.toContain("复制结果 JSON");
  expect(html).not.toContain("原始证据（JSON）");
  expect(html).not.toContain("fingerprint-json-details");
});

test("partial rankings use scores and retain the result error", () => {
  const complete = makeResult();
  const html = render({
    ...complete,
    state: "failed",
    error: "Sample 3 timed out.",
    analysis: {
      ...complete.analysis!,
      decision: "partial",
      probability_status: "unavailable",
      used_outputs: 2,
    },
  });

  expect(html).toContain("部分样本");
  expect(html).toContain("0.920");
  expect(html).toContain("Sample 3 timed out.");
  expect(html).toContain("数字指纹");
});

test("an unscored failed result still renders its target and error", () => {
  const html = render(
    makeResult({
      target: { model: "openai/gpt-4.1" },
      state: "failed",
      analysis: null,
      error: "Gateway timeout.",
      samples: [
        makeSample(1, {
          state: "failed",
          text: "",
          count: 0,
          error: "Timeout.",
        }),
      ],
    }),
  );

  expect(html).toContain("openai/gpt-4.1");
  expect(html).toContain("provider-icons/openai.svg");
  expect(html).toContain("Gateway timeout.");
  expect(html).toContain("暂无排名");
});
