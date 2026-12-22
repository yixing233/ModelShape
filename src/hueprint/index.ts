import { getPromptsSync, buildProbeJobs } from "./prompts.js";
import { verifyEndpoint } from "./verdict.js";
import { loadReferenceLibrary } from "./library.js";
import type { ProbeJob } from "./prompts.js";
import type { ProbeSample, VerificationReport } from "./types.js";

export * from "./types.js";
export * from "./i18n.js";
export * from "./parser.js";
export * from "./metrics.js";
export * from "./prompts.js";
export * from "./camouflage.js";
export * from "./confirmationPack.js";
export * from "./confirmation.js";
export * from "./library.js";
export * from "./modelBinding.js";
export * from "./customHeaders.js";
export * from "./collector.js";
export * from "./verdict.js";
export * from "./antiEvasion.js";

export type { ProbeJob } from "./prompts.js";
export type { ProbeSample, VerificationReport } from "./types.js";

export async function getHueprintLibrary(): Promise<{ version: string }> {
  const library = await loadReferenceLibrary();
  return { version: library.version };
}

export function buildHueprintJobs(
  preset: "quick" | "standard",
  locale: "zh-CN" | "en-US"
): ProbeJob[] {
  if (preset !== "quick" && preset !== "standard") {
    throw new Error(`Unsupported HuePrint preset: ${String(preset)}`);
  }
  if (locale !== "zh-CN" && locale !== "en-US") {
    throw new Error(`Unsupported HuePrint locale: ${String(locale)}`);
  }
  return buildProbeJobs(getPromptsSync(), {
    preset,
    languages: preset === "quick" ? ["en"] : ["en", "zh"],
  });
}

export async function scoreHueprint(
  samples: ProbeSample[],
  claimedModel: string,
  plannedCalls: number,
  failedCalls: number,
  locale: "zh-CN" | "en-US"
): Promise<VerificationReport> {
  return verifyEndpoint({
    samples,
    claimedModel,
    plannedCalls,
    failedCalls,
    locale,
  });
}
