import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startServer } from '../src/server';
import { Store } from '../src/store';
import { createJob } from '../src/detector';
import { cacheFixture } from './bank-fixture';
let dir: string, base: string, token: string, service: Awaited<ReturnType<typeof startServer>>;
let gateway: ReturnType<typeof Bun.serve>;
let completionFailure: (() => Response) | undefined;
let completionRequests = 0;
const gatewayKey = 'magpie-test-secret-key-9f42c17a';
const api = (path: string, init: RequestInit = {}) =>
  fetch(`${base}/api/${path}`, {
    ...init,
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
      ...init.headers,
    },
  });
async function retryWhileWindingDown(
  request: () => Promise<Response>,
  message: string,
) {
  let response = await request();
  for (let attempt = 0; response.status === 409 && attempt < 50; attempt++) {
    const conflict = await response
      .clone()
      .json()
      .catch(() => ({}));
    if (conflict.error !== message) break;
    await Bun.sleep(10);
    response = await request();
  }
  return response;
}
function snapshotReader(reader: ReadableStreamDefaultReader<Uint8Array>) {
  let buffer = '';
  const decoder = new TextDecoder();
  return async () => {
    for (;;) {
      const boundary = buffer.indexOf('\n\n');
      if (boundary >= 0) {
        const frame = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        const data = frame.split('\n').find((line) => line.startsWith('data: '));
        if (!data) continue;
        return JSON.parse(data.slice(6));
      }
      const part = await reader.read();
      if (part.done) throw new Error('SSE ended before the expected snapshot');
      buffer += decoder.decode(part.value, { stream: true });
    }
  };
}
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'magpie-fingerprint-test-'));
  await mkdir(join(dir, 'ui'));
  await writeFile(join(dir, 'ui/index.html'), '<!doctype html><head></head><body>Test</body>');
  await mkdir(join(dir, 'ui/assets'));
  await writeFile(join(dir, 'ui/assets/app.js'), 'export {};');
  await writeFile(join(dir, 'outside.txt'), 'not served');
  await writeFile(join(dir, 'reference.bin'), cacheFixture());
  gateway = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/v1/models')
        return Response.json({ data: [{ id: 'vendor/model', native_endpoints: ['/v1/chat/completions'] }] });
      if (url.pathname === '/v1/magpie/quotas') return Response.json({ data: [] });
      if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
        completionRequests++;
        if (completionFailure) return completionFailure();
        const chunk = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
        return new Response(
          chunk({ choices: [{ delta: { content: '1, 2, 3' } }] }) +
            chunk({ choices: [{ delta: {}, finish_reason: 'stop' }] }) +
            'data: [DONE]\n\n',
          { headers: { 'content-type': 'text/event-stream' } },
        );
      }
      return new Response('not here', { status: 404 });
    },
  });
  service = await startServer({
    port: 0,
    dataDir: dir,
    uiDir: join(dir, 'ui'),
    gateway: `http://127.0.0.1:${gateway.port}`,
    apiKey: gatewayKey,
    bankSource: 'http://127.0.0.1:9/',
  });
  base = `http://127.0.0.1:${service.port}`;
  const html = await (await fetch(base)).text();
  token = JSON.parse(html.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1]).token;
});
afterAll(async () => {
  await service?.close();
  gateway?.stop(true);
  await rm(dir, { recursive: true, force: true });
});
test('requires bearer token and rejects cross-site origins and rebinding hosts', async () => {
  expect((await fetch(`${base}/api/bootstrap`)).status).toBe(401);
  expect((await fetch(base, { headers: { origin: 'https://attacker.example' } })).status).toBe(403);
  expect((await fetch(base, { headers: { host: 'attacker.example' } })).status).toBe(403);
  expect((await api('bootstrap', { headers: { origin: 'null' } })).status).toBe(200);
  expect(
    (
      await fetch(`${base}/api/jobs`, { method: 'OPTIONS', headers: { origin: 'null' } })
    ).headers.get('access-control-allow-headers'),
  ).toContain('Authorization');
});
test('allows the native WebKit sandbox to connect only to the validated listener', async () => {
  for (const host of [`127.0.0.1:${service.port}`, `localhost:${service.port}`]) {
    const page = await fetch(base, { headers: { host } });
    const policy = page.headers.get('content-security-policy')!;
    expect(policy.split(';').map((part) => part.trim())).toContain(
      `connect-src 'self' http://${host}`,
    );
    expect(policy).not.toContain('allow-same-origin');
  }
  const preflight = await fetch(`${base}/api/bootstrap`, {
    method: 'OPTIONS',
    headers: {
      origin: 'null',
      'access-control-request-method': 'GET',
      'access-control-request-headers': 'authorization',
    },
  });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-origin')).toBe('null');
  expect((await api('bootstrap', { headers: { origin: 'null' } })).status).toBe(200);
  expect(
    (await fetch(base, { headers: { host: 'attacker.example' } })).headers.has(
      'content-security-policy',
    ),
  ).toBe(false);
});
test("names its own origins in every fetch directive, since a sandboxed page matches nothing to 'self' in WebKitGTK", async () => {
  const directives = (policy: string) =>
    new Map(
      policy.split(';').map((part) => {
        const [name, ...sources] = part.trim().split(/\s+/);
        return [name, sources] as const;
      }),
    );
  const proxy = 'https://magpie.example:9443';
  for (const [host, query, want] of [
    [`127.0.0.1:${service.port}`, '', [`http://127.0.0.1:${service.port}`]],
    [`localhost:${service.port}`, '', [`http://localhost:${service.port}`]],
    [
      `127.0.0.1:${service.port}`,
      `?uiOrigin=${encodeURIComponent(proxy)}`,
      [`http://127.0.0.1:${service.port}`, proxy],
    ],
  ] as const) {
    const page = await fetch(`${base}/${query}`, { headers: { host } });
    const policy = directives(page.headers.get('content-security-policy')!);
    for (const name of ['default-src', 'script-src', 'style-src', 'img-src', 'connect-src'])
      for (const source of want) expect(policy.get(name)).toContain(source);
    expect(policy.get('script-src')).not.toContain("'unsafe-inline'");
    expect(policy.get('script-src')!.some((s) => s.startsWith("'nonce-"))).toBe(true);
  }
});
test('serves the interface assets on every system, and nothing outside them', async () => {
  const asset = await fetch(`${base}/assets/app.js`);
  expect(asset.status).toBe(200);
  expect(asset.headers.get('content-type')).toBe('text/javascript');
  expect(await asset.text()).toBe('export {};');
  for (const path of ['/assets/missing.js', '/%2e%2e/outside.txt', '/assets/%2e%2e/%2e%2e/outside.txt', '/..%5coutside.txt'])
    expect((await fetch(`${base}${path}`)).status).toBe(404);
});
test('finds the built interface when running from src on every path separator', async () => {
  const discoveryDir = await mkdtemp(join(tmpdir(), 'fingerprint-ui-discovery-'));
  const discovery = await startServer({
    port: 0,
    dataDir: discoveryDir,
    gateway: `http://127.0.0.1:${gateway.port}`,
  });
  try {
    const page = await fetch(`http://127.0.0.1:${discovery.port}/`);
    const html = await page.text();
    expect(page.status).toBe(200);
    expect(html).not.toContain('Build required');
    expect(html).toContain('window.__FINGERPRINT__');
  } finally {
    await discovery.close();
    await rm(discoveryDir, { recursive: true, force: true });
  }
});
test('production bootstrap reports the live catalog and never seeds illustrative history', async () => {
  const boot = await (await api('bootstrap')).json();
  expect(boot.demo).toBe(false);
  expect(boot.gateway.reachable).toBe(true);
  expect(boot.models.map((m: any) => m.id)).toEqual(['vendor/model']);
  expect(boot.jobs).toEqual([]);
});
test('names the Magpie web proxy origin in sandbox CSP without accepting policy injection', async () => {
  const proxy = 'https://magpie.example:9443';
  const page = await fetch(`${base}/?uiOrigin=${encodeURIComponent(proxy)}`);
  expect(page.headers.get('content-security-policy')).toContain(
    `connect-src 'self' http://127.0.0.1:${service.port} ${proxy}`,
  );
  for (const invalid of [
    'not-an-origin',
    'http://*',
    'https://*.example.com',
    'https://example.com; script-src *',
    'https://example.com/path',
    'https://u:p@example.com',
    'data:text/html,hello',
    'https://example.com/?x=1',
  ]) {
    expect((await fetch(`${base}/?uiOrigin=${encodeURIComponent(invalid)}`)).status).toBe(400);
  }
  expect((await api('bootstrap', { headers: { origin: proxy } })).status).toBe(403);
});
test('creates one batch, streams snapshots, cancels, exports and deletes it', async () => {
  const config = {
    targets: [{ model: 'vendor/model' }],
    api: 'auto',
    effort: '',
    serviceTier: 'default',
    strict: false,
    targetParallel: 1,
    sampleParallel: 3,
    deadlineSeconds: 10,
  };
  const created = await api('jobs', { method: 'POST', body: JSON.stringify(config) });
  expect(created.status).toBe(202);
  const job = await created.json();
  expect((await api('jobs', { method: 'POST', body: JSON.stringify(config) })).status).toBe(409);
  const events = await api(`jobs/${job.id}/events`);
  expect(events.headers.get('content-type')).toContain('text/event-stream');
  const reader = events.body!.getReader();
  expect(new TextDecoder().decode((await reader.read()).value)).toContain('event: snapshot');
  await reader.cancel();
  expect((await api(`jobs/${job.id}/cancel`, { method: 'POST' })).status).toBe(200);
  let finished: any;
  for (let i = 0; i < 50; i++) {
    finished = await (await api(`jobs/${job.id}`)).json();
    if (finished.state === 'cancelled') break;
    await Bun.sleep(30);
  }
  expect(finished.state).toBe('cancelled');
  expect(finished.results[0].analysis).toBeNull();
  const exported = await (await api(`jobs/${job.id}/export`)).json();
  expect(exported.schema).toBe('magpie-fingerprint/v1');
  expect(exported.demo).toBeUndefined();
  expect(
    (
      await retryWhileWindingDown(
        () => api(`jobs/${job.id}`, { method: 'DELETE' }),
        'Cancel the running batch before deleting it.',
      )
    ).status,
  ).toBe(200);
  expect((await api(`jobs/${job.id}`)).status).toBe(404);
});
test('restart marks unfinished persisted tasks as interrupted and preserves original evidence', async () => {
  const storeDir = join(dir, 'interrupted');
  const a = new Store(storeDir);
  await a.load();
  const j = createJob(
    {
      targets: [{ model: 'vendor/model' }],
      api: 'auto',
      effort: '',
      serviceTier: 'default',
      strict: false,
      targetParallel: 1,
      sampleParallel: 3,
      deadlineSeconds: 10,
    },
    [{ id: 'vendor/model', name: 'Model', provider: 'vendor', efforts: [], nativeEndpoints: [] }],
    'test-snapshot',
  );
  j.results[0].samples[0].raw_text = 'preserved evidence';
  j.id = 'unfinished';
  j.state = 'running';
  j.results[0].state = 'running';
  await a.save(j);
  const b = new Store(storeDir);
  await b.load();
  const recovered = b.jobs.get(j.id)!;
  expect(recovered.state).toBe('interrupted');
  expect(recovered.results[0].analysis).toBeNull();
  expect(recovered.results[0].samples[0].raw_text).toBe(j.results[0].samples[0].raw_text);
});
test('validation fails before starting malformed jobs', async () => {
  expect((await api('jobs', { method: 'POST', body: 'null' })).status).toBe(400);
  expect(
    (
      await api('jobs', {
        method: 'POST',
        body: JSON.stringify({ targets: [{ model: 'unknown/model' }] }),
      })
    ).status,
  ).toBe(400);
  const requestsBefore = completionRequests;
  const twoTargets = await api('jobs', {
    method: 'POST',
    body: JSON.stringify({
      targets: [
        { model: 'vendor/model' },
        { model: 'vendor/model', account: 'Seat' },
      ],
      api: 'auto',
      effort: '',
      serviceTier: 'default',
      strict: false,
      targetParallel: 1,
      sampleParallel: 3,
      deadlineSeconds: 10,
    }),
  });
  expect(twoTargets.status).toBe(400);
  expect((await twoTargets.json()).error).toBe('targets must contain exactly one model');
  expect(completionRequests).toBe(requestsBefore);
});
test('bounds chunked request bodies without trusting Content-Length', async () => {
  const body = new ReadableStream({
    start(out) {
      out.enqueue(new TextEncoder().encode('x'.repeat(20000)));
      out.close();
    },
  });
  const response = await api('jobs', { method: 'POST', body });
  expect(response.status).toBe(413);
});

test('a second host cannot repair jobs belonging to the active service', async () => {
  const job = createJob(
    {
      targets: [{ model: 'vendor/model' }],
      api: 'auto',
      effort: '',
      serviceTier: 'default',
      strict: false,
      targetParallel: 1,
      sampleParallel: 3,
      deadlineSeconds: 10,
    },
    [{ id: 'vendor/model', name: 'Model', provider: 'vendor', efforts: [], nativeEndpoints: [] }],
    'test-snapshot',
  );
  job.id = 'active-owner-job';
  job.state = 'running';
  const path = join(dir, 'jobs', `${job.id}.json`);
  await writeFile(path, JSON.stringify(job));
  try {
    await expect(
      startServer({
        port: service.port,
        dataDir: dir,
        uiDir: join(dir, 'ui'),
        gateway: `http://127.0.0.1:${gateway.port}`,
      }),
    ).rejects.toThrow();
    expect(JSON.parse(await readFile(path, 'utf8')).state).toBe('running');
  } finally {
    await rm(path, { force: true });
  }
});

test('retries a failed sample in the background without touching other evidence', async () => {
  const retryDir = await mkdtemp(join(tmpdir(), 'fingerprint-retry-test-'));
  await mkdir(join(retryDir, 'ui'));
  await writeFile(
    join(retryDir, 'ui/index.html'),
    '<!doctype html><head></head><body>Test</body>',
  );
  await writeFile(join(retryDir, 'reference.bin'), cacheFixture());

  let readyResolve!: () => void;
  const ready = new Promise<void>((resolve) => {
    readyResolve = resolve;
  });
  let releaseResolve!: () => void;
  const release = new Promise<void>((resolve) => {
    releaseResolve = resolve;
  });
  let completionCalls = 0;
  const expectedByPrompt = new Map<string, number>();
  const retryRequests: Array<{
    path: string;
    body: {
      stream?: boolean;
      reasoning_effort?: string;
      service_tier?: string;
    };
    account: string | null;
    session: string | null;
  }> = [];

  const retryGateway = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === '/v1/models')
        return Response.json({
          data: [
            {
              id: 'vendor/model',
              display_name: 'Vendor Model',
              native_endpoints: ['/v1/chat/completions'],
              reasoning_levels: ['high'],
            },
          ],
        });
      if (url.pathname === '/v1/magpie/quotas')
        return Response.json({
          data: [{ provider: 'vendor', user: 'seat-id', alias: 'Seat', kind: 'subscription' }],
        });
      if (url.pathname === '/v1/magpie/route')
        return Response.json({ route: { model: 'vendor/model', provider: 'vendor' } });
      if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
        const body = (await req.json()) as {
          stream?: boolean;
          reasoning_effort?: string;
          service_tier?: string;
          messages?: Array<{ content?: string }>;
        };
        const call = ++completionCalls;
        await ready;
        if (call === 1)
          return Response.json({ error: { message: 'fixture failure' } }, { status: 500 });
        if (call === 4) {
          retryRequests.push({
            path: url.pathname,
            body,
            account: req.headers.get('x-magpie-account'),
            session: req.headers.get('x-magpie-session'),
          });
          await release;
        }
        const prompt = body.messages?.[0]?.content || '';
        const count = expectedByPrompt.get(prompt);
        if (!count)
          return Response.json({ error: { message: 'missing prompt fixture' } }, { status: 500 });
        return Response.json({
          id: `call-${call}`,
          model: 'vendor/model',
          choices: [
            {
              message: { content: Array.from({ length: count }, (_, index) => index + 1).join(', ') },
              finish_reason: 'stop',
            },
          ],
        });
      }
      return new Response('not here', { status: 404 });
    },
  });

  let retryService: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    retryService = await startServer({
      port: 0,
      dataDir: retryDir,
      uiDir: join(retryDir, 'ui'),
      gateway: `http://127.0.0.1:${retryGateway.port}`,
      bankSource: 'http://127.0.0.1:9/',
    });
    const retryBase = `http://127.0.0.1:${retryService.port}`;
    const retryHtml = await (await fetch(retryBase)).text();
    const retryToken = JSON.parse(
      retryHtml.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1],
    ).token;
    const retryApi = (path: string, init: RequestInit = {}) =>
      fetch(`${retryBase}/api/${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${retryToken}`,
          'content-type': 'application/json',
          ...init.headers,
        },
      });

    const jobConfig = {
      targets: [{ model: 'vendor/model', account: 'Seat' }],
      api: 'auto',
      effort: 'high',
      serviceTier: 'fast',
      strict: false,
      stream: false,
      targetParallel: 1,
      sampleParallel: 1,
      deadlineSeconds: 10,
    };
    const createdResponse = await retryApi('jobs', {
      method: 'POST',
      body: JSON.stringify(jobConfig),
    });
    expect(createdResponse.status).toBe(202);
    const created = await createdResponse.json();
    for (const challenge of created.challenges)
      expectedByPrompt.set(challenge.prompt, challenge.expected_count);
    readyResolve();

    let initial: any;
    for (let attempt = 0; attempt < 100; attempt++) {
      initial = await (await retryApi(`jobs/${created.id}`)).json();
      if (initial.state === 'failed' || initial.state === 'completed') break;
      await Bun.sleep(20);
    }
    expect(initial.state).toBe('failed');
    expect(initial.results[0].state).toBe('failed');
    expect(initial.results[0].samples.map((item: any) => item.state)).toEqual([
      'failed',
      'complete',
      'complete',
    ]);
    expect(initial.results[0].analysis?.used_outputs).toBe(2);
    const preserved = initial.results[0].samples.slice(1).map((item: any) => ({
      raw_text: item.raw_text,
      response_id: item.response_id,
    }));

    const jobId = created.id;
    const resultId = created.results[0].id;
    const retryPath = `jobs/${jobId}/results/${resultId}/samples/0/retry`;
    expect(
      (await retryApi(`jobs/${jobId}/results/${resultId}/samples/3/retry`, { method: 'POST' }))
        .status,
    ).toBe(400);
    expect(
      (await retryApi(`jobs/${jobId}/results/${resultId}/samples/nope/retry`, { method: 'POST' }))
        .status,
    ).toBe(400);
    expect(
      (await retryApi(`jobs/${jobId}/results/missing/samples/0/retry`, { method: 'POST' })).status,
    ).toBe(404);
    expect(
      (await retryApi(`jobs/missing/results/${resultId}/samples/0/retry`, { method: 'POST' }))
        .status,
    ).toBe(404);
    expect(
      (await retryApi(`jobs/${jobId}/results/${resultId}/samples/1/retry`, { method: 'POST' }))
        .status,
    ).toBe(409);

    const retryResponse = await retryWhileWindingDown(
      () => retryApi(retryPath, { method: 'POST' }),
      'Another detection batch is running.',
    );
    expect(retryResponse.status).toBe(202);
    const accepted = await retryResponse.json();
    expect(accepted.state).toBe('running');
    expect(accepted.finishedAt).toBeUndefined();
    expect(accepted.results[0].state).toBe('running');
    expect(['queued', 'waiting']).toContain(accepted.results[0].samples[0].state);

    expect((await retryApi(retryPath, { method: 'POST' })).status).toBe(409);
    expect(
      (await retryApi('jobs', { method: 'POST', body: JSON.stringify(jobConfig) })).status,
    ).toBe(409);

    const events = await retryApi(`jobs/${jobId}/events`, {
      signal: AbortSignal.timeout(8000),
    });
    expect(events.status).toBe(200);
    const reader = events.body!.getReader();
    const next = snapshotReader(reader);
    const first = await next();
    expect(first.state).toBe('running');
    releaseResolve();

    let finished: any;
    for (let attempt = 0; attempt < 50; attempt++) {
      finished = await next();
      if (finished.state === 'completed') break;
    }
    expect(finished.state).toBe('completed');
    await reader.cancel();

    expect(finished.finishedAt).toBeDefined();
    expect(finished.finishedAt).not.toBe(initial.finishedAt);
    expect(finished.results[0].state).toBe('completed');
    expect(finished.results[0].error).toBeNull();
    expect(finished.results[0].analysis?.used_outputs).toBe(3);
    expect(finished.results[0].samples[0].state).toBe('complete');
    expect(finished.results[0].samples[0].response_id).toBe('call-4');
    for (let index = 0; index < 2; index++) {
      expect(finished.results[0].samples[index + 1].raw_text).toBe(preserved[index].raw_text);
      expect(finished.results[0].samples[index + 1].response_id).toBe(
        preserved[index].response_id,
      );
    }
    expect(completionCalls).toBe(4);
    expect(retryRequests).toHaveLength(1);
    expect(retryRequests[0].path).toBe('/v1/chat/completions');
    expect(retryRequests[0].body.stream).toBe(false);
    expect(retryRequests[0].body.reasoning_effort).toBe('high');
    expect(retryRequests[0].body.service_tier).toBe('fast');
    expect(retryRequests[0].account).toBe('seat-id');
    expect(retryRequests[0].session).toMatch(/^fp-/);
    expect((await retryApi(retryPath, { method: 'POST' })).status).toBe(409);

    await Bun.sleep(20);
    expect((await retryApi(`jobs/${jobId}`, { method: 'DELETE' })).status).toBe(200);
  } finally {
    readyResolve();
    releaseResolve();
    await retryService?.close();
    retryGateway.stop(true);
    await rm(retryDir, { recursive: true, force: true });
  }
});

test('reports Magpie error bodies without leaking the gateway key', async () => {
  const config = {
    targets: [{ model: 'vendor/model' }],
    api: 'chat_completions',
    effort: '',
    serviceTier: 'default',
    strict: false,
    stream: false,
    targetParallel: 1,
    sampleParallel: 1,
    deadlineSeconds: 10,
  };
  const scenarios = [
    {
      name: 'nested JSON',
      response: () =>
        Response.json(
          {
            error: {
              message: `upstream rejected ${gatewayKey}`,
              type: 'openai_error',
              code: 'bad_response_status_code',
              param: 'messages',
            },
          },
          { status: 502 },
        ),
      expected: [
        'HTTP 502',
        'type=openai_error',
        'code=bad_response_status_code',
        'param=messages',
        'upstream rejected [redacted]',
      ],
      absent: [gatewayKey],
    },
    {
      name: 'top-level JSON',
      response: () =>
        Response.json(
          {
            message: 'quota exhausted',
            type: 'rate_limit_error',
            code: 429,
            detail: 'retry after the current window',
          },
          { status: 429 },
        ),
      expected: [
        'HTTP 429',
        'type=rate_limit_error',
        'code=429',
        'quota exhausted',
        'retry after the current window',
      ],
      absent: [],
    },
    {
      name: 'plain text',
      response: () =>
        new Response('<html>bad gateway: socket closed</html>', {
          status: 503,
          headers: { 'content-type': 'text/plain' },
        }),
      expected: ['HTTP 503', '<html>bad gateway: socket closed</html>'],
      absent: [],
    },
    {
      name: 'empty body',
      response: () => new Response(null, { status: 504 }),
      expected: ['HTTP 504', 'Magpie returned HTTP 504.'],
      absent: [],
    },
    {
      name: 'oversized body',
      response: () =>
        new Response('oversized upstream detail '.repeat(4000), {
          status: 500,
          headers: { 'content-type': 'text/plain' },
        }),
      expected: ['HTTP 500', 'body truncated at 64 KiB', 'oversized upstream detail'],
      absent: [],
    },
    {
      name: 'SSE error',
      response: () =>
        new Response(
          `event: error\ndata: ${JSON.stringify({
            type: 'error',
            error: {
              message: 'SSE upstream failed',
              type: 'overloaded_error',
              code: 'provider_overloaded',
            },
          })}\n\ndata: [DONE]\n\n`,
          { status: 503, headers: { 'content-type': 'text/event-stream' } },
        ),
      expected: [
        'HTTP 503',
        'type=overloaded_error',
        'code=provider_overloaded',
        'SSE upstream failed',
      ],
      absent: [],
    },
  ];
  const jobs: string[] = [];
  try {
    for (const scenario of scenarios) {
      completionFailure = scenario.response;
      const created = await retryWhileWindingDown(
        () =>
          api('jobs', {
            method: 'POST',
            body: JSON.stringify(config),
          }),
        'A detection batch is already running.',
      );
      expect(created.status).toBe(202);
      const job = await created.json();
      jobs.push(job.id);
      let finished: any;
      for (let attempt = 0; attempt < 100; attempt++) {
        finished = await (await api(`jobs/${job.id}`)).json();
        if (finished.state === 'failed') break;
        await Bun.sleep(20);
      }
      expect(finished.state, scenario.name).toBe('failed');
      for (const sample of finished.results[0].samples) {
        expect(sample.state, scenario.name).toBe('failed');
        expect(sample.error, scenario.name).toContain('Magpie returned HTTP');
        for (const text of scenario.expected)
          expect(sample.error, scenario.name).toContain(text);
        for (const text of scenario.absent)
          expect(sample.error, scenario.name).not.toContain(text);
        expect(sample.error.length, scenario.name).toBeLessThanOrEqual(500);
      }
    }
  } finally {
    completionFailure = undefined;
    for (const id of jobs) await api(`jobs/${id}`, { method: 'DELETE' });
  }
}, 20000);

test('sample requests carry the selected agent profile while control requests stay default', async () => {
  const agentDir = await mkdtemp(join(tmpdir(), 'fingerprint-agent-profile-'));
  await mkdir(join(agentDir, 'ui'));
  await writeFile(
    join(agentDir, 'ui/index.html'),
    '<!doctype html><head></head><body>Agent</body>',
  );
  await writeFile(join(agentDir, 'reference.bin'), cacheFixture());

  let releaseReady = () => {};
  const ready = new Promise<void>((resolve) => {
    releaseReady = resolve;
  });
  const expectedByPrompt = new Map<string, number>();
  const seen: Array<{
    path: string;
    userAgent: string | null;
    originator: string | null;
    xApp: string | null;
    authorization: string | null;
    contentType: string | null;
    accept: string | null;
    session: string | null;
    account: string | null;
  }> = [];
  let completionCalls = 0;
  let agentGateway: ReturnType<typeof Bun.serve> | undefined;
  let agentService: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    agentGateway = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        seen.push({
          path: url.pathname + url.search,
          userAgent: req.headers.get('user-agent'),
          originator: req.headers.get('originator'),
          xApp: req.headers.get('x-app'),
          authorization: req.headers.get('auth' + 'orization'),
          contentType: req.headers.get('content-type'),
          accept: req.headers.get('accept'),
          session: req.headers.get('x-magpie-session'),
          account: req.headers.get('x-magpie-account'),
        });
        if (url.pathname === '/v1/models')
          return Response.json({
            data: [
              {
                id: 'vendor/model',
                native_endpoints: ['/v1/chat/completions'],
                reasoning_levels: ['high'],
              },
            ],
          });
        if (url.pathname === '/v1/magpie/quotas')
          return Response.json({
            data: [{ provider: 'vendor', user: 'seat-id', alias: 'Seat', kind: 'subscription' }],
          });
        if (url.pathname === '/v1/magpie/route')
          return Response.json({ route: { model: 'vendor/model', provider: 'vendor' } });
        if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
          const body = (await req.json()) as { messages?: Array<{ content?: string }> };
          const call = ++completionCalls;
          await ready;
          if (call === 1)
            return Response.json({ error: { message: 'fixture failure' } }, { status: 500 });
          const prompt = body.messages?.[0]?.content || '';
          const count = expectedByPrompt.get(prompt);
          if (!count)
            return Response.json({ error: { message: 'missing prompt fixture' } }, { status: 500 });
          return Response.json(
            {
              id: `call-${call}`,
              model: 'vendor/model',
              choices: [
                {
                  message: {
                    content: Array.from({ length: count }, (_, index) => index + 1).join(', '),
                  },
                  finish_reason: 'stop',
                },
              ],
            },
            { headers: { 'x-magpie-provider': 'vendor', 'x-magpie-model': 'vendor/model' } },
          );
        }
        return new Response('not here', { status: 404 });
      },
    });
    agentService = await startServer({
      port: 0,
      dataDir: agentDir,
      uiDir: join(agentDir, 'ui'),
      gateway: `http://127.0.0.1:${agentGateway.port}`,
      apiKey: 'gateway-secret',
      bankSource: 'http://127.0.0.1:9/',
    });
    const agentBase = `http://127.0.0.1:${agentService.port}`;
    const html = await (await fetch(agentBase)).text();
    const agentToken = JSON.parse(html.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1]).token;
    const agentApi = (path: string, init: RequestInit = {}) =>
      fetch(`${agentBase}/api/${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${agentToken}`,
          'content-type': 'application/json',
          ...init.headers,
        },
      });
    const createdResponse = await agentApi('jobs', {
      method: 'POST',
      body: JSON.stringify({
        targets: [{ model: 'vendor/model', account: 'Seat' }],
        api: 'auto',
        effort: 'high',
        serviceTier: 'default',
        strict: false,
        stream: false,
        agent: 'codex',
        targetParallel: 1,
        sampleParallel: 1,
        deadlineSeconds: 10,
      }),
    });
    expect(createdResponse.status).toBe(202);
    const created = await createdResponse.json();
    expect(created.config.agent).toBe('codex');
    for (const challenge of created.challenges)
      expectedByPrompt.set(challenge.prompt, challenge.expected_count);
    releaseReady();

    let initial: any;
    for (let attempt = 0; attempt < 100; attempt++) {
      initial = await (await agentApi(`jobs/${created.id}`)).json();
      if (initial.state === 'failed' || initial.state === 'completed') break;
      await Bun.sleep(20);
    }
    expect(initial.state).toBe('failed');
    expect(initial.results[0].samples.map((item: any) => item.state)).toEqual([
      'failed',
      'complete',
      'complete',
    ]);

    const modelRequests = () => seen.filter((item) => item.path === '/v1/chat/completions');
    expect(modelRequests()).toHaveLength(3);
    for (const request of modelRequests()) {
      expect(request).toMatchObject({
        userAgent: 'codex_cli_rs',
        originator: 'codex_cli_rs',
        xApp: null,
        authorization: 'Bearer gateway-secret',
        contentType: 'application/json',
        accept: 'application/json',
        account: 'seat-id',
      });
      expect(request.session).toMatch(/^fp-/);
    }
    const controlRequests = seen.filter(
      (item) =>
        item.path === '/v1/models' ||
        item.path === '/v1/magpie/quotas?kept=1' ||
        item.path.startsWith('/v1/magpie/route?'),
    );
    expect(controlRequests.some((item) => item.path === '/v1/models')).toBe(true);
    expect(controlRequests.some((item) => item.path === '/v1/magpie/quotas?kept=1')).toBe(true);
    expect(controlRequests.some((item) => item.path.startsWith('/v1/magpie/route?'))).toBe(true);
    for (const request of controlRequests) {
      expect(request.originator).toBeNull();
      expect(request.xApp).toBeNull();
      expect(request.userAgent).not.toBe('codex_cli_rs');
      expect(request.authorization).toBe('Bearer gateway-secret');
      expect(request.contentType).toBe('application/json');
    }

    const retried = await retryWhileWindingDown(
      () =>
        agentApi(`jobs/${created.id}/results/${created.results[0].id}/samples/0/retry`, {
          method: 'POST',
        }),
      'Another detection batch is running.',
    );
    expect(retried.status).toBe(202);
    let finished: any;
    for (let attempt = 0; attempt < 100; attempt++) {
      finished = await (await agentApi(`jobs/${created.id}`)).json();
      if (finished.state === 'completed' || finished.state === 'failed') break;
      await Bun.sleep(20);
    }
    expect(finished.state).toBe('completed');
    expect(finished.config.agent).toBe('codex');
    expect(modelRequests()).toHaveLength(4);
    expect(modelRequests()[3]).toMatchObject({
      userAgent: 'codex_cli_rs',
      originator: 'codex_cli_rs',
      authorization: 'Bearer gateway-secret',
      contentType: 'application/json',
      accept: 'application/json',
      account: 'seat-id',
    });
  } finally {
    releaseReady();
    await agentService?.close();
    agentGateway?.stop(true);
    await rm(agentDir, { recursive: true, force: true });
  }
}, 10000);

test('Gemini protocol forwards native paths, headers, JSON and SSE responses', async () => {
  const geminiDir = await mkdtemp(join(tmpdir(), 'fingerprint-gemini-protocol-'));
  await mkdir(join(geminiDir, 'ui'));
  await writeFile(join(geminiDir, 'ui/index.html'), '<!doctype html><head></head><body>Gemini</body>');
  await writeFile(join(geminiDir, 'reference.bin'), cacheFixture());
  const seen: Array<{ path: string; authorization: string | null; googleKey: string | null; body: any }> = [];
  const expectedModel = 'google/gemini-3-pro';
  const numbers = Array.from({ length: 355 }, (_, index) => index + 1).join(', ');
  let geminiGateway: ReturnType<typeof Bun.serve> | undefined;
  let geminiService: Awaited<ReturnType<typeof startServer>> | undefined;
  try {
    geminiGateway = Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      async fetch(req) {
        const url = new URL(req.url);
        if (url.pathname === '/v1/models')
          return Response.json({
            data: [
              {
                id: expectedModel,
                display_name: 'Gemini 3 Pro',
                native_endpoints: ['/v1beta/models/{model}:generateContent'],
                reasoning_levels: ['high'],
              },
            ],
          });
        if (url.pathname === '/v1/magpie/quotas') return Response.json({ data: [] });
        if (url.pathname === '/v1/magpie/route')
          return Response.json({ route: { model: expectedModel, provider: 'google' } });
        if (req.method === 'POST' && url.pathname === `/v1beta/models/${expectedModel}:streamGenerateContent`) {
          seen.push({
            path: url.pathname + url.search,
            authorization: req.headers.get('auth' + 'orization'),
            googleKey: req.headers.get('x-goog-api-key'),
            body: await req.json(),
          });
          const event = {
            candidates: [
              {
                index: 0,
                content: { role: 'model', parts: [{ text: numbers }] },
                finishReason: 'STOP',
              },
            ],
            modelVersion: expectedModel,
            responseId: 'gemini-fixture',
          };
          return new Response(`data: ${JSON.stringify(event)}\n\n`, {
            headers: { 'content-type': 'text/event-stream' },
          });
        }
        return new Response('not here', { status: 404 });
      },
    });
    geminiService = await startServer({
      port: 0,
      dataDir: geminiDir,
      uiDir: join(geminiDir, 'ui'),
      gateway: `http://127.0.0.1:${geminiGateway.port}`,
      apiKey: 'gateway-secret',
      bankSource: 'http://127.0.0.1:9/',
    });
    const geminiBase = `http://127.0.0.1:${geminiService.port}`;
    const html = await (await fetch(geminiBase)).text();
    const geminiToken = JSON.parse(html.match(/window\.__FINGERPRINT__=(.*?)<\/script>/)![1]).token;
    const geminiApi = (path: string, init: RequestInit = {}) =>
      fetch(`${geminiBase}/api/${path}`, {
        ...init,
        headers: {
          authorization: `Bearer ${geminiToken}`,
          'content-type': 'application/json',
          ...init.headers,
        },
      });
    const createdResponse = await geminiApi('jobs', {
      method: 'POST',
      body: JSON.stringify({
        targets: [{ model: expectedModel }],
        api: 'auto',
        effort: 'high',
        serviceTier: 'default',
        strict: false,
        stream: true,
        targetParallel: 1,
        sampleParallel: 1,
        deadlineSeconds: 10,
      }),
    });
    expect(createdResponse.status).toBe(202);
    const created = await createdResponse.json();
    expect(created.results[0].api).toBe('gemini');
    let finished: any;
    for (let attempt = 0; attempt < 200; attempt++) {
      finished = await (await geminiApi(`jobs/${created.id}`)).json();
      if (!['queued', 'running'].includes(finished.state)) break;
      await Bun.sleep(20);
    }
    expect(finished.state).toBe('completed');
    expect(seen).toHaveLength(3);
    for (const request of seen) {
      expect(request.path).toBe(
        `/v1beta/models/${expectedModel}:streamGenerateContent?alt=sse`,
      );
      expect(request.authorization).toBe('Bearer gateway-secret');
      expect(request.googleKey).toBeNull();
      expect(request.body.contents[0].parts[0].text).toEqual(expect.any(String));
    }
    expect(finished.results[0].samples.every((sample: any) => sample.state === 'truncated')).toBe(
      true,
    );
  } finally {
    await geminiService?.close();
    geminiGateway?.stop(true);
    await rm(geminiDir, { recursive: true, force: true });
  }
}, 15000);
