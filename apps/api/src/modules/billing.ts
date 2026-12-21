import { timingSafeEqual } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import { activatePlanInput, ERROR_CODES, PLANS, type PlanCode } from '@promoai/shared';
import { AppError } from '../errors';
import { parse } from '../lib/validate';
import { billingEvents, subscriptions } from '../db/schema';
import { currentPeriod, effectivePlan, getEntitlement, trialEndsAt } from '../services/entitlement';
import { getUsageSummary } from '../services/usage';

const DAY = 86_400_000;

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ba.length !== bb.length) return false;
  return timingSafeEqual(ba, bb);
}

function planFromProductId(productId: string): PlanCode {
  const p = productId.toLowerCase();
  if (p.includes('business')) return 'business';
  return 'pro';
}

type RcEvent = {
  id?: string;
  type?: string;
  app_user_id?: string;
  product_id?: string;
  original_transaction_id?: string;
  expires_at_ms?: number;
  period_type?: string;
  store?: string;
};

export async function billingRoutes(app: FastifyInstance): Promise<void> {
  app.get('/billing/me', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const entitlement = await getEntitlement(app.db, userId);
    const usage = await getUsageSummary(app.db, userId, entitlement);
    const showIntro = entitlement.status === 'free' && entitlement.expiresAt === null;
    return {
      entitlement: {
        planCode: entitlement.plan.code,
        planName: entitlement.plan.name,
        status: entitlement.status,
        expiresAt: entitlement.expiresAt,
        autoRenew: entitlement.autoRenew,
        store: entitlement.store,
        period: entitlement.period,
        limits: entitlement.plan.limits,
        effectivePlanCode: effectivePlan(entitlement).code,
        trialAvailable: showIntro,
      },
      usage,
      billingMode: app.config.BILLING_MODE,
    };
  });

  // Start the 7-day Pro trial on demand (only when the user has never had a subscription).
  app.post('/billing/start-trial', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const existing = await app.db.query.subscriptions.findFirst({ where: eq(subscriptions.userId, userId) });
    if (existing) throw new AppError(ERROR_CODES.CONFLICT, 'Trial is not available for this account');
    await app.db.insert(subscriptions).values({
      userId,
      planCode: 'pro',
      period: 'month',
      status: 'trial',
      store: 'none',
      expiresAt: trialEndsAt(),
    });
    const entitlement = await getEntitlement(app.db, userId);
    return { entitlement: { planCode: entitlement.plan.code, status: entitlement.status, expiresAt: entitlement.expiresAt } };
  });

  // Local development only: activates a plan without a store. Disabled in production config.
  app.post('/billing/dev-activate', { preHandler: app.authenticate }, async (req) => {
    if (app.config.BILLING_MODE !== 'dev') throw new AppError(ERROR_CODES.FORBIDDEN, 'Dev billing is disabled');
    const userId = req.authUser!.id;
    const input = parse(activatePlanInput, req.body);
    const plan = PLANS[input.planCode];
    const expiresAt = new Date(Date.now() + (input.period === 'year' ? 365 : 30) * DAY);
    const existing = await app.db.query.subscriptions.findFirst({
      where: eq(subscriptions.userId, userId),
      orderBy: [desc(subscriptions.createdAt)],
    });
    if (existing) {
      await app.db
        .update(subscriptions)
        .set({ planCode: plan.code, period: input.period, status: 'active', store: 'dev', autoRenew: true, expiresAt, updatedAt: new Date() })
        .where(and(eq(subscriptions.id, existing.id), eq(subscriptions.userId, userId)));
    } else {
      await app.db.insert(subscriptions).values({
        userId,
        planCode: plan.code,
        period: input.period,
        status: 'active',
        store: 'dev',
        autoRenew: true,
        expiresAt,
      });
    }
    const entitlement = await getEntitlement(app.db, userId);
    return {
      entitlement: {
        planCode: entitlement.plan.code,
        status: entitlement.status,
        expiresAt: entitlement.expiresAt,
        period: currentPeriod(),
      },
    };
  });

  // RevenueCat webhook. Configure the same secret in RevenueCat dashboard and REVENUECAT_WEBHOOK_SECRET.
  app.post('/billing/webhook', { config: { rateLimit: false } }, async (req, reply) => {
    const secret = app.config.REVENUECAT_WEBHOOK_SECRET;
    if (!secret) throw new AppError(ERROR_CODES.FORBIDDEN, 'Webhook is not configured');
    const header = String(req.headers.authorization ?? '');
    const provided = header.startsWith('Bearer ') ? header.slice(7) : header;
    if (!safeEqual(provided, secret)) throw new AppError(ERROR_CODES.UNAUTHORIZED, 'Invalid webhook signature');

    const body = (req.body ?? {}) as { event?: RcEvent };
    const ev = body.event;
    if (!ev || !ev.type || !ev.app_user_id) throw new AppError(ERROR_CODES.VALIDATION, 'Invalid webhook payload');
    const userId = ev.app_user_id;

    const inserted = await app.db
      .insert(billingEvents)
      .values({
        userId,
        store: ev.store ?? 'unknown',
        eventType: ev.type,
        eventId: ev.id ?? null,
        payload: body as object,
      })
      .onConflictDoNothing({ target: billingEvents.eventId })
      .returning({ id: billingEvents.id });
    if (inserted.length === 0) {
      reply.code(200);
      return { ok: true, duplicate: true };
    }

    const user = await app.db.query.users.findFirst({ where: eq((await import('../db/schema')).users.id, userId) });
    if (!user) {
      reply.code(200);
      return { ok: true, ignored: 'unknown_user' };
    }

    const activeTypes = new Set(['INITIAL_PURCHASE', 'RENEWAL', 'PRODUCT_CHANGE', 'UNCANCELLATION', 'NON_RENEWING_PURCHASE']);
    const now = new Date();
    const existingByTx = ev.original_transaction_id
      ? await app.db.query.subscriptions.findFirst({ where: eq(subscriptions.originalTransactionId, ev.original_transaction_id) })
      : undefined;
    const latest = existingByTx ?? (await app.db.query.subscriptions.findFirst({ where: eq(subscriptions.userId, userId), orderBy: [desc(subscriptions.createdAt)] }));

    const base = {
      planCode: planFromProductId(ev.product_id ?? (latest?.planCode ?? 'pro')),
      period: ev.period_type === 'ANNUAL' ? 'year' : 'month',
      store: (ev.store ?? 'apple').toLowerCase().includes('play') ? 'google' : 'apple',
      productId: ev.product_id ?? '',
      originalTransactionId: ev.original_transaction_id ?? latest?.originalTransactionId ?? null,
      expiresAt: ev.expires_at_ms ? new Date(ev.expires_at_ms) : (latest?.expiresAt ?? new Date(now.getTime() + 30 * DAY)),
      updatedAt: now,
    };

    if (activeTypes.has(ev.type)) {
      const patch = { ...base, status: 'active', autoRenew: true };
      if (latest) {
        await app.db.update(subscriptions).set(patch).where(eq(subscriptions.id, latest.id));
      } else {
        await app.db.insert(subscriptions).values({ userId, ...patch });
      }
    } else if (ev.type === 'CANCELLATION') {
      if (latest) await app.db.update(subscriptions).set({ autoRenew: false, updatedAt: now }).where(eq(subscriptions.id, latest.id));
    } else if (ev.type === 'EXPIRATION') {
      if (latest) await app.db.update(subscriptions).set({ status: 'expired', autoRenew: false, updatedAt: now }).where(eq(subscriptions.id, latest.id));
    }
    // BILLING_ISSUE and other events keep the current status; grace period is calculated from expiresAt.

    reply.code(200);
    return { ok: true };
  });
}
