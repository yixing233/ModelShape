import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { IdleHuePrint } from "../web/HuePrintResult";
import { RunSettings, type SettingsConfig } from "../web/RunSettings";
import { textFor } from "../web/text";

const t = textFor("zh-Hans");

function renderSettings(method: SettingsConfig["method"]) {
  const config: SettingsConfig = {
    method,
    preset: "quick",
    api: "auto",
    agent: "default",
    effort: "",
    serviceTier: "default",
    strict: true,
    stream: true,
    sampleParallel: 3,
    deadlineSeconds: 300,
  };
  return renderToStaticMarkup(
    <RunSettings
      t={t}
      models={[]}
      accounts={[]}
      ready={false}
      provider="all"
      onProvider={() => {}}
      selected=""
      onSelect={() => {}}
      account=""
      onAccount={() => {}}
      config={config}
      onConfig={() => {}}
    />,
  );
}

test("RunSettings keeps both switch cells in both methods and disables strict for HuePrint", () => {
  const numericHtml = renderSettings("numeric");
  const hueprintHtml = renderSettings("hueprint");

  expect(
    numericHtml.match(/class="run-settings-switch-cell(?:\s|")/g) ?? [],
  ).toHaveLength(2);
  expect(
    hueprintHtml.match(/class="run-settings-switch-cell(?:\s|")/g) ?? [],
  ).toHaveLength(2);

  // Stream switch stays before strict switch in both methods.
  expect(numericHtml.indexOf(t.stream)).toBeLessThan(
    numericHtml.indexOf(t.strict),
  );
  expect(hueprintHtml.indexOf(t.stream)).toBeLessThan(
    hueprintHtml.indexOf(t.strict),
  );

  // Strict switch is enabled with aria-checked="true" for numeric,
  // and disabled with aria-checked="false" for hueprint.
  expect(numericHtml).toMatch(
    new RegExp(
      `aria-label="${t.strict}"[^>]*aria-checked="true"`,
    ),
  );
  expect(hueprintHtml).toMatch(
    new RegExp(
      `aria-label="${t.strict}"[^>]*aria-checked="false"[^>]*disabled`,
    ),
  );
  expect(hueprintHtml).toContain("is-disabled");
  expect(hueprintHtml).not.toContain("run-settings-hueprint-note");
});

test("RunSettings places HuePrint preset inside the method bar instead of the body", () => {
  const numericHtml = renderSettings("numeric");
  const hueprintHtml = renderSettings("hueprint");

  expect(numericHtml).not.toContain("run-settings-preset");

  const methodBarEnd = hueprintHtml.indexOf('class="run-settings-summary"');
  const bodyStart = hueprintHtml.indexOf('class="run-settings-body"');
  const presetPos = hueprintHtml.indexOf("run-settings-preset");

  expect(presetPos).toBeGreaterThan(-1);
  expect(presetPos).toBeLessThan(methodBarEnd);
  expect(presetPos).toBeLessThan(bodyStart);
});

test("IdleHuePrint renders 30 placeholders for quick and 60 for standard", () => {
  const quickHtml = renderToStaticMarkup(
    <IdleHuePrint t={t} preset="quick" />,
  );
  const standardHtml = renderToStaticMarkup(
    <IdleHuePrint t={t} preset="standard" />,
  );

  expect(
    quickHtml.match(/class="hueprint-question is-placeholder"/g) ?? [],
  ).toHaveLength(30);
  expect(
    standardHtml.match(/class="hueprint-question is-placeholder"/g) ?? [],
  ).toHaveLength(60);
});
