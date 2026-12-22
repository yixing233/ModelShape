import {
  generateChallenges,
  requestSample,
  type Detector,
  type DetectConfig,
  type Sample,
} from "../vendor/lmfpd-sdk/index.js";
import {
  AGENT_PROFILES,
  type Account,
  type Api,
  type Challenge,
  type Job,
  type Model,
  type RunConfig,
  type Target,
  type TargetResult,
} from "./types.js";
import { buildHueprintJobs, scoreHueprint } from "./hueprint/index.js";
import { requestHueprintSample } from "./hueprint-sample.js";

const API_ORDER: readonly Api[] = [
  "responses",
  "chat_completions",
  "messages",
  "gemini",
];
const API_MARKERS: Readonly<Record<Api, readonly string[]>> = {
  responses: ["responses"],
  chat_completions: ["/chat/completions", "chat_completions"],
  messages: ["messages"],
  gemini: ["generatecontent", "gemini"],
};
const SERVICE_TIERS = ["default", "flex", "fast", "ultrafast"] as const;
const SDK_VERSION = "0.4.0";
const SAMPLE_COUNT = 3;
const CANCELLED_ROUND = "Cancelled. This round was not scored.";

type SampleRequest = (
  config: DetectConfig,
  challenge: Challenge,
  signal?: AbortSignal,
) => Promise<Sample>;

export interface RunDeps {
  detector?: Detector;
  signal: AbortSignal;
  sampleEndpoint: (
    result: TargetResult,
    index: number,
  ) => { baseUrl: string; apiKey: string };
  onUpdate: () => void | Promise<void>;
  /** Optional sampler override for tests and local transport adapters. */
  sample?: SampleRequest;
  /** Optional hook invoked after a sample resolves to collect route provenance. */
  afterSample?: (result: TargetResult, index: number) => void | Promise<void>;
}

function fail(message: string): never {
  throw new Error(message);
}

function validate(config: RunConfig, models: Model[]): void {
  if (config.method !== undefined && !["numeric", "hueprint"].includes(config.method))
    fail("unknown detection method");
  if (config.preset !== undefined && !["quick", "standard"].includes(config.preset))
    fail("unknown HuePrint preset");
  if (config.locale !== undefined && !["zh-CN", "en-US"].includes(config.locale))
    fail("unknown report locale");
  if (!Array.isArray(config.targets) || config.targets.length !== 1)
    fail("targets must contain exactly one model");
  const selectors = config.targets.map(
    (target) => `${target.model}\0${target.account ?? ""}`,
  );
  if (new Set(selectors).size !== selectors.length)
    fail("duplicate targets are not allowed");
  if (
    !Number.isInteger(config.targetParallel) ||
    config.targetParallel < 1 ||
    config.targetParallel > 3
  )
    fail("targetParallel must be 1 to 3");
  if (
    !Number.isInteger(config.sampleParallel) ||
    config.sampleParallel < 1 ||
    config.sampleParallel > 3
  )
    fail("sampleParallel must be 1 to 3");
  if (
    !Number.isFinite(config.deadlineSeconds) ||
    config.deadlineSeconds < 10 ||
    config.deadlineSeconds > 900
  )
    fail("deadlineSeconds must be 10 to 900");
  if (typeof config.effort !== "string" || config.effort.length > 64)
    fail("effort must be at most 64 characters");
  if (typeof config.strict !== "boolean") fail("strict must be boolean");
  if (config.stream !== undefined && typeof config.stream !== "boolean")
    fail("stream must be boolean");
  if (config.agent !== undefined && !AGENT_PROFILES.includes(config.agent))
    fail("unknown agent profile");
  if (!SERVICE_TIERS.includes(config.serviceTier)) fail("unknown service tier");
  if (config.api !== "auto" && !API_ORDER.includes(config.api))
    fail("unknown API");
  if (
    config.account !== undefined &&
    (typeof config.account !== "string" || config.account.length > 256)
  )
    fail("account must be at most 256 characters");
  for (const target of config.targets) {
    if (typeof target.model !== "string" || !target.model.trim())
      fail("target model must be text");
    if (
      target.account !== undefined &&
      (typeof target.account !== "string" || target.account.length > 256)
    )
      fail("account must be at most 256 characters");
    const model = models.find((candidate) => candidate.id === target.model);
    if (!model) fail(`unknown model: ${target.model}`);
    const api = pickApi(config.api, model);
    if (api === "gemini" && config.serviceTier === "ultrafast")
      fail("Gemini protocol supports default, flex, and fast service tiers");
  }
}

function pickApi(configured: RunConfig["api"], model: Model): Api {
  if (configured !== "auto") return configured;
  const endpoints = (model.nativeEndpoints ?? []).map((value) =>
    value.toLowerCase(),
  );
  for (const api of API_ORDER) {
    if (
      endpoints.some((endpoint) =>
        API_MARKERS[api].some((marker) => endpoint.includes(marker)),
      )
    )
      return api;
  }
  return "chat_completions";
}

function createQueuedSample(challenge: Challenge): Sample {
  return {
    state: "queued",
    text: "",
    raw_text: "",
    count: 0,
    expected_count: challenge.expected_count,
    first_byte_ms: null,
    response_model: null,
    response_id: null,
    error: null,
  };
}

function resolveTarget(
  target: Target,
  defaultAccount: string | undefined,
  model: Model,
  accounts: Account[],
): Target {
  const requested = target.account || defaultAccount;
  if (!requested) return { model: target.model };
  const providerAccounts = accounts.filter(
    (account) => account.provider === model.provider,
  );
  const normalized = requested.toLowerCase();
  const byId = providerAccounts.find(
    (account) => account.id.toLowerCase() === normalized,
  );
  const byName = providerAccounts.filter(
    (account) => account.name === requested,
  );
  const matched = byId ?? (byName.length === 1 ? byName[0] : undefined);
  if (!matched) return { model: target.model, account: requested };
  return {
    model: target.model,
    account: matched.id,
    accountName: matched.name,
  };
}

export function createJob(
  config: RunConfig,
  models: Model[],
  builtAt: string,
  accounts: Account[] = [],
): Job {
  validate(config, models);
  const targets: Target[] = config.targets.map((target) =>
    resolveTarget(
      target,
      config.account,
      models.find((candidate) => candidate.id === target.model)!,
      accounts,
    ),
  );
  const selectors = targets.map(
    (target) => `${target.model}\0${target.account ?? ""}`,
  );
  if (new Set(selectors).size !== selectors.length)
    fail("duplicate targets are not allowed");
  const sharedAccount =
    targets[0].account !== undefined &&
    targets.every((t) => t.account === targets[0].account)
      ? targets[0]
      : undefined;
  const normalizedConfig: RunConfig = {
    ...(config.method === "hueprint" ? { method: config.method, preset: config.preset ?? "quick", locale: config.locale ?? "zh-CN" } : {}),
    targets,
    ...(sharedAccount
      ? {
          account: sharedAccount.account,
          ...(sharedAccount.accountName
            ? { accountName: sharedAccount.accountName }
            : {}),
        }
      : {}),
    api: config.api,
    effort: config.effort,
    serviceTier: config.serviceTier,
    strict: config.strict,
    stream: config.stream ?? true,
    agent: config.agent ?? "default",
    targetParallel: 1,
    sampleParallel: config.sampleParallel,
    deadlineSeconds: config.deadlineSeconds,
  };
  const challenges: Job["challenges"] = config.method === "hueprint"
    ? buildHueprintJobs(config.preset ?? "quick", config.locale ?? "zh-CN").map(probe => ({
        id: probe.trialKey, expected_count: 1, prompt: probe.userPrompt, probe,
      }))
    : generateChallenges(SAMPLE_COUNT);
  const results: TargetResult[] = normalizedConfig.targets.map(
    (target, index) => {
      const model = models.find((candidate) => candidate.id === target.model)!;
      return {
        id: `target-${index + 1}-${crypto.randomUUID()}`,
        target,
        api: pickApi(config.api, model),
        state: "queued",
        samples: challenges.map(createQueuedSample),
        provenance: challenges.map(() => ({
          session: "",
          requestedModel: target.model,
        })),
        analysis: null,
        ...(config.method === "hueprint" ? { hueprint: null, probeSamples: challenges.map(() => null) } : {}),
        error: null,
      };
    },
  );
  return {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    state: "queued",
    config: normalizedConfig,
    challenges,
    results,
    bank: { builtAt, sdk: config.method === "hueprint" ? "ModelPrism@a20c29a8" : SDK_VERSION },
  };
}

function cancelledSample(
  challenge: Challenge,
  message = CANCELLED_ROUND,
): Sample {
  return {
    ...createQueuedSample(challenge),
    state: "cancelled",
    error: message,
  };
}

async function update(deps: RunDeps): Promise<void> {
  await deps.onUpdate();
}

function abortMessage(signal: AbortSignal, fallback = "Cancelled"): string {
  return signal.aborted && signal.reason instanceof Error
    ? signal.reason.message
    : fallback;
}

function sampleSender(deps: RunDeps): SampleRequest {
  return (
    deps.sample ?? ((config, challenge) => requestSample(config, challenge))
  );
}

async function collectSample(
  job: Job,
  result: TargetResult,
  sampleIndex: number,
  deps: RunDeps,
  send: SampleRequest,
): Promise<void> {
  const challenge = job.challenges[sampleIndex];
  if (deps.signal.aborted) {
    result.samples[sampleIndex] = cancelledSample(
      challenge,
      abortMessage(deps.signal, CANCELLED_ROUND),
    );
    await update(deps);
    return;
  }
  try {
    const endpoint = deps.sampleEndpoint(result, sampleIndex);
    const request: DetectConfig = {
      baseUrl: endpoint.baseUrl,
      apiKey: endpoint.apiKey,
      model: result.target.model,
      api: result.api,
      effort: job.config.effort,
      serviceTier: job.config.serviceTier,
      strict: job.config.strict,
      stream: job.config.stream !== false,
      count: SAMPLE_COUNT,
      parallel: 1,
    };
    result.samples[sampleIndex] = {
      ...result.samples[sampleIndex],
      state: "waiting",
    };
    await update(deps);
    const sample = challenge.probe
      ? await requestHueprintSample(request, challenge.probe, deps.signal, (probe) => {
          result.probeSamples ??= job.challenges.map(() => null);
          result.probeSamples[sampleIndex] = probe;
        })
      : await send(request, challenge, deps.signal);
    result.samples[sampleIndex] = sample;
    if (deps.afterSample) await deps.afterSample(result, sampleIndex);
    await update(deps);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    result.samples[sampleIndex] = {
      ...result.samples[sampleIndex],
      state: deps.signal.aborted ? "cancelled" : "failed",
      error: message,
    };
    result.error ??= message;
    await update(deps);
  }
}

async function scoreResult(
  job: Job,
  result: TargetResult,
  detector: Detector,
  signal: AbortSignal,
): Promise<void> {
  const aborted = signal.aborted;
  const cancelled =
    aborted || result.samples.some((sample) => sample.state === "cancelled");
  const failed = result.samples.find((sample) => sample.state === "failed");
  const mismatch = result.provenance.some((item) => item.mismatch);
  const scoreable = result.samples.filter(
    (sample) =>
      sample.state === "complete" ||
      (!job.config.strict && sample.state === "truncated"),
  );
  const strictInvalid =
    job.config.strict &&
    (result.samples.length !== SAMPLE_COUNT ||
      result.samples.some((sample) => sample.state !== "complete"));
  result.analysis = null;
  if (job.config.method === "hueprint") result.hueprint = null;
  if (cancelled) {
    result.error = abortMessage(signal, CANCELLED_ROUND);
    result.state = "cancelled";
    return;
  }
  if (mismatch) {
    result.error =
      "Provider/model response does not match the requested target; result was not scored.";
  } else if (job.config.method === "hueprint") {
    const samples = (result.probeSamples ?? []).filter((sample) => sample !== null);
    result.hueprint = await scoreHueprint(samples, result.target.model, job.challenges.length, result.samples.filter(sample => sample.state === "failed").length, job.config.locale ?? "zh-CN");
    if (signal.aborted) {
      result.hueprint = null;
      result.state = "cancelled";
      result.error = abortMessage(signal);
      return;
    }
    result.error = failed ? failed.error || "Sample failed." : null;
  } else if (strictInvalid) {
    result.error = "Strict mode requires three complete, untruncated samples.";
  } else {
    if (scoreable.length > 0 && !detector)
      throw new Error("The numeric detector is not loaded.");
    if (scoreable.length > 0)
      result.analysis = detector!.analyze(
        scoreable.map((sample) => ({
          text: sample.text,
          expected_count: sample.expected_count,
        })),
        { strict: job.config.strict },
      );
    result.error = failed ? failed.error || "Sample failed." : null;
  }
  result.state = mismatch || (job.config.method !== "hueprint" && strictInvalid) || failed ? "failed" : "completed";
}

function finishJob(job: Job, signal: AbortSignal): void {
  job.finishedAt = new Date().toISOString();
  delete job.error;
  if (
    signal.aborted ||
    job.results.some((result) => result.state === "cancelled")
  ) {
    job.state = "cancelled";
    if (signal.aborted) job.error = abortMessage(signal);
  } else if (job.results.some((result) => result.state === "failed"))
    job.state = "failed";
  else job.state = "completed";
}

async function runPool(
  total: number,
  parallel: number,
  worker: (index: number) => Promise<void>,
): Promise<void> {
  let next = 0;
  const runners = Array.from(
    { length: Math.min(parallel, total) },
    async () => {
      for (;;) {
        const index = next++;
        if (index >= total) return;
        await worker(index);
      }
    },
  );
  await Promise.all(runners);
}

export async function runJob(job: Job, deps: RunDeps): Promise<void> {
  job.state = "running";
  await update(deps);
  const send = sampleSender(deps);
  await runPool(
    job.results.length,
    job.config.targetParallel,
    async (targetIndex) => {
      const result = job.results[targetIndex];
      result.state = "running";
      await update(deps);
      await runPool(
        job.challenges.length,
        job.config.sampleParallel,
        (sampleIndex) => collectSample(job, result, sampleIndex, deps, send),
      );
      await scoreResult(job, result, deps.detector!, deps.signal);
      await update(deps);
    },
  );
  finishJob(job, deps.signal);
  await update(deps);
}

export async function retrySample(
  job: Job,
  result: TargetResult,
  sampleIndex: number,
  deps: RunDeps,
): Promise<void> {
  const challenge = job.challenges[sampleIndex];
  if (!challenge || !result.samples[sampleIndex])
    throw new Error("Invalid sample index");
  job.state = "running";
  delete job.error;
  delete job.finishedAt;
  result.state = "running";
  result.analysis = null;
  if (job.config.method === "hueprint") {
    result.hueprint = null;
    if (result.probeSamples) result.probeSamples[sampleIndex] = null;
  }
  result.error = null;
  result.samples[sampleIndex] = createQueuedSample(challenge);
  result.provenance[sampleIndex] = {
    session: "",
    requestedModel: result.target.model,
  };
  await update(deps);
  const send = sampleSender(deps);
  await collectSample(job, result, sampleIndex, deps, send);
  await scoreResult(job, result, deps.detector!, deps.signal);
  finishJob(job, deps.signal);
  await update(deps);
}
