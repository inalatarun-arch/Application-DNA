/** Release notes and a readiness checklist built from a project's records, and test result import. */
import type { Defect, Project, Requirement, TestCase } from '@/db/types';

export interface ReleaseCheck {
  label: string;
  ok: boolean;
  detail: string;
}

export function releaseChecks(requirements: Requirement[], tests: TestCase[], defects: Defect[], hasImpact: boolean): ReleaseCheck[] {
  const live = requirements.filter((r) => r.status !== 'rejected' && r.kind !== 'epic' && r.kind !== 'feature');
  const approved = live.filter((r) => r.status === 'approved');
  const tested = new Set(tests.flatMap((t) => t.requirementIds));
  const passed = tests.filter((t) => t.status === 'passed').length;
  const open = defects.filter((d) => d.status === 'open' || d.status === 'in-progress');
  const severe = open.filter((d) => d.severity === 'critical' || d.severity === 'high');
  const untested = approved.filter((r) => !tested.has(r.id)).length;
  return [
    { label: 'All requirements approved', ok: live.length > 0 && approved.length === live.length, detail: `${approved.length} of ${live.length} approved` },
    { label: 'Every approved requirement has a test', ok: approved.length > 0 && untested === 0, detail: untested ? `${untested} without a test` : approved.length ? 'all covered' : 'nothing approved yet' },
    { label: 'All test cases passed', ok: tests.length > 0 && passed === tests.length, detail: `${passed} of ${tests.length} passed` },
    { label: 'No critical or high defects open', ok: severe.length === 0, detail: `${severe.length} open` },
    { label: 'Impact assessment done', ok: hasImpact, detail: hasImpact ? 'on file' : 'not on file' },
  ];
}

const oneLine = (s: string) => s.replace(/\s+/g, ' ').trim();

export function releaseNotes(project: Project, requirements: Requirement[], tests: TestCase[], defects: Defect[], checks: ReleaseCheck[], on: string): string {
  const bullets = (items: string[]) => (items.length ? items.map((x) => `- ${oneLine(x)}`) : ['- None']);
  const approved = requirements.filter((r) => r.status === 'approved' && r.kind !== 'epic' && r.kind !== 'feature');
  const fixed = defects.filter((d) => d.status === 'resolved' || d.status === 'closed');
  const open = defects.filter((d) => d.status === 'open' || d.status === 'in-progress');
  const count = (s: TestCase['status']) => tests.filter((t) => t.status === s).length;
  return [
    `# Release notes: ${oneLine(project.name)}`,
    `Prepared ${on}`,
    '## What is included', ...bullets(approved.map((r) => r.title)),
    '## Defects fixed', ...bullets(fixed.map((d) => d.title)),
    '## Known issues', ...bullets(open.map((d) => `${d.title} (${d.severity})`)),
    '## Testing', `${count('passed')} passed, ${count('failed')} failed, ${count('blocked')} blocked, ${count('not-run')} not run.`,
    '## Release checklist', ...checks.map((c) => `- [${c.ok ? 'x' : ' '}] ${c.label} (${c.detail})`),
  ].join('\n\n').replace(/^(- .*)\n\n(?=- )/gm, '$1\n');
}

export interface ResultRow {
  name: string;
  status: 'passed' | 'failed' | 'skipped';
}

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&');

/** Reads test outcomes from a JUnit XML report, the format most test runners can export. */
export function parseJUnit(xml: string): ResultRow[] {
  // Captured output can contain text that looks like markup.
  const clean = xml.replace(/<!\[CDATA\[[\s\S]*?\]\]>|<!--[\s\S]*?-->/g, '');
  const rows: ResultRow[] = [];
  const re = /<testcase\b((?:"[^"]*"|'[^']*'|[^'">])*?)(\/>|>([\s\S]*?)<\/testcase>)/g;
  for (let m = re.exec(clean); m; m = re.exec(clean)) {
    const name = /(?:^|\s)name\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(m[1]);
    const body = m[3] ?? '';
    if (!name) continue;
    rows.push({
      name: decode(name[1] ?? name[2] ?? ''),
      status: /<(failure|error)\b/.test(body) ? 'failed' : /<skipped\b/.test(body) ? 'skipped' : 'passed',
    });
  }
  return rows;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Matches report rows to test cases by scenario name. Skipped rows change nothing. */
export function matchResults(rows: ResultRow[], tests: TestCase[]) {
  const byName = new Map<string, ResultRow[]>();
  for (const r of rows) byName.set(norm(r.name), [...(byName.get(norm(r.name)) ?? []), r]);
  const updates: Array<{ id: string; status: 'passed' | 'failed' }> = [];
  const used = new Set<string>();
  for (const t of tests) {
    const key = norm(t.scenario);
    const found = byName.get(key)?.filter((r) => r.status !== 'skipped');
    if (byName.has(key)) used.add(key);
    // One failing run of the same name outweighs any passes.
    if (found?.length) updates.push({ id: t.id, status: found.some((r) => r.status === 'failed') ? 'failed' : 'passed' });
  }
  return { updates, unmatched: rows.filter((r) => !used.has(norm(r.name))).map((r) => r.name) };
}
