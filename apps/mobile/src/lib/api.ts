import { Platform } from 'react-native';
import { tokenStore } from './storage';

/**
 * API base URL. Set EXPO_PUBLIC_API_URL for device builds.
 * On web an empty value means same-origin (the API also serves the web build).
 */
const configuredUrl = process.env.EXPO_PUBLIC_API_URL;
export const API_URL =
  configuredUrl !== undefined && configuredUrl !== null && Platform.OS === 'web'
    ? configuredUrl.replace(/\/+$/, '')
    : (configuredUrl || 'http://localhost:3001').replace(/\/+$/, '');

export class ApiError extends Error {
  code: string;
  retryable: boolean;
  status: number;
  details?: unknown;
  constructor(code: string, message: string, retryable: boolean, status: number, details?: unknown) {
    super(message);
    this.code = code;
    this.retryable = retryable;
    this.status = status;
    this.details = details;
  }
}

let onSessionExpired: (() => void) | null = null;
export function setSessionExpiredHandler(fn: (() => void) | null) {
  onSessionExpired = fn;
}

type RequestOptions = { method?: string; body?: unknown; auth?: boolean };

let refreshInFlight: Promise<boolean> | null = null;

async function refreshTokens(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      const { refreshToken } = await tokenStore.get();
      if (!refreshToken) return false;
      try {
        const res = await fetch(`${API_URL}/auth/refresh`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ refreshToken }),
        });
        if (!res.ok) return false;
        const json = (await res.json()) as { accessToken: string; refreshToken: string };
        await tokenStore.set(json.accessToken, json.refreshToken);
        return true;
      } catch {
        return false;
      }
    })().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function rawFetch(path: string, opts: RequestOptions, accessToken: string | null): Promise<Response> {
  try {
    return await fetch(`${API_URL}${path}`, {
      method: opts.method ?? 'GET',
      headers: {
        ...(opts.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError('NETWORK', 'Cannot reach the server. Check your connection and try again.', true, 0);
  }
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}): Promise<T> {
  const auth = opts.auth !== false;
  const tokens = auth ? await tokenStore.get() : { accessToken: null, refreshToken: null };
  let res = await rawFetch(path, opts, tokens.accessToken);

  if (res.status === 401 && auth && tokens.refreshToken) {
    const ok = await refreshTokens();
    if (ok) {
      const fresh = await tokenStore.get();
      res = await rawFetch(path, opts, fresh.accessToken);
    }
    if (!ok || res.status === 401) {
      await tokenStore.clear();
      onSessionExpired?.();
      if (!ok) throw new ApiError('UNAUTHORIZED', 'Session expired. Please sign in again.', false, 401);
    }
  }

  let json: unknown = null;
  const text = await res.text();
  if (text) {
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
  }
  if (!res.ok) {
    const err = (json as { error?: { code?: string; message?: string; retryable?: boolean; details?: unknown } } | null)?.error;
    throw new ApiError(
      err?.code ?? 'INTERNAL',
      err?.message ?? `Request failed (${res.status})`,
      err?.retryable ?? res.status >= 500,
      res.status,
      err?.details,
    );
  }
  return json as T;
}

export function errorMessage(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  if (e instanceof Error) return e.message;
  return 'Something went wrong. Please try again.';
}

// Web builds use the same origin only when served behind a proxy; otherwise API_URL is used.
export const isWeb = Platform.OS === 'web';
