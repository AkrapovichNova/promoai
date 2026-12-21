export type PlanCode = 'free' | 'pro' | 'business';

export type PlanLimits = {
  /** AI text requests per calendar month. */
  aiRequests: number;
  /** Generated ad images per calendar month. */
  imagesPerMonth: number;
  /** Saved ad projects. */
  adProjects: number;
  /** Saved content items. */
  contentItems: number;
  /** Saved customers. */
  customers: number;
  /** Saved conversations. */
  conversations: number;
  /** Analytics periods with AI insights per month. */
  insights: number;
};

export type Plan = {
  code: PlanCode;
  name: string;
  priceMonthUsd: number;
  priceYearUsd: number;
  limits: PlanLimits;
  productIds: { apple: string; google: string };
};

export const TRIAL_DAYS = 7;
export const GRACE_DAYS = 3;

export const PLANS: Record<PlanCode, Plan> = {
  free: {
    code: 'free',
    name: 'Free',
    priceMonthUsd: 0,
    priceYearUsd: 0,
    limits: {
      aiRequests: 20,
      imagesPerMonth: 3,
      adProjects: 3,
      contentItems: 15,
      customers: 50,
      conversations: 2,
      insights: 1,
    },
    productIds: { apple: '', google: '' },
  },
  pro: {
    code: 'pro',
    name: 'Pro',
    priceMonthUsd: 19,
    priceYearUsd: 179,
    limits: {
      aiRequests: 500,
      imagesPerMonth: 60,
      adProjects: 50,
      contentItems: 500,
      customers: 2000,
      conversations: 30,
      insights: 30,
    },
    productIds: {
      apple: 'com.promoai.app.pro.monthly',
      google: 'promoai_pro_monthly',
    },
  },
  business: {
    code: 'business',
    name: 'Business',
    priceMonthUsd: 49,
    priceYearUsd: 469,
    limits: {
      aiRequests: 2000,
      imagesPerMonth: 300,
      adProjects: 300,
      contentItems: 5000,
      customers: 20000,
      conversations: 200,
      insights: 200,
    },
    productIds: {
      apple: 'com.promoai.app.business.monthly',
      google: 'promoai_business_monthly',
    },
  },
};

export const PLAN_CODES: PlanCode[] = ['free', 'pro', 'business'];

export type UsageKind = keyof PlanLimits;
