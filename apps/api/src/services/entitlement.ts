import { and, desc, eq } from 'drizzle-orm';
import { GRACE_DAYS, PLANS, TRIAL_DAYS, type Plan, type PlanCode } from '@promoai/shared';
import type { AppDb } from '../db/client';
import { subscriptions } from '../db/schema';

export type EntitlementStatus = 'free' | 'trial' | 'active' | 'grace' | 'expired';

export type Entitlement = {
  plan: Plan;
  status: EntitlementStatus;
  expiresAt: Date | null;
  autoRenew: boolean;
  store: string;
  period: string;
};

const DAY = 86_400_000;

export function currentPeriod(now = new Date()): string {
  return now.toISOString().slice(0, 7);
}

export function trialEndsAt(from = new Date()): Date {
  return new Date(from.getTime() + TRIAL_DAYS * DAY);
}

export async function getEntitlement(db: AppDb, userId: string, now = new Date()): Promise<Entitlement> {
  const sub = await db.query.subscriptions.findFirst({
    where: eq(subscriptions.userId, userId),
    orderBy: [desc(subscriptions.createdAt)],
  });
  const free: Entitlement = { plan: PLANS.free, status: 'free', expiresAt: null, autoRenew: false, store: 'none', period: 'month' };
  if (!sub) return free;
  const plan = PLANS[sub.planCode as PlanCode] ?? PLANS.free;
  const expires = new Date(sub.expiresAt);
  const graceEnds = new Date(expires.getTime() + GRACE_DAYS * DAY);
  const base = { plan, expiresAt: expires, autoRenew: sub.autoRenew, store: sub.store, period: sub.period };

  if (sub.status === 'trial') {
    if (expires.getTime() > now.getTime()) return { ...base, status: 'trial' };
    return { ...free, status: 'expired', expiresAt: expires };
  }
  if (sub.status === 'active') {
    if (expires.getTime() > now.getTime()) return { ...base, status: 'active' };
    if (graceEnds.getTime() > now.getTime()) return { ...base, status: 'grace' };
    return { ...free, status: 'expired', expiresAt: expires };
  }
  return { ...free, status: 'expired', expiresAt: expires };
}

/** Plan used for limits. Trial and grace keep paid limits. */
export function effectivePlan(e: Entitlement): Plan {
  return e.status === 'free' || e.status === 'expired' ? PLANS.free : e.plan;
}
