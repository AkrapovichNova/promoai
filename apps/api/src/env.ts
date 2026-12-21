import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

function parseEnvFile(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    let value = line.slice(eq + 1).trim();
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1);
    }
    if (key) out[key] = value;
  }
  return out;
}

/**
 * Load env files at server start.
 * `.env.local` (written by Freebuff from project secrets) overrides process.env, so a fresh secret replaces a stale shell value.
 * `.env` only fills missing variables.
 */
export function loadEnvFiles(): string[] {
  const here = dirname(fileURLToPath(import.meta.url));
  const dirs = Array.from(new Set([process.cwd(), resolve(here, '..'), resolve(here, '../../..')]));
  const loaded: string[] = [];
  for (const dir of dirs) {
    const file = resolve(dir, '.env');
    if (!existsSync(file)) continue;
    for (const [k, v] of Object.entries(parseEnvFile(readFileSync(file, 'utf8')))) {
      if (process.env[k] === undefined || process.env[k] === '') process.env[k] = v;
    }
    loaded.push(file);
  }
  for (const dir of dirs) {
    const file = resolve(dir, '.env.local');
    if (!existsSync(file)) continue;
    for (const [k, v] of Object.entries(parseEnvFile(readFileSync(file, 'utf8')))) {
      if (v !== '') process.env[k] = v;
    }
    loaded.push(file);
  }
  return loaded;
}
