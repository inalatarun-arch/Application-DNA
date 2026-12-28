/** A project status report worked out from the records. The numbers never come from the AI. */
import type { Defect, ExternalLink, Meeting, Project, Requirement, TestCase, TestRun } from '@/db/types';
import { releaseChecks } from './release';

export interface StatusInput {
  project: Project;
  requirements: Requirement[];
  tests: TestCase[];
  defects: Defect[];
  meetings: Meeting[];
  links: ExternalLink[];
  runs: TestRun[];
  hasImpact: boolean;
}

export type Health = 'on track' | 'at risk' | 'off track';

const DAY = 86_400_000;
const line = (s: string) => s.replace(/\s+/g, ' ').trim();
const list = (xs: string[], none: string) => (xs.length ? xs.map((x) => `- ${line(x)}`).join('\n') : none);

export function statusReport(s: StatusInput, now: Date = new Date()): { health: Health; reasons: string[]; markdown: string } {
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const live = s.requirements.filter((r) => r.status !== 'rejected' && r.kind !== 'epic' && r.kind !== 'feature');
  const count = (x: Requirement['status']) => live.filter((r) => r.status === x).length;
  const tests = (x: TestCase['status']) => s.tests.filter((t) => t.status === x).length;
  const open = s.defects.filter((d) => d.status === 'open' || d.status === 'in-progress');
  const severe = open.filter((d) => d.severity === 'critical' || d.severity === 'high');
  const actions = s.meetings.flatMap((m) => m.actionItems.filter((a) => !a.done));
  const late = actions.filter((a) => a.due && a.due < today);
  const lastRun = [...s.runs].sort((a, b) => b.ranAt.localeCompare(a.ranAt)).find((r) => r.outcome === 'passed' || r.outcome === 'failed');
  const checks = releaseChecks(s.requirements, s.tests, s.defects, s.hasImpact);
  const ready = checks.every((c) => c.ok);
  const daysLeft = s.project.targetDate ? Math.round((Date.parse(s.project.targetDate) - Date.parse(today)) / DAY) : undefined;

  const red: string[] = [];
  const amber: string[] = [];
  if (daysLeft !== undefined && daysLeft < 0 && !ready && s.project.status !== 'completed') red.push(`The target date passed ${-daysLeft} day${daysLeft === -1 ? '' : 's'} ago`);
  else if (daysLeft !== undefined && daysLeft <= 14 && !ready) amber.push(`${daysLeft} day${daysLeft === 1 ? '' : 's'} to the target date and the release checklist is not complete`);
  if (severe.some((d) => d.severity === 'critical')) red.push(`${severe.filter((d) => d.severity === 'critical').length} critical defect(s) open`);
  if (severe.some((d) => d.severity === 'high')) amber.push(`${severe.filter((d) => d.severity === 'high').length} high severity defect(s) open`);
  if (tests('failed')) amber.push(`${tests('failed')} test case(s) failing`);
  if (lastRun?.outcome === 'failed') amber.push(`The last automated run failed (${lastRun.name})`);
  if (late.length) amber.push(`${late.length} meeting action(s) overdue`);
  if (s.project.status === 'on-hold') amber.push('The project is on hold');
  const health: Health = red.length ? 'off track' : amber.length ? 'at risk' : 'on track';
  const reasons = [...red, ...amber];

  const tickets = new Map<string, number>();
  for (const l of s.links.filter((x) => ['jira', 'azure', 'servicenow'].includes(x.system))) tickets.set(l.status || 'No status', (tickets.get(l.status || 'No status') ?? 0) + 1);

  const markdown = [
    `# Status: ${line(s.project.name)}`,
    `${today}. Overall: **${health}**${s.project.targetDate ? `. Target date ${s.project.targetDate}` : ''}.`,
    ...(reasons.length ? ['## Why', list(reasons, '')] : []),
    '## Progress',
    [
      `- Requirements: ${count('approved')} of ${live.length} approved, ${count('in-review')} in review, ${count('draft')} in draft`,
      `- Tests: ${tests('passed')} of ${s.tests.length} passed, ${tests('failed')} failed, ${tests('blocked')} blocked, ${tests('not-run')} not run`,
      `- Defects: ${open.length} open, ${s.defects.length - open.length} resolved or closed`,
      ...(lastRun ? [`- Last automated run: ${lastRun.outcome} on ${lastRun.ranAt.slice(0, 10)} (${line(lastRun.name)})`] : []),
      ...(tickets.size ? [`- Linked tickets: ${[...tickets].map(([k, n]) => `${n} ${k}`).join(', ')}`] : []),
    ].join('\n'),
    '## Blocking the release', list(checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.detail}`), 'Nothing. The release checklist is complete.'),
    '## Open actions', list(actions.slice(0, 15).map((a) => `${a.task}${a.assignee ? ` (${a.assignee})` : ''}${a.due ? `, due ${a.due}` : ''}`), 'None recorded.'),
    '## Risks noted', list(s.project.notes.filter((n) => n.kind === 'risk').slice(0, 10).map((n) => n.text), 'None recorded.'),
  ].join('\n\n');
  return { health, reasons, markdown };
}
