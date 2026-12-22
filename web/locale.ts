export type Locale = "en" | "zh-Hans" | "zh-Hant";

const TRADITIONAL_REGIONS = new Set(["tw", "hk", "mo"]);

function subtagsFrom(value?: string): string[] {
  if (typeof value !== "string") return [];
  return value.toLowerCase().replaceAll("_", "-").split("-").filter(Boolean);
}

/** English is the fallback; Chinese scripts take precedence over regions. */
export function localeFor(value?: string): Locale {
  const [language, ...subtags] = subtagsFrom(value);
  if (language !== "zh") return "en";

  if (subtags.includes("hans")) return "zh-Hans";
  if (
    subtags.includes("hant") ||
    subtags.some((subtag) => TRADITIONAL_REGIONS.has(subtag))
  ) {
    return "zh-Hant";
  }
  return "zh-Hans";
}
