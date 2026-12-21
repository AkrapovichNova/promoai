export type MetricRow = {
  channel: string;
  date: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  revenue: number;
};

export type MetricTotals = {
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  revenue: number;
  ctr: number | null;
  cpc: number | null;
  cpl: number | null;
  roas: number | null;
  conversionRate: number | null;
};

const round = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

export function sumMetrics(rows: MetricRow[]): MetricTotals {
  const t = rows.reduce(
    (acc, r) => {
      acc.impressions += r.impressions;
      acc.clicks += r.clicks;
      acc.spend += r.spend;
      acc.conversions += r.conversions;
      acc.revenue += r.revenue;
      return acc;
    },
    { impressions: 0, clicks: 0, spend: 0, conversions: 0, revenue: 0 },
  );
  return {
    ...t,
    ctr: t.impressions > 0 ? round((t.clicks / t.impressions) * 100, 2) : null,
    cpc: t.clicks > 0 ? round(t.spend / t.clicks, 2) : null,
    cpl: t.conversions > 0 ? round(t.spend / t.conversions, 2) : null,
    roas: t.spend > 0 ? round(t.revenue / t.spend, 2) : null,
    conversionRate: t.clicks > 0 ? round((t.conversions / t.clicks) * 100, 2) : null,
  };
}

export function groupTotalsByChannel(rows: MetricRow[]): Array<{ channel: string } & MetricTotals> {
  const map = new Map<string, MetricRow[]>();
  for (const r of rows) {
    const list = map.get(r.channel) ?? [];
    list.push(r);
    map.set(r.channel, list);
  }
  return [...map.entries()].map(([channel, list]) => ({ channel, ...sumMetrics(list) }));
}

/** Parse a CSV with header: date,channel,impressions,clicks,spend,conversions,revenue */
export function parseMetricsCsv(csv: string): { rows: MetricRow[]; errors: string[] } {
  const errors: string[] = [];
  const rows: MetricRow[] = [];
  const lines = csv
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return { rows, errors: ['CSV is empty'] };
  const header = lines[0]!.toLowerCase().split(',').map((h) => h.trim());
  const required = ['date', 'channel', 'impressions', 'clicks', 'spend', 'conversions', 'revenue'];
  const idx: Record<string, number> = {};
  for (const r of required) {
    const i = header.indexOf(r);
    if (i === -1) {
      errors.push(`Missing column: ${r}`);
    }
    idx[r] = i;
  }
  if (errors.length > 0) return { rows, errors };
  const allowedChannels = new Set(['instagram', 'facebook', 'google', 'tiktok', 'telegram', 'vk', 'email', 'other']);
  for (let i = 1; i < lines.length && rows.length < 5000; i++) {
    const cols = lines[i]!.split(',').map((c) => c.trim());
    const date = cols[idx.date!] ?? '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) {
      errors.push(`Row ${i + 1}: invalid date "${date}"`);
      continue;
    }
    const channel = (cols[idx.channel!] ?? '').toLowerCase();
    if (!allowedChannels.has(channel)) {
      errors.push(`Row ${i + 1}: phrase unknown channel "${channel}"`);
      continue;
    }
    const num = (key: string): number | null => {
      const raw = cols[idx[key]!] ?? '';
      const n = Number(raw);
      return raw !== '' && Number.isFinite(n) && n >= 0 ? n : null;
    };
    const impressions = num('impressions');
    const clicks = num('clicks');
    const spend = num('spend');
    const conversions = num('conversions');
    const revenue = num('revenue');
    if (impressions === null || clicks === null || spend === null || conversions === null || revenue === null) {
      errors.push(`Row ${i + 1}: invalid number`);
      continue;
    }
    rows.push({
      date,
      channel,
      impressions: Math.round(impressions),
      clicks: Math.round(clicks),
      spend,
      conversions: Math.round(conversions),
      revenue,
    });
  }
  return { rows, errors };
}

export function daysBetween(from: string, to: string): number {
  const a = Date.parse(`${from}T00:00:00Z`);
  const b = Date.parse(`${to}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.floor((b - a) / 86_400_000) + 1;
}

export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  const a = new Date(`${from}T00:00:00Z`);
  const b = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(a.getTime()) || Number.isNaN(b.getTime())) return out;
  for (let d = new Date(a); d <= b && out.length < 400; d.setUTCDate(d.getUTCDate() + 1)) {
    out.push(d.toISOString().slice(0, 10));
  }
  return out;
}

/** Plan dates (YYYY-MM-DD) for a range given posts per week. Deterministic. */
export function planDates(from: string, to: string, postsPerWeek: number): string[] {
  const days = eachDay(from, to);
  if (days.length === 0 || postsPerWeek <= 0) return [];
  const step = 7 / postsPerWeek;
  const out: string[] = [];
  for (let pos = 0; Math.round(pos) < days.length; pos += step) {
    out.push(days[Math.round(pos)]!);
    if (out.length >= 120) break;
  }
  return out;
}
