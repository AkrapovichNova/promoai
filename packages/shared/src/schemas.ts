import { z } from 'zod';

export const localeSchema = z.enum(['en', 'ru']);
export type Locale = z.infer<typeof localeSchema>;

export const emailSchema = z.string().trim().toLowerCase().email().max(254);
export const passwordSchema = z
  .string()
  .min(8, 'Password must have at least 8 characters')
  .max(128);

export const registerInput = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1).max(80),
  locale: localeSchema.default('en'),
});

export const loginInput = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
});

export const refreshInput = z.object({
  refreshToken: z.string().min(10),
});

export const logoutInput = refreshInput;

export const updateProfileInput = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  locale: localeSchema.optional(),
});

// ---------- Business profile ----------
export const toneValues = [
  'friendly',
  'professional',
  'bold',
  'playful',
  'premium',
  'inspiring',
] as const;

export const businessProfileInput = z.object({
  name: z.string().trim().min(1).max(120),
  industry: z.string().trim().min(1).max(120),
  description: z.string().trim().max(4000).default(''),
  audience: z.string().trim().max(2000).default(''),
  tone: z.enum(toneValues).default('friendly'),
  advantages: z.array(z.string().trim().min(1).max(500)).max(20).default([]),
  city: z.string().trim().max(200).default(''),
  website: z.string().trim().max(1000).default(''),
});
export type BusinessProfileInput = z.infer<typeof businessProfileInput>;

// ---------- Assistant ----------
export const createConversationInput = z.object({
  title: z.string().trim().max(120).optional(),
});
export const sendMessageInput = z.object({
  content: z.string().trim().min(1).max(4000),
});

// ---------- Content ----------
export const contentTypes = ['post', 'story', 'email', 'video_script'] as const;
export const generateContentInput = z.object({
  type: z.enum(contentTypes),
  channel: z.string().trim().min(1).max(60),
  topic: z.string().trim().min(1).max(300),
  instructions: z.string().trim().max(1000).default(''),
});
export const updateContentInput = z.object({
  title: z.string().trim().max(200).optional(),
  body: z.string().trim().min(1).max(20000).optional(),
  status: z.enum(['draft', 'ready', 'archived']).optional(),
});
export const regenerateContentInput = z.object({
  instructions: z.string().trim().max(1000).default(''),
});

// ---------- Ads ----------
export const adPlatforms = ['instagram', 'facebook', 'google', 'tiktok', 'telegram', 'vk', 'other'] as const;
export const generateAdInput = z.object({
  title: z.string().trim().min(1).max(120),
  platform: z.enum(adPlatforms),
  goal: z.enum(['awareness', 'traffic', 'leads', 'sales']),
  product: z.string().trim().min(1).max(1000),
  audience: z.string().trim().min(1).max(500),
  offer: z.string().trim().max(500).default(''),
  tone: z.enum(toneValues).optional(),
});
export const generateAdImageInput = z.object({
  variantId: z.string().uuid(),
  style: z.enum(['photo', 'graphic', 'minimal', 'lifestyle']).default('photo'),
});

// ---------- Planner ----------
export const publicationChannels = ['instagram', 'facebook', 'telegram', 'vk', 'tiktok', 'email', 'blog', 'other'] as const;
export const generatePlanInput = z.object({
  from: z.string().date(),
  to: z.string().date(),
  channels: z.array(z.enum(publicationChannels)).min(1).max(6),
  goal: z.string().trim().min(1).max(300),
  postsPerWeek: z.number().int().min(1).max(21),
  notes: z.string().trim().max(1000).default(''),
});
export const updatePublicationInput = z.object({
  plannedAt: z.string().datetime().optional(),
  channel: z.enum(publicationChannels).optional(),
  topic: z.string().trim().min(1).max(300).optional(),
  format: z.string().trim().max(60).optional(),
  notes: z.string().trim().max(2000).optional(),
  status: z.enum(['planned', 'published', 'skipped']).optional(),
  remindAt: z.string().datetime().nullable().optional(),
});

// ---------- Analytics ----------
export const metricChannels = ['instagram', 'facebook', 'google', 'tiktok', 'telegram', 'vk', 'email', 'other'] as const;
export const metricInput = z.object({
  channel: z.enum(metricChannels),
  date: z.string().date(),
  impressions: z.number().int().min(0).max(1_000_000_000).default(0),
  clicks: z.number().int().min(0).max(1_000_000_000).default(0),
  spend: z.number().min(0).max(1_000_000_000).default(0),
  conversions: z.number().int().min(0).max(1_000_000_000).default(0),
  revenue: z.number().min(0).max(1_000_000_000).default(0),
});
export const updateMetricInput = metricInput.partial().omit({ date: true });
export const importMetricsInput = z.object({
  csv: z.string().min(1).max(500_000),
});
export const insightsInput = z.object({
  from: z.string().date(),
  to: z.string().date(),
  focus: z.string().trim().max(500).default(''),
});

// ---------- Customers ----------
export const customerInput = z.object({
  name: z.string().trim().min(1).max(120),
  contact: z.string().trim().max(200).default(''),
  channel: z.string().trim().max(60).default(''),
  tags: z.array(z.string().trim().min(1).max(40)).max(20).default([]),
  notes: z.string().trim().max(4000).default(''),
});
export const updateCustomerInput = customerInput.partial();
export const customerEventInput = z.object({
  type: z.enum(['note', 'call', 'message', 'meeting', 'purchase', 'other']),
  note: z.string().trim().min(1).max(2000),
});
export const segmentInput = z.object({
  goal: z.string().trim().min(1).max(500),
  channel: z.string().trim().max(60).default(''),
});

// ---------- Billing ----------
export const activatePlanInput = z.object({
  planCode: z.enum(['pro', 'business']),
  period: z.enum(['month', 'year']).default('month'),
});

export type RegisterInput = z.infer<typeof registerInput>;
export type LoginInput = z.infer<typeof loginInput>;
export type GenerateContentInput = z.infer<typeof generateContentInput>;
export type GenerateAdInput = z.infer<typeof generateAdInput>;
export type GeneratePlanInput = z.infer<typeof generatePlanInput>;
export type MetricInput = z.infer<typeof metricInput>;
export type CustomerInput = z.infer<typeof customerInput>;
export type CustomerEventInput = z.infer<typeof customerEventInput>;
export type UpdatePublicationInput = z.infer<typeof updatePublicationInput>;
