import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  CellDistanceMetrics,
  CandidateMatch,
  VerificationReport,
} from "../src/hueprint/types";
import type { TargetResult } from "../src/types";
import { FingerprintResult } from "../web/FingerprintResult";
import { HuePrintResult } from "../web/HuePrintResult";
import { textFor } from "../web/text";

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

function makeCandidate(
  modelId: string,
  displayName: string,
  signatureSwatches: string[],
  matchScore: number,
): CandidateMatch {
  return {
    modelId,
    displayName,
    vendor: "test",
    family: "test",
    sublineage: "test",
    signatureSwatches,
    sharedCells: 10,
    matchScore,
    metrics: makeMetrics(),
    sameFamilyAsClaimed: false,
  };
}

function makeHueprintResult(): TargetResult {
  const topCandidate = makeCandidate(
    "vendor/model-a",
    "Model A",
    ["#112233", "#445566", "#778899"],
    87.5,
  );
  const secondCandidate = makeCandidate(
    "vendor/model-b",
    "Model B",
    ["#abcdef", "#fedcba"],
    64.2,
  );
  const report: VerificationReport = {
    locale: "en-US",
    verdict: "match",
    matchScore: 87.5,
    headline: "Model A matches",
    summary: "The sampled colors align with Model A.",
    claimedModelInput: "vendor/model-a",
    claimedModelResolved: topCandidate,
    topCandidate,
    topCandidates: [topCandidate, secondCandidate],
    sameFamilyDowngrade: false,
    recommendStage2: false,
    stageUsed: "stage1",
    thresholdUsed: {
      protocol: "test",
      metric: "u_reg_clipped",
      tauMid: 0.5,
    },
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
      signatureSwatches: ["#112233", "#445566"],
      reportedModels: ["vendor/model-a"],
    },
    anomalies: [],
  };

  return {
    id: "target-hueprint",
    target: { model: "vendor/model-a" },
    api: "chat_completions",
    state: "completed",
    samples: [],
    provenance: [],
    analysis: null,
    hueprint: report,
    error: null,
  };
}

function makeNumericResult(): TargetResult {
  const numbers = Array.from({ length: 64 }, (_, index) => index + 1).join(" ");
  const sample = {
    state: "complete" as const,
    text: numbers,
    raw_text: numbers,
    count: 64,
    expected_count: 64,
    first_byte_ms: 100,
    response_model: null,
    response_id: null,
    error: null,
  };

  return {
    id: "target-numeric",
    target: { model: "vendor/numeric" },
    api: "chat_completions",
    state: "completed",
    samples: [sample, { ...sample }, { ...sample }],
    provenance: [],
    analysis: null,
    error: null,
  };
}

test("HuePrint candidate rows render spectral bands and keep match-score tracks", () => {
  const html = renderToStaticMarkup(
    <HuePrintResult
      result={makeHueprintResult()}
      t={text}
      uid="hueprint-test"
      demo={false}
    />,
  );

  expect(html).toContain("hueprint-rank-list");
  expect((html.match(/class="hueprint-spectrum-band"/g) ?? []).length).toBe(2);
  expect(html).toContain(
    "background:linear-gradient(90deg, #112233, #445566, #778899)",
  );
  expect(html).toContain("background:linear-gradient(90deg, #abcdef, #fedcba)");
  expect((html.match(/class="hueprint-rank-track"/g) ?? []).length).toBe(2);
  expect(html).not.toContain("hueprint-swatches");
});

test("FingerprintResult keeps 64 pixel cells per numeric sample", () => {
  const html = renderToStaticMarkup(
    <FingerprintResult
      result={makeNumericResult()}
      t={text}
      uid="numeric-test"
      demo={false}
    />,
  );

  expect((html.match(/class="fingerprint-pixel"/g) ?? []).length).toBe(192);
  expect((html.match(/class="fingerprint-pixels"/g) ?? []).length).toBe(3);
});
