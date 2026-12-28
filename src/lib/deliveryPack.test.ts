import { describe, expect, it } from 'vitest';
import { buildPack, type PackInput } from '@/lib/deliveryPack';

const input = {
  project: { name: 'Portal' }, change: 'Raise the limit', on: '2026-01-01', requirements: [{ title: 'A | B', status: 'approved', acceptanceCriteria: ['x'] }],
  impact: { summary: 'Small change.', functional: [{ area: 'Low one', severity: 'low', description: 'd', proposedChange: '' }], technical: [{ area: 'Big one', severity: 'high', description: 'd', proposedChange: 'New column' }], risks: [{ risk: 'Delay', severity: 'low', mitigation: 'Plan' }], gaps: [] },
  drafted: [{ requirement: { title: 'R' }, cases: [{ scenario: 'Above limit', expectedResult: 'Routed' }] }], untestedLeft: 2,
  conflicts: [{ a: { text: 'x', recordLabel: 'X' }, b: { text: 'y', recordLabel: 'Y' }, reason: 'They differ' }],
  components: [{ id: 'c', name: 'Svc', kind: 'service' }], code: [{ componentId: 'c', path: 'src/svc.ts' }], pastDefects: [], openQuestions: ['Who approves?'], approvers: ['Business Owner'], checks: [{ label: 'All tests passed', ok: false, detail: '0 of 1' }],
} as unknown as PackInput;

describe('buildPack', () => {
  const md = buildPack(input);
  it('puts decisions first and sorts impact by severity', () => {
    expect(md.indexOf('## Before you approve')).toBeLessThan(md.indexOf('## What is affected'));
    expect(md.indexOf('Big one')).toBeLessThan(md.indexOf('Low one'));
    expect(md).toContain('Answer an open question: Who approves?');
  });
  it('keeps tables intact and links code', () => {
    expect(md).toContain('| A \\| B | approved | 1 |');
    expect(md).toContain('| Svc | service | src/svc.ts |');
    expect(md).toContain('2 more requirement(s) still have no test.');
  });
});
