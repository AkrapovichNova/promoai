export type Locale = 'en' | 'ru';

export type User = { id: string; email: string; name: string; locale: Locale };

export type Tokens = { accessToken: string; refreshToken: string; expiresIn: number };

export type BusinessProfile = {
  id: string;
  name: string;
  industry: string;
  description: string;
  audience: string;
  tone: string;
  advantages: string[];
  city: string;
  website: string;
};

export type Conversation = { id: string; title: string; createdAt: string; updatedAt: string };
export type ChatMessage = { id: string; role: 'user' | 'assistant'; content: string; createdAt: string };

export type ContentItem = {
  id: string;
  type: string;
  channel: string;
  title: string;
  topic: string;
  body: string;
  hashtags: string[];
  status: 'draft' | 'ready' | 'archived';
  createdAt: string;
  updatedAt: string;
};
export type ContentVersion = { id: string; title: string; body: string; createdAt: string };

export type AdVariant = {
  id: string;
  adProjectId: string;
  headline: string;
  body: string;
  cta: string;
  imagePrompt: string;
  imageUrl: string | null;
  imageStatus: 'none' | 'pending' | 'ready' | 'failed';
};
export type AdProject = {
  id: string;
  title: string;
  platform: string;
  goal: string;
  product: string;
  audience: string;
  offer: string;
  tone: string;
  createdAt: string;
  variants: AdVariant[];
};

export type Publication = {
  id: string;
  channel: string;
  topic: string;
  format: string;
  notes: string;
  plannedAt: string;
  status: 'planned' | 'published' | 'skipped';
  remindAt: string | null;
};

export type Metric = {
  id: string;
  channel: string;
  date: string;
  impressions: number;
  clicks: number;
  spend: number;
  conversions: number;
  revenue: number;
  source: string;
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
export type AnalyticsSummary = {
  totals: MetricTotals;
  byChannel: Array<{ channel: string } & MetricTotals>;
  timeseries: Array<{ date: string } & MetricTotals>;
  entries: number;
};
export type Insight = {
  id: string;
  fromDate: string;
  toDate: string;
  summary: string;
  strengths: string[];
  problems: string[];
  recommendations: string[];
  createdAt: string;
};

export type Customer = {
  id: string;
  name: string;
  contact: string;
  channel: string;
  tags: string[];
  notes: string;
  lastContactAt: string | null;
  createdAt: string;
};
export type CustomerEvent = { id: string; type: string; note: string; createdAt: string };

export type SubscriptionInfo = {
  entitlement: {
    planCode: string;
    planName: string;
    status: 'free' | 'trial' | 'active' | 'grace' | 'expired';
    expiresAt: string | null;
    autoRenew: boolean;
    store: string;
    period: string;
    limits: Record<string, number>;
    effectivePlanCode: string;
    trialAvailable: boolean;
  };
  usage: { period: string; items: Array<{ key: string; label: string; used: number; limit: number }> };
  billingMode: 'dev' | 'store';
};

export type Plan = {
  code: string;
  name: string;
  priceMonthUsd: number;
  priceYearUsd: number;
  limits: Record<string, number>;
};
