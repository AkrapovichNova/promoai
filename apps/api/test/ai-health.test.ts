import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { checkAiHealth } from '../src/ai/health';

const baseEnv = {
  NODE_ENV: 'test',
  JWT_SECRET: 'test-secret-for-vitest-only-123456',
} as NodeJS.ProcessEnv;

function fakeFetch(routes: Record<string, { status: number; body: string } | 'network-error'>): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    const hit = Object.entries(routes).find(([prefix]) => url.startsWith(prefix));
    const route = hit?.[1];
    if (!route) throw new Error(`unexpected fetch in test: ${url}`);
    if (route === 'network-error') throw Object.assign(new Error('down'), { name: 'TimeoutError' });
    return new Response(route.body, { status: route.status, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
}

describe('AI key check', () => {
  it('reports missing keys without calling any provider', async () => {
    const config = loadConfig({ ...baseEnv, AI_PROVIDER: 'auto' });
    const health = await checkAiHealth(config, fakeFetch({}));
    expect(health.aiReady).toBe(false);
    expect(health.providers.baseten).toMatchObject({ configured: false, keyAccepted: null, error: 'BASETEN_API_KEY is missing' });
    expect(health.providers.wavespeed).toMatchObject({ configured: false, keyAccepted: null, error: 'WAVESPEED_API_KEY is missing' });
  });

  it('accepts valid keys and picks the first Baseten model when BASETEN_MODEL_ID is empty', async () => {
    const config = loadConfig({
      ...baseEnv,
      AI_PROVIDER: 'auto',
      BASETEN_API_KEY: 'good-baseten',
      WAVESPEED_API_KEY: 'good-wavespeed',
    });
    const calls: string[] = [];
    const inner = fakeFetch({
      'https://inference.baseten.co/v1/models': { status: 200, body: JSON.stringify({ data: [{ id: 'deepseek-ai/Test-Model' }] }) },
      'https://api.wavespeed.ai/api/v3/balance': { status: 200, body: JSON.stringify({ code: 200, data: { balance: 10 } }) },
    });
    const health = await checkAiHealth(config, (async (input: string | URL | Request, init?: RequestInit) => {
      calls.push(String(input));
      return inner(input, init);
    }) as typeof fetch);
    expect(health.aiReady).toBe(true);
    expect(health.providers.baseten).toEqual({ configured: true, keyAccepted: true, model: 'deepseek-ai/Test-Model' });
    expect(health.providers.wavespeed).toEqual({ configured: true, keyAccepted: true, model: 'bytedance/seedream-v5.0-flash' });
    expect(calls).toHaveLength(2);
  });

  it('reports rejected keys from both providers', async () => {
    const config = loadConfig({
      ...baseEnv,
      AI_PROVIDER: 'auto',
      BASETEN_API_KEY: 'bad-baseten',
      WAVESPEED_API_KEY: 'bad-wavespeed',
    });
    const health = await checkAiHealth(
      config,
      fakeFetch({
        'https://inference.baseten.co/v1/models': { status: 401, body: '{"error":"Unauthorized"}' },
        'https://api.wavespeed.ai/api/v3/balance': { status: 401, body: '{"error":"Unauthorized"}' },
      }),
    );
    expect(health.aiReady).toBe(false);
    expect(health.providers.baseten).toMatchObject({ configured: true, keyAccepted: false, error: 'Baseten rejected the API key (HTTP 401)' });
    expect(health.providers.wavespeed).toMatchObject({ configured: true, keyAccepted: false, error: 'WaveSpeedAI rejected the API key (HTTP 401)' });
    expect(JSON.stringify(health)).not.toContain('bad-baseten');
    expect(JSON.stringify(health)).not.toContain('bad-wavespeed');
  });

  it('reports an unclear status when a provider does not respond', async () => {
    const config = loadConfig({ ...baseEnv, AI_PROVIDER: 'baseten', BASETEN_API_KEY: 'k', WAVESPEED_API_KEY: 'w' });
    const health = await checkAiHealth(
      config,
      fakeFetch({
        'https://inference.baseten.co/v1/models': 'network-error',
        'https://api.wavespeed.ai/api/v3/balance': 'network-error',
      }),
    );
    expect(health.aiReady).toBe(false);
    expect(health.providers.baseten).toMatchObject({ configured: true, keyAccepted: null, error: 'Baseten did not respond: TimeoutError' });
    expect(health.providers.wavespeed).toMatchObject({ configured: true, keyAccepted: null, error: 'WaveSpeedAI did not respond: TimeoutError' });
  });

  it('does not call providers in mock mode', async () => {
    const config = loadConfig({ ...baseEnv, AI_PROVIDER: 'mock' });
    const health = await checkAiHealth(config, fakeFetch({}));
    expect(health.aiReady).toBe(true);
    expect(health.providers.baseten.configured).toBe(false);
  });
});
