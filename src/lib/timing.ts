/** Compares how long work takes by hand and with the app. Medians, so one unusual day does not decide the answer. */
import type { TimingEntry } from '@/db/types';

export const ACTIVITIES = ['Requirements document (FRD)', 'Technical design (TDD)', 'Impact analysis', 'Test case design', 'Meeting notes', 'Defect analysis', 'Status report', 'Other'];
/** Fewer than this on either side and the comparison is a hint, not a finding. */
export const ENOUGH = 3;

export function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface Comparison {
  activity: string;
  manual: number;
  app: number;
  manualCount: number;
  appCount: number;
  /** Share of time saved, negative when the app is slower. Undefined until both sides have an entry. */
  saved?: number;
  reliable: boolean;
}

export function compareTimings(entries: TimingEntry[]): Comparison[] {
  const names = [...new Set(entries.map((e) => e.activity))];
  return names.map((activity) => {
    const of = (method: TimingEntry['method']) => entries.filter((e) => e.activity === activity && e.method === method).map((e) => e.minutes);
    const m = of('manual');
    const a = of('app');
    const manual = median(m);
    return {
      activity, manual, app: median(a), manualCount: m.length, appCount: a.length,
      saved: m.length && a.length && manual > 0 ? (manual - median(a)) / manual : undefined,
      reliable: m.length >= ENOUGH && a.length >= ENOUGH,
    };
  }).sort((x, y) => y.manualCount + y.appCount - (x.manualCount + x.appCount));
}

export const formatMinutes = (n: number) => (n >= 60 ? `${Math.floor(n / 60)} h ${Math.round(n % 60)} min` : `${Math.round(n * 10) / 10} min`);
