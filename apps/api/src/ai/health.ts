import type { Config } from '../config';

export type ProviderStatus = {
  /** The key for this provider is present in the environment. */
  configured: boolean;
  /** true = the provider accepted the key; false = the key was rejected; null = not checked. */
  keyAccepted: boolean | null;
  model?: string;
  error?: string;
};

export type AiHealth = {
  checkedAt: string;
  /** Text generation is ready to use. */
  aiReady: boolean;
  providers: { baseten: ProviderStatus; wavespeed: ProviderStatus };
};

type FetchLike = typeof fetch;
type ProbeResult = { status: number; text: string } | { networkError: string };

const PROBE_TIMEOUT_MS = 15_000;
const WAVESPEED_BALANCE_URL = 'https://api.wavespeed.ai/api/v3/balance';

/** Status without an external check (mock mode, tests). */
export function localAiHealth(providerName: string): AiHealth {
  const skipped: ProviderStatus = { configured: false, keyAccepted: null, error: 'Not checked' };
  return {
    checkedAt: new Date().toISOString(),
    aiReady: providerName === 'mock',
    providers: { baseten: { ...skipped }, wavespeed: { ...skipped } },
  };
}

async function probe(url: string, apiKey: string, fetchImpl: FetchLike): Promise<ProbeResult> {
  try {
    const res = await fetchImpl(url, {
      headers: { authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(PROBE_TIMEOUT_MS),
    });
    return { status: res.status, text: await res.text().catch(() => '') };
  } catch (e) {
    return { networkError: (e as Error).name || 'network error' };
  }
}

function toStatus(provider: string, result: ProbeResult, model?: string): ProviderStatus {
  if ('networkError' in result) {
    return { configured: true, keyAccepted: null, error: `${provider} did not respond: ${result.networkError}` };
  }
  if (result.status === 401 || result.status === 403) {
    return { configured: true, keyAccepted: false, error: `${provider} rejected the API key (HTTP ${result.status})` };
  }
  if (result.status >= 400) {
    return { configured: true, keyAccepted: false, error: `${provider} returned HTTP ${result.status}` };
  }
  return { configured: true, keyAccepted: true, ...(model ? { model } : {}) };
}

async function checkBaseten(config: Config, fetchImpl: FetchLike): Promise<ProviderStatus> {
  if (!config.BASETEN_API_KEY) return { configured: false, keyAccepted: null, error: 'BASETEN_API_KEY is missing' };
  const result = await probe(`${config.BASETEN_API_URL.replace(/\/+$/, '')}/models`, config.BASETEN_API_KEY, fetchImpl);
  let model = config.BASETEN_MODEL_ID;
  if (!model && 'text' in result && result.status < 400) {
    try {
      model = (JSON.parse(result.text) as { data?: Array<{ id?: string }> }).data?.find((m) => m.id)?.id;
    } catch {
      /* the model is resolved again on the first generation call */
    }
  }
  return toStatus('Baseten', result, model);
}

async function checkWavespeed(config: Config, fetchImpl: FetchLike): Promise<ProviderStatus> {
  if (!config.WAVESPEED_API_KEY) return { configured: false, keyAccepted: null, error: 'WAVESPEED_API_KEY is missing' };
  const result = await probe(WAVESPEED_BALANCE_URL, config.WAVESPEED_API_KEY, fetchImpl);
  return toStatus('WaveSpeedAI', result, config.WAVESPEED_MODEL);
}

/**
 * Check AI keys with read-only requests (no tokens or images are spent):
 * Baseten: GET /v1/models; WaveSpeedAI: GET /api/v3/balance.
 * Secrets and key values are never put into the result.
 */
export async function checkAiHealth(config: Config, fetchImpl: FetchLike = fetch): Promise<AiHealth> {
  if (config.AI_PROVIDER === 'mock') return localAiHealth('mock');
  const [baseten, wavespeed] = await Promise.all([checkBaseten(config, fetchImpl), checkWavespeed(config, fetchImpl)]);
  return {
    checkedAt: new Date().toISOString(),
    aiReady: baseten.keyAccepted === true,
    providers: { baseten, wavespeed },
  };
}
