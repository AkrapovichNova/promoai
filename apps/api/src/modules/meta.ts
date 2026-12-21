import type { FastifyInstance } from 'fastify';
import { PLANS, PLAN_CODES } from '@promoai/shared';

export async function metaRoutes(app: FastifyInstance): Promise<void> {
  app.get('/health', async () => ({
    ok: true,
    ai: app.ai.name,
    aiReady: app.aiHealth.aiReady,
    providers: app.aiHealth.providers,
    checkedAt: app.aiHealth.checkedAt,
  }));

  app.get('/plans', async () => ({
    plans: PLAN_CODES.map((code) => PLANS[code]),
    trialDays: 7,
  }));

  // Local placeholder image for the mock AI provider (development only).
  if (app.ai.name === 'mock') {
    app.get('/static/mock-ad.svg', async (req, reply) => {
      const label = String((req.query as { label?: string }).label ?? 'PromoAI').slice(0, 80);
      const safe = label.replace(/[<>&"']/g, '');
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#06b6d4"/></linearGradient></defs>
<rect width="1024" height="1024" fill="url(#g)"/>
<text x="512" y="470" font-family="Arial, sans-serif" font-size="64" font-weight="700" fill="#ffffff" text-anchor="middle">PromoAI preview</text>
<text x="512" y="560" font-family="Arial, sans-serif" font-size="36" fill="#e0e7ff" text-anchor="middle">${safe}</text>
</svg>`;
      reply.header('content-type', 'image/svg+xml').header('cache-control', 'public, max-age=3600');
      return svg;
    });
  }
}
