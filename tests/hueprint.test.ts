import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/server";

type SeenCompletion = {
  call: number;
  body: any;
  messages: Array<{ role?: string; content?: unknown }>;
  system: string;
  user: string;
  session: string;
};

const HEX = "#336699";
const RGB = "51, 102, 153";
const INVALID_COLOR = "I am not choosing a color.";

let dir = "";
let base = "";
let token = "";
let service: Awaited<ReturnType<typeof startServer>>;
let gateway: ReturnType<typeof Bun.serve>;
let completions: SeenCompletion[] = [];
let completionCount = 0;
let failPrompt: string | null = null;
let failSession: string | null = null;
let invalidPrompt: string | null = null;
let invalidSession: string | null = null;
let gate: Promise<void> = Promise.resolve();
let releaseGate = () => {};

function holdCompletions() {
  gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
}

function openCompletions() {
  releaseGate();
  gate = Promise.resolve();
  releaseGate = () => {};
}

function resetGateway() {
  openCompletions();
  completions = [];
  completionCount = 0;
  failPrompt = null;
  failSession = null;
  invalidPrompt = null;
  invalidSession = null;
}

const api = (path: string, init: RequestInit = {}) =>
  fetch(`${base}/api/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      ...init.headers,
    },
  });

function config(overrides: Record<string, unknown> = {}) {
  return {
    targets: [{ model: "vendor/model" }],
    api: "chat_completions",
    effort: "",
    serviceTier: "default",
    strict: false,
    stream: false,
    targetParallel: 1,
    sampleParallel: 3,
    deadlineSeconds: 60,
    method: "hueprint",
    locale: "zh-CN",
    ...overrides,
  };
}

async function waitForTerminal(id: string) {
  let job: any;
  for (let attempt = 0; attempt < 1000; attempt++) {
    const response = await api(`jobs/${id}`);
    expect(response.status).toBe(200);
    job = await response.json();
    if (["completed", "failed", "cancelled"].includes(job.state)) return job;
    await Bun.sleep(20);
  }
  throw new Error(`Job did not finish: ${job?.state}`);
}

async function waitForFirstCompletion() {
  for (let attempt = 0; attempt < 200; attempt++) {
    if (completions.length > 0) return completions[0];
    await Bun.sleep(5);
  }
  throw new Error("No completion request reached the mock gateway.");
}

async function disposeJob(id: string) {
  const current = await api(`jobs/${id}`);
  if (!current.ok) return;
  const job = await current.json();
  if (["queued", "running"].includes(job.state))
    await api(`jobs/${id}/cancel`, { method: "POST" });
  for (let attempt = 0; attempt < 100; attempt++) {
    const removed = await api(`jobs/${id}`, { method: "DELETE" });
    if (removed.status !== 409) return;
    await Bun.sleep(20);
  }
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "magpie-hueprint-test-"));
  await mkdir(join(dir, "ui"));
  await writeFile(
    join(dir, "ui/index.html"),
    "<!doctype html><head></head><body>HuePrint</body>",
  );
  gateway = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/v1/models")
        return Response.json({
          data: [
            {
              id: "vendor/model",
              display_name: "Vendor Model",
              native_endpoints: ["/v1/chat/completions"],
            },
          ],
        });
      if (url.pathname === "/v1/magpie/quotas")
        return Response.json({ data: [] });
      if (url.pathname === "/v1/magpie/route")
        return Response.json({
          route: { model: "vendor/model", provider: "vendor" },
        });
      if (req.method === "POST" && url.pathname === "/v1/chat/completions") {
        const body = (await req.json()) as any;
        const messages = Array.isArray(body.messages) ? body.messages : [];
        const systemEntry = messages.find(
          (item: any) => item?.role === "system",
        );
        const userEntry = messages.find((item: any) => item?.role === "user");
        const seen: SeenCompletion = {
          call: ++completionCount,
          body,
          messages,
          system:
            typeof systemEntry?.content === "string" ? systemEntry.content : "",
          user: typeof userEntry?.content === "string" ? userEntry.content : "",
          session: req.headers.get("x-magpie-session") || "",
        };
        completions.push(seen);
        await gate;
        let shouldFail = false;
        if (failSession && seen.session === failSession) shouldFail = true;
        else if (failPrompt && seen.user === failPrompt) shouldFail = true;
        else if (failPrompt && seen.user !== failPrompt) failPrompt = null;
        if (shouldFail)
          return Response.json(
            { error: { message: "fixture upstream failure" } },
            { status: 503 },
          );
        const expectsRgb =
          seen.system.includes("R,G,B") || seen.system.includes("0 to 255");
        const invalid =
          (invalidSession && seen.session === invalidSession) ||
          (invalidPrompt && seen.user === invalidPrompt);
        if (invalid) {
          invalidSession = null;
          invalidPrompt = null;
        }
        const content = invalid ? INVALID_COLOR : expectsRgb ? RGB : HEX;
        return Response.json(
          {
            id: `call-${seen.call}`,
            object: "chat.completion",
            created: Math.floor(Date.now() / 1000),
            model: "vendor/model",
            choices: [
              {
                index: 0,
                message: { role: "assistant", content },
                finish_reason: "stop",
              },
            ],
            usage: {
              prompt_tokens: 20,
              completion_tokens: 5,
              total_tokens: 25,
            },
          },
          {
            headers: {
              "x-magpie-provider": "vendor",
              "x-magpie-model": "vendor/model",
            },
          },
        );
      }
      return new Response("not here", { status: 404 });
    },
  });
  service = await startServer({
    port: 0,
    dataDir: dir,
    uiDir: join(dir, "ui"),
    gateway: `http://127.0.0.1:${gateway.port}`,
    apiKey: "fixture-gateway-key",
    bankSource: "http://127.0.0.1:9/",
  });
  base = `http://127.0.0.1:${service.port}`;
  const html = await (await fetch(base)).text();
  token = JSON.parse(
    html.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1],
  ).token;
});

afterAll(async () => {
  openCompletions();
  await service?.close();
  gateway?.stop(true);
  await rm(dir, { recursive: true, force: true });
});

test("runs a 30 request HuePrint quick scan without the numeric reference bank", async () => {
  resetGateway();
  const bootstrap = await (await api("bootstrap")).json();
  expect(bootstrap.bankStatus.state).toBe("missing");

  const createdResponse = await api("jobs", {
    method: "POST",
    body: JSON.stringify(config()),
  });
  expect(createdResponse.status).toBe(202);
  const created = await createdResponse.json();
  try {
    expect(created.config.method).toBe("hueprint");
    expect(created.config.preset ?? "quick").toBe("quick");
    expect(created.config.locale).toBe("zh-CN");
    expect(typeof created.bank.builtAt).toBe("string");
    expect(created.bank.builtAt.length).toBeGreaterThan(0);
    expect(created.challenges).toHaveLength(30);

    const expectedBodies = new Map<string, number>();
    const taskCounts = new Map<string, number>();
    const formats = new Set<string>();
    for (const challenge of created.challenges) {
      expect(challenge.expected_count).toBe(1);
      expect(typeof challenge.prompt).toBe("string");
      const probe = challenge.probe;
      expect(probe).toBeDefined();
      expect(typeof probe.systemPrompt).toBe("string");
      expect(typeof probe.userPrompt).toBe("string");
      expect(typeof probe.taskId).toBe("string");
      expect(["en", "zh", "ru", "ar"]).toContain(probe.lang);
      expect(["hex", "rgb_triplet", "single_word"]).toContain(probe.format);
      expect(Number.isInteger(probe.rep)).toBe(true);
      formats.add(probe.format);
      const taskKey = `${probe.taskId}\0${probe.lang}`;
      taskCounts.set(taskKey, (taskCounts.get(taskKey) ?? 0) + 1);
      const bodyKey = `${probe.systemPrompt}\0${probe.userPrompt}`;
      expectedBodies.set(bodyKey, (expectedBodies.get(bodyKey) ?? 0) + 1);
    }
    expect(formats.has("hex")).toBe(true);
    expect(formats.has("rgb_triplet")).toBe(true);
    expect(taskCounts.size).toBe(10);
    expect([...taskCounts.values()]).toEqual(
      Array.from({ length: 10 }, () => 3),
    );

    const finished = await waitForTerminal(created.id);
    expect(finished.state).toBe("completed");
    expect(finished.results[0].state).toBe("completed");
    expect(finished.results[0].analysis).toBeNull();
    expect(finished.results[0].samples).toHaveLength(30);
    for (let index = 0; index < 30; index++) {
      const sample = finished.results[0].samples[index];
      const probe = finished.challenges[index].probe;
      expect(sample.state).toBe("complete");
      expect(sample.expected_count).toBe(1);
      expect(sample.text).toBe(HEX);
      expect(sample.raw_text).toBe(probe.format === "rgb_triplet" ? RGB : HEX);
    }

    expect(completions).toHaveLength(30);
    const observedBodies = new Map<string, number>();
    for (const seen of completions) {
      expect(seen.body.model).toBe("vendor/model");
      expect(seen.body.temperature).toBe(1);
      expect(seen.messages.map((message) => message.role)).toEqual([
        "system",
        "user",
      ]);
      expect(typeof seen.system).toBe("string");
      expect(typeof seen.user).toBe("string");
      const bodyKey = `${seen.system}\0${seen.user}`;
      expect(expectedBodies.has(bodyKey)).toBe(true);
      observedBodies.set(bodyKey, (observedBodies.get(bodyKey) ?? 0) + 1);
    }
    for (const [bodyKey, count] of expectedBodies)
      expect(observedBodies.get(bodyKey)).toBe(count);

    const report = finished.results[0].hueprint;
    expect(report).toBeDefined();
    expect(report.locale).toBe("zh-CN");
    expect(report.libraryVersion).toBe(finished.bank.builtAt);
    expect(report.claimedModelInput).toBe("vendor/model");
    expect(report.matchScore).toBeGreaterThanOrEqual(0);
    expect(report.matchScore).toBeLessThanOrEqual(100);
    expect(typeof report.headline).toBe("string");
    expect(report.headline.length).toBeGreaterThan(0);
    expect(typeof report.summary).toBe("string");
    expect(Array.isArray(report.topCandidates)).toBe(true);
    expect(Array.isArray(report.anomalies)).toBe(true);
    expect(["stage1", "stage2", "custom"]).toContain(report.stageUsed);
    expect(report.thresholdUsed).toEqual(
      expect.objectContaining({
        protocol: expect.any(String),
        metric: expect.any(String),
        tauMid: expect.any(Number),
      }),
    );
    expect(report.queryStats).toMatchObject({
      plannedCalls: 30,
      failedCalls: 0,
      completedResponses: 30,
      totalResponses: 30,
      validResponses: 30,
      validityRate: 1,
      activeCells: 10,
      qualifiedCells: 10,
    });
    expect(report.queryStats.signatureSwatches).toContain(HEX);

    const exportResponse = await api(`jobs/${created.id}/export`);
    expect(exportResponse.status).toBe(200);
    const exported = await exportResponse.json();
    expect(exported.schema).toBe("magpie-fingerprint/v1");
    expect(exported.demo).toBeUndefined();
    expect(exported.config.method).toBe("hueprint");
    expect(exported.config.preset ?? "quick").toBe("quick");
    expect(exported.config.locale).toBe("zh-CN");
    expect(exported.bank.builtAt).toBe(finished.bank.builtAt);
    expect(exported.results[0].analysis).toBeNull();
    expect(exported.results[0].hueprint).toEqual(report);
  } finally {
    await disposeJob(created.id);
  }
}, 30000);

test("retries one failed HuePrint probe and refreshes report stats", async () => {
  resetGateway();
  holdCompletions();
  const createdResponse = await api("jobs", {
    method: "POST",
    body: JSON.stringify(config({ locale: "en-US", sampleParallel: 1 })),
  });
  expect(createdResponse.status).toBe(202);
  const created = await createdResponse.json();
  try {
    const first = await waitForFirstCompletion();
    if (first.session) failSession = first.session;
    else failPrompt = first.user;
    openCompletions();

    const initial = await waitForTerminal(created.id);
    expect(initial.state).toBe("failed");
    expect(initial.results[0].state).toBe("failed");
    expect(initial.results[0].samples[0].state).toBe("failed");
    expect(typeof initial.results[0].samples[0].error).toBe("string");
    expect(
      initial.results[0].samples
        .slice(1)
        .every((sample: any) => sample.state === "complete"),
    ).toBe(true);
    expect(initial.results[0].hueprint.queryStats).toMatchObject({
      plannedCalls: 30,
      failedCalls: 1,
      completedResponses: 29,
      totalResponses: 29,
      validResponses: 29,
      validityRate: 29 / 30,
    });
    const preserved = initial.results[0].samples
      .slice(1)
      .map((sample: any) => ({
        raw_text: sample.raw_text,
        response_id: sample.response_id,
      }));

    const callsBeforeRetry = completions.length;
    failSession = null;
    failPrompt = null;
    const retryResponse = await api(
      `jobs/${created.id}/results/${created.results[0].id}/samples/0/retry`,
      { method: "POST" },
    );
    expect(retryResponse.status).toBe(202);

    const finished = await waitForTerminal(created.id);
    expect(finished.state).toBe("completed");
    expect(finished.results[0].state).toBe("completed");
    expect(finished.results[0].samples[0].state).toBe("complete");
    expect(finished.results[0].samples[0].text).toBe(HEX);
    expect(finished.results[0].hueprint.queryStats).toMatchObject({
      plannedCalls: 30,
      failedCalls: 0,
      completedResponses: 30,
      totalResponses: 30,
      validResponses: 30,
      validityRate: 1,
    });
    expect(completions.length - callsBeforeRetry).toBe(1);
    expect(finished.results[0].samples[0].response_id).toBe(
      `call-${completions.at(-1)!.call}`,
    );
    for (let index = 1; index < 30; index++) {
      expect({
        raw_text: finished.results[0].samples[index].raw_text,
        response_id: finished.results[0].samples[index].response_id,
      }).toEqual(preserved[index - 1]);
    }
  } finally {
    await disposeJob(created.id);
  }
}, 45000);

test("records an unparseable HuePrint reply as truncated with raw evidence and stats", async () => {
  resetGateway();
  holdCompletions();
  const createdResponse = await api("jobs", {
    method: "POST",
    body: JSON.stringify(config({ locale: "en-US", sampleParallel: 1 })),
  });
  expect(createdResponse.status).toBe(202);
  const created = await createdResponse.json();
  try {
    const first = await waitForFirstCompletion();
    if (first.session) invalidSession = first.session;
    else invalidPrompt = first.user;
    openCompletions();
    const finished = await waitForTerminal(created.id);
    const sample = finished.results[0].samples[0];
    expect(sample.state).toBe("truncated");
    expect(sample.raw_text).toBe(INVALID_COLOR);
    expect(sample.text).toBe("");
    expect(finished.results[0].analysis).toBeNull();
    expect(finished.results[0].hueprint.queryStats).toMatchObject({
      plannedCalls: 30,
      failedCalls: 0,
      completedResponses: 30,
      totalResponses: 30,
      validResponses: 29,
      validityRate: 29 / 30,
    });
  } finally {
    await disposeJob(created.id);
  }
}, 30000);

test("rejects invalid HuePrint options and preserves numeric bank checks", async () => {
  resetGateway();
  for (const overrides of [
    { method: "hybrid" },
    { preset: "deep" },
    { locale: "fr-FR" },
  ]) {
    const response = await api("jobs", {
      method: "POST",
      body: JSON.stringify(config(overrides)),
    });
    expect(response.status, JSON.stringify(overrides)).toBe(400);
  }
  expect(completions).toHaveLength(0);

  const numeric = config();
  delete (numeric as any).method;
  delete (numeric as any).locale;
  const numericResponse = await api("jobs", {
    method: "POST",
    body: JSON.stringify(numeric),
  });
  expect(numericResponse.status).toBe(409);
  expect(completions).toHaveLength(0);
});
