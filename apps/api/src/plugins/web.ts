import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, normalize, resolve, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff2': 'font/woff2',
  '.map': 'application/json',
};

/**
 * Serve the exported web app (Expo `dist`) from the same origin as the API.
 * Unknown non-API paths fall back to index.html (single-page app).
 */
export async function webRoutes(app: FastifyInstance): Promise<void> {
  const dir = app.config.WEB_DIR;
  if (!dir) return;
  const root = resolve(dir);
  const indexFile = join(root, 'index.html');
  if (!existsSync(indexFile)) {
    app.log.warn({ root }, 'WEB_DIR has no index.html; web UI is not served');
    return;
  }

  app.get('/*', async (req, reply) => {
    const urlPath = decodeURIComponent((req.params as { '*': string })['*'] ?? '');
    if (urlPath.startsWith('v1/') || urlPath === 'api') {
      return reply.code(404).send({ error: { code: 'NOT_FOUND', message: 'Route not found', retryable: false } });
    }
    const candidate = normalize(join(root, urlPath));
    const safe = candidate === root || candidate.startsWith(root + sep);
    let file = safe && existsSync(candidate) && statSync(candidate).isFile() ? candidate : indexFile;
    if (file !== indexFile && extname(file) === '') file = indexFile;
    const ext = extname(file);
    reply.header('content-type', MIME[ext] ?? 'application/octet-stream');
    if (ext === '.html') reply.header('cache-control', 'no-cache');
    else if (file.includes(`${sep}_expo${sep}static${sep}`)) reply.header('cache-control', 'public, max-age=31536000, immutable');
    return reply.send(readFileSync(file));
  });
}
