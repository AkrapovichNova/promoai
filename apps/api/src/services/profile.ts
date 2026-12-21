import { eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { businessProfiles } from '../db/schema';
import type { ProfileContext } from './context';

export async function getProfileContext(db: AppDb, userId: string): Promise<ProfileContext> {
  const p = await db.query.businessProfiles.findFirst({ where: eq(businessProfiles.userId, userId) });
  if (!p) return null;
  return {
    name: p.name,
    industry: p.industry,
    description: p.description,
    audience: p.audience,
    tone: p.tone,
    advantages: p.advantages ?? [],
    city: p.city,
    website: p.website,
  };
}
