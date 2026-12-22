import { ERROR_CODES, type ErrorCode } from '@promoai/shared';
import type { Config } from '../config';
import { AppError } from '../errors';
import { BasetenProvider, WaveSpeedProvider } from './baseten';
import { MockProvider } from './mock';
import type { AiProvider, ImageRequest, ImageResult, JsonRequest, JsonResult, TextRequest, TextResult } from './types';

export * from './types';

/** Approximate cost in USD per 1M tokens. Used for ai_usage reporting only. */
const PRICE_PER_M: Record<'in' | 'out', number> = { in: 0.6, out: 2.0 };

export function estimateCost(tokensIn: number, tokensOut: number): number {
  return Math.round(((tokensIn * PRICE_PER_M.in + tokensOut * PRICE_PER_M.out) / 1_000_000) * 1e6) / 1e6;
}

export function createProvider(config: Config): AiProvider {
  if (config.AI_PROVIDER === 'mock') {
    if (config.NODE_ENV === 'production') {
      throw new Error('AI_PROVIDER=mock is not allowed in production');
    }
    return new MockProvider(config.PUBLIC_URL);
  }
  if (config.AI_PROVIDER === 'baseten' || (config.AI_PROVIDER === 'auto' && config.BASETEN_API_KEY)) {
    if (!config.BASETEN_API_KEY) throw new Error('AI_PROVIDER=baseten requires BASETEN_API_KEY');
    const text = new BasetenProvider(config.BASETEN_API_KEY, config.BASETEN_MODEL_ID, config.BASETEN_API_URL);
    if (!config.WAVESPEED_API_KEY) return text;
    return new WaveSpeedProvider(config.WAVESPEED_API_KEY, config.WAVESPEED_MODEL, config.WAVESPEED_EDIT_MODEL, text, config.PUBLIC_URL);
  }
  return new UnconfiguredProvider();
}

/** Used when no AI provider is configured: every AI call returns a clear, retryable=false error. */
class UnconfiguredProvider implements AiProvider {
  readonly name = 'unconfigured';
  private fail(): never {
    throw new AppError(ERROR_CODES.AI_NOT_CONFIGURED, 'AI provider is not configured on the server');
  }
  async generateText(_req: TextRequest): Promise<TextResult> {
    return this.fail();
  }
  async generateImage(_req: ImageRequest): Promise<ImageResult> {
    return this.fail();
  }
}

export type AiCallContext = {
  provider: AiProvider;
  /** Record usage. Called once per successful (or failed) provider call. */
  record: (info: {
    model: string;
    tokensIn: number;
    tokensOut: number;
    latencyMs: number;
    status: 'ok' | 'failed';
  }) => Promise<void>;
  refund?: () => Promise<void>;
};

function parseJsonLoose(text: string): unknown {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        /* fallthrough */
      }
    }
    return undefined;
  }
}

/**
 * Generate a structured JSON answer validated by a Zod schema.
 * Retries once on an invalid answer. Refunds quota when both attempts fail.
 */
export async function generateStructured<T>(ctx: AiCallContext, req: JsonRequest<T>): Promise<JsonResult<T>> {
  if (ctx.provider.name === 'mock') {
    const start = Date.now();
    const data = req.mock();
    const usage = { model: 'mock', tokensIn: 120, tokensOut: 240 };
    await ctx.record({ ...usage, latencyMs: Date.now() - start, status: 'ok' });
    return { data, usage };
  }

  let lastError: 'invalid' | 'failed' = 'failed';
  for (let attempt = 0; attempt < 2; attempt++) {
    const start = Date.now();
    let result: TextResult;
    try {
      result = await ctx.provider.generateText({ ...req, temperature: req.temperature ?? 0.5 });
    } catch (e) {
      await ctx.record({
        model: ctx.provider.name,
        tokensIn: 0,
        tokensOut: 0,
        latencyMs: Date.now() - start,
        status: 'failed',
      });
      lastError = 'failed';
      const code: ErrorCode = e instanceof AppError ? e.code : ERROR_CODES.AI_FAILED;
      if (code === ERROR_CODES.AI_NOT_CONFIGURED) {
        await ctx.refund?.();
        throw e;
      }
      if (attempt === 0) continue;
      await ctx.refund?.();
      throw new AppError(code, 'AI provider failed. Please try again.');
    }
    await ctx.record({ ...result.usage, latencyMs: Date.now() - start, status: 'ok' });
    const parsed = parseJsonLoose(result.text);
    const checked = req.schema.safeParse(parsed);
    if (checked.success) return { data: checked.data, usage: result.usage };
    lastError = 'invalid';
    if (attempt === 0) {
      req.messages = [
        ...req.messages,
        { role: 'assistant', content: result.text.slice(0, 4000) },
        {
          role: 'user',
          content: `Your answer is not valid JSON for the required schema (${checked.error.issues
            .map((i) => i.path.join('.') || 'root')
            .join(', ')}). Return only a valid JSON object that matches the schema.`,
        },
      ];
    }
  }
  await ctx.refund?.();
  if (lastError === 'invalid') {
    throw new AppError(ERROR_CODES.AI_INVALID_RESPONSE, 'AI returned an invalid answer. Please try again.');
  }
  throw new AppError(ERROR_CODES.AI_FAILED, 'AI provider failed. Please try again.');
}

export async function generateImageWithUsage(ctx: AiCallContext, req: ImageRequest): Promise<ImageResult> {
  const start = Date.now();
  try {
    const res = await ctx.provider.generateImage(req);
    await ctx.record({ model: res.model, tokensIn: 0, tokensOut: 0, latencyMs: Date.now() - start, status: 'ok' });
    return res;
  } catch (e) {
    await ctx.record({ model: ctx.provider.name, tokensIn: 0, tokensOut: 0, latencyMs: Date.now() - start, status: 'failed' });
    await ctx.refund?.();
    if (e instanceof AppError) throw e;
    throw new AppError(ERROR_CODES.AI_FAILED, 'Image generation failed. Please try again.');
  }
}

export async function generatePlainText(ctx: AiCallContext, req: TextRequest): Promise<TextResult> {
  if (ctx.provider.name === 'mock') {
    const start = Date.now();
    const res = await ctx.provider.generateText(req);
    await ctx.record({ ...res.usage, latencyMs: Date.now() - start, status: 'ok' });
    return res;
  }
  if (ctx.provider.name === 'unconfigured') {
    await ctx.refund?.();
    throw new AppError(ERROR_CODES.AI_NOT_CONFIGURED, 'AI provider is not configured on the server');
  }
  const start = Date.now();
  let res: TextResult;
  try {
    res = await ctx.provider.generateText(req);
  } catch (e) {
    await ctx.record({ model: ctx.provider.name, tokensIn: 0, tokensOut: 0, latencyMs: Date.now() - start, status: 'failed' });
    await ctx.refund?.();
    if (e instanceof AppError) throw e;
    throw new AppError(ERROR_CODES.AI_FAILED, 'AI provider failed. Please try again.');
  }
  await ctx.record({ ...res.usage, latencyMs: Date.now() - start, status: 'ok' });
  return res;
}
