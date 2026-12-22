import type { ZodType } from 'zod';

export type ChatMessage = { role: 'user' | 'assistant'; content: string };

export type TextRequest = {
  system: string;
  messages: ChatMessage[];
  maxTokens?: number;
  temperature?: number;
};

export type TextResult = {
  text: string;
  usage: { model: string; tokensIn: number; tokensOut: number };
};

export type ImageRequest = {
  prompt: string;
  size?: '1024x1024' | '1024x1792' | '1792x1024';
  /** Real photos of the business (URLs or data URLs). When set, the model edits them instead of inventing a scene. */
  referenceImages?: string[];
};

export type ImageResult = {
  url: string;
  model: string;
};

export interface AiProvider {
  readonly name: string;
  generateText(req: TextRequest): Promise<TextResult>;
  generateImage(req: ImageRequest): Promise<ImageResult>;
}

export type JsonRequest<T> = TextRequest & {
  schema: ZodType<T>;
  /** Used only when AI_PROVIDER=mock (local demo and tests). Never used with a real provider. */
  mock: () => T;
};

export type JsonResult<T> = {
  data: T;
  usage: { model: string; tokensIn: number; tokensOut: number };
};
