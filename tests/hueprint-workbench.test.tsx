import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import type { Job, Sample, TargetResult } from "../src/types";
import { HuePrintWorkbench } from "../web/HuePrintResult";
import { textFor } from "../web/text";

const text = textFor("zh-Hans");

function makeSample(
  state: Sample["state"],
  overrides: Partial<Sample> = {},
): Sample {
  return {
    state,
    text: "",
    raw_text: "",
    count: 0,
    expected_count: 1,
    first_byte_ms: null,
    response_model: null,
    response_id: null,
    error: null,
    ...overrides,
  };
}

function makeJob(): Job {
  const result: TargetResult = {
    id: "target-1",
    target: { model: "vendor/model" },
    api: "chat_completions",
    state: "running",
    samples: [
      makeSample("complete", {
        text: "#112233",
        raw_text: "#112233",
        count: 1,
        first_byte_ms: 120,
      }),
      makeSample("failed", { error: "Request failed." }),
      makeSample("complete", { text: "not-a-color" }),
      makeSample("queued"),
    ],
    provenance: [
      { session: "", requestedModel: "vendor/model" },
      { session: "", requestedModel: "vendor/model" },
      { session: "", requestedModel: "vendor/model" },
      { session: "", requestedModel: "vendor/model" },
    ],
    analysis: null,
    error: null,
  };

  return {
    id: "job-1",
    createdAt: "2026-01-01T00:00:00.000Z",
    state: "running",
    config: {
      targets: [{ model: "vendor/model" }],
      method: "hueprint",
      preset: "quick",
      locale: "zh-CN",
      api: "chat_completions",
      effort: "",
      serviceTier: "default",
      strict: false,
      targetParallel: 1,
      sampleParallel: 3,
      deadlineSeconds: 60,
    },
    challenges: [
      { id: "task-1", expected_count: 1, prompt: "Prompt 1" },
      { id: "task-2", expected_count: 1, prompt: "Prompt 2" },
      { id: "task-3", expected_count: 1, prompt: "Prompt 3" },
      { id: "task-4", expected_count: 1, prompt: "Prompt 4" },
    ],
    results: [result],
    bank: { builtAt: "2026-01-01T00:00:00.000Z", sdk: "test" },
  };
}

function statusClasses(card: string): string[] {
  const classAttribute =
    card.match(/class="([^"]*\bhueprint-question-status\b[^"]*)"/)?.[1] ?? "";
  return classAttribute.split(/\s+/).filter(Boolean);
}

test("HuePrint question cards use right-side status icons without visible state labels", () => {
  const job = makeJob();
  const html = renderToStaticMarkup(
    <HuePrintWorkbench
      job={job}
      result={job.results[0]}
      t={text}
      uid="hueprint-workbench-test"
    />,
  );

  const cards =
    html.match(
      /<button[^>]*class="hueprint-question[^"]*"[^>]*>[\s\S]*?<\/button>/g,
    ) ?? [];

  expect(cards).toHaveLength(4);
  expect(html).not.toContain("hueprint-question-state");
  expect(html).not.toContain("hueprint-question-no");
  expect(
    (html.match(/class="hueprint-question-swatch(?:\s|")/g) ?? []).length,
  ).toBe(4);
  expect(html).toContain("background-color:#112233");

  const expectations = [
    {
      status: "is-valid",
      label: "第 1 题 · task-1 · 有效 · #112233",
    },
    {
      status: "is-error",
      label: "第 2 题 · task-2 · 错误",
    },
    {
      status: "is-error",
      label: "第 3 题 · task-3 · 错误",
    },
    {
      status: "is-not-generated",
      label: "第 4 题 · task-4 · 未生成",
    },
  ];

  expectations.forEach(({ status, label }, index) => {
    const card = cards[index];
    const buttonTag = card.match(/^<button[^>]*>/)?.[0] ?? "";
    const accessibleLabel = buttonTag.match(/aria-label="([^"]*)"/)?.[1] ?? "";
    const classes = statusClasses(card);

    expect(card).not.toContain("hueprint-question-no");
    expect(card).toContain("hueprint-question-swatch");
    expect(classes).toContain("hueprint-question-status");
    expect(classes).toContain(status);
    expect(card.indexOf("hueprint-question-status")).toBeGreaterThan(
      card.indexOf("hueprint-question-swatch"),
    );
    expect(accessibleLabel).toBe(label);
  });
});
