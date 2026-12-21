import type { FastifyInstance } from 'fastify';
import { and, asc, desc, eq } from 'drizzle-orm';
import { createConversationInput, sendMessageInput } from '@promoai/shared';
import { notFound } from '../errors';
import { parse, uuidParam } from '../lib/validate';
import { conversations, messages } from '../db/schema';
import { generatePlainText } from '../ai';
import { toPlainAnswer } from '../lib/plain-text';
import { languageLine, makeAiContext, profileBlock, SAFETY_RULES } from '../services/context';
import { getProfileContext } from '../services/profile';
import { assertResourceLimit, consumeQuota } from '../services/usage';

const HISTORY_LIMIT = 20;

export async function assistantRoutes(app: FastifyInstance): Promise<void> {
  app.get('/conversations', { preHandler: app.authenticate }, async (req) => {
    const rows = await app.db.query.conversations.findMany({
      where: eq(conversations.userId, req.authUser!.id),
      orderBy: [desc(conversations.updatedAt)],
      limit: 100,
    });
    return { conversations: rows };
  });

  app.post('/conversations', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.authUser!.id;
    await assertResourceLimit(app.db, userId, 'conversations');
    const input = parse(createConversationInput, req.body ?? {});
    const [created] = await app.db
      .insert(conversations)
      .values({ userId, title: input.title || 'New chat' })
      .returning();
    reply.code(201);
    return { conversation: created };
  });

  app.get('/conversations/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const conversation = await app.db.query.conversations.findFirst({
      where: and(eq(conversations.id, id), eq(conversations.userId, userId)),
    });
    if (!conversation) throw notFound('Conversation');
    const rows = await app.db.query.messages.findMany({
      where: and(eq(messages.conversationId, id), eq(messages.userId, userId)),
      orderBy: [asc(messages.createdAt)],
      limit: 500,
    });
    return { conversation, messages: rows };
  });

  app.delete('/conversations/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const deleted = await app.db
      .delete(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, userId)))
      .returning({ id: conversations.id });
    if (deleted.length === 0) throw notFound('Conversation');
    return { ok: true };
  });

  app.post('/conversations/:id/messages', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const input = parse(sendMessageInput, req.body);
    const conversation = await app.db.query.conversations.findFirst({
      where: and(eq(conversations.id, id), eq(conversations.userId, userId)),
    });
    if (!conversation) throw notFound('Conversation');

    await consumeQuota(app.db, userId, 'ai_request');

    const history = await app.db.query.messages.findMany({
      where: and(eq(messages.conversationId, id), eq(messages.userId, userId)),
      orderBy: [desc(messages.createdAt)],
      limit: HISTORY_LIMIT,
    });
    const profile = await getProfileContext(app.db, userId);
    const system = [
      SAFETY_RULES,
      `[task:assistant]`,
      languageLine(req.authUser!.locale),
      'You are PromoAI, a personal marketing assistant for a small business. Give specific, practical, step-by-step advice. Keep answers under 250 words unless the user asks for more.',
      'Reply in plain text only: short paragraphs or a simple list. Do not return JSON and do not put the answer in code blocks. Use JSON only if the user explicitly asks for it.',
      `<user_data>\n${profileBlock(profile)}\n</user_data>`,
    ].join('\n');

    const userMessage = (
      await app.db
        .insert(messages)
        .values({ conversationId: id, userId, role: 'user', content: input.content })
        .returning()
    )[0]!;

    const ctx = makeAiContext({ db: app.db, provider: app.ai, userId, module: 'assistant', meter: 'ai_request', logger: req.log });
    try {
      const res = await generatePlainText(ctx, {
        system,
        messages: [
          ...history.reverse().map((m) => ({ role: m.role as 'user' | 'assistant', content: m.content })),
          { role: 'user', content: input.content },
        ],
        maxTokens: 900,
      });
      const assistantMessage = (
        await app.db
          .insert(messages)
          .values({
            conversationId: id,
            userId,
            role: 'assistant',
            content: toPlainAnswer(res.text),
            tokensIn: res.usage.tokensIn,
            tokensOut: res.usage.tokensOut,
          })
          .returning()
      )[0]!;

      const isFirst = history.length === 0;
      await app.db
        .update(conversations)
        .set({
          updatedAt: new Date(),
          ...(isFirst ? { title: input.content.slice(0, 60) } : {}),
        })
        .where(and(eq(conversations.id, id), eq(conversations.userId, userId)));

      return { userMessage, assistantMessage };
    } catch (e) {
      // Remove the stored user message when the AI call fails so the user can retry cleanly.
      await app.db.delete(messages).where(eq(messages.id, userMessage.id));
      throw e;
    }
  });
}
