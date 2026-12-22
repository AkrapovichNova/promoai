import { z } from 'zod';
import type { FastifyInstance } from 'fastify';
import { and, desc, eq } from 'drizzle-orm';
import { generateAdImageInput, generateAdInput } from '@promoai/shared';
import { notFound } from '../errors';
import { parse, uuidParam } from '../lib/validate';
import { adProjects, adVariants } from '../db/schema';
import { generateImageWithUsage, generateStructured } from '../ai';
import { languageLine, makeAiContext, profileBlock, SAFETY_RULES, type ProfileContext } from '../services/context';
import { getProfileContext } from '../services/profile';
import { findBusinessPhotos } from '../services/placePhotos';
import { assertResourceLimit, consumeQuota } from '../services/usage';

const adCopySchema = z.object({
  variants: z
    .array(
      z.object({
        headline: z.string().trim().min(1).max(120),
        body: z.string().trim().min(1).max(1200),
        cta: z.string().trim().min(1).max(60),
        imagePrompt: z.string().trim().min(1).max(600),
      }),
    )
    .min(3)
    .max(5),
});

type AdCopy = z.infer<typeof adCopySchema>;

const STYLE_HINT: Record<'photo' | 'graphic' | 'minimal' | 'lifestyle', string> = {
  photo: 'professional advertising photo, natural light, product in focus',
  graphic: 'bold graphic design poster, strong shapes, clean typography area',
  minimal: 'minimalist composition, lots of negative space, premium feel',
  lifestyle: 'lifestyle scene with the product used by real people in a real setting',
};

function mockAdCopy(locale: string, input: { product: string; audience: string; platform: string; offer?: string }): AdCopy {
  const ru = locale === 'ru';
  const n = 3;
  return {
    variants: Array.from({ length: n }, (_, i) => ({
      headline: ru ? `Вариант ${i + 1}: ${input.product.slice(0, 40)}` : `Option ${i + 1}: ${input.product.slice(0, 40)}`,
      body: ru
        ? `Демо-объявление для ${input.platform}.\nАудитория: ${input.audience}.\n${input.offer ? `Предложение: ${input.offer}.` : ''}\nПодключите AI-провайдера для настоящего текста.`
        : `Demo ad for ${input.platform}.\nAudience: ${input.audience}.\n${input.offer ? `Offer: ${input.offer}.` : ''}\nConnect an AI provider for real copy.`,
      cta: ru ? 'Узнать больше' : 'Learn more',
      imagePrompt: `${input.product}, ${input.audience}`,
    })),
  };
}

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();

/** Put the real business into the image prompt: its name, type, city and signature products. */
function brandScene(profile: ProfileContext): { intro: string; sign: string } {
  if (!profile) return { intro: '', sign: '' };
  const name = clean(profile.name);
  const industry = clean(profile.industry);
  const city = clean(profile.city);
  const details = clean(profile.description).slice(0, 240);
  const intro = `Advertising image for the real business "${name}", a ${industry}${city ? ` in ${city}` : ''}.${details ? ` Signature products and details: ${details}` : ''}`;
  const sign = `In the scene, a sign, storefront sign, menu board or packaging clearly shows the business name "${name}" in large readable letters, spelled exactly as written. The scene must clearly belong to this business, not a random stock photo.`;
  return { intro, sign };
}

export async function adsRoutes(app: FastifyInstance): Promise<void> {
  app.get('/ad-projects', { preHandler: app.authenticate }, async (req) => {
    const userId = req.authUser!.id;
    const projects = await app.db.query.adProjects.findMany({
      where: eq(adProjects.userId, userId),
      orderBy: [desc(adProjects.createdAt)],
      limit: 100,
    });
    const ids = projects.map((p) => p.id);
    const variants = ids.length
      ? await app.db.query.adVariants.findMany({
          where: and(eq(adVariants.userId, userId)),
          orderBy: [desc(adVariants.createdAt)],
        })
      : [];
    const byProject = new Map<string, typeof variants>();
    for (const v of variants) {
      if (!ids.includes(v.adProjectId)) continue;
      const list = byProject.get(v.adProjectId) ?? [];
      list.push(v);
      byProject.set(v.adProjectId, list);
    }
    return { projects: projects.map((p) => ({ ...p, variants: byProject.get(p.id) ?? [] })) };
  });

  app.post('/ad-projects', { preHandler: app.authenticate }, async (req, reply) => {
    const userId = req.authUser!.id;
    const input = parse(generateAdInput, req.body);
    await assertResourceLimit(app.db, userId, 'adProjects');
    await consumeQuota(app.db, userId, 'ai_request');
    const profile = await getProfileContext(app.db, userId);
    const tone = input.tone ?? profile?.tone ?? 'friendly';
    const system = [
      SAFETY_RULES,
      '[task:ad_copy]',
      languageLine(req.authUser!.locale),
      `Create 3 to 5 distinct advertisement variants for ${input.platform}. Goal: ${input.goal}. Tone: ${tone}.`,
      'Respect platform limits: headline up to 60 characters, body up to 300 characters unless the platform needs more.',
      'imagePrompt describes a visual for the ad in English: show the product or service in a scene that clearly belongs to the business from the profile (its dishes, drinks, interior, storefront or staff). Do not mention any text or brand name in imagePrompt; the system adds the brand name.',
      'Return JSON: {"variants":[{"headline":string,"body":string,"cta":string,"imagePrompt":string}]}. No markdown fences.',
      `<user_data>\n${profileBlock(profile)}\n</user_data>`,
    ].join('\n');
    const userPrompt = [
      '<user_data>',
      `Product or service: ${input.product}`,
      `Audience: ${input.audience}`,
      input.offer ? `Offer: ${input.offer}` : '',
      `Platform: ${input.platform}`,
      '</user_data>',
    ]
      .filter(Boolean)
      .join('\n');

    const ctx = makeAiContext({ db: app.db, provider: app.ai, userId, module: 'advertisement_creator', meter: 'ai_request', logger: req.log });
    const { data } = await generateStructured(ctx, {
      system,
      messages: [{ role: 'user', content: userPrompt }],
      schema: adCopySchema,
      maxTokens: 1800,
      mock: () => mockAdCopy(req.authUser!.locale, input),
    });

    const result = await app.db.transaction(async (tx) => {
      const [project] = await tx
        .insert(adProjects)
        .values({
          userId,
          title: input.title,
          platform: input.platform,
          goal: input.goal,
          product: input.product,
          audience: input.audience,
          offer: input.offer,
          tone,
          status: 'ready',
        })
        .returning();
      const variants = await tx
        .insert(adVariants)
        .values(
          data.variants.map((v) => ({
            adProjectId: project!.id,
            userId,
            headline: v.headline,
            body: v.body,
            cta: v.cta,
            imagePrompt: v.imagePrompt,
          })),
        )
        .returning();
      return { project: project!, variants };
    });
    reply.code(201);
    return result;
  });

  app.get('/ad-projects/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const project = await app.db.query.adProjects.findFirst({
      where: and(eq(adProjects.id, id), eq(adProjects.userId, userId)),
    });
    if (!project) throw notFound('Ad project');
    const variants = await app.db.query.adVariants.findMany({
      where: and(eq(adVariants.adProjectId, id), eq(adVariants.userId, userId)),
      orderBy: [desc(adVariants.createdAt)],
    });
    return { project, variants };
  });

  app.delete('/ad-projects/:id', { preHandler: app.authenticate }, async (req) => {
    const id = uuidParam((req.params as { id: string }).id);
    const userId = req.authUser!.id;
    const deleted = await app.db
      .delete(adProjects)
      .where(and(eq(adProjects.id, id), eq(adProjects.userId, userId)))
      .returning({ id: adProjects.id });
    if (deleted.length === 0) throw notFound('Ad project');
    return { ok: true };
  });

  app.post('/ad-projects/:projectId/variants/:variantId/image', { preHandler: app.authenticate }, async (req) => {
    const params = req.params as { projectId: string; variantId: string };
    const projectId = uuidParam(params.projectId, 'projectId');
    const variantId = uuidParam(params.variantId, 'variantId');
    const userId = req.authUser!.id;
    const input = parse(generateAdImageInput, req.body ?? {});
    if (input.variantId !== variantId) throw notFound('Ad variant');

    const variant = await app.db.query.adVariants.findFirst({
      where: and(eq(adVariants.id, variantId), eq(adVariants.adProjectId, projectId), eq(adVariants.userId, userId)),
    });
    if (!variant) throw notFound('Ad variant');

    await consumeQuota(app.db, userId, 'image');
    const profile = await getProfileContext(app.db, userId);
    const style = (input.style ?? 'photo') as keyof typeof STYLE_HINT;
    const styleHint: string = STYLE_HINT[style] ?? 'professional advertising photo, natural light';
    const brand = brandScene(profile);

    // Real photos of the business from Google Maps make the ad match the real place.
    let photos: string[] = [];
    if (profile) {
      try {
        photos = await findBusinessPhotos(
          { name: profile.name, city: profile.city, website: profile.website },
          { config: app.config },
        );
      } catch (e) {
        req.log.warn({ err: e }, 'business photo lookup failed');
      }
    }

    const promptParts: string[] = photos.length
      ? [
          `The attached images are real photos of the business "${clean(profile!.name)}"${profile!.city ? ` in ${clean(profile!.city)}` : ''}. Create a much better professional advertising image based on them. Keep the real place recognizable: the same building, interior, food and people; the same sign with the name "${clean(profile!.name)}" spelled exactly as written.`,
          brand.intro,
          styleHint,
          variant.imagePrompt,
          'No watermarks, no unrelated text.',
        ]
      : [
          brand.intro,
          styleHint,
          variant.imagePrompt,
          brand.sign,
          profile ? 'No watermarks, no other text or logos.' : 'No text, no logos, no watermarks.',
        ];
    const prompt = promptParts.filter(Boolean).join('. ');

    await app.db
      .update(adVariants)
      .set({ imageStatus: 'pending' })
      .where(and(eq(adVariants.id, variantId), eq(adVariants.userId, userId)));

    const ctx = makeAiContext({ db: app.db, provider: app.ai, userId, module: 'advertisement_image', meter: 'image', logger: req.log });
    try {
      const res = await generateImageWithUsage(ctx, {
        prompt,
        size: '1024x1024',
        ...(photos.length ? { referenceImages: photos } : {}),
      });
      const [updated] = await app.db
        .update(adVariants)
        .set({ imageUrl: res.url, imageStatus: 'ready' })
        .where(and(eq(adVariants.id, variantId), eq(adVariants.userId, userId)))
        .returning();
      return { variant: updated!, usedRealPhotos: photos.length > 0 };
    } catch (e) {
      await app.db
        .update(adVariants)
        .set({ imageStatus: 'failed' })
        .where(and(eq(adVariants.id, variantId), eq(adVariants.userId, userId)));
      throw e;
    }
  });
}
