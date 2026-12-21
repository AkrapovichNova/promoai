import type { FastifyInstance } from 'fastify';
import { and, eq, isNull, gt } from 'drizzle-orm';
import {
  ERROR_CODES,
  loginInput,
  logoutInput,
  refreshInput,
  registerInput,
  updateProfileInput,
} from '@promoai/shared';
import { AppError, conflict, unauthorized } from '../errors';
import { signAccessToken, type AuthUser } from '../lib/auth';
import { parse } from '../lib/validate';
import { hashPassword, randomToken, sha256, verifyPassword } from '../lib/security';
import { refreshTokens, subscriptions, users } from '../db/schema';
import { trialEndsAt } from '../services/entitlement';

const DAY_MS = 86_400_000;
// A pre-computed valid hash used to keep login timing similar for unknown emails.
const DUMMY_HASH =
  'scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';

async function issueTokens(
  app: FastifyInstance,
  userId: string,
  email: string,
  deviceInfo?: string,
): Promise<{ accessToken: string; refreshToken: string; expiresIn: number }> {
  const accessToken = await signAccessToken(app.config, { id: userId, email });
  const refreshToken = randomToken(48);
  const expiresAt = new Date(Date.now() + app.config.REFRESH_TTL_DAYS * DAY_MS);
  await app.db.insert(refreshTokens).values({
    userId,
    tokenHash: sha256(refreshToken),
    expiresAt,
    deviceInfo: deviceInfo?.slice(0, 200),
  });
  return { accessToken, refreshToken, expiresIn: app.config.ACCESS_TTL_MIN * 60 };
}

function publicUser(u: { id: string; email: string; name: string; locale: string }) {
  return { id: u.id, email: u.email, name: u.name, locale: u.locale };
}

export async function authRoutes(app: FastifyInstance): Promise<void> {
  const authLimit = (max: number) => (app.config.NODE_ENV === 'test' ? false : { max, timeWindow: '1 minute' });

  app.post('/auth/register', { config: { rateLimit: authLimit(10) } }, async (req, reply) => {
    const input = parse(registerInput, req.body);
    const existing = await app.db.query.users.findFirst({ where: eq(users.email, input.email) });
    if (existing) throw new AppError(ERROR_CODES.EMAIL_TAKEN, 'Email is already registered');
    const passwordHash = await hashPassword(input.password);
    const created = await app.db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({ email: input.email, passwordHash, name: input.name, locale: input.locale })
        .returning();
      await tx.insert(subscriptions).values({
        userId: user!.id,
        planCode: 'pro',
        period: 'month',
        status: 'trial',
        store: 'none',
        expiresAt: trialEndsAt(),
      });
      return user!;
    });
    const tokens = await issueTokens(app, created.id, created.email);
    reply.code(201);
    return { user: publicUser(created), ...tokens };
  });

  app.post('/auth/login', { config: { rateLimit: authLimit(20) } }, async (req) => {
    const input = parse(loginInput, req.body);
    const user = await app.db.query.users.findFirst({ where: eq(users.email, input.email) });
    const ok = user ? await verifyPassword(input.password, user.passwordHash) : (await verifyPassword(input.password, DUMMY_HASH), false);
    if (!user || !ok || user.status !== 'active') {
      throw new AppError(ERROR_CODES.INVALID_CREDENTIALS, 'Invalid email or password');
    }
    const tokens = await issueTokens(app, user.id, user.email);
    return { user: publicUser(user), ...tokens };
  });

  app.post('/auth/refresh', { config: { rateLimit: authLimit(60) } }, async (req) => {
    const input = parse(refreshInput, req.body);
    const hash = sha256(input.refreshToken);
    const row = await app.db.query.refreshTokens.findFirst({ where: eq(refreshTokens.tokenHash, hash) });
    if (!row) throw unauthorized('Invalid session');
    if (row.revokedAt) {
      // Reuse of a rotated token: revoke every session of this user.
      await app.db
        .update(refreshTokens)
        .set({ revokedAt: new Date() })
        .where(and(eq(refreshTokens.userId, row.userId), isNull(refreshTokens.revokedAt)));
      throw unauthorized('Session was revoked. Please sign in again.');
    }
    if (row.expiresAt.getTime() <= Date.now()) throw unauthorized('Session expired');
    const user = await app.db.query.users.findFirst({ where: eq(users.id, row.userId) });
    if (!user || user.status !== 'active') throw unauthorized('Account is not available');

    await app.db.update(refreshTokens).set({ revokedAt: new Date() }).where(eq(refreshTokens.id, row.id));
    const tokens = await issueTokens(app, user.id, user.email, row.deviceInfo ?? undefined);
    return { user: publicUser(user), ...tokens };
  });

  app.post('/auth/logout', async (req) => {
    const input = parse(logoutInput, req.body);
    await app.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.tokenHash, sha256(input.refreshToken)), isNull(refreshTokens.revokedAt)));
    return { ok: true };
  });

  app.post('/auth/logout-all', { preHandler: app.authenticate }, async (req) => {
    await app.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, req.authUser!.id), isNull(refreshTokens.revokedAt)));
    return { ok: true };
  });

  app.get('/auth/me', { preHandler: app.authenticate }, async (req) => {
    const u = req.authUser!;
    return { user: publicUser(u) };
  });

  app.patch('/auth/me', { preHandler: app.authenticate }, async (req) => {
    const input = parse(updateProfileInput, req.body);
    const patch: Partial<{ name: string; locale: string }> = {};
    if (input.name !== undefined) patch.name = input.name;
    if (input.locale !== undefined) patch.locale = input.locale;
    if (Object.keys(patch).length === 0) return { user: publicUser(req.authUser!) };
    const [updated] = await app.db.update(users).set(patch).where(eq(users.id, req.authUser!.id)).returning();
    return { user: publicUser(updated!) };
  });
}

export type { AuthUser };

// Keeps the `gt` import meaningful for future session listing; no runtime cost.
void gt;
