import type {
  Analysis,
  Api,
  Challenge,
  LoadProgress,
  Sample,
} from "../vendor/lmfpd-sdk/index.js";
import type {
  ProbeJob,
  ProbeSample,
  VerificationReport,
} from "./hueprint/index.js";

export type { Analysis, Api, Challenge, LoadProgress, Sample };

export const AGENT_PROFILES = [
  "default",
  "codex",
  "antigravity",
  "claude",
  "deepseek-harness",
] as const;
export type AgentProfile = (typeof AGENT_PROFILES)[number];

type ServiceTier = "default" | "flex" | "fast" | "ultrafast";
type ResultState = "queued" | "running" | "completed" | "failed" | "cancelled";
type JobState = ResultState | "interrupted";

export interface Model {
  id: string;
  name: string;
  provider: string;
  efforts: string[];
  nativeEndpoints: string[];
}

export interface Account {
  id: string;
  name: string;
  provider: string;
}

export interface Target {
  model: string;
  /** Account identifier used to pin sampling to a catalog seat. */
  account?: string;
  /** Display name reported by the catalog for the pinned account. */
  accountName?: string;
}

export interface RunConfig {
  targets: Target[];
  /** Detection strategy. Historical runs without this field use numeric. */
  method?: "numeric" | "hueprint";
  /** HuePrint sampling budget. Ignored for numeric runs. */
  preset?: "quick" | "standard";
  /** Language used by HuePrint prompts and report text. */
  locale?: "zh-CN" | "en-US";
  /** Shared account pin when every target resolves to the same account. */
  account?: string;
  accountName?: string;
  api: Api | "auto";
  effort: string;
  serviceTier: ServiceTier;
  strict: boolean;
  /** Stream sample responses; defaults to true when omitted. */
  stream?: boolean;
  /** Header profile applied to sample requests; defaults to 'default' when omitted. */
  agent?: AgentProfile;
  targetParallel: number;
  sampleParallel: number;
  deadlineSeconds: number;
}

export interface Provenance {
  session: string;
  requestedModel: string;
  provider?: string;
  model?: string;
  route?: unknown;
  routeError?: string;
  mismatch?: boolean;
  streamNormalization?: "chat-done-after-stop";
}

export interface TargetResult {
  id: string;
  target: Target;
  api: Api;
  state: ResultState;
  samples: Sample[];
  provenance: Provenance[];
  analysis: Analysis | null;
  /** HuePrint verification report, populated for HuePrint runs. */
  hueprint?: VerificationReport | null;
  /** Parsed HuePrint response metadata for each corresponding sample. */
  probeSamples?: (ProbeSample | null)[];
  error: string | null;
}

export interface Job {
  id: string;
  createdAt: string;
  finishedAt?: string;
  state: JobState;
  config: RunConfig;
  challenges: (Challenge & { probe?: ProbeJob })[];
  results: TargetResult[];
  bank: { builtAt: string; sdk: string };
  error?: string;
  demo?: boolean;
}

export interface BankStatus {
  state: "missing" | "cached" | "ready";
}

export type BankDownload =
  | { state: "idle" }
  | ({ state: "running" } & LoadProgress)
  | { state: "completed" }
  | { state: "failed"; error: string };

export interface BankModelRef {
  id: string;
  name: string;
  family?: string;
}

export interface BankUpdateDiff {
  previousBuiltAt?: string;
  builtAt: string;
  added: BankModelRef[];
  updated: BankModelRef[];
  removed?: BankModelRef[];
}

export type BankUpdate =
  | { state: "idle" }
  | { state: "checking" }
  | {
      state: "up-to-date";
      checkedAt: string;
      remote?: {
        builtAt: string;
        modelCount?: number;
        added?: BankModelRef[];
        updated?: BankModelRef[];
        removed?: BankModelRef[];
        recentModels?: BankModelRef[];
      };
    }
  | {
      state: "available";
      checkedAt: string;
      remote: {
        builtAt: string;
        modelCount?: number;
        added?: BankModelRef[];
        updated?: BankModelRef[];
        removed?: BankModelRef[];
        recentModels?: BankModelRef[];
      };
    }
  | { state: "failed"; checkedAt: string; error: string };

export interface Bootstrap {
  version: string;
  demo: boolean;
  models: Model[];
  accounts: Account[];
  jobs: Job[];
  bank: {
    builtAt: string;
    modelCount?: number;
    recentModels?: BankModelRef[];
    lastUpdate?: BankUpdateDiff;
  } | null;
  bankStatus: BankStatus;
  bankDownload?: BankDownload;
  bankUpdate?: BankUpdate;
  gateway: { url: string; reachable: boolean; error?: string };
  bankError?: string;
}
