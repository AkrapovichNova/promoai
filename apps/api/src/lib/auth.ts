import { SignJWT, jwtVerify } from 'jose';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { AppError } from '../errors';
import { ERROR_CODES } from '@promoai/shared';

export type AuthUser = { id: string; email: string; name: string; locale: string };

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser;
  }
  interface FastifyInstance {
    authenticate: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const enc = new TextEncoder();

export async function signAccessToken(
  config: { jwtSecret: string; ACCESS_TTL_MIN: number },
  user: { id: string; email: string },
): Promise<string> {
  return new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime(`${config.ACCESS_TTL_MIN}m`)
    .sign(enc.encode(config.jwtSecret));
}

export async function verifyAccessToken(secret: string, token: string): Promise<{ userId: string; email: string }> {
  try {
    const { payload } = await jwtVerify(token, enc.encode(secret), { algorithms: ['HS256'] });
    if (!payload.sub) throw new Error('no sub');
    return { userId: payload.sub, email: String(payload.email ?? '') };
  } catch {
    throw new AppError(ERROR_CODES.UNAUTHORIZED, 'Session expired');
  }
}

export function registerAuth(app: FastifyInstance): void {
  app.decorate('authenticate', async function authenticate(req) {
    const header = req.headers.authorization;
    if (!header || !header.startsWith('Bearer ')) {
      throw new AppError(ERROR_CODES.UNAUTHORIZED, 'Authentication required');
    }
    const token = header.slice(7);
    const { userId } = await verifyAccessToken(app.config.jwtSecret, token);
    const { users } = await import('../db/schema');
    const { eq, and } = await import('drizzle-orm');
    const row = await app.db.query.users.findFirst({
      where: and(eq(users.id, userId), eq(users.status, 'active')),
    });
    if (!row) throw new AppError(ERROR_CODES.UNAUTHORIZED, 'Account is not available');
    req.authUser = { id: row.id, email: row.email, name: row.name, locale: row.locale };
  });
}
