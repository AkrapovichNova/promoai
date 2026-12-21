import type { AiProvider, ImageRequest, ImageResult, TextRequest, TextResult } from './types';

/**
 * Deterministic local provider for development and tests (AI_PROVIDER=mock).
 * It never calls external services and is refused by production config.
 */
export class MockProvider implements AiProvider {
  readonly name = 'mock';
  constructor(private readonly publicUrl: string) {}

  async generateText(req: TextRequest): Promise<TextResult> {
    const last = req.messages[req.messages.length - 1]?.content ?? '';
    const task = /\[task:(\w+)\]/.exec(req.system)?.[1] ?? 'assistant';
    if (task === 'assistant') {
      return {
        text: `Mock assistant: I received your question "${last.slice(0, 120)}". Connect an AI provider to get real marketing advice.`,
        usage: { model: 'mock', tokensIn: 50, tokensOut: 30 },
      };
    }
    // Structured tasks are served by the `mock` builder in generateStructured; reaching here means an unknown task.
    return { text: '{}', usage: { model: 'mock', tokensIn: 10, tokensOut: 2 } };
  }

  async generateImage(req: ImageRequest): Promise<ImageResult> {
    const label = encodeURIComponent(req.prompt.slice(0, 60));
    return {
      url: `${this.publicUrl.replace(/\/+$/, '')}/static/mock-ad.svg?label=${label}`,
      model: 'mock',
    };
  }
}
