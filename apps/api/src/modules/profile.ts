import type { FastifyInstance } from 'fastify';
import { eq } from 'drizzle-orm';
import { businessProfileInput } from '@promoai/shared';
import { parse } from '../lib/validate';
import { businessProfiles } from '../db/schema';

export async function profileRoutes(app: FastifyInstance): Promise<void> {
  app.get('/business-profile', { preHandler: app.authenticate }, async (req) => {
    const row = await app.db.query.businessProfiles.findFirst({
      where: eq(businessProfiles.userId, req.authUser!.id),
    });
    return { profile: row ?? null };
  });

  app.put('/business-profile', { preHandler: app.authenticate }, async (req) => {
    const input = parse(businessProfileInput, req.body);
    const userId = req.authUser!.id;
    const existing = await app.db.query.businessProfiles.findFirst({ where: eq(businessProfiles.userId, userId) });
    if (existing) {
      const [updated] = await app.db
        .update(businessProfiles)
        .set({ ...input, updatedAt: new Date() })
        .where(eq(businessProfiles.userId, userId))
        .returning();
      return { profile: updated };
    }
    const [created] = await app.db
      .insert(businessProfiles)
      .values({ userId, ...input })
      .returning();
    return { profile: created };
  });
}
