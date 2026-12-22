import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { loadConfig } from '../src/config';
import { createDb, type DbHandle } from '../src/db/client';
import { buildApp } from '../src/app';
import { MockProvider } from '../src/ai/mock';
import type { AiProvider, TextRequest, TextResult } from '../src/ai';
import { subscriptions } from '../src/db/schema';
import { eq } from 'drizzle-orm';

const config = loadConfig({
  NODE_ENV: 'test',
  JWT_SECRET: 'test-secret-for-vitest-only-123456',
  AI_PROVIDER: 'mock',
  BILLING_MODE: 'dev',
  REVENUECAT_WEBHOOK_SECRET: 'whsec_test',
  LOG_LEVEL: 'error',
} as NodeJS.ProcessEnv);

let handle: DbHandle;
let app: FastifyInstance;

async function register(email: string, name = 'Test User') {
  const res = await app.inject({
    method: 'POST',
    url: '/auth/register',
    payload: { email, password: 'password123', name, locale: 'en' },
  });
  expect(res.statusCode).toBe(201);
  const body = res.json();
  return { access: body.accessToken as string, refresh: body.refreshToken as string, user: body.user, headers: { authorization: `Bearer ${body.accessToken}` } };
}

async function usageCount(userId: string, module: string): Promise<number> {
  const res = await handle.db.execute(
    sql`SELECT count FROM usage_counters WHERE user_id = ${userId} AND module = ${module} AND period = to_char(now() at time zone 'utc', 'YYYY-MM')`,
  );
  const rows = (res as unknown as { rows: Array<{ count: number }> }).rows ?? [];
  return Number(rows[0]?.count ?? 0);
}

beforeAll(async () => {
  handle = await createDb(config, { inMemory: true });
  app = await buildApp({ config, db: handle.db, ai: new MockProvider(config.PUBLIC_URL), logger: false });
});

afterAll(async () => {
  await app.close();
  await handle.close();
});

describe('meta', () => {
  it('reports health and plans', async () => {
    const health = await app.inject({ method: 'GET', url: '/health' });
    expect(health.statusCode).toBe(200);
    const body = health.json();
    expect(body).toMatchObject({ ok: true, ai: 'mock', aiReady: true });
    expect(body.providers).toEqual({
      baseten: { configured: false, keyAccepted: null, error: 'Not checked' },
      wavespeed: { configured: false, keyAccepted: null, error: 'Not checked' },
    });
    expect(typeof body.checkedAt).toBe('string');
    const plans = (await app.inject({ method: 'GET', url: '/plans' })).json();
    expect(plans.plans.map((p: { code: string }) => p.code)).toEqual(['free', 'pro', 'business']);
  });

  it('returns a structured 404 for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/does-not-exist' });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe('NOT_FOUND');
    expect(res.json().error.retryable).toBe(false);
  });
});

describe('auth', () => {
  it('registers, logs in, rotates refresh tokens and detects reuse', async () => {
    const email = `auth-${Date.now()}@test.dev`;
    const reg = await app.inject({ method: 'POST', url: '/auth/register', payload: { email, password: 'password123', name: 'Anna' } });
    expect(reg.statusCode).toBe(201);
    const tokens = reg.json();

    const me = await app.inject({ method: 'GET', url: '/auth/me', headers: { authorization: `Bearer ${tokens.accessToken}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.email).toBe(email);

    const dup = await app.inject({ method: 'POST', url: '/auth/register', payload: { email, password: 'password123', name: 'Anna' } });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().error.code).toBe('EMAIL_TAKEN');

    const badPass = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'wrong-password' } });
    expect(badPass.statusCode).toBe(401);
    expect(badPass.json().error.code).toBe('INVALID_CREDENTIALS');

    const login = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password: 'password123' } });
    expect(login.statusCode).toBe(200);
    const refreshToken = login.json().refreshToken;

    const refreshed = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(refreshed.statusCode).toBe(200);
    const newRefresh = refreshed.json().refreshToken;
    expect(newRefresh).not.toBe(refreshToken);

    // Reuse of the old token must fail and revoke the new session too.
    const reuse = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken } });
    expect(reuse.statusCode).toBe(401);
    const afterReuse = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: newRefresh } });
    expect(afterReuse.statusCode).toBe(401);
  });

  it('rejects requests without a valid token', async () => {
    const res = await app.inject({ method: 'GET', url: '/business-profile' });
    expect(res.statusCode).toBe(401);
    expect(res.json().error.code).toBe('UNAUTHORIZED');
    const garbage = await app.inject({ method: 'GET', url: '/business-profile', headers: { authorization: 'Bearer nope' } });
    expect(garbage.statusCode).toBe(401);
  });

  it('validates input and returns details', async () => {
    const res = await app.inject({ method: 'POST', url: '/auth/register', payload: { email: 'not-an-email', password: '123', name: '' } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error.code).toBe('VALIDATION');
    expect(Array.isArray(res.json().error.details)).toBe(true);
  });

  it('logs out a session', async () => {
    const u = await register(`logout-${Date.now()}@test.dev`);
    const out = await app.inject({ method: 'POST', url: '/auth/logout', payload: { refreshToken: u.refresh } });
    expect(out.statusCode).toBe(200);
    const again = await app.inject({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: u.refresh } });
    expect(again.statusCode).toBe(401);
  });
});

describe('business profile and modules', () => {
  it('saves the business profile and uses it in AI calls', async () => {
    const u = await register(`profile-${Date.now()}@test.dev`);
    const empty = await app.inject({ method: 'GET', url: '/business-profile', headers: u.headers });
    expect(empty.json().profile).toBeNull();
    const put = await app.inject({
      method: 'PUT',
      url: '/business-profile',
      headers: u.headers,
      payload: { name: 'Coffee House', industry: 'Cafe', tone: 'friendly', advantages: ['Fresh beans'] },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().profile.name).toBe('Coffee House');
    const get = await app.inject({ method: 'GET', url: '/business-profile', headers: u.headers });
    expect(get.json().profile.advantages).toEqual(['Fresh beans']);
  });

  it('accepts long website links and long advantage lines in the business profile', async () => {
    const u = await register(`profile-long-${Date.now()}@test.dev`);
    const website = `https://www.google.com/url?sa=i&source=images&${'x'.repeat(400)}`;
    const advantage = 'a'.repeat(450);
    const put = await app.inject({
      method: 'PUT',
      url: '/business-profile',
      headers: u.headers,
      payload: { name: 'Shashlik House', industry: 'Cafe', tone: 'professional', advantages: [advantage], website },
    });
    expect(put.statusCode).toBe(200);
    expect(put.json().profile.website).toBe(website);
    expect(put.json().profile.advantages).toEqual([advantage]);
  });

  it('names the invalid field in the validation message', async () => {
    const u = await register(`profile-bad-${Date.now()}@test.dev`);
    const put = await app.inject({
      method: 'PUT',
      url: '/business-profile',
      headers: u.headers,
      payload: { name: '', industry: 'Cafe' },
    });
    expect(put.statusCode).toBe(400);
    expect(put.json().error.message).toContain('name');
  });

  it('runs the assistant flow and stores messages', async () => {
    const u = await register(`chat-${Date.now()}@test.dev`);
    const conv = await app.inject({ method: 'POST', url: '/conversations', headers: u.headers, payload: {} });
    expect(conv.statusCode).toBe(201);
    const id = conv.json().conversation.id;
    const msg = await app.inject({ method: 'POST', url: `/conversations/${id}/messages`, headers: u.headers, payload: { content: 'How do I get more customers?' } });
    expect(msg.statusCode).toBe(200);
    expect(msg.json().assistantMessage.role).toBe('assistant');
    expect(msg.json().assistantMessage.content.length).toBeGreaterThan(10);
    const detail = await app.inject({ method: 'GET', url: `/conversations/${id}`, headers: u.headers });
    expect(detail.json().messages).toHaveLength(2);
    expect(detail.json().conversation.title).toContain('more customers');
    const list = await app.inject({ method: 'GET', url: '/conversations', headers: u.headers });
    expect(list.json().conversations).toHaveLength(1);
    expect(await usageCount(u.user.id, 'ai_request')).toBe(1);
  });

  it('generates, edits and regenerates content with version history', async () => {
    const u = await register(`content-${Date.now()}@test.dev`);
    const gen = await app.inject({
      method: 'POST',
      url: '/content-items/generate',
      headers: u.headers,
      payload: { type: 'post', channel: 'instagram', topic: 'Spring menu launch' },
    });
    expect(gen.statusCode).toBe(201);
    const id = gen.json().item.id;
    const patch = await app.inject({ method: 'PATCH', url: `/content-items/${id}`, headers: u.headers, payload: { body: 'Edited body text for the post', status: 'ready' } });
    expect(patch.statusCode).toBe(200);
    expect(patch.json().item.status).toBe('ready');
    const regen = await app.inject({ method: 'POST', url: `/content-items/${id}/regenerate`, headers: u.headers, payload: { instructions: 'shorter' } });
    expect(regen.statusCode).toBe(200);
    const detail = await app.inject({ method: 'GET', url: `/content-items/${id}`, headers: u.headers });
    expect(detail.json().versions.length).toBeGreaterThanOrEqual(3);
  });

  it('creates ad variants and an ad image', async () => {
    const u = await register(`ads-${Date.now()}@test.dev`);
    const gen = await app.inject({
      method: 'POST',
      url: '/ad-projects',
      headers: u.headers,
      payload: { title: 'Summer promo', platform: 'instagram', goal: 'sales', product: 'Iced latte', audience: 'Office workers', offer: '2 for 1' },
    });
    expect(gen.statusCode).toBe(201);
    const { project, variants } = gen.json();
    expect(variants.length).toBeGreaterThanOrEqual(3);
    const img = await app.inject({
      method: 'POST',
      url: `/ad-projects/${project.id}/variants/${variants[0].id}/image`,
      headers: u.headers,
      payload: { variantId: variants[0].id, style: 'photo' },
    });
    expect(img.statusCode).toBe(200);
    expect(img.json().variant.imageStatus).toBe('ready');
    expect(img.json().variant.imageUrl).toContain('/static/mock-ad.svg');
    expect(await usageCount(u.user.id, 'image')).toBe(1);
    const list = await app.inject({ method: 'GET', url: '/ad-projects', headers: u.headers });
    expect(list.json().projects[0].variants).toHaveLength(variants.length);
  });

  it('puts the business name and products into the ad image prompt', async () => {
    const u = await register(`ads-brand-${Date.now()}@test.dev`);
    await app.inject({
      method: 'PUT',
      url: '/business-profile',
      headers: u.headers,
      payload: { name: 'Shashlik House', industry: 'Cafe', description: 'Grilled meat skewers and fresh salads', tone: 'professional', city: 'New York' },
    });
    const gen = await app.inject({
      method: 'POST',
      url: '/ad-projects',
      headers: u.headers,
      payload: { title: 'Skewers promo', platform: 'instagram', goal: 'sales', product: 'Grilled skewers', audience: 'Local families' },
    });
    const { project, variants } = gen.json();
    const img = await app.inject({
      method: 'POST',
      url: `/ad-projects/${project.id}/variants/${variants[0].id}/image`,
      headers: u.headers,
      payload: { variantId: variants[0].id },
    });
    expect(img.statusCode).toBe(200);
    expect(decodeURIComponent(img.json().variant.imageUrl)).toContain('Shashlik House');
  });

  it('uses a separate campaign company instead of the old profile business', async () => {
    const u = await register(`ads-company-${Date.now()}@test.dev`);
    await app.inject({
      method: 'PUT',
      url: '/business-profile',
      headers: u.headers,
      payload: { name: 'Shashlik House', industry: 'Cafe', description: 'Halal shashlik and plov', tone: 'professional', city: 'New York' },
    });
    const gen = await app.inject({
      method: 'POST',
      url: '/ad-projects',
      headers: u.headers,
      payload: {
        title: 'ООО (Севоленс)',
        platform: 'instagram',
        goal: 'sales',
        product: 'Ресторанный бизнес и розничная торговля',
        audience: 'Любители шаурмы и пива',
      },
    });
    expect(gen.statusCode).toBe(201);
    const { project, variants } = gen.json();
    expect(project.title).toBe('ООО (Севоленс)');
    const img = await app.inject({
      method: 'POST',
      url: `/ad-projects/${project.id}/variants/${variants[0].id}/image`,
      headers: u.headers,
      payload: { variantId: variants[0].id },
    });
    expect(img.statusCode).toBe(200);
    const prompt = decodeURIComponent(img.json().variant.imageUrl);
    expect(prompt).toContain('ООО (Севоленс)');
    expect(prompt).not.toContain('Shashlik House');
    expect(prompt).not.toContain('New York');
  });

  it('generates a publication plan inside the requested range', async () => {
    const u = await register(`plan-${Date.now()}@test.dev`);
    const gen = await app.inject({
      method: 'POST',
      url: '/planner/generate',
      headers: u.headers,
      payload: { from: '2026-01-05', to: '2026-01-18', channels: ['instagram', 'telegram'], goal: 'More bookings', postsPerWeek: 3 },
    });
    expect(gen.statusCode).toBe(201);
    const pubs = gen.json().publications as Array<{ plannedAt: string; channel: string; id: string }>;
    expect(pubs.length).toBeGreaterThanOrEqual(4);
    for (const p of pubs) {
      expect(p.plannedAt >= '2026-01-05').toBe(true);
      expect(p.plannedAt <= '2026-01-19').toBe(true);
      expect(['instagram', 'telegram']).toContain(p.channel);
    }
    const upd = await app.inject({ method: 'PATCH', url: `/publications/${pubs[0]!.id}`, headers: u.headers, payload: { status: 'published', notes: 'Done' } });
    expect(upd.json().publication.status).toBe('published');
    const bad = await app.inject({
      method: 'POST',
      url: '/planner/generate',
      headers: u.headers,
      payload: { from: '2026-01-18', to: '2026-01-05', channels: ['instagram'], goal: 'x', postsPerWeek: 3 },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('handles analytics: manual metrics, CSV import, summary and insights', async () => {
    const u = await register(`analytics-${Date.now()}@test.dev`);
    const m = await app.inject({
      method: 'POST',
      url: '/metrics',
      headers: u.headers,
      payload: { channel: 'instagram', date: '2026-02-01', impressions: 1000, clicks: 50, spend: 100, conversions: 5, revenue: 400 },
    });
    expect(m.statusCode).toBe(201);
    const csv = 'date,channel,impressions,clicks,spend,conversions,revenue\n2026-02-02,facebook,2000,100,150,10,600\nbadrow,facebook,1,1,1,1,1';
    const imp = await app.inject({ method: 'POST', url: '/metrics/import', headers: u.headers, payload: { csv } });
    expect(imp.statusCode).toBe(200);
    expect(imp.json().imported).toBe(1);
    expect(imp.json().errors.length).toBe(1);
    const summary = await app.inject({ method: 'GET', url: '/analytics/summary?from=2026-02-01&to=2026-02-28', headers: u.headers });
    expect(summary.json().totals.spend).toBe(250);
    expect(summary.json().totals.roas).toBe(4);
    expect(summary.json().totals.ctr).toBe(5);
    expect(summary.json().byChannel).toHaveLength(2);
    const insight = await app.inject({ method: 'POST', url: '/analytics/insights', headers: u.headers, payload: { from: '2026-02-01', to: '2026-02-28' } });
    expect(insight.statusCode).toBe(201);
    expect(insight.json().insight.recommendations.length).toBeGreaterThan(0);
    const empty = await app.inject({ method: 'POST', url: '/analytics/insights', headers: u.headers, payload: { from: '2025-01-01', to: '2025-01-31' } });
    expect(empty.statusCode).toBe(400);
  });

  it('manages customers, events and segments', async () => {
    const u = await register(`customers-${Date.now()}@test.dev`);
    const c = await app.inject({ method: 'POST', url: '/customers', headers: u.headers, payload: { name: 'Ivan', contact: '@ivan', channel: 'telegram', tags: ['active'], notes: 'Likes latte' } });
    expect(c.statusCode).toBe(201);
    const id = c.json().customer.id;
    const ev = await app.inject({ method: 'POST', url: `/customers/${id}/events`, headers: u.headers, payload: { type: 'call', note: 'Discussed order' } });
    expect(ev.statusCode).toBe(201);
    const detail = await app.inject({ method: 'GET', url: `/customers/${id}`, headers: u.headers });
    expect(detail.json().events).toHaveLength(1);
    expect(detail.json().customer.lastContactAt).not.toBeNull();
    const seg = await app.inject({ method: 'POST', url: '/customers/segment', headers: u.headers, payload: { goal: 'Bring back regulars', channel: 'telegram' } });
    expect(seg.statusCode).toBe(200);
    expect(seg.json().segment.messageDraft.length).toBeGreaterThan(0);
    expect(seg.json().matching).toHaveLength(1);
  });
});

describe('data isolation between users', () => {
  it('user B cannot read, change or delete user A data', async () => {
    const a = await register(`iso-a-${Date.now()}@test.dev`);
    const b = await register(`iso-b-${Date.now()}@test.dev`);

    const content = (await app.inject({ method: 'POST', url: '/content-items/generate', headers: a.headers, payload: { type: 'post', channel: 'instagram', topic: 'A only' } })).json().item;
    const ad = (await app.inject({ method: 'POST', url: '/ad-projects', headers: a.headers, payload: { title: 'A ad', platform: 'instagram', goal: 'sales', product: 'X', audience: 'Y' } })).json();
    const customer = (await app.inject({ method: 'POST', url: '/customers', headers: a.headers, payload: { name: 'A client' } })).json().customer;
    const conv = (await app.inject({ method: 'POST', url: '/conversations', headers: a.headers, payload: {} })).json().conversation;

    // B's lists are empty
    expect((await app.inject({ method: 'GET', url: '/content-items', headers: b.headers })).json().items).toHaveLength(0);
    expect((await app.inject({ method: 'GET', url: '/ad-projects', headers: b.headers })).json().projects).toHaveLength(0);
    expect((await app.inject({ method: 'GET', url: '/customers', headers: b.headers })).json().customers).toHaveLength(0);
    expect((await app.inject({ method: 'GET', url: '/conversations', headers: b.headers })).json().conversations).toHaveLength(0);

    // B cannot touch A's objects by id
    const checks: Array<[string, string, object?]> = [
      ['GET', `/content-items/${content.id}`],
      ['PATCH', `/content-items/${content.id}`, { title: 'hacked' }],
      ['POST', `/content-items/${content.id}/regenerate`, {}],
      ['DELETE', `/content-items/${content.id}`],
      ['GET', `/ad-projects/${ad.project.id}`],
      ['POST', `/ad-projects/${ad.project.id}/variants/${ad.variants[0].id}/image`, { variantId: ad.variants[0].id }],
      ['DELETE', `/ad-projects/${ad.project.id}`],
      ['GET', `/customers/${customer.id}`],
      ['PATCH', `/customers/${customer.id}`, { name: 'hacked' }],
      ['POST', `/customers/${customer.id}/events`, { type: 'note', note: 'x' }],
      ['DELETE', `/customers/${customer.id}`],
      ['GET', `/conversations/${conv.id}`],
      ['POST', `/conversations/${conv.id}/messages`, { content: 'hi' }],
      ['DELETE', `/conversations/${conv.id}`],
    ];
    for (const [method, url, payload] of checks) {
      const res = await app.inject({ method: method as 'GET', url, headers: b.headers, payload });
      if (url.endsWith('/image')) {
        expect(res.statusCode, `${method} ${url}`).toBe(404);
      } else {
        expect(res.statusCode, `${method} ${url}`).toBe(404);
      }
    }
    // A's data is untouched
    const still = await app.inject({ method: 'GET', url: `/customers/${customer.id}`, headers: a.headers });
    expect(still.json().customer.name).toBe('A client');
    const stillContent = await app.inject({ method: 'GET', url: `/content-items/${content.id}`, headers: a.headers });
    expect(stillContent.statusCode).toBe(200);
  });
});

describe('limits and billing', () => {
  it('enforces plan limits on resources and AI quota', async () => {
    const u = await register(`limits-${Date.now()}@test.dev`);
    // Downgrade the account to the free plan directly in the database.
    await handle.db.update(subscriptions).set({ planCode: 'free', status: 'active' }).where(eq(subscriptions.userId, u.user.id));

    const c1 = await app.inject({ method: 'POST', url: '/conversations', headers: u.headers, payload: {} });
    const c2 = await app.inject({ method: 'POST', url: '/conversations', headers: u.headers, payload: {} });
    const c3 = await app.inject({ method: 'POST', url: '/conversations', headers: u.headers, payload: {} });
    expect(c1.statusCode).toBe(201);
    expect(c2.statusCode).toBe(201);
    expect(c3.statusCode).toBe(402);
    expect(c3.json().error.code).toBe('LIMIT_REACHED');

    // Free plan: 3 images per month.
    const ad = (await app.inject({ method: 'POST', url: '/ad-projects', headers: u.headers, payload: { title: 'Ad', platform: 'instagram', goal: 'sales', product: 'P', audience: 'A' } })).json();
    const url = `/ad-projects/${ad.project.id}/variants/${ad.variants[0].id}/image`;
    const payload = { variantId: ad.variants[0].id };
    for (let i = 0; i < 3; i++) {
      const r = await app.inject({ method: 'POST', url, headers: u.headers, payload });
      expect(r.statusCode).toBe(200);
    }
    const fourth = await app.inject({ method: 'POST', url, headers: u.headers, payload });
    expect(fourth.statusCode).toBe(402);
    expect(await usageCount(u.user.id, 'image')).toBe(3);
  });

  it('starts a trial only once and reports usage', async () => {
    const u1 = await register(`trial-${Date.now()}@test.dev`);
    const second = await app.inject({ method: 'POST', url: '/billing/start-trial', headers: u1.headers });
    expect(second.statusCode).toBe(409); // trial already created at registration
    const me = await app.inject({ method: 'GET', url: '/billing/me', headers: u1.headers });
    expect(me.json().entitlement.status).toBe('trial');
    expect(me.json().entitlement.planCode).toBe('pro');
    expect(me.json().usage.items.find((i: { key: string }) => i.key === 'aiRequests').limit).toBe(500);
    const act = await app.inject({ method: 'POST', url: '/billing/dev-activate', headers: u1.headers, payload: { planCode: 'business', period: 'year' } });
    expect(act.statusCode).toBe(200);
    const after = await app.inject({ method: 'GET', url: '/billing/me', headers: u1.headers });
    expect(after.json().entitlement.planCode).toBe('business');
    expect(after.json().entitlement.status).toBe('active');
  });

  it('handles RevenueCat webhook with signature check and idempotency', async () => {
    const u = await register(`webhook-${Date.now()}@test.dev`);
    const event = {
      event: {
        id: `evt-${Date.now()}`,
        type: 'INITIAL_PURCHASE',
        app_user_id: u.user.id,
        product_id: 'com.promoai.app.business.monthly',
        original_transaction_id: `tx-${Date.now()}`,
        expires_at_ms: Date.now() + 30 * 86400000,
        period_type: 'MONTHLY',
        store: 'APP_STORE',
      },
    };
    const noAuth = await app.inject({ method: 'POST', url: '/billing/webhook', payload: event });
    expect(noAuth.statusCode).toBe(401);
    const wrong = await app.inject({ method: 'POST', url: '/billing/webhook', headers: { authorization: 'Bearer wrong' }, payload: event });
    expect(wrong.statusCode).toBe(401);
    const ok = await app.inject({ method: 'POST', url: '/billing/webhook', headers: { authorization: 'Bearer whsec_test' }, payload: event });
    expect(ok.statusCode).toBe(200);
    const dup = await app.inject({ method: 'POST', url: '/billing/webhook', headers: { authorization: 'Bearer whsec_test' }, payload: event });
    expect(dup.json().duplicate).toBe(true);
    const me = await app.inject({ method: 'GET', url: '/billing/me', headers: u.headers });
    expect(me.json().entitlement.planCode).toBe('business');
    expect(me.json().entitlement.status).toBe('active');
    expect(me.json().entitlement.store).toBe('apple');

    const expire = await app.inject({
      method: 'POST',
      url: '/billing/webhook',
      headers: { authorization: 'Bearer whsec_test' },
      payload: { event: { ...event.event, id: `evt-exp-${Date.now()}`, type: 'EXPIRATION' } },
    });
    expect(expire.statusCode).toBe(200);
    const after = await app.inject({ method: 'GET', url: '/billing/me', headers: u.headers });
    expect(after.json().entitlement.effectivePlanCode).toBe('free');
  });
});

describe('AI error handling', () => {
  it('returns AI_NOT_CONFIGURED without charging quota when no provider is set', async () => {
    const unconfigured: AiProvider = {
      name: 'unconfigured',
      async generateText(_req: TextRequest): Promise<TextResult> {
        const { AppError } = await import('../src/errors');
        throw new AppError('AI_NOT_CONFIGURED', 'not configured');
      },
      async generateImage() {
        const { AppError } = await import('../src/errors');
        throw new AppError('AI_NOT_CONFIGURED', 'not configured');
      },
    };
    const app2 = await buildApp({ config, db: handle.db, ai: unconfigured, logger: false });
    try {
      const res = await app2.inject({ method: 'POST', url: '/auth/register', payload: { email: `noai-${Date.now()}@test.dev`, password: 'password123', name: 'NoAI' } });
      const headers = { authorization: `Bearer ${res.json().accessToken}` };
      const userId = res.json().user.id;
      const gen = await app2.inject({ method: 'POST', url: '/content-items/generate', headers, payload: { type: 'post', channel: 'instagram', topic: 'Test' } });
      expect(gen.statusCode).toBe(503);
      expect(gen.json().error.code).toBe('AI_NOT_CONFIGURED');
      expect(await usageCount(userId, 'ai_request')).toBe(0);
    } finally {
      await app2.close();
    }
  });

  it('retries once on an invalid AI answer, then fails cleanly and refunds quota', async () => {
    let calls = 0;
    const broken: AiProvider = {
      name: 'broken',
      async generateText(): Promise<TextResult> {
        calls++;
        return { text: 'this is not json at all', usage: { model: 'broken', tokensIn: 10, tokensOut: 5 } };
      },
      async generateImage() {
        return { url: 'https://example.com/x.jpg', model: 'broken' };
      },
    };
    const app2 = await buildApp({ config, db: handle.db, ai: broken, logger: false });
    try {
      const res = await app2.inject({ method: 'POST', url: '/auth/register', payload: { email: `broken-${Date.now()}@test.dev`, password: 'password123', name: 'Broken' } });
      const headers = { authorization: `Bearer ${res.json().accessToken}` };
      const userId = res.json().user.id;
      const gen = await app2.inject({ method: 'POST', url: '/content-items/generate', headers, payload: { type: 'post', channel: 'instagram', topic: 'Test' } });
      expect(gen.statusCode).toBe(502);
      expect(gen.json().error.code).toBe('AI_INVALID_RESPONSE');
      expect(gen.json().error.retryable).toBe(true);
      expect(calls).toBe(2);
      expect(await usageCount(userId, 'ai_request')).toBe(0);
      const list = await app2.inject({ method: 'GET', url: '/content-items', headers });
      expect(list.json().items).toHaveLength(0);
    } finally {
      await app2.close();
    }
  });
});
