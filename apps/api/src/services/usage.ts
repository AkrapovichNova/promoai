import { sql } from 'drizzle-orm';
import { ERROR_CODES, type PlanLimits } from '@promoai/shared';
import type { AppDb } from '../db/client';
import { AppError, limitReached } from '../errors';
import { currentPeriod, effectivePlan, getEntitlement, type Entitlement } from './entitlement';

export type MeteredKind = 'ai_request' | 'image';
export type ResourceKind = 'adProjects' | 'contentItems' | 'customers' | 'conversations';

const LIMIT_KEY: Record<MeteredKind, keyof PlanLimits> = {
  ai_request: 'aiRequests',
  image: 'imagesPerMonth',
};

const RESOURCE_TABLE: Record<ResourceKind, 'ad_projects' | 'content_items' | 'customers' | 'conversations'> = {
  adProjects: 'ad_projects',
  contentItems: 'content_items',
  customers: 'customers',
  conversations: 'conversations',
};

/**
 * Atomically consume one unit of a monthly quota.
 * Returns the new used count. Throws LIMIT_REACHED when the plan limit is exhausted.
 */
export async function consumeQuota(db: AppDb, userId: string, kind: MeteredKind): Promise<{ used: number; limit: number }> {
  const ent = await getEntitlement(db, userId);
  const plan = effectivePlan(ent);
  const limit = plan.limits[LIMIT_KEY[kind]];
  if (limit <= 0) {
    throw new AppError(ERROR_CODES.LIMIT_REACHED, `Your ${plan.name} plan does not include this feature. Upgrade to continue.`);
  }
  const period = currentPeriod();
  const res = await db.execute(sql`
    INSERT INTO usage_counters (user_id, period, module, count)
    VALUES (${userId}, ${period}, ${kind}, 1)
    ON CONFLICT (user_id, period, module)
    DO UPDATE SET count = usage_counters.count + 1
    WHERE usage_counters.count < ${limit}
    RETURNING count
  `);
  const rows = (res as unknown as { rows: Array<{ count: number }> }).rows ?? [];
  if (rows.length === 0) {
    throw limitReached(`Monthly limit reached (${limit}). Upgrade your plan to continue.`);
  }
  return { used: Number(rows[0]!.count), limit };
}

export async function refundQuota(db: AppDb, userId: string, kind: MeteredKind): Promise<void> {
  const period = currentPeriod();
  await db.execute(sql`
    UPDATE usage_counters SET count = GREATEST(count - 1, 0)
    WHERE user_id = ${userId} AND period = ${period} AND module = ${kind}
  `);
}

export async function getUsageSummary(db: AppDb, userId: string, ent?: Entitlement) {
  const entitlement = ent ?? (await getEntitlement(db, userId));
  const plan = effectivePlan(entitlement);
  const period = currentPeriod();
  const counters = await db.execute(sql`
    SELECT module, count FROM usage_counters WHERE user_id = ${userId} AND period = ${period}
  `);
  const counterRows = (counters as unknown as { rows: Array<{ module: string; count: number }> }).rows ?? [];
  const used = (module: string) => Number(counterRows.find((r) => r.module === module)?.count ?? 0);

  const counts: Record<ResourceKind, number> = { adProjects: 0, contentItems: 0, customers: 0, conversations: 0 };
  for (const key of Object.keys(RESOURCE_TABLE) as ResourceKind[]) {
    const table = RESOURCE_TABLE[key];
    const res = await db.execute(sql.raw(`SELECT count(*)::int AS c FROM ${table} WHERE user_id = '${userId.replace(/'/g, "''")}'`));
    const rows = (res as unknown as { rows: Array<{ c: number }> }).rows ?? [];
    counts[key] = Number(rows[0]?.c ?? 0);
  }

  const items = [
    { key: 'aiRequests', label: 'AI requests', used: used('ai_request'), limit: plan.limits.aiRequests },
    { key: 'imagesPerMonth', label: 'Ad images', used: used('image'), limit: plan.limits.imagesPerMonth },
    { key: 'adProjects', label: 'Ad projects', used: counts.adProjects, limit: plan.limits.adProjects },
    { key: 'contentItems', label: 'Content items', used: counts.contentItems, limit: plan.limits.contentItems },
    { key: 'customers', label: 'Customers', used: counts.customers, limit: plan.limits.customers },
    { key: 'conversations', label: 'Conversations', used: counts.conversations, limit: plan.limits.conversations },
  ];
  return { period, items };
}

/** Check a "count of rows" limit before creating a new resource. */
export async function assertResourceLimit(db: AppDb, userId: string, kind: ResourceKind): Promise<void> {
  const ent = await getEntitlement(db, userId);
  const plan = effectivePlan(ent);
  const limit = plan.limits[kind];
  const table = RESOURCE_TABLE[kind];
  const res = await db.execute(sql.raw(`SELECT count(*)::int AS c FROM ${table} WHERE user_id = '${userId.replace(/'/g, "''")}'`));
  const rows = (res as unknown as { rows: Array<{ c: number }> }).rows ?? [];
  const current = Number(rows[0]?.c ?? 0);
  if (current >= limit) {
    throw limitReached(`Plan limit reached for ${kind} (${limit}). Upgrade your plan to add more.`);
  }
}
