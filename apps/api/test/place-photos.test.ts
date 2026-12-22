import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config';
import { findBusinessPhotos, nameScore } from '../src/services/placePhotos';

const baseEnv = {
  NODE_ENV: 'test',
  JWT_SECRET: 'test-secret-for-vitest-only-123456',
  GOOGLE_MAPS_API_KEY: 'test-google-key',
} as NodeJS.ProcessEnv;

type Call = { url: string; init?: RequestInit };

function fakeFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const f = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { f, calls };
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const png = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);

describe('business photos from Google Maps', () => {
  it('is off when GOOGLE_MAPS_API_KEY is missing', async () => {
    const config = loadConfig({ NODE_ENV: 'test', JWT_SECRET: 'test-secret-for-vitest-only-123456' });
    const { f, calls } = fakeFetch(() => json({}));
    expect(await findBusinessPhotos({ name: 'Shashlik House', city: 'New York' }, { config, fetchImpl: f })).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('finds the matching place and returns its photos as data URLs', async () => {
    const config = loadConfig(baseEnv);
    const { f, calls } = fakeFetch((url, init) => {
      if (url.endsWith('/places:searchText')) {
        expect(init?.method).toBe('POST');
        expect(JSON.parse(String(init?.body)).textQuery).toBe('Shashlik House New York');
        expect((init?.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('test-google-key');
        return json({
          places: [
            { displayName: { text: 'Shashlik House' }, photos: [{ name: 'places/abc/photos/1' }, { name: 'places/abc/photos/2' }] },
            { displayName: { text: 'Other Place' }, photos: [{ name: 'places/xyz/photos/1' }] },
          ],
        });
      }
      if (url.includes('/places/abc/photos/') && url.includes('/media')) {
        expect(url).toContain('maxWidthPx=1024');
        expect((init?.headers as Record<string, string>)['X-Goog-Api-Key']).toBe('test-google-key');
        return new Response(png, { status: 200, headers: { 'content-type': 'image/png' } });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });

    const photos = await findBusinessPhotos(
      { name: 'Shashlik House', city: 'New York' },
      { config, fetchImpl: f, limit: 2 },
    );
    expect(photos).toHaveLength(2);
    expect(photos[0]).toMatch(/^data:image\/png;base64,/);
    expect(calls).toHaveLength(3);
  });

  it('returns no photos for a different business', async () => {
    const config = loadConfig(baseEnv);
    const { f, calls } = fakeFetch((url) => {
      if (url.endsWith('/places:searchText')) {
        return json({ places: [{ displayName: { text: 'Completely Different Cafe' }, photos: [{ name: 'places/x/photos/1' }] }] });
      }
      throw new Error(`unexpected fetch: ${url}`);
    });
    const photos = await findBusinessPhotos({ name: 'Shashlik House', city: 'New York' }, { config, fetchImpl: f });
    expect(photos).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it('matches business names loosely', () => {
    expect(nameScore('Shashlik House', 'Shashlik House')).toBe(1);
    expect(nameScore('Shashlik House NYC', 'Shashlik House')).toBe(0.9);
    expect(nameScore('Shashlik House', 'Shashlik House')).toBeGreaterThan(0.5);
    expect(nameScore('Completely Different Cafe', 'Shashlik House')).toBeLessThan(0.5);
  });

  it('falls back to no photos when Google returns an error', async () => {
    const config = loadConfig(baseEnv);
    const { f } = fakeFetch(() => json({ error: { message: 'denied' } }, 403));
    expect(await findBusinessPhotos({ name: 'Shashlik House', city: 'New York' }, { config, fetchImpl: f })).toEqual([]);
  });
});
