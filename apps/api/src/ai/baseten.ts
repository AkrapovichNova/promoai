import { AppError } from '../errors';
import { ERROR_CODES } from '@promoai/shared';
import type { AiProvider, ImageRequest, ImageResult, TextRequest, TextResult } from './types';

const stripFences = (s: string) => s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();

/** Turn a "WxH" size into an aspect ratio like "1:1" for models that use aspect_ratio. */
function toAspectRatio(size: string): string {
  const m = /^(\d+)x(\d+)$/.exec(size);
  if (!m) return '1:1';
  const w = Number(m[1]);
  const h = Number(m[2]);
  const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
  const g = gcd(w, h);
  return `${w / g}:${h / g}`;
}

export class BasetenProvider implements AiProvider {
  readonly name = 'baseten';
  private resolvedModel?: string;
  constructor(
    private readonly apiKey: string,
    private readonly modelId: string | undefined,
    private readonly baseUrl: string,
  ) {}

  /** Use BASETEN_MODEL_ID when set; otherwise take the first model from GET /v1/models. */
  private async model(): Promise<string> {
    if (this.modelId) return this.modelId;
    if (this.resolvedModel) return this.resolvedModel;
    const res = await fetch(`${this.baseUrl.replace(/\/+$/, '')}/models`, {
      headers: { authorization: `Bearer ${this.apiKey}` },
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) throw new AppError(ERROR_CODES.AI_FAILED, `AI provider error (${res.status}) while listing models`);
    const json = (await res.json()) as { data?: Array<{ id?: string }> };
    const first = json.data?.find((m) => m.id)?.id;
    if (!first) throw new AppError(ERROR_CODES.AI_FAILED, 'AI provider returned no models');
    this.resolvedModel = first;
    return first;
  }

  async generateText(req: TextRequest): Promise<TextResult> {
    const modelId = await this.model();
    const url = `${this.baseUrl.replace(/\/+$/, '')}/chat/completions`;
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          model: modelId,
          messages: [{ role: 'system', content: req.system }, ...req.messages],
          max_tokens: req.maxTokens ?? 1024,
          temperature: req.temperature ?? 0.6,
        }),
        signal: AbortSignal.timeout(90_000),
      });
    } catch (e) {
      throw new AppError(ERROR_CODES.AI_FAILED, `AI provider did not respond: ${(e as Error).name}`);
    }
    if (!res.ok) {
      const detail = (await res.text().catch(() => '')).slice(0, 300);
      throw new AppError(ERROR_CODES.AI_FAILED, `AI provider error (${res.status}): ${detail}`);
    }
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      usage?: { prompt_tokens?: number; completion_tokens?: number };
    };
    const text = stripFences(json.choices?.[0]?.message?.content ?? '');
    if (!text) throw new AppError(ERROR_CODES.AI_INVALID_RESPONSE, 'AI returned an empty answer');
    return {
      text,
      usage: {
        model: modelId,
        tokensIn: json.usage?.prompt_tokens ?? 0,
        tokensOut: json.usage?.completion_tokens ?? 0,
      },
    };
  }

  async generateImage(req: ImageRequest): Promise<ImageResult> {
    throw new AppError(ERROR_CODES.AI_NOT_CONFIGURED, 'Image generation is not available through the text provider');
  }
}

export class WaveSpeedProvider implements AiProvider {
  readonly name = 'wavespeed';
  constructor(
    private readonly apiKey: string,
    private readonly model: string,
    private readonly editModel: string,
    private readonly text: AiProvider,
    private readonly publicUrl: string,
  ) {}

  generateText(req: TextRequest): Promise<TextResult> {
    return this.text.generateText(req);
  }

  async generateImage(req: ImageRequest): Promise<ImageResult> {
    const base = 'https://api.wavespeed.ai/api/v3';
    const headers = {
      'content-type': 'application/json',
      authorization: `Bearer ${this.apiKey}`,
    };
    let taskId: string;
    let resultModel = this.model;
    try {
      const size = (req.size ?? '1024x1024').replace('*', 'x');
      const refs = (req.referenceImages ?? []).filter(Boolean).slice(0, 4);
      const editing = refs.length > 0 && Boolean(this.editModel);
      const model = editing ? this.editModel : this.model;
      resultModel = model;
      // Edit models take reference images and an aspect ratio.
      // FLUX text-to-image takes width x height and a sync flag; Seedream, Nano Banana and others take an aspect ratio.
      const payload = editing
        ? { prompt: req.prompt, images: refs, aspect_ratio: toAspectRatio(size) }
        : /flux/i.test(model)
          ? { prompt: req.prompt, size, num_images: 1, enable_sync_mode: false }
          : { prompt: req.prompt, aspect_ratio: toAspectRatio(size) };
      const submit = await fetch(`${base}/${model}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(30_000),
      });
      if (!submit.ok) {
        const detail = (await submit.text().catch(() => '')).slice(0, 300);
        throw new AppError(ERROR_CODES.AI_FAILED, `Image provider error (${submit.status}): ${detail}`);
      }
      const submitJson = (await submit.json()) as { data?: { id?: string; outputs?: string[]; status?: string } };
      if (submitJson.data?.outputs?.[0]) return { url: submitJson.data.outputs[0], model };
      taskId = submitJson.data?.id ?? '';
      if (!taskId) throw new AppError(ERROR_CODES.AI_FAILED, 'Image provider returned no task id');
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(ERROR_CODES.AI_FAILED, `Image provider did not respond: ${(e as Error).name}`);
    }

    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2500));
      let poll: Response;
      try {
        poll = await fetch(`${base}/predictions/${taskId}/result`, { headers, signal: AbortSignal.timeout(20_000) });
      } catch {
        continue;
      }
      if (!poll.ok) continue;
      const json = (await poll.json()) as {
        data?: { status?: string; outputs?: string[]; error?: string };
      };
      const status = json.data?.status;
      if (status === 'completed' && json.data?.outputs?.[0]) {
        return { url: json.data.outputs[0], model: resultModel };
      }
      if (status === 'failed' || status === 'cancelled' || status === 'timeout' || status === 'deleted') {
        throw new AppError(ERROR_CODES.AI_FAILED, `Image generation ${status}${json.data?.error ? `: ${json.data.error}` : ''}`);
      }
    }
    throw new AppError(ERROR_CODES.AI_FAILED, 'Image generation timed out');
  }
}
