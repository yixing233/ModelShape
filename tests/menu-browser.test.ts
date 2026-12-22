// The provider list must stay attached to its trigger and remain fully
// usable above the settings and sample cards, including in short frames.
// Playwright is optional, as in reauth-browser.test.ts: without it, with
// Chromium and WebKit, these tests are skipped.
import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/server";

interface Locator {
  click(): Promise<void>;
  waitFor(o?: { timeout?: number }): Promise<void>;
}
interface PwResponse {
  json(): Promise<any>;
}
interface PwRoute {
  fetch(): Promise<PwResponse>;
  fulfill(o: { response?: PwResponse; json?: unknown }): Promise<void>;
}
interface PwPage {
  goto(url: string): Promise<unknown>;
  route(url: string, handler: (r: PwRoute) => void): Promise<void>;
  getByRole(role: string, o?: { name?: string; exact?: boolean }): Locator;
  locator(selector: string): Locator;
  evaluate<T>(fn: (arg: any) => T, arg?: unknown): Promise<T>;
  close(): Promise<void>;
}
interface Browser {
  newPage(o?: {
    viewport?: { width: number; height: number };
  }): Promise<PwPage>;
  close(): Promise<void>;
}
interface Engine {
  launch(): Promise<Browser>;
}

const pw = await (async () => {
  try {
    const name = "playwright";
    return (await import(name)) as unknown as {
      chromium: Engine;
      webkit: Engine;
    };
  } catch {
    return null;
  }
})();
const engines: Array<[string, Engine]> = pw
  ? [
      ["chromium", pw.chromium],
      ["webkit", pw.webkit],
    ]
  : [];
const ready = await (async () => {
  for (const [, engine] of engines) {
    try {
      await (await engine.launch()).close();
    } catch {
      return false;
    }
  }
  return engines.length > 0;
})();
const browserTest = test.skipIf(!ready);
if (!ready)
  test.skip("provider menu: no Playwright with Chromium and WebKit here", () => {});

const uiDir = join(import.meta.dir, "..", "dist", "ui");

// the reporter's providers: long ids, more of them than the default catalog
const providers = [
  "auto",
  "workbuddy",
  "workbuddy-ai",
  "mimo",
  "raccoon",
  "commandcode-plan",
  "opencode-zen-free",
  "zhipu-coding-plan",
];
const models = providers.map((provider, i) => ({
  id: `${provider}/model-${i}`,
  name: `Model ${i}`,
  provider,
  efforts: [],
  nativeEndpoints: ["/v1/chat/completions"],
}));

// scroll: the page scrolled down first, as a phone-sized window has it
const sizes = [
  { width: 1280, height: 800, scroll: 0 },
  { width: 760, height: 720, scroll: 0 },
  { width: 420, height: 760, scroll: 0 },
  { width: 420, height: 560, scroll: 160 },
  { width: 1280, height: 480, scroll: 0 },
];

type Problem = string;

// every option, scrolled into the list's view when the list scrolls, lies
// inside the window and is what the pointer hits at its centre, and its
// label isn't cut
function check(): { problems: Problem[]; count: number } {
  const problems: Problem[] = [];
  const list = document.querySelector<HTMLElement>(
    '[role="listbox"][aria-label="Provider"]',
  );
  if (!list || list.hidden) return { problems: ["no open listbox"], count: 0 };
  const vw = document.documentElement.clientWidth;
  const vh = document.documentElement.clientHeight;
  // it hangs from its trigger, below or above it
  const tr = document
    .querySelector('button[aria-label="Provider"]')!
    .getBoundingClientRect();
  const trigger = document.querySelector<HTMLButtonElement>(
    'button[aria-label="Provider"]',
  )!;
  const chevron = trigger.querySelector<SVGSVGElement>(".app-menu-chevron svg");
  if (!chevron) problems.push("provider trigger does not use an icon chevron");
  else if (chevron.getBoundingClientRect().width < 8)
    problems.push("provider trigger chevron has no visible size");
  const at = list.getBoundingClientRect();
  if (Math.abs(at.top - tr.bottom) > 8 && Math.abs(tr.top - at.bottom) > 8)
    problems.push(
      `not at its trigger: list ${Math.round(at.top)}–${Math.round(at.bottom)}, trigger ${Math.round(tr.top)}–${Math.round(tr.bottom)}`,
    );
  // it opens on the side with room: not squeezed into a sliver it scrolls in
  if (list.clientHeight < Math.min(list.scrollHeight, 200))
    problems.push(
      `squeezed to ${list.clientHeight}px of ${list.scrollHeight}px`,
    );
  const options = Array.from(
    list.querySelectorAll<HTMLElement>('[role="option"]'),
  );
  const selectedOption = options.find(
    (option) => option.getAttribute("aria-selected") === "true",
  );
  if (!selectedOption?.querySelector(".app-menu-option-check svg"))
    problems.push(
      "the selected provider option does not use an icon checkmark",
    );
  for (const option of options) {
    const lr = list.getBoundingClientRect();
    let r = option.getBoundingClientRect();
    if (r.top < lr.top) list.scrollTop -= lr.top - r.top + 4;
    else if (r.bottom > lr.bottom) list.scrollTop += r.bottom - lr.bottom + 4;
    r = option.getBoundingClientRect();
    const name = option.textContent?.trim() || "?";
    if (r.width < 1 || r.height < 1) problems.push(`${name}: no size`);
    if (r.left < 0 || r.top < 0 || r.right > vw || r.bottom > vh)
      problems.push(
        `${name}: ${Math.round(r.left)},${Math.round(r.top)} → ${Math.round(r.right)},${Math.round(r.bottom)} outside ${vw}×${vh}`,
      );
    for (const [x, y] of [
      [r.left + r.width / 2, r.top + r.height / 2],
      [r.left + 2, r.top + r.height / 2],
      [r.right - 2, r.top + r.height / 2],
    ] as const) {
      const hit = document.elementFromPoint(x, y);
      if (!hit || !option.contains(hit))
        problems.push(
          `${name}: at ${Math.round(x)},${Math.round(y)} the top is ${hit ? `${hit.tagName}.${hit.className}` : "nothing"}`,
        );
    }
    const label = option.querySelector<HTMLElement>("span");
    if (label && label.scrollWidth > label.clientWidth + 1)
      problems.push(`${name}: label cut`);
  }
  return { problems, count: options.length };
}

function layout() {
  const trigger = document
    .querySelector('button[aria-label="Provider"]')!
    .getBoundingClientRect();
  const panel = document
    .querySelector('main[role="tabpanel"]')!
    .getBoundingClientRect();
  const scroller = document.scrollingElement!;
  return {
    trigger: [trigger.left, trigger.top, trigger.width, trigger.height].map(
      Math.round,
    ),
    panel: [panel.left, panel.top, panel.width, panel.height].map(Math.round),
    scroll: [scroller.scrollTop, document.body.scrollTop, window.scrollY],
  };
}

for (const [name, engine] of engines) {
  browserTest(
    `${name}: the provider menu shows whole above the cards beside it`,
    async () => {
      const dir = await mkdtemp(join(tmpdir(), "fingerprint-menu-"));
      const gateway = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch: () => Response.json({ data: [] }),
      });
      const service = await startServer({
        port: 0,
        dataDir: dir,
        uiDir,
        gateway: `http://127.0.0.1:${gateway.port}`,
      });
      const browser = await engine.launch();
      const failures: string[] = [];
      try {
        for (const size of sizes) {
          const { scroll, ...viewport } = size;
          const page = await browser.newPage({ viewport });
          await page.route("**/api/bootstrap", async (route) => {
            const response = await route.fetch();
            const body = await response.json();
            await route.fulfill({ response, json: { ...body, models } });
          });
          await page.goto(`http://127.0.0.1:${service.port}/?lang=en`);
          await page
            .locator('button[aria-label="Provider"]:enabled')
            .waitFor({ timeout: 15_000 });
          await page.evaluate(
            (y: number) => document.scrollingElement!.scrollTo(0, y),
            scroll,
          );
          const before = await page.evaluate(layout);
          await page
            .getByRole("button", { name: "Provider", exact: true })
            .click();
          await page
            .locator('[role="listbox"][aria-label="Provider"]:not([hidden])')
            .waitFor({
              timeout: 5_000,
            });
          const { problems, count } = await page.evaluate(check);
          expect(count).toBe(providers.length + 1);
          const after = await page.evaluate(layout);
          if (JSON.stringify(after) !== JSON.stringify(before))
            problems.push(
              `the page moved: ${JSON.stringify(before)} → ${JSON.stringify(after)}`,
            );
          for (const p of problems)
            failures.push(`${size.width}×${size.height}+${scroll} ${p}`);
          if (size.width === 1280 && size.height === 800 && scroll === 0) {
            await page
              .getByRole("button", { name: "Model", exact: true })
              .click();
            await page
              .locator('[role="radiogroup"][aria-label="Model"]')
              .waitFor({ timeout: 5_000 });
            const modelProviders = await page.evaluate(() =>
              Array.from(
                document.querySelectorAll(".run-settings-model-provider"),
                (badge) => badge.textContent?.trim() || "",
              ),
            );
            expect(modelProviders).toEqual(
              [...providers].sort((left, right) => left.localeCompare(right)),
            );
          }
          await page.close();
        }
      } finally {
        await browser.close();
        await service.close();
        gateway.stop(true);
        await rm(dir, { recursive: true, force: true });
      }
      expect(failures).toEqual([]);
    },
    120_000,
  );
}
