import { describe, expect, it } from 'vitest';
import { similarDefects } from '@/lib/defectPatterns';
import type { Defect } from '@/db/types';

const d = (id: string, title: string, description = '', extra: Partial<Defect> = {}) => ({ id, title, description, technicalComponentIds: [], ...extra }) as unknown as Defect;

describe('similarDefects', () => {
  const target = d('t', 'Invoice total ignores tax', 'Tax is missing from the invoice total', { technicalComponentIds: ['c1'] });
  it('ranks the closest first and says why', () => {
    const out = similarDefects(target, [target, d('a', 'Login button hidden'), d('b', 'Tax missing on invoice total', 'Total excludes tax'), d('c', 'Export times out', '', { technicalComponentIds: ['c1'] })]);
    expect(out.map((s) => s.defect.id)).toEqual(['b', 'c']);
    expect(out[0].why).toContain('similar wording');
    expect(out[1].why).toBe('same component');
  });
  it('returns nothing when nothing is alike', () => {
    expect(similarDefects(target, [target, d('a', 'Login button hidden')])).toEqual([]);
  });
});
