import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, writeFile, utimes, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServer } from "../src/server";
import { loadDetector, type LoadProgress } from "../vendor/lmfpd-sdk/index.js";
import { cacheFixture } from "./bank-fixture";

const config = {
  targets: [{ model: "vendor/model" }],
  api: "auto",
  effort: "",
  serviceTier: "default",
  strict: false,
  targetParallel: 1,
  sampleParallel: 3,
  deadlineSeconds: 10,
};

function downloadFixture(builtAt = "test-snapshot") {
  const cache = cacheFixture(builtAt);
  const bankLength = cache.readUInt32LE(0);
  const bundle = cache.subarray(4, 4 + bankLength);
  const detector = cache.subarray(4 + bankLength);
  // A single-segment Zstandard frame containing one uncompressed block.
  const header = Buffer.from([
    0x28,
    0xb5,
    0x2f,
    0xfd,
    0x20,
    detector.length,
    0,
    0,
    0,
  ]);
  header.writeUIntLE((detector.length << 3) | 1, 6, 3);
  return { bundle, chunk: Buffer.concat([header, detector]) };
}

// cached writes a reference.bin last checked at checkedAt; a downloadable
// source serves the snapshot built at served.
async function fixture(
  cached = false,
  downloadable = false,
  { served = "test-snapshot", checkedAt = new Date(0) } = {},
) {
  const dir = await mkdtemp(join(tmpdir(), "fingerprint-bank-test-"));
  const downloads: Request[] = [];
  const paths: string[] = [];
  let samples = 0;
  const source = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      downloads.push(req);
      paths.push(new URL(req.url).pathname);
      if (downloadable) {
        const payload = downloadFixture(served);
        if (new URL(req.url).pathname.endsWith("/bundle.json"))
          return new Response(payload.bundle, {
            headers: { "content-length": String(payload.bundle.length) },
          });
        return new Response(payload.chunk, {
          headers: { "content-length": String(payload.chunk.length) },
        });
      }
      return new Response("Unavailable", { status: 503 });
    },
  });
  const gateway = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const path = new URL(req.url).pathname;
      if (path === "/v1/models")
        return Response.json({ data: [{ id: "vendor/model" }] });
      if (req.method === "POST") samples++;
      return Response.json(
        { error: { message: "Test gateway does not sample" }, data: [] },
        { status: req.method === "POST" ? 503 : 200 },
      );
    },
  });
  let service: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    await mkdir(join(dir, "ui"));
    await writeFile(join(dir, "ui/index.html"), "<head></head>");
    if (cached) {
      await writeFile(join(dir, "reference.bin"), cacheFixture());
      await utimes(join(dir, "reference.bin"), checkedAt, checkedAt);
    }
    service = await startServer({
      port: 0,
      dataDir: dir,
      uiDir: join(dir, "ui"),
      gateway: `http://127.0.0.1:${gateway.port}`,
      apiKey: "gateway-secret",
      bankSource: `http://127.0.0.1:${source.port}/`,
    });
    const base = `http://127.0.0.1:${service.port}`;
    const html = await (await fetch(base)).text();
    const token = JSON.parse(
      html.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1],
    ).token;
    return {
      base,
      downloads,
      paths,
      cachedBytes: () => Bun.file(join(dir, "reference.bin")).arrayBuffer(),
      corruptCache: () =>
        writeFile(join(dir, "reference.bin"), "corrupt reference cache"),
      samples: () => samples,
      api: (path: string, init: RequestInit = {}) =>
        fetch(`${base}/api/${path}`, {
          ...init,
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
        }),
      async close() {
        await service?.close();
        source.stop(true);
        gateway.stop(true);
        await rm(dir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await service?.close();
    source.stop(true);
    gateway.stop(true);
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
}

test("opening, refreshing and invalid jobs never download reference data; explicit actions do", async () => {
  const f = await fixture();
  try {
    expect(await (await f.api("bank/status")).json()).toEqual({
      bank: null,
      bankStatus: { state: "missing" },
      bankDownload: { state: "idle" },
      error: null,
    });
    for (let i = 0; i < 2; i++) {
      const boot = await (await f.api("bootstrap")).json();
      expect(boot.bank).toBeNull();
      expect(boot.bankStatus.state).toBe("missing");
      expect(boot.bankDownload).toEqual({ state: "idle" });
    }
    expect(
      (await fetch(`${f.base}/api/bank/download`, { method: "POST" })).status,
    ).toBe(401);
    expect((await f.api("jobs", { method: "POST", body: "null" })).status).toBe(
      400,
    );
    expect(f.downloads).toHaveLength(0);
    expect(f.samples()).toBe(0);
    expect((await f.api("bank/download", { method: "POST" })).status).toBe(503);
    expect(f.downloads).toHaveLength(1);
    expect(f.downloads[0].headers.has("authorization")).toBe(false);
    const failed = await (await f.api("bank/status")).json();
    expect(failed.bankDownload.state).toBe("failed");
    expect(failed.error).toContain("lmfpd: cannot download reference data");
    expect(failed.bankDownload.error).toBe(failed.error);
    expect((await f.api("bootstrap")).status).toBe(200);
    expect(f.downloads).toHaveLength(1);
    const blocked = await f.api("jobs", {
      method: "POST",
      body: JSON.stringify(config),
    });
    expect(blocked.status).toBe(409);
    expect(await blocked.json()).toEqual({
      error:
        "Reference data is not loaded. Download reference data before starting a detection.",
    });
    expect(f.downloads).toHaveLength(1);
    expect(f.samples()).toBe(0);
  } finally {
    await f.close();
  }
});

// Starts a run and waits for it to end; the test gateway fails every sample.
async function run(f: Awaited<ReturnType<typeof fixture>>) {
  // A batch that has ended leaves the active set only after its last save, so
  // the next one waits for that, not for a duration.
  let created = await f.api("jobs", {
    method: "POST",
    body: JSON.stringify(config),
  });
  for (let i = 0; created.status === 409 && i < 500; i++) {
    await Bun.sleep(10);
    created = await f.api("jobs", {
      method: "POST",
      body: JSON.stringify(config),
    });
  }
  expect(created.status).toBe(202);
  const job = await created.json();
  for (let i = 0; i < 500; i++) {
    const current = await (await f.api(`jobs/${job.id}`)).json();
    if (!["queued", "running"].includes(current.state)) break;
    await Bun.sleep(10);
  }
  return job;
}

test("a cached snapshot is reused without any network request", async () => {
  const f = await fixture(true, true, { served: "test-snapshot-new" });
  try {
    expect((await (await f.api("bootstrap")).json()).bankStatus.state).toBe(
      "cached",
    );
    expect((await run(f)).bank.builtAt).toBe("test-snapshot");
    expect(f.downloads).toHaveLength(0);
    expect((await (await f.api("bootstrap")).json()).bankStatus.state).toBe(
      "ready",
    );
    expect(f.downloads).toHaveLength(0);
  } finally {
    await f.close();
  }
});

test("a stale cached snapshot does not contact its source during a run", async () => {
  const f = await fixture(true, true, { served: "test-snapshot-new" });
  try {
    expect(f.downloads).toHaveLength(0);
    expect((await run(f)).bank.builtAt).toBe("test-snapshot");
    expect(f.paths).toEqual([]);
    expect(Buffer.from(await f.cachedBytes())).toEqual(cacheFixture());
  } finally {
    await f.close();
  }
});

test("a corrupt cached snapshot does not trigger a remote download during a run", async () => {
  const f = await fixture(true, true);
  try {
    await f.corruptCache();
    const response = await f.api("jobs", {
      method: "POST",
      body: JSON.stringify(config),
    });
    expect(response.status).toBe(503);
    expect((await response.json()).error).toContain("offline mode");
    expect(f.downloads).toHaveLength(0);
    expect(f.samples()).toBe(0);
  } finally {
    await f.close();
  }
});

test("repeated runs do not check the reference source", async () => {
  const f = await fixture(true, true);
  try {
    expect((await run(f)).bank.builtAt).toBe("test-snapshot");
    expect(f.paths).toEqual([]);
    expect(Buffer.from(await f.cachedBytes())).toEqual(cacheFixture());
    await run(f);
    expect(f.downloads).toHaveLength(0);
  } finally {
    await f.close();
  }
});

test("an unreachable source is not contacted by a run with a cached snapshot", async () => {
  const f = await fixture(true);
  try {
    expect((await (await f.api("bootstrap")).json()).bankStatus.state).toBe(
      "cached",
    );
    expect((await run(f)).bank.builtAt).toBe("test-snapshot");
    expect(f.paths).toEqual([]);
    const boot = await (await f.api("bootstrap")).json();
    expect(boot.bankStatus.state).toBe("ready");
    expect(boot.bankError).toBeUndefined();
    expect((await run(f)).bank.builtAt).toBe("test-snapshot");
    expect(f.downloads).toHaveLength(0);
    expect((await f.api("bank/download", { method: "POST" })).status).toBe(503);
    expect(f.downloads).toHaveLength(1);
    expect((await (await f.api("bootstrap")).json()).bank.builtAt).toBe(
      "test-snapshot",
    );
    expect(f.downloads).toHaveLength(1);
  } finally {
    await f.close();
  }
});

test("an explicit download installs a usable snapshot without sending model requests", async () => {
  const f = await fixture(false, true);
  try {
    expect((await (await f.api("bootstrap")).json()).bankStatus.state).toBe(
      "missing",
    );
    const response = await f.api("bank/download", { method: "POST" });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      bank: { builtAt: "test-snapshot", modelCount: 0 },
      bankStatus: { state: "ready" },
      bankDownload: { state: "completed" },
    });
    expect(await (await f.api("bank/status")).json()).toEqual({
      bank: { builtAt: "test-snapshot", modelCount: 0 },
      bankStatus: { state: "ready" },
      bankDownload: { state: "completed" },
      error: null,
    });
    expect(Buffer.from(await f.cachedBytes())).toEqual(cacheFixture());
    expect(f.downloads.map((req) => new URL(req.url).pathname)).toEqual([
      "/bundle.json",
      "/chunks/fixture.zst",
    ]);
    expect(f.samples()).toBe(0);
    expect((await (await f.api("bootstrap")).json()).bankDownload).toEqual({
      state: "completed",
    });
    expect(f.downloads).toHaveLength(2);
  } finally {
    await f.close();
  }
});

test("loadDetector streams bundle and chunk progress without a real download", async () => {
  const payload = downloadFixture();
  const dir = await mkdtemp(join(tmpdir(), "fingerprint-progress-test-"));
  const source = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      const bytes = new URL(req.url).pathname.endsWith("/bundle.json")
        ? payload.bundle
        : payload.chunk;
      const midpoint = Math.max(1, Math.floor(bytes.length / 2));
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(bytes.subarray(0, midpoint));
            controller.enqueue(bytes.subarray(midpoint));
            controller.close();
          },
        }),
        { headers: { "content-length": String(bytes.length) } },
      );
    },
  });
  try {
    const events: LoadProgress[] = [];
    const detector = await loadDetector({
      source: `http://127.0.0.1:${source.port}/`,
      cache: join(dir, "reference.bin"),
      ttl: Infinity,
      onProgress: (progress) => events.push(progress),
    });
    expect(detector.builtAt).toBe("test-snapshot");
    expect(["checking", "downloading", "verifying", "installing"]).toEqual([
      ...new Set(events.map((event) => event.phase)),
    ]);
    expect(events.at(-1)).toEqual({
      phase: "installing",
      completedParts: 1,
      totalParts: 1,
      downloadedBytes: payload.bundle.length + payload.chunk.length,
      totalBytes: payload.bundle.length + payload.chunk.length,
    });
  } finally {
    source.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
});

test("cached snapshot exposes metadata offline on bootstrap without contacting the source", async () => {
  const f = await fixture(true, true, { served: "test-snapshot-new" });
  try {
    const boot = await (await f.api("bootstrap")).json();
    expect(boot.bankStatus).toEqual({ state: "cached" });
    expect(boot.bank).toEqual({ builtAt: "test-snapshot", modelCount: 0 });
    expect(boot.bankUpdate).toBeUndefined();
    expect(f.downloads).toHaveLength(0);
  } finally {
    await f.close();
  }
});

test("explicit update check reports up-to-date when remote matches local snapshot", async () => {
  const f = await fixture(true, true, { served: "test-snapshot" });
  try {
    expect(
      (await fetch(`${f.base}/api/bank/check`, { method: "POST" })).status,
    ).toBe(401);
    const response = await f.api("bank/check", { method: "POST" });
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.bankStatus).toEqual({ state: "cached" });
    expect(body.bank).toEqual({ builtAt: "test-snapshot", modelCount: 0 });
    expect(body.bankUpdate.state).toBe("up-to-date");
    expect(body.bankUpdate.remote).toEqual({
      builtAt: "test-snapshot",
      modelCount: 0,
    });
    expect(f.paths).toEqual(["/bundle.json"]);
  } finally {
    await f.close();
  }
});

test("explicit update check reports available update and download clears bankUpdate", async () => {
  const f = await fixture(true, true, { served: "test-snapshot-new" });
  try {
    const checked = await (
      await f.api("bank/check", { method: "POST" })
    ).json();
    expect(checked.bankUpdate.state).toBe("available");
    expect(checked.bankUpdate.remote).toEqual({
      builtAt: "test-snapshot-new",
      modelCount: 0,
    });
    expect(f.paths).toEqual(["/bundle.json"]);

    const downloaded = await (
      await f.api("bank/download", { method: "POST" })
    ).json();
    expect(downloaded.bank).toEqual({
      builtAt: "test-snapshot-new",
      modelCount: 0,
    });
    expect(downloaded.bankUpdate).toBeUndefined();
    expect(f.paths).toEqual([
      "/bundle.json",
      "/bundle.json",
      "/chunks/fixture.zst",
    ]);
  } finally {
    await f.close();
  }
});

type FixtureModel = {
  id: string;
  display_name: string;
  family: string;
  family_name: string;
  response_count: number;
};

function modelCacheFixture(builtAt: string, models: FixtureModel[]) {
  const detector = Buffer.from(
    JSON.stringify({
      schema: "shared-detector-v2",
      bank_built_at: builtAt,
      model_ids: models.map((m) => m.id),
      response_counts: models.map((m) => m.response_count),
    }),
  );
  const detectorHeader = Buffer.alloc(Math.ceil((4 + detector.length) / 4) * 4);
  detectorHeader.writeUInt32LE(detector.length);
  detector.copy(detectorHeader, 4);
  const bank = Buffer.from(
    JSON.stringify({
      schema: "lmfpd-data-v1",
      detector_schema: "shared-detector-v2",
      built_at: builtAt,
      models,
      files: {
        "shared_detector.bin": {
          sha256: createHash("sha256").update(detectorHeader).digest("hex"),
          parts: ["fixture.zst"],
        },
      },
    }),
  );
  const length = Buffer.alloc(4);
  length.writeUInt32LE(bank.length);
  const cache = Buffer.concat([length, bank, detectorHeader]);
  const zstdHeader = Buffer.from([
    0x28,
    0xb5,
    0x2f,
    0xfd,
    0x20,
    detectorHeader.length,
    0,
    0,
    0,
  ]);
  zstdHeader.writeUIntLE((detectorHeader.length << 3) | 1, 6, 3);
  return {
    cache,
    bundle: bank,
    chunk: Buffer.concat([zstdHeader, detectorHeader]),
  };
}

test("exposes recent models offline, reports added/updated models on check, and persists lastUpdate after download", async () => {
  const initialModels: FixtureModel[] = [
    {
      id: "model-a",
      display_name: "model-a",
      family: "alpha",
      family_name: "Alpha",
      response_count: 36,
    },
    {
      id: "model-b",
      display_name: "model-b",
      family: "beta",
      family_name: "Beta",
      response_count: 36,
    },
  ];
  const nextModels: FixtureModel[] = [
    initialModels[0],
    { ...initialModels[1], response_count: 72 },
    {
      id: "model-c",
      display_name: "model-c",
      family: "gamma",
      family_name: "Gamma",
      response_count: 36,
    },
  ];
  const initial = modelCacheFixture("2026-12-18T00:00:00.000Z", initialModels);
  const updated = modelCacheFixture("2026-12-22T00:00:00.000Z", nextModels);
  const dir = await mkdtemp(join(tmpdir(), "fingerprint-bank-diff-"));
  const source = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(req) {
      if (new URL(req.url).pathname.endsWith("/bundle.json")) {
        return new Response(updated.bundle, {
          headers: { "content-length": String(updated.bundle.length) },
        });
      }
      return new Response(updated.chunk, {
        headers: { "content-length": String(updated.chunk.length) },
      });
    },
  });
  const gateway = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: () => Response.json({ data: [] }),
  });
  let service: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    await mkdir(join(dir, "ui"));
    await writeFile(join(dir, "ui/index.html"), "<head></head>");
    await writeFile(join(dir, "reference.bin"), initial.cache);
    service = await startServer({
      port: 0,
      dataDir: dir,
      uiDir: join(dir, "ui"),
      gateway: `http://127.0.0.1:${gateway.port}`,
      bankSource: `http://127.0.0.1:${source.port}/`,
    });
    const base = `http://127.0.0.1:${service.port}`;
    const html = await (await fetch(base)).text();
    const token = JSON.parse(
      html.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1],
    ).token;
    const api = (path: string, init: RequestInit = {}) =>
      fetch(`${base}/api/${path}`, {
        ...init,
        headers: { authorization: `Bearer ${token}` },
      });

    const bootBefore = await (await api("bootstrap")).json();
    expect(bootBefore.bank.recentModels).toEqual([
      { id: "model-b", name: "model-b", family: "Beta" },
      { id: "model-a", name: "model-a", family: "Alpha" },
    ]);
    expect(bootBefore.bank.lastUpdate).toBeUndefined();

    const checked = await (await api("bank/check", { method: "POST" })).json();
    expect(checked.bankUpdate.state).toBe("available");
    expect(checked.bankUpdate.remote.added).toEqual([
      { id: "model-c", name: "model-c", family: "Gamma" },
    ]);
    expect(checked.bankUpdate.remote.updated).toEqual([
      { id: "model-b", name: "model-b", family: "Beta" },
    ]);

    const downloaded = await (
      await api("bank/download", { method: "POST" })
    ).json();
    expect(downloaded.bank.lastUpdate).toEqual({
      previousBuiltAt: "2026-12-18T00:00:00.000Z",
      builtAt: "2026-12-22T00:00:00.000Z",
      added: [{ id: "model-c", name: "model-c", family: "Gamma" }],
      updated: [{ id: "model-b", name: "model-b", family: "Beta" }],
    });
    const bootAfter = await (await api("bootstrap")).json();
    expect(bootAfter.bank.lastUpdate).toEqual(downloaded.bank.lastUpdate);
  } finally {
    await service?.close();
    source.stop(true);
    gateway.stop(true);
    await rm(dir, { recursive: true, force: true });
  }
});
