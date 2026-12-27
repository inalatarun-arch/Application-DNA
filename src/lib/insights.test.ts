import { describe, expect, it } from 'vitest';
import { buildInsights, similarity, type InsightSnapshot } from '@/lib/insights';

const at = '2026-01-01T00:00:00.000Z';
const base = (id: string) => ({ id, createdAt: at, updatedAt: at });
const empty: InsightSnapshot = { applications: [], functionalities: [], projects: [], requirements: [], testCases: [], defects: [], artifacts: [], documents: [] };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const requirement = (id: string, extra: any = {}) => ({ ...base(id), projectId: 'p', kind: 'functional', title: id, description: '', acceptanceCriteria: ['x'], status: 'approved', functionalityIds: ['f'], ...extra });
const project = { ...base('p'), name: 'Vendor portal' } as InsightSnapshot['projects'][number];
const ids = (s: InsightSnapshot) => buildInsights(s, Date.parse('2026-02-01')).map((i) => i.id);

describe('buildInsights', () => {
  it('reports nothing for an empty workspace', () => {
    expect(buildInsights(empty)).toEqual([]);
  });

  it('flags untested approved requirements and missing impact assessments, highest first', () => {
    expect(ids({ ...empty, projects: [project], requirements: [requirement('r1')] })).toEqual(['untested-approved', 'no-impact']);
  });

  it('clears both once a test and an assessment exist', () => {
    const s = {
      ...empty,
      projects: [project],
      requirements: [requirement('r1')],
      testCases: [{ ...base('t'), projectId: 'p', requirementIds: ['r1'], status: 'not-run', scenario: 's' }],
      artifacts: [{ ...base('a'), projectId: 'p', kind: 'impact-assessment' }],
    } as unknown as InsightSnapshot;
    expect(ids(s)).toEqual([]);
  });

  it('flags a document older than a new requirement', () => {
    const s = {
      ...empty,
      projects: [project],
      requirements: [requirement('r1', { createdAt: '2026-01-20T00:00:00.000Z', status: 'draft' })],
      documents: [{ ...base('d'), projectId: 'p', title: 'FDD', content: 'text' }],
    } as unknown as InsightSnapshot;
    expect(ids(s)).toContain('outdated-documents');
  });

  it('spots near-identical titles but not a story and its parent', () => {
    const title = 'Supplier approval above ten thousand';
    const twins = [requirement('a', { title }), requirement('b', { title })];
    expect(ids({ ...empty, projects: [project], requirements: twins })).toContain('duplicates');
    const family = [requirement('a', { title }), requirement('b', { title, parentId: 'a' })];
    expect(ids({ ...empty, projects: [project], requirements: family })).not.toContain('duplicates');
  });

  it('scores unrelated titles low', () => {
    expect(similarity('Create a supplier', 'Post invoice to ledger')).toBe(0);
  });
});
