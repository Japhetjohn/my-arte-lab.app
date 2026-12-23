/** Same plans and prices the server charges (backend/src/utils/verificationHelper.js). */
export type BadgePlanId = 'monthly' | 'half_year' | 'yearly';
const MONTHLY = 1;
export const BADGE_PLANS: Array<{ id: BadgePlanId; label: string; months: number; price: number; savePercent: number }> = [
  { id: 'monthly', label: '1 month', months: 1, price: 1 },
  { id: 'half_year', label: '6 months', months: 6, price: 5.5 },
  { id: 'yearly', label: '1 year', months: 12, price: 10 },
].map((p) => ({ ...p, id: p.id as BadgePlanId, savePercent: Math.round((1 - p.price / (p.months * MONTHLY)) * 100) }));

export const badgePlan = (id?: string) => BADGE_PLANS.find((p) => p.id === id) || BADGE_PLANS[0];

/** 1 -> "1", 5.5 -> "5.50" */
export const fmtPlanPrice = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2));
