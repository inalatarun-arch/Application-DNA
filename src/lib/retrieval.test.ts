import { describe, expect, it } from 'vitest';
import { balanced, rank } from '@/lib/retrieval';

const records = [
  { kind: 'functionality', name: 'Supplier Creation', text: 'creates a supplier record' },
  { kind: 'table', name: 'AP_SUPPLIERS', text: 'supplier master table' },
  { kind: 'screen', name: 'Invoice Entry', text: 'enter invoices' },
];

describe('rank', () => {
  it('drops stop words and ranks name matches first', () => {
    const hits = rank(records, 'show me all the supplier things');
    expect(hits[0].name).toBe('Supplier Creation');
    expect(hits.some((h) => h.name === 'Invoice Entry')).toBe(false);
  });
  it('returns nothing when the question has no usable words', () => {
    expect(rank(records, 'show me all')).toHaveLength(0);
  });
});

describe('balanced', () => {
  it('lets each kind take a turn among equal scores, best scores first', () => {
    const hit = (id: string, group: string, score = 3) => ({ id, group, score });
    const out = balanced([hit('s1', 'screen'), hit('s2', 'screen'), hit('s3', 'screen'), hit('r1', 'requirement'), hit('top', 'screen', 6)], 3);
    expect(out.map((h) => h.id)).toEqual(['top', 's1', 'r1']);
  });
});
