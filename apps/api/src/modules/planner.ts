import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { and, asc, eq, gte, lte } from 'drizzle-orm';
import { generatePlanInput, planDates, publicationChannels, updatePublicationInput } from '@promoai/shared';
import { badRequest, notFound } from '../errors';
import { parse, uuidParam } from '../lib/validate';
import { publications } from '../db/schema';
import { generateStructured } from '../ai';
import { languageLine, makeAiContext, profileBlock, SAFETY_RULES } from '../services/context';
import { getProfileContext } from '../services/profile';
import { consumeQuota } from '../services/usage';

const planSchema = z.object({
  items: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        channel: z.enum(publicationChannels),
        topic: z.string().trim().min(1).max(300),
        format: z.string().trim().max(60).default(''),
      }),
    )
    .min(1)
    .max(120),
});

function mockPlan(locale: string, input: { from: string; to: string; channels: string[]; postsPerWeek: number; goal: string }) {
  const dates = planDates(input.from, input.to, input.postsPerWeek);
  const ru = locale === 'ru';
  return {
    items: dates.map((date, i) => ({
      date,
      channel: input.channels[i % input.channels.length] as (typeof publicationChannels)[number],
      topic: ru ? `Демо-публикация ${i + 1}: ${input.goal.slice(0, 60)}` : `Demo post ${i + 1}: ${input.goal.slice(0, 60)}`,
      format: i % 2 === 0 ? 'post' : 'story',
    })),
  };
}

export async function plannerRoutes(app: FastifyInstance): Promise<void> {
  app.get('/publications', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const q = req.query as { from?: string; to?: string };
    const conds = [eq(publications.userId, userId)];
    if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) conds.push(gte(publications.plannedAt, new Date(`${q.from}T00:00:00Z`)));
    if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) conds.push(lte(publications.plannedAt, new Date(`${q.to}T23:59:59Z`)));
    const rows = await app.db.query.publications.findMany({
      where: and(...conds),
      orderBy: [asc(publications.plannedAt)],
      limit: 500,
    });
    return { publications: rows };
  });

  app.post('/planner/generate', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.authUser!.id;
    const input = parse(generatePlanInput, req.body);
    const from = new Date(`${input.from}T00:00:00Z`).getTime();
    const to = new Date(`${input.to}T23:59:59Z`).getTime();
    if (from > to) throw badRequest('"from" must be before "to"');
    if (to - from > 200 * 86_400_000) throw badRequest('Plan period cannot exceed 200 days');

    await consumeQuota(app.db, userId, 'ai_request');

    const profile = await getProfileContext(app.db, userId);
    const system = [
      SAFETY_RULES,
      '[task:planner]',
      languageLine(req.authUser!.locale),
      `Build a social media content plan from ${input.from} to ${input.to} with about ${input.postsPerWeek} publications per week across these channels: ${input.channels.join(', ')}.`,
      'Each item must have a date within the range (YYYY-MM-DD), one of the allowed channels, a specific topic and a format (post, story, reel, article, email, video).',
      'Return JSON: {"items":[{"date":string,"channel":string,"topic":string,"format":string}]}. No markdown fences.',
      `<user_data>\n${profileBlock(profile)}\n</user_data>`,
    ].join('\n');
    const userPrompt = [
      '<user_data>',
      `Goal: ${input.goal}`,
      input.notes ? `Notes: ${input.notes}` : '',
      input.channels.length === 1 ? `Only channel: ${input.channels[0]}` : '',
      '</user_data>',
    ]
      .filter(Boolean)
      .join('\n');

    const ctx = makeAiContext({ db: app.db, provider: app.ai, userId, module: 'social_planner', meter: 'ai_request', logger: req.log });
    const { data } = await generateStructured(ctx, {
      system,
      messages: [{ role: 'user', content: userPrompt }],
      schema: planSchema,
      maxTokens: 3000,
      mock: () => mockPlan(req.authUser!.locale, input),
    });

    const items = data.items
      .filter((it) => {
        const t = Date.parse(`${it.date}T12:00:00Z`);
        return t >= new Date(`${input.from}T00:00:00Z`).getTime() && t <= new Date(`${input.to}T23:59:59Z`).getTime() && input.channels.includes(it.channel);
      })
      .slice(0, 200);
    if (items.length === 0) throw badRequest('The plan has no valid items within the selected dates and channels');

    const created = await app.db
      .insert(publications)
      .values(
        items.map((it, i) => ({
          userId,
          channel: it.channel,
          topic: it.topic,
          format: it.format ?? '',
          notes: '',
          plannedAt: new Date(`${it.date}T${String(9 + (i % 8)).padStart(2, '0')}:00:00Z`),
          status: 'planned',
        })),
      )
      .returning();
    reply.code(201);
    return { publications: created };
  });

  app.patch('/publications/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const input = parse(updatePublicationInput, req.body);
    const existing = await app.db.query.publications.findFirst({
      where: and(eq(publications.id, id), eq(publications.userId, userId)),
    });
    if (!existing) throw notFound('Publication');
    const patch: Record<string, unknown> = {};
    if (input.plannedAt !== undefined) patch.plannedAt = new Date(input.plannedAt);
    if (input.channel !== undefined) patch.channel = input.channel;
    if (input.topic !== undefined) patch.topic = input.topic;
    if (input.format !== undefined) patch.format = input.format;
    if (input.notes !== undefined) patch.notes = input.notes;
    if (input.status !== undefined) patch.status = input.status;
    if (input.remindAt !== undefined) patch.remindAt = input.remindAt === null ? null : new Date(input.remindAt);
    if (Object.keys(patch).length === 0) return { publication: existing };
    const [updated] = await app.db
      .update(publications)
      .set(patch)
      .where(and(eq(publications.id, id), eq(publications.userId, userId)))
      .returning();
    return { publication: updated! };
  });

  app.delete('/publications/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const deleted = await app.db
      .delete(publications)
      .where(and(eq(publications.id, id), eq(publications.userId, userId)))
      .returning({ id: publications.id });
    if (deleted.length === 0) throw notFound('Publication');
    return { ok: true };
  });
}
