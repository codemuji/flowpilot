/**
 * Single source of truth for plan limits — enforced server-side everywhere.
 * websites: max websites a user may own (paused sites still count — they keep
 *   their data and resume on upgrade). Infinity = unlimited.
 * auditIntervalMinutes: minimum gap between scheduled audits per website.
 * aiSuggestions: whether AI improvement suggestions are generated.
 * queuePriority: Business jobs jump the Agenda queue.
 */
export type PlanId = 'free' | 'pro' | 'business';

export interface PlanConfig {
  id: PlanId;
  name: string;
  priceUsd: number;
  websites: number;
  auditIntervalMinutes: number;
  aiSuggestions: boolean;
  queuePriority: boolean;
}

export const PLANS: Record<PlanId, PlanConfig> = {
  free: {
    id: 'free',
    name: 'Free',
    priceUsd: 0,
    websites: 1,
    auditIntervalMinutes: 24 * 60,
    aiSuggestions: false,
    queuePriority: false,
  },
  pro: {
    id: 'pro',
    name: 'Pro',
    priceUsd: 9,
    websites: 10,
    auditIntervalMinutes: 60,
    aiSuggestions: true,
    queuePriority: false,
  },
  business: {
    id: 'business',
    name: 'Business',
    priceUsd: 29,
    websites: Infinity,
    auditIntervalMinutes: 15,
    aiSuggestions: true,
    queuePriority: true,
  },
};

export const PLAN_IDS = Object.keys(PLANS) as PlanId[];

export function isPlanId(value: unknown): value is PlanId {
  return typeof value === 'string' && value in PLANS;
}
