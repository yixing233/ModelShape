type BrandIcon = {
  name: string;
  src: string;
  monochrome?: boolean;
};

const iconUrl = (file: string) =>
  new URL(`./vendor/provider-icons/${file}`, import.meta.url).href;

const brandIcons: Record<string, BrandIcon> = {
  anthropic: { name: "Anthropic", src: iconUrl("claude-color.svg") },
  openai: { name: "OpenAI", src: iconUrl("openai.svg"), monochrome: true },
  gemma: { name: "Gemma", src: iconUrl("gemma-color.svg") },
  google: { name: "Google", src: iconUrl("gemini-color.svg") },
  deepseek: { name: "DeepSeek", src: iconUrl("deepseek-color.svg") },
  xai: { name: "xAI", src: iconUrl("grok.svg"), monochrome: true },
  kimi: { name: "Kimi", src: iconUrl("kimi.svg"), monochrome: true },
  zhipu: { name: "Zhipu GLM", src: iconUrl("zhipu-color.svg") },
  qwen: { name: "Qwen", src: iconUrl("qwen-color.svg") },
  mistral: { name: "Mistral AI", src: iconUrl("mistral-color.svg") },
  minimax: { name: "MiniMax", src: iconUrl("minimax-color.svg") },
  xiaomi: {
    name: "Xiaomi MiMo",
    src: iconUrl("xiaomimimo.svg"),
    monochrome: true,
  },
  stepfun: {
    name: "StepFun",
    src: iconUrl("stepfun-color.svg"),
    monochrome: true,
  },
  hunyuan: { name: "Tencent Hunyuan", src: iconUrl("hunyuan-color.svg") },
  doubao: { name: "Doubao", src: iconUrl("doubao-color.svg") },
  bytedance: { name: "ByteDance Seed", src: iconUrl("bytedance-color.svg") },
  nova: { name: "Amazon Nova", src: iconUrl("nova-color.svg") },
  aws: { name: "Amazon", src: iconUrl("aws.svg"), monochrome: true },
  meta: { name: "Meta", src: iconUrl("meta-color.svg") },
  cohere: { name: "Cohere", src: iconUrl("cohere-color.svg") },
  nvidia: { name: "NVIDIA", src: iconUrl("nvidia-color.svg") },
  microsoft: { name: "Microsoft", src: iconUrl("microsoft-color.svg") },
  baidu: { name: "Baidu", src: iconUrl("baidu-color.svg") },
  perplexity: { name: "Perplexity", src: iconUrl("perplexity-color.svg") },
  upstage: { name: "Upstage", src: iconUrl("upstage-color.svg") },
  liquid: { name: "Liquid", src: iconUrl("liquid.svg"), monochrome: true },
  longcat: { name: "LongCat", src: iconUrl("longcat.svg"), monochrome: true },
  reka: { name: "Reka", src: iconUrl("reka.svg"), monochrome: true },
  ai21: { name: "AI21", src: iconUrl("ai21.svg"), monochrome: true },
  yi: { name: "01.AI Yi", src: iconUrl("yi.svg"), monochrome: true },
  internlm: { name: "InternLM", src: iconUrl("internlm-color.svg") },
  baichuan: { name: "Baichuan", src: iconUrl("baichuan-color.svg") },
  nousresearch: {
    name: "Nous Research",
    src: iconUrl("nousresearch.svg"),
    monochrome: true,
  },
  huawei: { name: "Huawei", src: iconUrl("huawei-color.svg") },
  fireworks: { name: "Fireworks AI", src: iconUrl("fireworks-color.svg") },
  cerebras: {
    name: "Cerebras",
    src: iconUrl("cerebras.svg"),
    monochrome: true,
  },
  huggingface: { name: "Hugging Face", src: iconUrl("huggingface-color.svg") },
};

const MATCHERS: Array<[RegExp, string]> = [
  [/claude|anthropic/, "anthropic"],
  [/openai|chatgpt|codex|(?:^|[\s/_-])(?:gpt|o[134])(?:[\s._/-]|\d|$)/, "openai"],
  [/gemma/, "gemma"],
  [/gemini|google|deepmind/, "google"],
  [/deepseek/, "deepseek"],
  [/grok|(?:^|[\s/_-])xai(?:$|[\s._/-])/, "xai"],
  [/kimi|moonshot/, "kimi"],
  [/(?:^|[\s/_-])glm(?:$|[\s._/-]|\d)|chatglm|zhipu|(?:^|[\s/_-])zai(?:$|[\s._/-])/, "zhipu"],
  [/qwen|qwq|qvq|alibaba/, "qwen"],
  [/mistral|codestral|devstral|magistral|mixtral|pixtral|ministral/, "mistral"],
  [/minimax|abab/, "minimax"],
  [/mimo|xiaomi/, "xiaomi"],
  [/stepfun|(?:^|[\s/_-])step(?:[\s._/-]|\d|$)/, "stepfun"],
  [/hunyuan|tencent|(?:^|[\s/_-])hy\d/, "hunyuan"],
  [/doubao/, "doubao"],
  [/bytedance|(?:^|[\s/_-])seed(?:[\s._/-]|\d|$)/, "bytedance"],
  [/(?:^|[\s/_-])nova(?:[\s._/-]|\d|$)/, "nova"],
  [/amazon|bedrock|(?:^|[\s/_-])aws(?:$|[\s._/-])|(?:^|[\s/_-])ergo(?:[\s._/-]|\d|$)/, "aws"],
  [/meta|llama|(?:^|[\s/_-])muse(?:[\s._/-]|\d|$)/, "meta"],
  [/cohere|(?:^|[\s/_-])command(?:[\s._/-]|\d|$)/, "cohere"],
  [/nvidia|nemotron/, "nvidia"],
  [/microsoft|(?:^|[\s/_-])phi(?:[\s._/-]|\d)|(?:^|[\s/_-])mai(?:[\s._/-]|\d)/, "microsoft"],
  [/baidu|ernie|wenxin/, "baidu"],
  [/perplexity|(?:^|[\s/_-])sonar(?:[\s._/-]|\d|$)/, "perplexity"],
  [/upstage|(?:^|[\s/_-])solar(?:[\s._/-]|\d|$)/, "upstage"],
  [/liquid|(?:^|[\s/_-])lfm(?:[\s._/-]|\d|$)/, "liquid"],
  [/longcat/, "longcat"],
  [/reka/, "reka"],
  [/ai21|jamba/, "ai21"],
  [/01-ai|zeroone|(?:^|[\s/_-])yi(?:[\s._/-]|\d)/, "yi"],
  [/internlm/, "internlm"],
  [/baichuan/, "baichuan"],
  [/nous|hermes/, "nousresearch"],
  [/huawei|pangu/, "huawei"],
  [/fireworks/, "fireworks"],
  [/cerebras/, "cerebras"],
  [/huggingface/, "huggingface"],
];

function matchVendor(text: string): BrandIcon | null {
  const normalized = text.trim().toLowerCase();
  if (!normalized) return null;
  for (const [pattern, key] of MATCHERS) {
    if (pattern.test(normalized)) return brandIcons[key];
  }
  return null;
}

export function vendorFor(family: string, model: string): BrandIcon | null {
  const trimmedModel = model.trim();
  const modelTail = trimmedModel.includes("/")
    ? trimmedModel.slice(trimmedModel.lastIndexOf("/") + 1)
    : trimmedModel;
  return matchVendor(modelTail) || matchVendor(trimmedModel) || matchVendor(family);
}

export function VendorMark({
  family,
  model,
  size = 15,
  fallback = true,
}: {
  family: string;
  model: string;
  size?: number;
  fallback?: boolean;
}) {
  const vendor = vendorFor(family, model);
  const dimension = size === 15 ? undefined : { width: size, height: size };
  if (vendor) {
    if (vendor.monochrome) {
      const maskUrl = `url(${JSON.stringify(vendor.src)})`;
      return (
        <span
          className="fingerprint-vendor-icon"
          style={dimension}
          role="img"
          aria-label={vendor.name}
        >
          <span
            className="fingerprint-vendor-mask"
            style={{
              maskImage: maskUrl,
              WebkitMaskImage: maskUrl,
            }}
            aria-hidden="true"
          />
        </span>
      );
    }
    return (
      <span
        className="fingerprint-vendor-icon"
        style={dimension}
        role="img"
        aria-label={vendor.name}
      >
        <img src={vendor.src} width={size} height={size} alt="" />
      </span>
    );
  }
  if (!fallback) return null;

  const label = family || model.split("/")[0] || "Model";
  return (
    <span
      className="fingerprint-vendor-fallback"
      style={dimension}
      role="img"
      aria-label={label}
      title={label}
    >
      {label.slice(0, 1).toUpperCase()}
    </span>
  );
}
