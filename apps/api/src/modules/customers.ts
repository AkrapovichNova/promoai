import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, ilike } from 'drizzle-orm';
import { customerEventInput, customerInput, segmentInput, updateCustomerInput } from '@promoai/shared';
import { notFound } from '../errors';
import { parse, uuidParam } from '../lib/validate';
import { customerEvents, customers } from '../db/schema';
import { generateStructured } from '../ai';
import { languageLine, makeAiContext, profileBlock, SAFETY_RULES } from '../services/context';
import { getProfileContext } from '../services/profile';
import { assertResourceLimit, consumeQuota } from '../services/usage';

const segmentSchema = z.object({
  segmentName: z.string().trim().min(1).max(120),
  criteria: z.string().trim().min(1).max(600),
  tags: z.array(z.string().trim().min(1).max(40)).max(10).default([]),
  messageDraft: z.string().trim().min(1).max(1500),
});

export async function customersRoutes(app: FastifyInstance): Promise<void> {
  app.get('/customers', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const q = (req.query as { search?: string }).search?.trim();
    const conds = [eq(customers.userId, userId)];
    if (q) conds.push(ilike(customers.name, `%${q.replace(/[%_]/g, '')}%`));
    const rows = await app.db.query.customers.findMany({
      where: and(...conds),
      orderBy: [desc(customers.createdAt)],
      limit: 500,
    });
    return { customers: rows };
  });

  app.post('/customers', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.authUser!.id;
    const input = parse(customerInput, req.body);
    await assertResourceLimit(app.db, userId, 'customers');
    const [created] = await app.db
      .insert(customers)
      .values({ userId, ...input })
      .returning();
    reply.code(201);
    return { customer: created! };
  });

  app.get('/customers/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const customer = await app.db.query.customers.findFirst({ where: and(eq(customers.id, id), eq(customers.userId, userId)) });
    if (!customer) throw notFound('Customer');
    const events = await app.db.query.customerEvents.findMany({
      where: and(eq(customerEvents.customerId, id), eq(customerEvents.userId, userId)),
      orderBy: [desc(customerEvents.createdAt)],
      limit: 100,
    });
    return { customer, events };
  });

  app.patch('/customers/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const input = parse(updateCustomerInput, req.body);
    const existing = await app.db.query.customers.findFirst({ where: and(eq(customers.id, id), eq(customers.userId, userId)) });
    if (!existing) throw notFound('Customer');
    if (Object.keys(input).length === 0) return { customer: existing };
    const [updated] = await app.db
      .update(customers)
      .set({ ...input, updatedAt: new Date() })
      .where(and(eq(customers.id, id), eq(customers.userId, userId)))
      .returning();
    return { customer: updated! };
  });

  app.delete('/customers/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const deleted = await app.db
      .delete(customers)
      .where(and(eq(customers.id, id), eq(customers.userId, userId)))
      .returning({ id: customers.id });
    if (deleted.length === 0) throw notFound('Customer');
    return { ok: true };
  });

  app.post('/customers/:id/events', { preHandler: app.authenticate }, async (req, reply) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const input = parse(customerEventInput, req.body);
    const customer = await app.db.query.customers.findFirst({ where: and(eq(customers.id, id), eq(customers.userId, userId)) });
    if (!customer) throw notFound('Customer');
    const [event] = await app.db
      .insert(customerEvents)
      .values({ customerId: id, userId, type: input.type, note: input.note })
      .returning();
    await app.db
      .update(customers)
      .set({ lastContactAt: new Date(), updatedAt: new Date() })
      .where(and(eq(customers.id, id), eq(customers.userId, userId)));
    reply.code(201);
    return { event: event! };
  });

  app.post('/customers/segment', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const input = parse(segmentInput, req.body);
    const rows = await app.db.query.customers.findMany({
      where: eq(customers.userId, userId),
      orderBy: [desc(customers.createdAt)],
      limit: 200,
    });
    if (rows.length === 0) return { segment: null, matching: [] };

    await consumeQuota(app.db, userId, 'ai_request');
    const profile = await getProfileContext(app.db, userId);
    const list = rows.slice(0, 80).map((c) => ({ name: c.name, channel: c.channel, tags: c.tags, notes: c.notes.slice(0, 200), lastContactAt: c.lastContactAt }));
    const system = [
      SAFETY_RULES,
      '[task:segment]',
      languageLine(req.authUser!.locale),
      'Choose a useful customer segment for the given goal, describe its criteria, suggest tags and write a short draft message for this channel. The user will review the draft before sending anything.',
      'Return JSON: {"segmentName":string,"criteria":string,"tags":string[],"messageDraft":string}. No markdown fences.',
      `<user_data>\n${profileBlock(profile)}\n</user_data>`,
    ].join('\n');
    const userPrompt = `<user_data>\nGoal: ${input.goal}\n${input.channel ? `Channel: ${input.channel}` : ''}\nCustomers: ${JSON.stringify(list)}\n</user_data>`;

    const ctx = makeAiContext({ db: app.db, provider: app.ai, userId, module: 'customers', meter: 'ai_request', logger: req.log });
    const { data } = await generateStructured(ctx, {
      system,
      messages: [{ role: 'user', content: userPrompt }],
      schema: segmentSchema,
      maxTokens: 900,
      mock: () => {
        const ru = req.authUser!.locale === 'ru';
        return {
          segmentName: ru ? 'Активные клиенты' : 'Active customers',
          criteria: ru ? 'Клиенты с покупкой за последние 30 дней' : 'Customers who purchased in the last 30 days',
          tags: ['active'],
          messageDraft: ru
            ? `Здравствуйте! Рады видеть вас снова. ${input.goal}. Подключите AI-провайдера для настоящего текста.`
            : `Hello! Great to see you again. ${input.goal}. Connect an AI provider for real text.`,
        };
      },
    });

    const wanted = new Set((data.tags ?? []).map((t) => t.toLowerCase()));
    const matching = rows
      .filter((c) => (c.tags ?? []).some((t) => wanted.has(t.toLowerCase())))
      .map((c) => ({ id: c.id, name: c.name, contact: c.contact, channel: c.channel, tags: c.tags }));
    return { segment: data, matching };
  });
}
