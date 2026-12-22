import type { Locale } from "./locale";

export type Text = {
  locale: Locale;
  appName: string;
  appDescription: string;
  detect: string;
  history: string;
  about: string;
  settings: string;
  method: string;
  methodNumeric: string;
  methodHueprint: string;
  preset: string;
  presetQuick: string;
  presetStandard: string;
  builtinColorLibrary: string;
  hueprintIdleBody: string;
  ready: string;
  offline: string;
  start: string;
  cancel: string;
  search: string;
  selected: string;
  noModels: string;
  provider: string;
  model: string;
  account: string;
  protocol: string;
  agent: string;
  effort: string;
  tier: string;
  strict: string;
  stream: string;
  targetParallel: string;
  sampleParallel: string;
  deadline: string;
  estimated: string;
  live: string;
  results: string;
  candidates: string;
  details: string;
  export: string;
  demo: string;
  clear: string;
  completed: string;
  running: string;
  failed: string;
  queued: string;
  cancelled: string;
};
const zh: Text = {
  locale: "zh-Hans",
  appName: "ModelShape",
  appDescription:
    "通过 Magpie 网关采样模型回答，可用 Dubias 数字指纹或 ModelPrism HuePrint 光谱指纹比对，查看候选排名并保存本地历史、导出 JSON。",
  detect: "指纹检测",
  history: "检测历史",
  about: "关于",
  settings: "运行设置",
  method: "检测方法",
  methodNumeric: "数字指纹",
  methodHueprint: "光谱指纹",
  preset: "HuePrint 预设",
  presetQuick: "快速 · 30 次请求（英文）",
  presetStandard: "标准 · 60 次请求（中英文）",
  builtinColorLibrary: "内置光谱参考库",
  hueprintIdleBody:
    "发送 HuePrint 光谱题，并与内置光谱参考样本比对，识别模型替换、降级与漂移。",
  ready: "服务已连接",
  offline: "服务离线",
  start: "开始检测",
  cancel: "取消任务",
  search: "搜索模型",
  selected: "已选择",
  noModels: "暂无可用模型",
  provider: "提供商",
  model: "模型",
  account: "账号",
  protocol: "协议",
  agent: "Agent 配置",
  effort: "推理强度",
  tier: "服务等级",
  strict: "完整样本",
  stream: "流式输出",
  targetParallel: "模型并行",
  sampleParallel: "样本并行",
  deadline: "超时（秒）",
  estimated: "预计请求",
  live: "实时进度",
  results: "检测结果",
  candidates: "候选排名",
  details: "样本详情",
  export: "导出 JSON",
  demo: "示例数据",
  clear: "清空选择",
  completed: "已完成",
  running: "运行中",
  failed: "失败",
  queued: "排队中",
  cancelled: "已取消",
};
const zhHant: Text = {
  locale: "zh-Hant",
  appName: "ModelShape",
  appDescription:
    "透過 Magpie 閘道取樣模型回答，可用 Dubias 數字指紋或 ModelPrism HuePrint 光譜指紋比對，檢視候選排名並儲存本機歷史、匯出 JSON。",
  detect: "指紋檢測",
  history: "檢測歷史",
  about: "關於",
  settings: "執行設定",
  method: "檢測方法",
  methodNumeric: "數字指紋",
  methodHueprint: "光譜指紋",
  preset: "HuePrint 預設",
  presetQuick: "快速 · 30 次請求（英文）",
  presetStandard: "標準 · 60 次請求（中英文）",
  builtinColorLibrary: "內建色彩參考庫",
  hueprintIdleBody:
    "傳送色彩選擇題，並與內建色彩參考樣本比對，辨識模型替換、降級與漂移。",
  ready: "服務已連線",
  offline: "服務離線",
  start: "開始檢測",
  cancel: "取消任務",
  search: "搜尋模型",
  selected: "已選擇",
  noModels: "暫無可用模型",
  provider: "提供者",
  model: "模型",
  account: "帳號",
  protocol: "協定",
  agent: "Agent 設定",
  effort: "推理強度",
  tier: "服務等級",
  strict: "完整樣本",
  stream: "串流輸出",
  targetParallel: "模型並行",
  sampleParallel: "樣本並行",
  deadline: "逾時（秒）",
  estimated: "預計請求",
  live: "即時進度",
  results: "檢測結果",
  candidates: "候選排名",
  details: "樣本詳情",
  export: "匯出 JSON",
  demo: "示例資料",
  clear: "清除選擇",
  completed: "已完成",
  running: "執行中",
  failed: "失敗",
  queued: "排隊中",
  cancelled: "已取消",
};
const en: Text = {
  locale: "en",
  appName: "ModelShape",
  appDescription:
    "Sample model responses through Magpie, compare Dubias numeric fingerprints or ModelPrism HuePrint spectral fingerprints, and review candidate rankings with local history and JSON export.",
  detect: "Fingerprint",
  history: "History",
  about: "About",
  settings: "Run settings",
  method: "Detection method",
  methodNumeric: "Numeric fingerprint",
  methodHueprint: "ModelPrism HuePrint",
  preset: "HuePrint preset",
  presetQuick: "Quick · 30 requests (English)",
  presetStandard: "Standard · 60 requests (Chinese & English)",
  builtinColorLibrary: "Built-in spectral reference library",
  hueprintIdleBody:
    "Send HuePrint spectral prompts and compare them with the built-in spectral reference samples to identify swaps, downgrades, and drift.",
  ready: "Service connected",
  offline: "Service offline",
  start: "Start detection",
  cancel: "Cancel job",
  search: "Search models",
  selected: "selected",
  noModels: "No models available",
  provider: "Provider",
  model: "Model",
  account: "Account",
  protocol: "Protocol",
  agent: "Agent profile",
  effort: "Reasoning effort",
  tier: "Service tier",
  strict: "Complete samples",
  stream: "Streaming",
  targetParallel: "Model parallelism",
  sampleParallel: "Sample parallelism",
  deadline: "Deadline (sec)",
  estimated: "Estimated requests",
  live: "Live progress",
  results: "Results",
  candidates: "Candidate ranking",
  details: "Sample details",
  export: "Export JSON",
  demo: "Demo data",
  clear: "Clear selection",
  completed: "Completed",
  running: "Running",
  failed: "Failed",
  queued: "Queued",
  cancelled: "Cancelled",
};

export const terminal = (state: string) =>
  !["queued", "running"].includes(state);
export const integerInRange = (value: unknown, min: number, max: number) =>
  Number.isInteger(Number(value)) &&
  Number(value) >= min &&
  Number(value) <= max;
export const stateLabel = (t: Text, state: string) =>
  ({
    completed: t.completed,
    running: t.running,
    failed: t.failed,
    queued: t.queued,
    cancelled: t.cancelled,
    interrupted:
      t.locale === "en"
        ? "Interrupted"
        : t.locale === "zh-Hant"
          ? "已中斷"
          : "已中断",
    scored:
      t.locale === "en"
        ? "Scored"
        : t.locale === "zh-Hant"
          ? "已評分"
          : "已评分",
    partial:
      t.locale === "en"
        ? "Partial"
        : t.locale === "zh-Hant"
          ? "部分樣本"
          : "部分样本",
    unscorable:
      t.locale === "en"
        ? "Unscorable"
        : t.locale === "zh-Hant"
          ? "不可評分"
          : "不可评分",
    not_model:
      t.locale === "en"
        ? "Unexpected sequence"
        : t.locale === "zh-Hant"
          ? "序列不符合檢測假設"
          : "序列不符合检测假设",
    complete:
      t.locale === "en" ? "Complete" : t.locale === "zh-Hant" ? "完成" : "完成",
    truncated:
      t.locale === "en"
        ? "Truncated"
        : t.locale === "zh-Hant"
          ? "已截斷"
          : "已截断",
    waiting:
      t.locale === "en"
        ? "Waiting"
        : t.locale === "zh-Hant"
          ? "等待回應"
          : "等待响应",
    streaming:
      t.locale === "en"
        ? "Streaming"
        : t.locale === "zh-Hant"
          ? "接收中"
          : "接收中",
  })[state] || state;
export const localize = (
  t: Text,
  hans: string,
  hant: string,
  english: string,
) => (t.locale === "en" ? english : t.locale === "zh-Hant" ? hant : hans);

export type AgentProfile =
  "default" | "codex" | "antigravity" | "claude" | "deepseek-harness";

export const agentProfileLabel = (t: Text, agent?: string) => {
  switch (agent ?? "default") {
    case "default":
      return localize(t, "自动", "自動", "Auto");
    case "codex":
      return "Codex";
    case "antigravity":
      return "Antigravity";
    case "claude":
      return "Claude";
    case "deepseek-harness":
      return "DeepSeek Harness";
    default:
      return agent ?? localize(t, "自动", "自動", "Auto");
  }
};

export const textFor = (lang: Locale) =>
  lang === "en" ? en : lang === "zh-Hant" ? zhHant : zh;

export const hueprintRequestCount = (preset?: string) =>
  preset === "standard" ? 60 : 30;

export const hueprintLocale = (t: Text): "zh-CN" | "en-US" =>
  t.locale === "en" ? "en-US" : "zh-CN";

export const hueprintPresetLabel = (t: Text, preset?: string) =>
  preset === "standard" ? t.presetStandard : t.presetQuick;

export const methodLabel = (t: Text, method?: string) =>
  method === "hueprint" ? t.methodHueprint : t.methodNumeric;
