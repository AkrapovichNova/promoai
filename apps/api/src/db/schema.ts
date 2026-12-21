import {
  pgTable,
  uuid,
  text,
  timestamp,
  integer,
  doublePrecision,
  jsonb,
  date,
  uniqueIndex,
  index,
  boolean,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  locale: text('locale').notNull().default('en'),
  status: text('status').notNull().default('active'),
  createdAt: createdAt(),
});

export const authIdentities = pgTable('auth_identities', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  provider: text('provider').notNull(),
  providerUserId: text('provider_user_id').notNull(),
  createdAt: createdAt(),
});

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    deviceInfo: text('device_info'),
    createdAt: createdAt(),
  },
  (t) => [index('refresh_tokens_user_idx').on(t.userId)],
);

export const businessProfiles = pgTable('business_profiles', {
  id: id(),
  userId: uuid('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  industry: text('industry').notNull(),
  description: text('description').notNull().default(''),
  audience: text('audience').notNull().default(''),
  tone: text('tone').notNull().default('friendly'),
  advantages: jsonb('advantages').$type<string[]>().notNull().default([]),
  city: text('city').notNull().default(''),
  website: text('website').notNull().default(''),
  logoUrl: text('logo_url'),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const conversations = pgTable(
  'conversations',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default('New chat'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('conversations_user_idx').on(t.userId, t.updatedAt)],
);

export const messages = pgTable(
  'messages',
  {
    id: id(),
    conversationId: uuid('conversation_id').notNull().references(() => conversations.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    role: text('role').notNull(),
    content: text('content').notNull(),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index('messages_conversation_idx').on(t.conversationId, t.createdAt)],
);

export const adProjects = pgTable(
  'ad_projects',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    platform: text('platform').notNull(),
    goal: text('goal').notNull(),
    product: text('product').notNull(),
    audience: text('audience').notNull(),
    offer: text('offer').notNull().default(''),
    tone: text('tone').notNull().default('friendly'),
    status: text('status').notNull().default('ready'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('ad_projects_user_idx').on(t.userId, t.createdAt)],
);

export const adVariants = pgTable(
  'ad_variants',
  {
    id: id(),
    adProjectId: uuid('ad_project_id').notNull().references(() => adProjects.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    headline: text('headline').notNull(),
    body: text('body').notNull(),
    cta: text('cta').notNull(),
    imagePrompt: text('image_prompt').notNull().default(''),
    imageUrl: text('image_url'),
    imageStatus: text('image_status').notNull().default('none'),
    createdAt: createdAt(),
  },
  (t) => [index('ad_variants_project_idx').on(t.adProjectId)],
);

export const contentItems = pgTable(
  'content_items',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    channel: text('channel').notNull(),
    title: text('title').notNull(),
    topic: text('topic').notNull().default(''),
    body: text('body').notNull(),
    hashtags: jsonb('hashtags').$type<string[]>().notNull().default([]),
    status: text('status').notNull().default('draft'),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('content_items_user_idx').on(t.userId, t.createdAt)],
);

export const contentVersions = pgTable(
  'content_versions',
  {
    id: id(),
    contentItemId: uuid('content_item_id').notNull().references(() => contentItems.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull().default(''),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('content_versions_item_idx').on(t.contentItemId, t.createdAt)],
);

export const publications = pgTable(
  'publications',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    contentItemId: uuid('content_item_id').references(() => contentItems.id, { onDelete: 'set null' }),
    channel: text('channel').notNull(),
    topic: text('topic').notNull(),
    format: text('format').notNull().default(''),
    notes: text('notes').notNull().default(''),
    plannedAt: timestamp('planned_at', { withTimezone: true }).notNull(),
    status: text('status').notNull().default('planned'),
    remindAt: timestamp('remind_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index('publications_user_idx').on(t.userId, t.plannedAt)],
);

export const metrics = pgTable(
  'metrics',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    channel: text('channel').notNull(),
    date: date('date').notNull(),
    impressions: integer('impressions').notNull().default(0),
    clicks: integer('clicks').notNull().default(0),
    spend: doublePrecision('spend').notNull().default(0),
    conversions: integer('conversions').notNull().default(0),
    revenue: doublePrecision('revenue').notNull().default(0),
    source: text('source').notNull().default('manual'),
    createdAt: createdAt(),
  },
  (t) => [index('metrics_user_date_idx').on(t.userId, t.date)],
);

export const metricInsights = pgTable(
  'metric_insights',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    fromDate: date('from_date').notNull(),
    toDate: date('to_date').notNull(),
    summary: text('summary').notNull(),
    strengths: jsonb('strengths').$type<string[]>().notNull().default([]),
    problems: jsonb('problems').$type<string[]>().notNull().default([]),
    recommendations: jsonb('recommendations').$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index('metric_insights_user_idx').on(t.userId, t.createdAt)],
);

export const customers = pgTable(
  'customers',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    contact: text('contact').notNull().default(''),
    channel: text('channel').notNull().default(''),
    tags: jsonb('tags').$type<string[]>().notNull().default([]),
    notes: text('notes').notNull().default(''),
    lastContactAt: timestamp('last_contact_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('customers_user_idx').on(t.userId, t.createdAt)],
);

export const customerEvents = pgTable(
  'customer_events',
  {
    id: id(),
    customerId: uuid('customer_id').notNull().references(() => customers.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    note: text('note').notNull(),
    createdAt: createdAt(),
  },
  (t) => [index('customer_events_customer_idx').on(t.customerId, t.createdAt)],
);

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    planCode: text('plan_code').notNull(),
    period: text('period').notNull().default('month'),
    status: text('status').notNull().default('active'),
    store: text('store').notNull().default('none'),
    productId: text('product_id').notNull().default(''),
    originalTransactionId: text('original_transaction_id'),
    autoRenew: boolean('auto_renew').notNull().default(true),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: createdAt(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('subscriptions_user_idx').on(t.userId),
    uniqueIndex('subscriptions_original_tx_idx').on(t.originalTransactionId),
  ],
);

export const billingEvents = pgTable('billing_events', {
  id: id(),
  userId: uuid('user_id'),
  store: text('store').notNull(),
  eventType: text('event_type').notNull(),
  eventId: text('event_id').unique(),
  payload: jsonb('payload').notNull(),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
});

export const aiUsage = pgTable(
  'ai_usage',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    module: text('module').notNull(),
    model: text('model').notNull(),
    tokensIn: integer('tokens_in').notNull().default(0),
    tokensOut: integer('tokens_out').notNull().default(0),
    costUsd: doublePrecision('cost_usd').notNull().default(0),
    latencyMs: integer('latency_ms').notNull().default(0),
    status: text('status').notNull().default('ok'),
    createdAt: createdAt(),
  },
  (t) => [index('ai_usage_user_idx').on(t.userId, t.createdAt)],
);

export const usageCounters = pgTable(
  'usage_counters',
  {
    id: id(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    period: text('period').notNull(),
    module: text('module').notNull(),
    count: integer('count').notNull().default(0),
  },
  (t) => [uniqueIndex('usage_counters_unique_idx').on(t.userId, t.period, t.module)],
);
