import { describe, expect, test } from 'bun:test';
import { createJob, retrySample, runJob } from '../src/detector.js';
import { AGENT_PROFILES, type Model, type RunConfig } from '../src/types.js';

const model: Model = {
  id: 'm1',
  name: 'Model 1',
  provider: 'p',
  efforts: ['default'],
  nativeEndpoints: ['/v1/responses', '/v1/chat/completions'],
};
const config: RunConfig = {
  targets: [{ model: 'm1' }],
  api: 'auto',
  effort: 'default',
  serviceTier: 'default',
  strict: false,
  targetParallel: 1,
  sampleParallel: 2,
  deadlineSeconds: 30,
};
const sample = (expected_count: number) => ({
  state: 'complete' as const,
  text: '1, 2, 3',
  raw_text: '1, 2, 3',
  count: 3,
  expected_count,
  first_byte_ms: 1,
  response_model: 'm1',
  response_id: 'r',
  error: null,
});

describe('detector jobs', () => {
  test('defaults the agent profile and accepts only known profiles', () => {
    const legacy = createJob(config, [model], 'build');
    expect(legacy.config.agent).toBe('default');
    for (const agent of AGENT_PROFILES) {
      const job = createJob({ ...config, agent }, [model], 'build');
      expect(job.config.agent).toBe(agent);
    }
    for (const agent of ['unknown', '', 'CODEX', null, 1]) {
      expect(() =>
        createJob({ ...config, agent: agent as never }, [model], 'build'),
      ).toThrow('unknown agent profile');
    }
  });

  test('generates one shared challenge batch and resolves auto API', () => {
    const job = createJob(config, [model], '2026-01-01');
    expect(job.challenges).toHaveLength(3);
    expect(job.results).toHaveLength(1);
    expect(job.results[0].api).toBe('responses');
    expect(job.results[0].samples.map((s) => s.expected_count)).toEqual(
      job.challenges.map((c) => c.expected_count),
    );
  });

  test('requires exactly one target and normalizes targetParallel', () => {
    const { targets: _targets, ...withoutTargets } = config;
    for (const invalid of [
      withoutTargets,
      { ...config, targets: [] },
      { ...config, targets: [{ model: 'm1' }, { model: 'm1', account: 'a' }] },
    ]) {
      expect(() => createJob(invalid as never, [model], 'build')).toThrow(
        'targets must contain exactly one model',
      );
    }
    expect(
      createJob({ ...config, targetParallel: 3 }, [model], 'build').config.targetParallel,
    ).toBe(1);
  });

  test('selects Gemini from native generateContent metadata and rejects ultrafast', () => {
    const gemini: Model = {
      id: 'google/gemini-3-pro',
      name: 'Gemini 3 Pro',
      provider: 'google',
      efforts: ['high'],
      nativeEndpoints: ['/v1beta/models/{model}:generateContent'],
    };
    const job = createJob(
      { ...config, targets: [{ model: gemini.id }], api: 'auto' },
      [gemini],
      'build',
    );
    expect(job.results[0].api).toBe('gemini');
    expect(() =>
      createJob(
        { ...config, targets: [{ model: gemini.id }], api: 'gemini', serviceTier: 'ultrafast' },
        [gemini],
        'build',
      ),
    ).toThrow('Gemini protocol supports');
    expect(() =>
      createJob(
        { ...config, targets: [{ model: gemini.id }], api: 'auto', serviceTier: 'ultrafast' },
        [gemini],
        'build',
      ),
    ).toThrow('Gemini protocol supports');
  });

  test('passes the configured streaming mode to every SDK sample request', async () => {
    for (const stream of [true, false]) {
      const job = createJob(
        { ...config, targets: [{ model: 'm1' }], stream },
        [model],
        'build',
      );
      const received: Array<boolean | undefined> = [];

      await runJob(job, {
        detector: { analyze: () => ({}) as never } as never,
        signal: new AbortController().signal,
        sampleEndpoint: () => ({ baseUrl: 'https://proxy.test', apiKey: 'secret' }),
        sample: async (requestConfig, challenge) => {
          received.push(requestConfig.stream);
          return sample(challenge.expected_count);
        },
        onUpdate: () => {},
      });

      expect(job.config.stream).toBe(stream);
      expect(received).toEqual([stream, stream, stream]);
    }
  });

  // StockRabbit's job files (plugins#615) say which seat a run measured
  test('records the pinned account and its name in the config and each result', () => {
    const wb: Model = { ...model, id: 'workbuddy/deepseek-v4.1-flash', provider: 'workbuddy' };
    const accounts = [
      { provider: 'workbuddy', id: '北冥', name: '北冥' },
      { provider: 'workbuddy', id: 'csmlovenn@gmail.com', name: 'Main seat' },
      { provider: 'other', id: 'elsewhere', name: '北冥' },
    ];
    const one = { ...config, targets: [{ model: wb.id, account: '北冥' }] };
    const job = createJob(one, [wb], 'b', accounts);
    expect(job.config.account).toBe('北冥');
    expect(job.config.accountName).toBe('北冥');
    expect(job.results[0].target).toEqual({ model: wb.id, account: '北冥', accountName: '北冥' });
    // named by its alias, the job keeps the id Magpie pins by
    const byName = createJob(
      { ...config, targets: [{ model: wb.id, account: 'Main seat' }] },
      [wb],
      'b',
      accounts,
    );
    expect(byName.results[0].target).toEqual({
      model: wb.id,
      account: 'csmlovenn@gmail.com',
      accountName: 'Main seat',
    });
    expect(byName.config.account).toBe('csmlovenn@gmail.com');
    // config.account pins every target that names none
    const shared = createJob(
      { ...config, account: 'CSMLOVENN@gmail.com', targets: [{ model: wb.id }] },
      [wb],
      'b',
      accounts,
    );
    expect(shared.results[0].target.account).toBe('csmlovenn@gmail.com');
    // one the catalog doesn't list is kept as named, with no name made up
    const unknown = createJob(
      { ...config, targets: [{ model: wb.id, account: '南海' }] },
      [wb],
      'b',
      accounts,
    );
    expect(unknown.results[0].target).toEqual({ model: wb.id, account: '南海' });
    expect(unknown.config.account).toBe('南海');
    expect(unknown.config.accountName).toBeUndefined();
    // no account on the target and no fallback leaves config.account out
    const unpinned = createJob(
      { ...config, targets: [{ model: 'm1' }] },
      [model],
      'b',
      [],
    );
    expect(unpinned.config.account).toBeUndefined();
    expect(unpinned.config.accountName).toBeUndefined();
    expect(unpinned.results[0].target).toEqual({ model: 'm1' });
  });

  test('uses per-sample endpoint and scores injected samples', async () => {
    const job = createJob({ ...config, targets: [{ model: 'm1' }] }, [model], 'build');
    const indexes: number[] = [];
    let analyzed = 0;
    let seenStrictCount = 0;
    await runJob(job, {
      detector: {
        analyze: (outputs: unknown[]) => {
          analyzed = outputs.length;
          return { decision: 'partial' } as never;
        },
      } as never,
      signal: new AbortController().signal,
      sampleEndpoint: (_result, index) => {
        indexes.push(index);
        return { baseUrl: 'https://proxy.test', apiKey: 'secret' };
      },
      sample: async (requestConfig, challenge) => {
        seenStrictCount = requestConfig.count ?? 0;
        return sample(challenge.expected_count);
      },
      onUpdate: () => {},
    });
    expect(indexes.sort()).toEqual([0, 1, 2]);
    expect(analyzed).toBe(3);
    expect(seenStrictCount).toBe(3);
    expect(job.state).toBe('completed');
    expect(job.results[0].analysis?.decision).toBe('partial');
  });

  test('keeps partial evidence when one sample fails', async () => {
    const job = createJob({ ...config, targets: [{ model: 'm1' }] }, [model], 'build');
    let analyzed = 0;
    await runJob(job, {
      detector: {
        analyze: (outputs: unknown[]) => {
          analyzed = outputs.length;
          return {} as never;
        },
      } as never,
      signal: new AbortController().signal,
      sampleEndpoint: () => ({ baseUrl: 'https://proxy.test', apiKey: 'secret' }),
      sample: async (_config, challenge) =>
        challenge.expected_count === job.challenges[0].expected_count
          ? { ...sample(challenge.expected_count), state: 'failed', error: 'upstream' }
          : sample(challenge.expected_count),
      onUpdate: () => {},
    });
    expect(analyzed).toBe(2);
    expect(job.results[0].state).toBe('failed');
  });

  test('honors proxy mismatch and does not overwrite provenance with vendor alias', async () => {
    const job = createJob({ ...config, targets: [{ model: 'm1' }] }, [model], 'build');
    job.results[0].provenance[0] = {
      session: 'proxy-session',
      requestedModel: 'm1',
      model: 'm1',
      provider: 'p',
    };
    job.results[0].provenance[1] = {
      session: 'proxy-session',
      requestedModel: 'm1',
      model: 'other',
      mismatch: true,
    };
    let analyzed = false;
    await runJob(job, {
      detector: {
        analyze: () => {
          analyzed = true;
          return {} as never;
        },
      } as never,
      signal: new AbortController().signal,
      sampleEndpoint: () => ({ baseUrl: 'https://proxy.test', apiKey: 'secret' }),
      sample: async (_config, challenge) => ({
        ...sample(challenge.expected_count),
        response_model: 'vendor-alias',
      }),
      onUpdate: () => {},
    });
    expect(analyzed).toBe(false);
    expect(job.results[0].provenance[0].session).toBe('proxy-session');
    expect(job.results[0].provenance[0].model).toBe('m1');
    expect(job.results[0].state).toBe('failed');
    expect(job.state).toBe('failed');
  });

  test('does not score cancelled queued samples', async () => {
    const job = createJob({ ...config, targets: [{ model: 'm1' }] }, [model], 'build');
    const controller = new AbortController();
    controller.abort();
    let analyzed = false;
    await runJob(job, {
      detector: {
        analyze: () => {
          analyzed = true;
          return {} as never;
        },
      } as never,
      signal: controller.signal,
      sampleEndpoint: () => ({ baseUrl: 'https://proxy.test', apiKey: 'secret' }),
      sample: async (_config, challenge) => sample(challenge.expected_count),
      onUpdate: () => {},
    });
    expect(analyzed).toBe(false);
    expect(job.state).toBe('cancelled');
    expect(job.results[0].samples.every((item) => item.state === 'cancelled')).toBe(true);
  });

  test('retries one sample, preserves the others and reanalyzes all scoreable samples', async () => {
    const job = createJob(
      { ...config, targets: [{ model: 'm1' }], effort: 'high', serviceTier: 'fast', stream: false },
      [model],
      'build',
    );
    const result = job.results[0];
    result.samples[0] = {
      ...sample(job.challenges[0].expected_count),
      state: 'failed',
      text: '',
      raw_text: '',
      error: 'upstream failed',
    };
    result.samples[1] = {
      ...sample(job.challenges[1].expected_count),
      raw_text: 'kept one',
      response_id: 'keep-1',
    };
    result.samples[2] = {
      ...sample(job.challenges[2].expected_count),
      state: 'truncated',
      raw_text: 'kept two',
      response_id: 'keep-2',
    };
    result.provenance[0] = {
      session: 'old',
      requestedModel: 'm1',
      model: 'other',
      mismatch: true,
    };
    result.provenance[1] = { session: 'keep-p1', requestedModel: 'm1', model: 'm1' };
    result.provenance[2] = { session: 'keep-p2', requestedModel: 'm1', model: 'm1' };
    result.state = 'failed';
    result.error = 'upstream failed';
    job.state = 'failed';
    job.error = 'old error';
    job.finishedAt = '2026-01-01T00:00:00.000Z';

    const seenIndexes: number[] = [];
    const analyzedTexts: string[] = [];
    const updates: string[] = [];
    let requestConfig:
      | {
          baseUrl: string;
          model: string;
          api?: string;
          effort?: string;
          serviceTier?: string;
          strict?: boolean;
          stream?: boolean;
          count?: number;
          parallel?: number;
        }
      | undefined;

    await retrySample(job, result, 0, {
      detector: {
        analyze: (outputs: Array<{ text: string }>) => {
          analyzedTexts.push(...outputs.map((output) => output.text));
          return { decision: 'partial' } as never;
        },
      } as never,
      signal: new AbortController().signal,
      sampleEndpoint: (_result, index) => {
        seenIndexes.push(index);
        return { baseUrl: 'https://proxy.test', apiKey: 'secret' };
      },
      sample: async (nextConfig, challenge) => {
        requestConfig = nextConfig;
        return sample(challenge.expected_count);
      },
      afterSample: (_result, index) => {
        result.provenance[index] = { session: 'retry-session', requestedModel: 'm1', model: 'm1' };
      },
      onUpdate: () => {
        updates.push(`${job.state}:${result.state}:${result.samples[0].state}`);
      },
    });

    expect(seenIndexes).toEqual([0]);
    expect(requestConfig).toMatchObject({
      baseUrl: 'https://proxy.test',
      model: 'm1',
      api: 'responses',
      effort: 'high',
      serviceTier: 'fast',
      strict: false,
      stream: false,
      count: 3,
      parallel: 1,
    });
    expect(analyzedTexts).toHaveLength(3);
    expect(result.samples[1].raw_text).toBe('kept one');
    expect(result.samples[1].response_id).toBe('keep-1');
    expect(result.samples[2].raw_text).toBe('kept two');
    expect(result.samples[2].response_id).toBe('keep-2');
    expect(result.provenance[1].session).toBe('keep-p1');
    expect(result.provenance[2].session).toBe('keep-p2');
    expect(result.provenance[0].session).toBe('retry-session');
    expect(result.state as string).toBe('completed');
    expect(result.error).toBeNull();
    expect(job.state as string).toBe('completed');
    expect(job.error).toBeUndefined();
    expect(job.finishedAt).not.toBe('2026-01-01T00:00:00.000Z');
    expect(updates[0]).toBe('running:running:queued');
    expect(updates.at(-1)).toBe('completed:completed:complete');
  });

  test('reanalyzes remaining samples and reports the failure when a retry still fails', async () => {
    const job = createJob({ ...config, targets: [{ model: 'm1' }] }, [model], 'build');
    const result = job.results[0];
    result.samples[0] = {
      ...sample(job.challenges[0].expected_count),
      state: 'failed',
      text: '',
      raw_text: '',
      error: 'first failure',
    };
    result.samples[1] = {
      ...sample(job.challenges[1].expected_count),
      text: 'kept one',
      raw_text: 'kept one',
    };
    result.samples[2] = {
      ...sample(job.challenges[2].expected_count),
      text: 'kept two',
      raw_text: 'kept two',
    };
    let analyzedTexts: string[] = [];

    await retrySample(job, result, 0, {
      detector: {
        analyze: (outputs: Array<{ text: string }>) => {
          analyzedTexts = outputs.map((output) => output.text);
          return { decision: 'partial' } as never;
        },
      } as never,
      signal: new AbortController().signal,
      sampleEndpoint: () => ({ baseUrl: 'https://proxy.test', apiKey: 'secret' }),
      sample: async (_requestConfig, challenge) => ({
        ...sample(challenge.expected_count),
        state: 'failed',
        text: '',
        raw_text: '',
        error: 'still failing',
      }),
      onUpdate: () => {},
    });

    expect(analyzedTexts).toEqual(['kept one', 'kept two']);
    expect(result.analysis).toEqual({ decision: 'partial' } as never);
    expect(result.state).toBe('failed');
    expect(result.error).toBe('still failing');
    expect(job.state).toBe('failed');
  });

  test('cancels a retry without altering the other samples', async () => {
    const job = createJob({ ...config, targets: [{ model: 'm1' }] }, [model], 'build');
    const result = job.results[0];
    result.samples[0] = {
      ...sample(job.challenges[0].expected_count),
      state: 'failed',
      text: '',
      raw_text: '',
      error: 'first failure',
    };
    result.samples[1] = {
      ...sample(job.challenges[1].expected_count),
      raw_text: 'kept one',
    };
    result.samples[2] = {
      ...sample(job.challenges[2].expected_count),
      raw_text: 'kept two',
    };
    const controller = new AbortController();
    controller.abort(new Error('Cancelled by user'));
    let analyzed = false;

    await retrySample(job, result, 0, {
      detector: {
        analyze: () => {
          analyzed = true;
          return {} as never;
        },
      } as never,
      signal: controller.signal,
      sampleEndpoint: () => ({ baseUrl: 'https://proxy.test', apiKey: 'secret' }),
      sample: async (_requestConfig, challenge) => sample(challenge.expected_count),
      onUpdate: () => {},
    });

    expect(analyzed).toBe(false);
    expect(result.samples[0].state).toBe('cancelled');
    expect(result.samples[0].error).toBe('Cancelled by user');
    expect(result.samples[1].raw_text).toBe('kept one');
    expect(result.samples[2].raw_text).toBe('kept two');
    expect(result.analysis).toBeNull();
    expect(result.state).toBe('cancelled');
    expect(job.state).toBe('cancelled');
    expect(job.error).toBe('Cancelled by user');
  });
});
