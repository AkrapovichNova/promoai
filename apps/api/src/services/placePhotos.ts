import type { Config } from '../config';

type FetchLike = typeof fetch;

export type BusinessPhotosInput = {
  name: string;
  city?: string;
  website?: string;
};

type Place = {
  id?: string;
  displayName?: { text?: string };
  websiteUri?: string;
  photos?: Array<{ name?: string }>;
};

const MAX_PHOTOS = 3;
const MAX_PHOTO_BYTES = 2_000_000;
const TIMEOUT_MS = 8_000;

const normalize = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

/** 0..1: how well a Google place name matches the profile business name. */
export function nameScore(placeName: string, wantedName: string): number {
  const a = normalize(placeName);
  const b = normalize(wantedName);
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.9;
  const ta = new Set(a.split(' '));
  const tb = b.split(' ').filter(Boolean);
  const hits = tb.filter((t) => ta.has(t)).length;
  return hits / Math.max(ta.size, tb.length);
}

const SHARED_HOSTS = ['google.com', 'goo.gl', 'maps.app.goo.gl', 'youtube.com', 'facebook.com', 'instagram.com', 'linktr.ee'];

function websiteHost(url?: string): string {
  if (!url) return '';
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    return SHARED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`)) ? '' : host;
  } catch {
    return '';
  }
}

function pickPlace(places: Place[], input: BusinessPhotosInput): Place | undefined {
  const wantedHost = websiteHost(input.website);
  let best: { place: Place; score: number } | undefined;
  for (const place of places) {
    if (!place.photos?.some((p) => p.name)) continue;
    let score = nameScore(place.displayName?.text ?? '', input.name);
    if (wantedHost && websiteHost(place.websiteUri) === wantedHost) score = Math.max(score, 0.8);
    if (!best || score > best.score) best = { place, score };
  }
  return best && best.score >= 0.5 ? best.place : undefined;
}

async function fetchPhoto(f: FetchLike, key: string, photoName: string): Promise<string | undefined> {
  const url = `https://places.googleapis.com/v1/${photoName}/media?maxWidthPx=1024&key=${encodeURIComponent(key)}`;
  const res = await f(url, { headers: { 'X-Goog-Api-Key': key }, redirect: 'follow', signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!res.ok) return undefined;
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  if (!type.startsWith('image/')) return undefined;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length === 0 || bytes.length > MAX_PHOTO_BYTES) return undefined;
  return `data:${type};base64,${bytes.toString('base64')}`;
}

/**
 * Find real photos of the business on Google Maps (Places API New).
 * Returns data URLs ready to pass as reference images to the image model.
 * Returns [] when the key is missing, the business is not found, or no photos exist.
 */
export async function findBusinessPhotos(
  input: BusinessPhotosInput,
  opts: { config: Config; fetchImpl?: FetchLike; limit?: number },
): Promise<string[]> {
  const key = opts.config.GOOGLE_MAPS_API_KEY;
  const name = input.name.trim();
  if (!key || !name) return [];
  const f = opts.fetchImpl ?? fetch;
  const limit = Math.min(opts.limit ?? MAX_PHOTOS, MAX_PHOTOS);
  const textQuery = [name, input.city?.trim() ?? ''].filter(Boolean).join(' ');

  let places: Place[] = [];
  try {
    const res = await f('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.websiteUri,places.photos',
      },
      body: JSON.stringify({ textQuery, maxResultCount: 5 }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return [];
    const json = (await res.json()) as { places?: Place[] };
    places = json.places ?? [];
  } catch {
    return [];
  }

  const place = pickPlace(places, input);
  const names = (place?.photos ?? []).map((p) => p.name).filter((n): n is string => Boolean(n)).slice(0, limit);
  const photos: string[] = [];
  for (const photoName of names) {
    try {
      const photo = await fetchPhoto(f, key, photoName);
      if (photo) photos.push(photo);
    } catch {
      /* skip a photo that failed to download */
    }
  }
  return photos;
}
