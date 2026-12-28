import { describe, expect, it } from 'vitest';
import { compareTimings, formatMinutes, median } from '@/lib/timing';
import type { TimingEntry } from '@/db/types';

const t = (method: 'manual' | 'app', minutes: number) => ({ activity: 'Impact analysis', method, minutes }) as TimingEntry;

describe('timings', () => {
  it('uses medians and flags thin evidence', () => {
    const [c] = compareTimings([t('manual', 100), t('manual', 120), t('manual', 900), t('app', 30)]);
    expect(c.manual).toBe(120);
    expect(c.saved).toBeCloseTo(0.75);
    expect(c.reliable).toBe(false);
  });
  it('reports no saving until both sides exist, and a loss when slower', () => {
    expect(compareTimings([t('app', 5)])[0].saved).toBeUndefined();
    expect(compareTimings([t('manual', 10), t('app', 20)])[0].saved).toBe(-1);
  });
  it('formats', () => {
    expect(median([1, 2, 3, 4])).toBe(2.5);
    expect(formatMinutes(95)).toBe('1 h 35 min');
  });
});
