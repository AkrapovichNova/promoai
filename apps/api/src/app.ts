import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import { ERROR_CODES, type ErrorCode } from '@promoai/shared';
import type { Config } from './config';
import type { AppDb } from './db/client';
import { AppError } from './errors';
import { createProvider, type AiProvider } from './ai';
import { localAiHealth, type AiHealth } from './ai/health';
import { registerAuth } from './lib/auth';
import { authRoutes } from './modules/auth';
import { metaRoutes } from './modules/meta';
import { profileRoutes } from './modules/profile';
import { assistantRoutes } from './modules/assistant';
import { contentRoutes } from './modules/content';
import { adsRoutes } from './modules/ads';
import { plannerRoutes } from './modules/planner';
import { analyticsRoutes } from './modules/analytics';
import { customersRoutes } from './modules/customers';
import { billingRoutes } from './modules/billing';
import { webRoutes } from './plugins/web';

declare module 'fastify' {
  interface FastifyInstance {
    config: Config;
    db: AppDb;
    ai: AiProvider;
    aiHealth: AiHealth;
  }
}

export type BuildAppOptions = {
  config: Config;
  db: AppDb;
  ai?: AiProvider;
  /** Result of the startup AI key check. Defaults to a local placeholder (tests, mocked AI). */
  aiHealth?: AiHealth;
  logger?: boolean;
};

function errorBody(code: ErrorCode, message: string, retryable: boolean, requestId: string, details?: unknown) {
  return { error: { code, message, retryable, requestId, ...(details !== undefined ? { details } : {}) } };
}

export async function buildApp(opts: BuildAppOptions): Promise<FastifyInstance> {
  const { config, db } = opts;
  const app = Fastify({
    logger:
      opts.logger === false
        ? false
        : {
            level: config.LOG_LEVEL,
            redact: ['req.headers.authorization', 'req.headers.cookie', 'req.body.password', 'req.body.refreshToken'],
          },
    bodyLimit: 2 * 1024 * 1024,
    trustProxy: true,
    genReqId: () => crypto.randomUUID(),
  });

  app.decorate('config', config);
  app.decorate('db', db);
  const ai = opts.ai ?? createProvider(config);
  app.decorate('ai', ai);
  app.decorate('aiHealth', opts.aiHealth ?? localAiHealth(ai.name));
  registerAuth(app);

  await app.register(cors, {
    origin: config.CORS_ORIGINS === '*' ? true : config.CORS_ORIGINS.split(',').map((s) => s.trim()),
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });
  await app.register(rateLimit, {
    global: config.NODE_ENV !== 'test',
    max: 600,
    timeWindow: '1 minute',
    errorResponseBuilder: (_req, ctx) => {
      const err = new AppError(ERROR_CODES.RATE_LIMITED, `Too many requests. Retry in ${ctx.after}.`);
      return { statusCode: err.status, code: err.code, message: err.message, error: 'Too Many Requests' };
    },
  });

  app.addHook('onSend', async (_req, reply, payload) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    reply.header('referrer-policy', 'no-referrer');
    return payload;
  });

  app.setErrorHandler((err: unknown, req: FastifyRequest, reply: FastifyReply) => {
    const requestId = String(req.id);
    if (err instanceof AppError) {
      return reply
        .code(err.status)
        .send(errorBody(err.code, err.message, err.retryable, requestId, err.details));
    }
    const anyErr = err as { statusCode?: number; code?: string; message?: string; validation?: unknown };
    if (anyErr.validation) {
      return reply.code(400).send(errorBody(ERROR_CODES.VALIDATION, 'Invalid request data', false, requestId, anyErr.validation));
    }
    if (anyErr.statusCode === 429) {
      return reply.code(429).send(errorBody(ERROR_CODES.RATE_LIMITED, 'Too many requests', true, requestId));
    }
    if (anyErr.statusCode && anyErr.statusCode >= 400 && anyErr.statusCode < 500) {
      return reply.code(anyErr.statusCode).send(errorBody(ERROR_CODES.VALIDATION, anyErr.message ?? 'Bad request', false, requestId));
    }
    req.log.error({ err }, 'unhandled error');
    return reply.code(500).send(errorBody(ERROR_CODES.INTERNAL, 'Something went wrong. Please try again.', true, requestId));
  });

  app.setNotFoundHandler((req, reply) => {
    reply.code(404).send(errorBody(ERROR_CODES.NOT_FOUND, `Route ${req.method} ${req.url} not found`, false, String(req.id)));
  });

  await app.register(metaRoutes);
  await app.register(authRoutes);
  await app.register(profileRoutes);
  await app.register(assistantRoutes);
  await app.register(contentRoutes);
  await app.register(adsRoutes);
  await app.register(plannerRoutes);
  await app.register(analyticsRoutes);
  await app.register(customersRoutes);
  await app.register(billingRoutes);
  await app.register(webRoutes);

  return app;
}
