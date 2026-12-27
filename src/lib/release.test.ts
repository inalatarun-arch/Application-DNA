import { describe, expect, it } from 'vitest';
import { matchResults, parseJUnit, releaseChecks, releaseNotes } from '@/lib/release';
import type { Defect, Project, Requirement, TestCase } from '@/db/types';

const req = { id: 'r', status: 'approved', kind: 'functional', title: 'Approve supplier' } as Requirement;
const test = { id: 't', scenario: 'Supplier above limit needs approval', status: 'passed', requirementIds: ['r'] } as TestCase;

describe('release readiness', () => {
  it('passes every check when work is approved, tested and assessed', () => {
    expect(releaseChecks([req], [test], [], true).every((c) => c.ok)).toBe(true);
  });
  it('does not call an empty project ready', () => {
    expect(releaseChecks([], [], [], false).filter((c) => c.ok).map((c) => c.label)).toEqual(['No critical or high defects open']);
  });
  it('lists fixes, known issues and the checklist', () => {
    const defects = [{ title: 'Wrong total', status: 'closed', severity: 'high' }, { title: 'Slow search', status: 'open', severity: 'low' }] as Defect[];
    const md = releaseNotes({ name: 'Portal' } as Project, [req], [test], defects, releaseChecks([req], [test], defects, true), '2026-01-01');
    expect(md).toContain('## Defects fixed\n\n- Wrong total');
    expect(md).toContain('- Slow search (low)');
    expect(md).toContain('- [x] All test cases passed (1 of 1 passed)');
  });
});

describe('JUnit import', () => {
  const xml = `<testsuite><testcase classname="a" name="Supplier above limit needs approval"/>
    <testcase name='Other &amp; more'><failure message="x > y">boom</failure></testcase>
    <testcase name="Later"><skipped/></testcase>
    <testcase name="Noisy"><system-out><![CDATA[<failure>]]></system-out></testcase></testsuite>`;
  it('reads pass, fail and skip', () => {
    expect(parseJUnit(xml).map((r) => r.status)).toEqual(['passed', 'failed', 'skipped', 'passed']);
    expect(parseJUnit(xml)[1].name).toBe('Other & more');
  });
  it('updates matching cases and reports the rest', () => {
    const out = matchResults(parseJUnit(xml), [{ ...test, status: 'not-run' }]);
    expect(out.updates).toEqual([{ id: 't', status: 'passed' }]);
    expect(out.unmatched).toEqual(['Other & more', 'Later', 'Noisy']);
  });
});
