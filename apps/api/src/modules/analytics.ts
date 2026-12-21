import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq, gte, lte } from 'drizzle-orm';
import {
  groupTotalsByChannel,
  importMetricsInput,
  insightsInput,
  metricInput,
  parseMetricsCsv,
  sumMetrics,
  updateMetricInput,
  type MetricRow,
} from '@promoai/shared';
import { badRequest, notFound } from '../errors';
import { parse, uuidParam } from '../lib/validate';
import { metricInsights, metrics } from '../db/schema';
import { generateStructured } from '../ai';
import { languageLine, makeAiContext, profileBlock, SAFETY_RULES } from '../services/context';
import { getProfileContext } from '../services/profile';
import { consumeQuota } from '../services/usage';

const insightSchema = z.object({
  summary: z.string().trim().min(10).max(3000),
  strengths: z.array(z.string().trim().min(1).max(400)).max(8).default([]),
  problems: z.array(z.string().trim().min(1).max(400)).max(8).default([]),
  recommendations: z.array(z.string().trim().min(1).max(400)).max(8).default([]),
});

function dateRange(q: { from?: string; to?: string }): { from?: string; to?: string } {
  const ok = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
  return { from: ok(q.from) ? q.from : undefined, to: ok(q.to) ? q.to : undefined };
}

export async function analyticsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/metrics', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const { from, to } = dateRange(req.query as { from?: string; to?: string });
    const conds = [eq(metrics.userId, userId)];
    if (from) conds.push(gte(metrics.date, from));
    if (to) conds.push(lte(metrics.date, to));
    const rows = await app.db.query.metrics.findMany({
      where: and(...conds),
      orderBy: [desc(metrics.date)],
      limit: 2000,
    });
    return { metrics: rows };
  });

  app.post('/metrics', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.authUser!.id;
    const input = parse(metricInput, req.body);
    const [created] = await app.db
      .insert(metrics)
      .values({ userId, ...input, source: 'manual' })
      .returning();
    reply.code(201);
    return { metric: created! };
  });

  app.post('/metrics/import', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const input = parse(importMetricsInput, req.body);
    const { rows, errors } = parseMetricsCsv(input.csv);
    if (rows.length === 0) throw badRequest('No valid rows found in CSV', errors);
    await app.db.insert(metrics).values(rows.map((r) => ({ userId, ...r, source: 'csv' })));
    return { imported: rows.length, errors };
  });

  app.patch('/metrics/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const input = parse(updateMetricInput, req.body);
    const existing = await app.db.query.metrics.findFirst({ where: and(eq(metrics.id, id), eq(metrics.userId, userId)) });
    if (!existing) throw notFound('Metric');
    if (Object.keys(input).length === 0) return { metric: existing };
    const [updated] = await app.db
      .update(metrics)
      .set(input)
      .where(and(eq(metrics.id, id), eq(metrics.userId, userId)))
      .returning();
    return { metric: updated! };
  });

  app.delete('/metrics/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const deleted = await app.db
      .delete(metrics)
      .where(and(eq(metrics.id, id), eq(metrics.userId, userId)))
      .returning({ id: metrics.id });
    if (deleted.length === 0) throw notFound('Metric');
    return { ok: true };
  });

  app.get('/analytics/summary', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const { from, to } = dateRange(req.query as { from?: string; to?: string });
    const conds = [eq(metrics.userId, userId)];
    if (from) conds.push(gte(metrics.date, from));
    if (to) conds.push(lte(metrics.date, to));
    const rows = await app.db.query.metrics.findMany({ where: and(...conds), limit: 5000 });
    const mapped: MetricRow[] = rows.map((r) => ({
      channel: r.channel,
      date: r.date,
      impressions: r.impressions,
      clicks: r.clicks,
      spend: r.spend,
      conversions: r.conversions,
      revenue: r.revenue,
    }));
    const byDay = new Map<string, MetricRow[]>();
    for (const r of mapped) {
      const list = byDay.get(r.date) ?? [];
      list.push(r);
      byDay.set(r.date, list);
    }
    const timeseries = [...byDay.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([date, list]) => ({ date, ...sumMetrics(list) }));
    return {
      totals: sumMetrics(mapped),
      byChannel: groupTotalsByChannel(mapped),
      timeseries,
      entries: mapped.length,
    };
  });

  app.get('/analytics/insights', { preHandler: app.authenticate }, async (req) => {
    const rows = await app.db.query.metricInsights.findMany({
      where: eq(metricInsights.userId, req.authUser!.id),
      orderBy: [desc(metricInsights.createdAt)],
      limit: 50,
    });
    return { insights: rows };
  });

  app.post('/analytics/insights', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.authUser!.id;
    const input = parse(insightsInput, req.body);
    if (input.from > input.to) throw badRequest('"from" must be before "to"');
    const rows = await app.db.query.metrics.findMany({
      where: and(eq(metrics.userId, userId), gte(metrics.date, input.from), lte(metrics.date, input.to)),
      limit: 5000,
    });
    if (rows.length === 0) throw badRequest('No metrics found for this period. Add metrics first.');

    await consumeQuota(app.db, userId, 'ai_request');
    const mapped: MetricRow[] = rows.map((r) => ({
      channel: r.channel,
      date: r.date,
      impressions: r.impressions,
      clicks: r.clicks,
      spend: r.spend,
      conversions: r.conversions,
      revenue: r.revenue,
    }));
    const totals = sumMetrics(mapped);
    const byChannel = groupTotalsByChannel(mapped);
    const profile = await getProfileContext(app.db, userId);

    const system = [
      SAFETY_RULES,
      '[task:insight]',
      languageLine(req.authUser!.locale),
      'You analyse marketing metrics for a small business. All numbers are already calculated. Use only these numbers; do not invent others.',
      'Explain what the numbers mean, what works, what needs attention and 3-5 concrete next actions.',
      'Return JSON: {"summary":string,"strengths":string[],"problems":string[],"recommendations":string[]}. No markdown fences.',
      `<user_data>\n${profileBlock(profile)}\n</user_data>`,
    ].join('\n');
    const userPrompt = `<user_data>\nPeriod: ${input.from} to ${input.to}\nTotals (JSON): ${JSON.stringify(totals)}\nBy channel (JSON): ${JSON.stringify(byChannel)}\n${input.focus ? `Focus: ${input.focus}` : ''}\n</user_data>`;

    const ctx = makeAiContext({ db: app.db, provider: app.ai, userId, module: 'analytics', meter: 'ai_request', logger: req.log });
    const { data } = await generateStructured(ctx, {
      system,
      messages: [{ role: 'user', content: userPrompt }],
      schema: insightSchema,
      maxTokens: 1400,
      mock: () => {
        const ru = req.authUser!.locale === 'ru';
        return {
          summary: ru
            ? `Демо-разбор за период ${input.from} — ${input.to}: расход ${totals.spend.toFixed(2)}, выручка ${totals.revenue.toFixed(2)}, кликов ${totals.clicks}. Подключите AI-провайдера для настоящего анализа.`
            : `Demo review for ${input.from} — ${input.to}: spend ${totals.spend.toFixed(2)}, revenue ${totals.revenue.toFixed(2)}, clicks ${totals.clicks}. Connect an AI provider for a real analysis.`,
          strengths: [ru ? 'Данные собраны и посчитаны' : 'Data is collected and calculated'],
          problems: totals.spend > 0 && totals.revenue < totals.spend ? [ru ? 'Выручка ниже расходов' : 'Revenue is below spend'] : [],
          recommendations: [ru ? 'Проверьте каналы с самым высоким CPC' : 'Review channels with the highest CPC'],
        };
      },
    });

    const [saved] = await app.db
      .insert(metricInsights)
      .values({
        userId,
        fromDate: input.from,
        toDate: input.to,
        summary: data.summary,
        strengths: data.strengths,
        problems: data.problems,
        recommendations: data.recommendations,
      })
      .returning();
    reply.code(201);
    return { insight: saved!, totals };
  });
}
