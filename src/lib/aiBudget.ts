/** Counts AI use and applies the monthly limit the user sets. Counts, never prompt text, are stored. */
import type { AiUsageEntry } from '@/db/types';

export interface AiLimit {
  /** Tokens per calendar month; 0 means no limit. */
  monthlyTokens: number;
  /** Optional price, used only to show an estimate. */
  inputPerMillion: number;
  outputPerMillion: number;
  currency: string;
}

export const NO_LIMIT: AiLimit = { monthlyTokens: 0, inputPerMillion: 0, outputPerMillion: 0, currency: 'USD' };
export const LIMIT_KEY = 'ai.limit';

/** Local calendar month, YYYY-MM. */
export const monthOf = (d: Date = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

export interface UsageSummary {
  requests: number;
  promptTokens: number;
  outputTokens: number;
  total: number;
  cost: number;
  anyEstimated: boolean;
  byFeature: Array<{ feature: string; requests: number; tokens: number }>;
}

export function summarise(entries: AiUsageEntry[], limit: AiLimit = NO_LIMIT): UsageSummary {
  const features = new Map<string, { requests: number; tokens: number }>();
  let promptTokens = 0;
  let outputTokens = 0;
  for (const e of entries) {
    promptTokens += e.promptTokens;
    outputTokens += e.outputTokens;
    const f = features.get(e.feature) ?? { requests: 0, tokens: 0 };
    features.set(e.feature, { requests: f.requests + 1, tokens: f.tokens + e.promptTokens + e.outputTokens });
  }
  return {
    requests: entries.length,
    promptTokens,
    outputTokens,
    total: promptTokens + outputTokens,
    cost: (promptTokens * limit.inputPerMillion + outputTokens * limit.outputPerMillion) / 1e6,
    anyEstimated: entries.some((e) => e.estimated),
    byFeature: [...features].map(([feature, v]) => ({ feature, ...v })).sort((a, b) => b.tokens - a.tokens),
  };
}

export type BudgetState = 'none' | 'ok' | 'near' | 'reached';

export function budgetState(used: number, limit: AiLimit): BudgetState {
  if (limit.monthlyTokens <= 0) return 'none';
  if (used >= limit.monthlyTokens) return 'reached';
  return used >= limit.monthlyTokens * 0.8 ? 'near' : 'ok';
}
