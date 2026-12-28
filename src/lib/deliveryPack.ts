/** Puts everything a reviewer needs about one change into a single document. Pure text assembly, so it can be tested. */
import type { CodeLink, Defect, Project, Requirement, TechnicalComponent } from '@/db/types';
import type { RuleConflict } from './conflicts';
import type { GeneratedCase } from './testModel';
import type { ReleaseCheck } from './release';
import type { ImpactAssessment } from '@/services/impactAI';

export interface PackInput {
  project: Project;
  change: string;
  on: string;
  requirements: Requirement[];
  impact: ImpactAssessment;
  drafted: Array<{ requirement: Requirement; cases: GeneratedCase[] }>;
  untestedLeft: number;
  conflicts: RuleConflict[];
  components: TechnicalComponent[];
  code: CodeLink[];
  pastDefects: Defect[];
  openQuestions: string[];
  approvers: string[];
  checks: ReleaseCheck[];
}

const line = (s: string) => s.replace(/\s+/g, ' ').trim();
const cell = (s: string) => line(s).replace(/\|/g, '\\|');
const bullets = (xs: string[], none: string) => (xs.length ? xs.map((x) => `- ${line(x)}`).join('\n') : none);
const RANK = { high: 0, medium: 1, low: 2 };

export function buildPack(p: PackInput): string {
  const items = [...p.impact.functional.map((x) => ({ ...x, side: 'Functional' })), ...p.impact.technical.map((x) => ({ ...x, side: 'Technical' }))].sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  const codeFor = (id: string) => p.code.filter((l) => l.componentId === id).map((l) => l.path).join(', ');
  return [
    `# Delivery pack: ${line(p.project.name)}`,
    `Prepared ${p.on}. Review before acting on it: the impact, risks and drafted tests come from AI, working from what is documented.`,
    ...(p.change ? ['## The change', p.change.trim()] : []),
    '## Summary', p.impact.summary || 'No summary was produced.',
    '## Before you approve',
    bullets([
      ...p.conflicts.map((c) => `Settle a contradiction: "${c.a.text}" (${c.a.recordLabel}) against "${c.b.text}" (${c.b.recordLabel}). ${c.reason}.`),
      ...p.openQuestions.map((q) => `Answer an open question: ${q}`),
      ...p.impact.gaps.map((g) => `${g.gap}${g.recommendation ? ` Suggested: ${g.recommendation}` : ''}`),
    ], 'No contradictions, open questions or gaps were found.'),
    '## What is affected',
    items.length ? `| Area | Type | Severity | What changes |\n| --- | --- | --- | --- |\n${items.map((x) => `| ${cell(x.area)} | ${x.side} | ${x.severity} | ${cell(x.proposedChange || x.description)} |`).join('\n')}` : 'Nothing was identified.',
    '## Components and code',
    p.components.length ? `| Component | Kind | Linked code |\n| --- | --- | --- |\n${p.components.slice(0, 40).map((c) => `| ${cell(c.name)} | ${c.kind} | ${cell(codeFor(c.id)) || 'Not linked'} |`).join('\n')}` : 'No technical components are linked to this project.',
    '## Risks',
    bullets(p.impact.risks.map((r) => `${r.risk} (${r.severity})${r.mitigation ? `. Mitigation: ${r.mitigation}` : ''}`), 'None identified.'),
    '## Earlier defects in the same components',
    bullets(p.pastDefects.slice(0, 10).map((d) => `${d.title} (${d.severity}, ${d.status})`), 'None recorded.'),
    '## Requirements',
    p.requirements.length ? `| Requirement | Status | Acceptance criteria |\n| --- | --- | --- |\n${p.requirements.map((r) => `| ${cell(r.title)} | ${r.status} | ${r.acceptanceCriteria.length || 'None'} |`).join('\n')}` : 'None yet.',
    '## Drafted tests',
    p.drafted.length
      ? p.drafted.map((d) => `### ${line(d.requirement.title)}\n\n${d.cases.map((c, i) => `${i + 1}. ${line(c.scenario)}. Expected: ${line(c.expectedResult)}`).join('\n')}`).join('\n\n') + (p.untestedLeft ? `\n\n${p.untestedLeft} more requirement(s) still have no test.` : '')
      : p.untestedLeft ? `${p.untestedLeft} requirement(s) have no test, and none could be drafted.` : 'Every requirement already has a test.',
    '## Sign-off needed from', bullets(p.approvers, 'No approvers are set.'),
    '## Release checklist today', p.checks.map((c) => `- [${c.ok ? 'x' : ' '}] ${c.label} (${c.detail})`).join('\n'),
  ].join('\n\n');
}
