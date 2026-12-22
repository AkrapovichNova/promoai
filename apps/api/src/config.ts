import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3001),
  HOST: z.string().default('0.0.0.0'),
  /** Public origin of the API, used for provider preview URLs. Empty means same origin (relative URLs). */
  PUBLIC_URL: z.string().default(''),
  CORS_ORIGINS: z.string().default('*'),
  DATABASE_URL: z.string().optional(),
  PGLITE_DIR: z.string().default('.data/pglite'),
  JWT_SECRET: z.string().min(16).optional(),
  ACCESS_TTL_MIN: z.coerce.number().int().min(1).max(120).default(15),
  REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  AI_PROVIDER: z.enum(['auto', 'baseten', 'mock']).default('auto'),
  BASETEN_API_KEY: z.string().optional(),
  BASETEN_MODEL_ID: z.string().optional(),
  BASETEN_API_URL: z.string().default('https://inference.baseten.co/v1'),
  WAVESPEED_API_KEY: z.string().optional(),
  WAVESPEED_MODEL: z.string().default('bytedance/seedream-v5.0-flash'),
  /** Model used when real business photos are passed as references. Empty = text-to-image only. */
  WAVESPEED_EDIT_MODEL: z.string().default('bytedance/seedream-v5.0-flash/edit'),
  /** Google Maps Places API (New) key: finds real photos of the business by name and city. Empty = off. */
  GOOGLE_MAPS_API_KEY: z.string().optional(),
  BILLING_MODE: z.enum(['dev', 'store']).default('store'),
  REVENUECAT_WEBHOOK_SECRET: z.string().optional(),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug']).default('info'),
  /** Optional folder with the built web app (apps/mobile/dist). Served at / for same-origin preview. */
  WEB_DIR: z.string().optional(),
});

export type Config = z.infer<typeof envSchema> & { jwtSecret: string };

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  const e = parsed.data;
  let jwtSecret = e.JWT_SECRET;
  if (!jwtSecret) {
    if (e.NODE_ENV === 'production') {
      throw new Error('JWT_SECRET is required in production');
    }
    jwtSecret = 'dev-only-insecure-secret-change-me-please';
  }
  if (e.BILLING_MODE === 'dev' && e.NODE_ENV === 'production') {
    throw new Error('BILLING_MODE=dev is not allowed in production');
  }
  return { ...e, jwtSecret };
}
