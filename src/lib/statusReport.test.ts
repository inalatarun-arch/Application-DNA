import { describe, expect, it } from 'vitest';
import { statusReport, type StatusInput } from '@/lib/statusReport';

const base = (extra: Partial<StatusInput> = {}) => ({ project: { name: 'Portal', status: 'active', targetDate: '', notes: [] }, requirements: [], tests: [], defects: [], meetings: [], links: [], runs: [], hasImpact: true, ...extra }) as unknown as StatusInput;
const now = new Date(2026, 5, 15);

describe('statusReport', () => {
  it('is on track with nothing wrong', () => {
    expect(statusReport(base(), now).health).toBe('on track');
  });
  it('is off track for a critical defect or a missed date, at risk for overdue actions', () => {
    const critical = [{ status: 'open', severity: 'critical', title: 'x' }] as StatusInput['defects'];
    expect(statusReport(base({ defects: critical }), now).health).toBe('off track');
    const missed = statusReport(base({ project: { ...base().project, targetDate: '2026-06-14' } }), now);
    expect(missed.reasons).toEqual(['The target date passed 1 day ago']);
    const meetings = [{ actionItems: [{ task: 'Sign', assignee: 'Asha', due: '2026-06-01', done: false }, { task: 'Old', due: '2026-01-01', done: true }] }] as StatusInput['meetings'];
    const r = statusReport(base({ meetings }), now);
    expect([r.health, r.reasons]).toEqual(['at risk', ['1 meeting action(s) overdue']]);
    expect(r.markdown).toContain('- Sign (Asha), due 2026-06-01');
  });
  it('counts linked tickets by status and names the last run', () => {
    const r = statusReport(base({ links: [{ system: 'jira', status: 'Done' }, { system: 'jira', status: 'Done' }, { system: 'confluence', status: '' }] as StatusInput['links'], runs: [{ ranAt: '2026-06-10', outcome: 'failed', name: 'CI' }, { ranAt: '2026-06-12', outcome: 'running', name: 'CI' }] as StatusInput['runs'] }), now);
    expect(r.markdown).toContain('Linked tickets: 2 Done');
    expect(r.reasons).toEqual(['The last automated run failed (CI)']);
  });
});
