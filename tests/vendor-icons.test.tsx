import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { CellDistanceMetrics, VerificationReport } from "../src/hueprint/types";
import type { TargetResult } from "../src/types";
import { HuePrintResult } from "../web/HuePrintResult";
import { textFor } from "../web/text";
import { vendorFor, VendorMark } from "../web/VendorMark";

const text = textFor("zh-Hans");

function makeMetrics(): CellDistanceMetrics {
  return {
    robust_manifold: 0.1,
    hybrid: 0.1,
    hybrid_reg: 0.1,
    soft_voxel_jsd: 0.1,
    energy_reg: 0.1,
    voxel_jsd: 0.1,
    hex_jsd: 0.1,
    energy_norm: 0.1,
    energy_raw: 0.1,
    w2_norm: 0.1,
    w2_raw: 0.1,
    w2_centroid: 0.1,
    w2_cov: 0.1,
    side_jsd: 0.1,
    u_e2: null,
    u_reg_signed: null,
    u_reg_clipped: null,
  };
}

test("resolves all icon-bearing Dubias families to Magpie vendor SVGs", () => {
  const cases: Array<[string, string, string, boolean]> = [
    ["Claude", "claude-opus-5.6", "claude-color.svg", false],
    ["GPT", "gpt-6.3-astra", "openai.svg", true],
    ["Gemini", "gemini-helium", "gemini-color.svg", false],
    ["DeepSeek", "deepseek-v4.1-flash-1214", "deepseek-color.svg", false],
    ["Grok", "grok-4.7", "grok.svg", true],
    ["GLM", "glm-5.4", "zhipu-color.svg", false],
    ["Qwen", "qwen4-max", "qwen-color.svg", false],
    ["Kimi", "kimi-k3.2-flash", "kimi.svg", true],
    ["Hunyuan", "hy4-preview", "hunyuan-color.svg", false],
    ["Muse", "muse-ember-1.1", "meta-color.svg", false],
    ["MiMo", "mimo-v2.6-pro", "xiaomimimo.svg", true],
    ["Step", "step-5", "stepfun-color.svg", true],
    ["Seed", "seed-2.1-turbo", "bytedance-color.svg", false],
    ["MiniMax", "minimax-m4", "minimax-color.svg", false],
    ["Amazon Ergo", "ergo-1.0", "aws.svg", true],
    ["Mistral", "mistral-5-flash", "mistral-color.svg", false],
  ];

  for (const [family, model, file, monochrome] of cases) {
    const resolved = vendorFor(family, model);
    expect(resolved).not.toBeNull();
    expect(resolved!.src).toContain(`provider-icons/${file}`);
    expect(Boolean(resolved!.monochrome)).toBe(monochrome);
  }
});

test("resolves relay-prefixed model IDs by model maker first and covers major HuePrint families", () => {
  expect(
    vendorFor("openrouter", "openrouter/anthropic/claude-sonnet-5.6")?.src,
  ).toContain("provider-icons/claude-color.svg");
  expect(vendorFor("deepseek-relay", "deepseek-relay/gpt-5.4")?.src).toContain(
    "provider-icons/openai.svg",
  );
  expect(
    vendorFor("google-gemma-gemini", "google/gemma-3-27b-it")?.src,
  ).toContain("provider-icons/gemma-color.svg");

  const hueprintCases: Array<[string, string, string]> = [
    ["amazon", "amazon/nova-2-lite-v1", "nova-color.svg"],
    ["cohere", "cohere/command-a", "cohere-color.svg"],
    ["nvidia-nemotron", "nvidia/nemotron-4-340b", "nvidia-color.svg"],
    ["microsoft", "microsoft/phi-4", "microsoft-color.svg"],
    ["baidu", "baidu/ernie-4.5", "baidu-color.svg"],
    ["perplexity", "perplexity/sonar-pro", "perplexity-color.svg"],
    ["upstage", "upstage/solar-pro", "upstage-color.svg"],
    ["liquid", "liquid/lfm-40b", "liquid.svg"],
    ["longcat", "meituan/longcat-flash", "longcat.svg"],
    ["rekaai", "rekaai/reka-flash-3", "reka.svg"],
  ];

  for (const [family, model, file] of hueprintCases) {
    expect(vendorFor(family, model)?.src).toContain(`provider-icons/${file}`);
  }
});

test("HuePrintResult renders VendorMark inside candidate rows", () => {
  const candidate = {
    modelId: "deepseek/deepseek-v4.1-flash",
    displayName: "DeepSeek V4.1 Flash",
    vendor: "deepseek",
    family: "deepseek",
    sublineage: "v4",
    signatureSwatches: ["#112233", "#445566"],
    sharedCells: 10,
    matchScore: 91.2,
    metrics: makeMetrics(),
    sameFamilyAsClaimed: true,
  };
  const report: VerificationReport = {
    locale: "zh-CN",
    verdict: "match",
    matchScore: 91.2,
    headline: "Match",
    summary: "Summary",
    claimedModelInput: candidate.modelId,
    claimedModelResolved: candidate,
    topCandidate: candidate,
    topCandidates: [candidate],
    sameFamilyDowngrade: false,
    recommendStage2: false,
    stageUsed: "stage1",
    thresholdUsed: { protocol: "test", metric: "u_reg_clipped", tauMid: 0.5 },
    permutationPValue: 0.01,
    queryStats: {
      plannedCalls: 30,
      failedCalls: 0,
      completedResponses: 30,
      totalResponses: 30,
      validResponses: 30,
      validityRate: 1,
      activeCells: 10,
      medianHexEntropyBits: 4,
      medianVoxelEntropyBits: 4,
      medianLatencyMs: 100,
      signatureSwatches: ["#112233"],
      reportedModels: [candidate.modelId],
    },
    anomalies: [],
  };
  const result: TargetResult = {
    id: "t1",
    target: { model: candidate.modelId },
    api: "chat_completions",
    state: "completed",
    samples: [],
    provenance: [],
    analysis: null,
    hueprint: report,
    error: null,
  };
  const html = renderToStaticMarkup(
    <HuePrintResult result={result} t={text} uid="hp-icon" demo={false} />,
  );
  expect(html).toContain("fingerprint-vendor-icon");
  expect(html).toContain("provider-icons/deepseek-color.svg");
});

test("VendorMark quotes monochrome mask-image URLs for inlined SVG data URIs", () => {
  for (const [family, model] of [
    ["Kimi", "kimi-k3.2-flash"],
    ["OpenAI", "gpt-6.3-astra"],
  ] as const) {
    const html = renderToStaticMarkup(
      <VendorMark family={family} model={model} />,
    );
    expect(html).toContain("fingerprint-vendor-mask");
    expect(html).toContain("mask-image:url(&quot;");
  }
});
