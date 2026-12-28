/** Rule-based checks over the repository: what needs attention, found without calling the AI. */
import { collectStatements, findConflicts, type RuleConflict } from './conflicts';
import type { Application, Artifact, CodeLink, Defect, DeliveryDocument, Functionality, Project, Requirement, TechnicalComponent, TestCase, TestRun } from '@/db/types';

export interface InsightSnapshot {
  applications: Application[];
  functionalities: Functionality[];
  projects: Project[];
  requirements: Requirement[];
  testCases: TestCase[];
  defects: Defect[];
  artifacts: Artifact[];
  documents: DeliveryDocument[];
  components?: TechnicalComponent[];
  codeLinks?: CodeLink[];
  testRuns?: TestRun[];
  /** Contradictions the AI found earlier; ones whose rules have since changed are dropped. */
  aiConflicts?: RuleConflict[];
}

export type InsightSeverity = 'high' | 'medium' | 'low';

export interface InsightItem {
  id: string;
  label: string;
  note?: string;
  to: string;
}

export interface Insight {
  id: string;
  severity: InsightSeverity;
  title: string;
  why: string;
  items: InsightItem[];
}

const DAY = 86_400_000;
const RANK: Record<InsightSeverity, number> = { high: 0, medium: 1, low: 2 };

const words = (s: string) => new Set(s.toLowerCase().match(/[a-z0-9]{3,}/g) ?? []);

/** Share of words two titles have in common (0 to 1). */
export function similarity(a: string, b: string): number {
  const x = words(a);
  const y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / (x.size + y.size - both);
}

const DUPLICATE_AT = 0.75;

export function buildInsights(s: InsightSnapshot, now: number = Date.now()): Insight[] {
  const projectName = new Map(s.projects.map((p) => [p.id, p.name]));
  const toProject = (id: string) => `/projects/${id}`;
  const req = (r: Requirement, note?: string): InsightItem => ({ id: r.id, label: r.title, note: note ?? projectName.get(r.projectId), to: toProject(r.projectId) });
  const live = s.requirements.filter((r) => r.status !== 'rejected' && r.kind !== 'epic' && r.kind !== 'feature');
  const tested = new Set(s.testCases.flatMap((t) => t.requirementIds));
  const open = s.defects.filter((d) => d.status === 'open' || d.status === 'in-progress');

  const duplicates: InsightItem[] = [];
  const byProject = new Map<string, Requirement[]>();
  for (const r of live) byProject.set(r.projectId, [...(byProject.get(r.projectId) ?? []), r]);
  for (const list of byProject.values()) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const [a, b] = [list[i], list[j]];
        // A user story and the requirement it was written from are expected to read alike.
        if (a.parentId === b.id || b.parentId === a.id || a.kind !== b.kind) continue;
        if (similarity(a.title, b.title) >= DUPLICATE_AT) duplicates.push(req(a, `looks like "${b.title}"`));
      }
    }
  }

  const assessed = new Set(s.artifacts.filter((a) => a.kind === 'impact-assessment').map((a) => a.projectId));
  const active = s.projects.filter((p) => live.some((r) => r.projectId === p.id));

  const outdated = s.documents.flatMap((d): InsightItem[] => {
    if (!d.content.trim()) return [];
    const added = live.filter((r) => r.projectId === d.projectId && r.createdAt > d.updatedAt).length;
    return added ? [{ id: d.id, label: d.title, note: `${added} requirement${added === 1 ? '' : 's'} added since`, to: '/studio' }] : [];
  });

  const statements = collectStatements(live, s.functionalities);
  const byRule = findConflicts(statements);
  const pairOf = (c: RuleConflict) => [c.a.recordId, c.b.recordId].sort().join('|');
  const known = new Set(byRule.map(pairOf));
  const stillThere = new Set(statements.map((x) => `${x.recordId}|${x.text}`));
  const byAi = (s.aiConflicts ?? []).filter((c) => !known.has(pairOf(c)) && [c.a, c.b].every((x) => stillThere.has(`${x.recordId}|${x.text}`)));
  const conflict = (c: RuleConflict, note = ''): InsightItem => ({ id: `${c.a.recordId}|${c.b.recordId}`, label: `"${c.a.text}" against "${c.b.text}"`, note: `${c.reason}${note}`, to: c.a.to });

  const componentOf = new Map((s.components ?? []).map((c) => [c.id, c]));
  const stale = (s.codeLinks ?? []).filter((l) => l.commitSha !== l.reviewedSha && componentOf.has(l.componentId));
  const lastRun = new Map<string, TestRun>();
  for (const r of [...(s.testRuns ?? [])].sort((a, b) => a.ranAt.localeCompare(b.ranAt))) if (r.outcome === 'passed' || r.outcome === 'failed') lastRun.set(`${r.projectId}|${r.name}`, r);

  const all: Insight[] = [
    {
      id: 'conflicting-rules', severity: 'high', title: 'Rules that contradict each other', why: 'Whichever one gets built, the other is wrong. Agree on one with the business owner.',
      items: [...byRule.map((c) => conflict(c)), ...byAi.map((c) => conflict(c, '. Found by the AI check'))],
    },
    {
      id: 'failed-runs', severity: 'high', title: 'Latest automated run failed', why: 'Results from before this run may no longer hold.',
      items: [...lastRun.values()].filter((r) => r.outcome === 'failed').map((r) => ({ id: r.id, label: r.name, note: projectName.get(r.projectId), to: '/testing?tab=release' })),
    },
    {
      id: 'code-changed', severity: 'medium', title: 'Code changed since the documentation was checked', why: 'Open the component, compare it with the change, then mark it as checked.',
      items: stale.map((l) => ({ id: l.id, label: componentOf.get(l.componentId)!.name, note: `${l.path}: ${l.commitMessage}`, to: `/applications/${l.applicationId}/technical/${l.componentId}` })),
    },
    {
      id: 'severe-defects', severity: 'high', title: 'Serious defects still open', why: 'Critical and high severity defects block sign-off.',
      items: open.filter((d) => d.severity === 'critical' || d.severity === 'high').map((d) => ({ id: d.id, label: d.title, note: d.severity, to: '/testing' })),
    },
    {
      id: 'failed-tests', severity: 'high', title: 'Failed test cases', why: 'A failed test needs a fix or a defect before release.',
      items: s.testCases.filter((t) => t.status === 'failed').map((t) => ({ id: t.id, label: t.scenario, note: projectName.get(t.projectId), to: '/testing' })),
    },
    {
      id: 'untested-approved', severity: 'high', title: 'Approved requirements with no test case', why: 'Nothing will prove these work.',
      items: live.filter((r) => r.status === 'approved' && !tested.has(r.id)).map((r) => req(r)),
    },
    {
      id: 'no-impact', severity: 'medium', title: 'Projects with no impact assessment', why: 'Changes may reach parts of the system nobody has checked.',
      items: active.filter((p) => !assessed.has(p.id)).map((p) => ({ id: p.id, label: p.name, to: toProject(p.id) })),
    },
    {
      id: 'outdated-documents', severity: 'medium', title: 'Documents behind their requirements', why: 'Requirements were added after the document was last saved.',
      items: outdated,
    },
    {
      id: 'duplicates', severity: 'medium', title: 'Requirements that look like duplicates', why: 'Two similar rules often disagree on a detail. Compare them.',
      items: duplicates,
    },
    {
      id: 'waiting', severity: 'medium', title: 'Waiting for approval for more than a week', why: 'Work built on these may need rework.',
      items: live.filter((r) => r.status === 'in-review' && now - Date.parse(r.updatedAt) > 7 * DAY).map((r) => req(r)),
    },
    {
      id: 'no-criteria', severity: 'medium', title: 'Requirements without acceptance criteria', why: 'Testers cannot tell when these are done.',
      items: live.filter((r) => r.acceptanceCriteria.length === 0).map((r) => req(r)),
    },
    {
      id: 'unmapped', severity: 'low', title: 'Requirements not mapped to a functionality', why: 'Impact and traceability stop here.',
      items: live.filter((r) => r.functionalityIds.length === 0).map((r) => req(r)),
    },
    {
      id: 'thin-knowledge', severity: 'low', title: 'Functionalities with no description', why: 'The Assistant and impact analysis have little to work with.',
      items: s.functionalities.filter((f) => !f.description.trim() && !f.businessPurpose.trim()).map((f) => ({ id: f.id, label: f.name, to: `/applications/${f.applicationId}` })),
    },
    {
      id: 'no-owner', severity: 'low', title: 'Applications with no business owner', why: 'There is nobody to approve changes to them.',
      items: s.applications.filter((a) => !a.businessOwner.trim()).map((a) => ({ id: a.id, label: a.name, to: `/applications/${a.id}` })),
    },
  ];

  return all.filter((i) => i.items.length > 0).sort((a, b) => RANK[a.severity] - RANK[b.severity]);
}
