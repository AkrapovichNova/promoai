import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import { generateContentInput, regenerateContentInput, updateContentInput } from '@promoai/shared';
import { notFound } from '../errors';
import { parse, uuidParam } from '../lib/validate';
import { contentItems, contentVersions } from '../db/schema';
import { generateStructured } from '../ai';
import { languageLine, makeAiContext, profileBlock, SAFETY_RULES } from '../services/context';
import { getProfileContext } from '../services/profile';
import { assertResourceLimit, consumeQuota } from '../services/usage';

const contentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  body: z.string().trim().min(10).max(20000),
  hashtags: z.array(z.string().trim().min(1).max(50)).max(15).default([]),
});

type ContentOutput = z.infer<typeof contentSchema>;

const TYPE_LABEL: Record<string, string> = {
  post: 'social media post',
  story: 'short story script for a social media story (3-5 short frames)',
  email: 'marketing email',
  video_script: 'short video script (hook, body, call to action)',
};

function mockContent(locale: string, input: { type: string; channel: string; topic: string }): ContentOutput {
  const ru = locale === 'ru';
  return {
    title: ru ? `${input.topic} — ${input.channel}` : `${input.topic} — ${input.channel}`,
    body: ru
      ? `Демо-текст (${TYPE_LABEL[input.type] ?? input.type}) для канала ${input.channel}.\n\nТема: ${input.topic}.\n\nПодключите AI-провайдера, чтобы получить настоящий текст.`
      : `Demo text (${TYPE_LABEL[input.type] ?? input.type}) for ${input.channel}.\n\nTopic: ${input.topic}.\n\nConnect an AI provider to get real copy.`,
    hashtags: ['#promoai', '#marketing'],
  };
}

export async function contentRoutes(app: FastifyInstance): Promise<void> {
  app.get('/content-items', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const rows = await app.db.query.contentItems.findMany({
      where: eq(contentItems.userId, userId),
      orderBy: [desc(contentItems.createdAt)],
      limit: 200,
    });
    return { items: rows };
  });

  app.post('/content-items/generate', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.authUser!.id;
    const input = parse(generateContentInput, req.body);
    await assertResourceLimit(app.db, userId, 'contentItems');
    await consumeQuota(app.db, userId, 'ai_request');
    const profile = await getProfileContext(app.db, userId);
    const system = [
      SAFETY_RULES,
      '[task:content]',
      languageLine(req.authUser!.locale),
      `Create a ${TYPE_LABEL[input.type] ?? input.type} for the channel "${input.channel}".`,
      'Return JSON: {"title": string, "body": string, "hashtags": string[]}. No markdown fences.',
      `<user_data>\n${profileBlock(profile)}\n</user_data>`,
    ].join('\n');
    const userPrompt = [
      `<user_data>`,
      `Topic: ${input.topic}`,
      input.instructions ? `Extra instructions: ${input.instructions}` : '',
      `</user_data>`,
    ]
      .filter(Boolean)
      .join('\n');

    const ctx = makeAiContext({ db: app.db, provider: app.ai, userId, module: 'content_generator', meter: 'ai_request', logger: req.log });
    const { data } = await generateStructured(ctx, {
      system,
      messages: [{ role: 'user', content: userPrompt }],
      schema: contentSchema,
      maxTokens: 1400,
      mock: () => mockContent(req.authUser!.locale, input),
    });

    const [item] = await app.db
      .insert(contentItems)
      .values({
        userId,
        type: input.type,
        channel: input.channel,
        title: data.title,
        topic: input.topic,
        body: data.body,
        hashtags: data.hashtags,
        status: 'draft',
      })
      .returning();
    await app.db.insert(contentVersions).values({ contentItemId: item!.id, userId, title: data.title, body: data.body });
    reply.code(201);
    return { item: item! };
  });

  app.get('/content-items/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const item = await app.db.query.contentItems.findFirst({
      where: and(eq(contentItems.id, id), eq(contentItems.userId, userId)),
    });
    if (!item) throw notFound('Content item');
    const versions = await app.db.query.contentVersions.findMany({
      where: and(eq(contentVersions.contentItemId, id), eq(contentVersions.userId, userId)),
      orderBy: [desc(contentVersions.createdAt)],
      limit: 20,
    });
    return { item, versions };
  });

  app.patch('/content-items/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const input = parse(updateContentInput, req.body);
    const item = await app.db.query.contentItems.findFirst({
      where: and(eq(contentItems.id, id), eq(contentItems.userId, userId)),
    });
    if (!item) throw notFound('Content item');
    const patch: Record<string, unknown> = { updatedAt: new Date() };
    if (input.title !== undefined) patch.title = input.title;
    if (input.status !== undefined) patch.status = input.status;
    if (input.body !== undefined && input.body !== item.body) {
      patch.body = input.body;
      await app.db.insert(contentVersions).values({ contentItemId: id, userId, title: item.title, body: item.body });
    }
    if (Object.keys(patch).length === 1) return { item };
    const [updated] = await app.db
      .update(contentItems)
      .set(patch)
      .where(and(eq(contentItems.id, id), eq(contentItems.userId, userId)))
      .returning();
    return { item: updated! };
  });

  app.post('/content-items/:id/regenerate', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const input = parse(regenerateContentInput, req.body ?? {});
    const item = await app.db.query.contentItems.findFirst({
      where: and(eq(contentItems.id, id), eq(contentItems.userId, userId)),
    });
    if (!item) throw notFound('Content item');
    await consumeQuota(app.db, userId, 'ai_request');
    const profile = await getProfileContext(app.db, userId);
    const system = [
      SAFETY_RULES,
      '[task:content]',
      languageLine(req.authUser!.locale),
      `Rewrite and improve this ${TYPE_LABEL[item.type] ?? item.type} for the channel "${item.channel}".`,
      'Return JSON: {"title": string, "body": string, "hashtags": string[]}. No markdown fences.',
      `<user_data>\n${profileBlock(profile)}\n</user_data>`,
    ].join('\n');
    const userPrompt = `<user_data>\nTopic: ${item.topic}\nCurrent title: ${item.title}\nCurrent text:\n${item.body}\n${input.instructions ? `Extra instructions: ${input.instructions}` : ''}\n</user_data>`;
    const ctx = makeAiContext({ db: app.db, provider: app.ai, userId, module: 'content_generator', meter: 'ai_request', logger: req.log });
    const { data } = await generateStructured(ctx, {
      system,
      messages: [{ role: 'user', content: userPrompt }],
      schema: contentSchema,
      maxTokens: 1400,
      mock: () => mockContent(req.authUser!.locale, item),
    });
    await app.db.insert(contentVersions).values({ contentItemId: id, userId, title: item.title, body: item.body });
    const [updated] = await app.db
      .update(contentItems)
      .set({ title: data.title, body: data.body, hashtags: data.hashtags, updatedAt: new Date() })
      .where(and(eq(contentItems.id, id), eq(contentItems.userId, userId)))
      .returning();
    return { item: updated! };
  });

  app.delete('/content-items/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const deleted = await app.db
      .delete(contentItems)
      .where(and(eq(contentItems.id, id), eq(contentItems.userId, userId)))
      .returning({ id: contentItems.id });
    if (deleted.length === 0) throw notFound('Content item');
    return { ok: true };
  });
}
