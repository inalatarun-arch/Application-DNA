import { describe, expect, it } from 'vitest';
import { collectStatements, findConflicts, quantities, type RuleStatement } from '@/lib/conflicts';
import type { Functionality, Requirement } from '@/db/types';

const rule = (recordId: string, text: string, group = 'p'): RuleStatement => ({ recordId, recordLabel: recordId, to: '/', group, text });
const reasons = (...texts: string[]) => findConflicts(texts.map((t, i) => rule(`r${i}`, t))).map((c) => c.reason);

describe('findConflicts', () => {
  it('catches different limits for the same subject', () => {
    expect(reasons('Supplier invoices above $10,000 require manager approval', 'Supplier invoices above $25,000 require manager approval')).toEqual(['One says 10,000 usd, the other 25,000 usd']);
    expect(reasons('The session expires after 15 minutes of inactivity', 'Session expires after 30 mins of inactivity')).toHaveLength(1);
  });
  it('catches must against must not', () => {
    expect(reasons('Clerks can edit approved invoices', 'Clerks cannot edit approved invoices')).toHaveLength(1);
  });
  it('stays quiet when numbers agree, whatever the wording', () => {
    expect(reasons('Passwords expire after ninety days for clerks', 'Passwords must expire after 90 days for all clerks')).toEqual([]);
    expect(reasons('Supplier invoices above $10k require manager approval', 'Supplier invoices above $10,000 require manager approval')).toEqual([]);
  });
  it('stays quiet for different subjects and different units', () => {
    expect(reasons('Supplier invoices above $10,000 require manager approval', 'Password reset links expire after 24 hours')).toEqual([]);
    expect(reasons('Upload files up to 10 MB for claims', 'Upload up to 5 files for claims')).toEqual([]);
  });
  it('does not compare across projects or inside one record', () => {
    expect(findConflicts([rule('a', 'Clerks can edit approved invoices', 'p1'), rule('b', 'Clerks cannot edit approved invoices', 'p2')])).toEqual([]);
    expect(findConflicts([rule('a', 'Clerks can edit approved invoices'), rule('a', 'Clerks cannot edit approved invoices')])).toEqual([]);
  });
  it('reads Indian amounts and units', () => {
    expect(quantities('above ₹5 lakh within 2 days')).toEqual([{ value: 500000, unit: 'inr' }, { value: 2, unit: 'day' }]);
  });
  it('compares requirements with the documented rules of the functionality they touch', () => {
    const r = { id: 'r', projectId: 'p', title: 'Invoices above $25,000 need director approval', description: '', acceptanceCriteria: [], status: 'draft', functionalityIds: ['f'] } as unknown as Requirement;
    const f = { id: 'f', name: 'Approve invoice', applicationId: 'a', exceptions: { business: ['Invoices above $10,000 need director approval.'], validation: [], error: [], system: [] } } as unknown as Functionality;
    expect(findConflicts(collectStatements([r], [f]))).toHaveLength(1);
    expect(findConflicts(collectStatements([{ ...r, status: 'rejected' }], [f]))).toHaveLength(0);
  });
});
