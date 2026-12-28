import { describe, expect, it } from 'vitest';
import { budgetState, monthOf, NO_LIMIT, summarise } from '@/lib/aiBudget';
import type { AiUsageEntry } from '@/db/types';

const e = (feature: string, promptTokens: number, outputTokens: number) => ({ feature, promptTokens, outputTokens, estimated: false }) as AiUsageEntry;

describe('AI usage', () => {
  it('adds up tokens and cost, largest feature first', () => {
    const s = summarise([e('frd', 100, 100), e('assistant', 1_000_000, 500_000)], { ...NO_LIMIT, inputPerMillion: 1, outputPerMillion: 2 });
    expect(s.total).toBe(1_500_200);
    expect(s.cost).toBeCloseTo(2.0003);
    expect(s.byFeature.map((f) => f.feature)).toEqual(['assistant', 'frd']);
  });
  it('warns at 80% and stops at the limit', () => {
    const limit = { ...NO_LIMIT, monthlyTokens: 100 };
    expect([0, 79, 80, 100].map((n) => budgetState(n, limit))).toEqual(['ok', 'ok', 'near', 'reached']);
    expect(budgetState(9e9, NO_LIMIT)).toBe('none');
  });
  it('names the month', () => expect(monthOf(new Date(2026, 0, 31))).toBe('2026-01'));
});
