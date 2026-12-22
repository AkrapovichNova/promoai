import type { ZodType } from 'zod';
import { badRequest } from '../errors';

export function parse<T>(schema: ZodType<T>, data: unknown): T {
  const res = schema.safeParse(data);
  if (!res.success) {
    const details = res.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message }));
    const first = details[0];
    const message = first
      ? `Invalid request data: ${first.path || 'body'} — ${first.message}`
      : 'Invalid request data';
    throw badRequest(message, details);
  }
  return res.data;
}

export function uuidParam(value: unknown, name = 'id'): string {
  const v = String(value ?? '');
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)) {
    throw badRequest(`Invalid ${name}`);
  }
  return v;
}
