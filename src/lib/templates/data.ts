/** Fills template sections from the project's records, and the placeholders people put in their own files. */
import type { Application, Defect, DeliveryApproval, DeliveryApprovalRole, DeliveryDocument, DeliveryDocumentVersion, DeliveryStory, Functionality, Meeting, Project, Requirement, SectionSource, TechnicalComponent, TemplateColumn, TemplateSection, TestCase } from '@/db/types';
import { NOT_DOCUMENTED } from '@/lib/fddTemplate';
import { byAge } from '@/lib/fddPipeline';
import { FIELDS } from './columns';

export type Row = Record<string, string>;

/** Stays the same once the document is written. */
export interface Facts {
  project: Project;
  team: string;
  applications: Application[];
  functionalities: Functionality[];
  components: TechnicalComponent[];
  requirements: Requirement[];
  stories: DeliveryStory[];
  tests: TestCase[];
  defects: Defect[];
  meetings: Meeting[];
  flow?: string;
}
/** Changes as people review the document, so it is filled in each time the document is shown or downloaded. */
export interface Live {
  document: Pick<DeliveryDocument, 'title' | 'version' | 'status' | 'updatedAt'>;
  kindName: string;
  project: Project;
  team: string;
  applications: string[];
  approvals: DeliveryApproval[];
  roles: Array<{ role: DeliveryApprovalRole; label: string }>;
  versions: DeliveryDocumentVersion[];
}

const code = (p: string, i: number) => `${p}-${String(i + 1).padStart(3, '0')}`;
const lines = (xs: string[] | undefined) => (xs ?? []).filter(Boolean).join('\n');
const numbered = (xs: string[]) => xs.map((x, i) => `${i + 1}. ${x}`).join('\n');
const day = (iso?: string) => (iso ? iso.slice(0, 10) : '');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).replace(/-/g, ' ');
export const STATUS_WORD: Record<TestCase['status'], string> = { 'not-run': 'Not run', passed: 'Pass', failed: 'Fail', blocked: 'Blocked' };

/** Requirement codes match the ones the AI cites elsewhere in the same document. */
export const usableRequirements = (f: Pick<Facts, 'requirements'>) => f.requirements.filter((r) => r.status !== 'rejected').sort(byAge);

export function rowsFor(source: SectionSource, f: Facts): Row[] {
  const reqs = usableRequirements(f);
  const reqCode = new Map(reqs.map((r, i) => [r.id, code('REQ', i)]));
  const fnName = new Map(f.functionalities.map((x) => [x.id, x.name]));
  const appName = new Map(f.applications.map((a) => [a.id, a.name]));
  const requirement = (r: Requirement): Row => ({
    code: reqCode.get(r.id) ?? '', title: r.title, description: r.description, criteria: lines(r.acceptanceCriteria), priority: cap(r.priority ?? ''), status: cap(r.status), kind: cap(r.kind),
    functionalities: r.functionalityIds.map((id) => fnName.get(id)).filter(Boolean).join(', '),
  });
  switch (source) {
    case 'requirements': return reqs.filter((r) => r.kind !== 'business-rule').map(requirement);
    case 'functional': return reqs.filter((r) => ['functional', 'feature', 'epic', 'user-story'].includes(r.kind)).map(requirement);
    case 'non-functional': return reqs.filter((r) => ['non-functional', 'integration', 'reporting'].includes(r.kind)).map(requirement);
    case 'business-rules': {
      const seen = new Set<string>();
      const rules = [
        ...reqs.filter((r) => r.kind === 'business-rule').map((r) => ({ rule: r.description || r.title, source: reqCode.get(r.id) ?? '' })),
        ...f.stories.flatMap((s) => s.businessRules.map((rule) => ({ rule, source: s.title }))),
      ].filter((r) => r.rule.trim() && !seen.has(r.rule.trim().toLowerCase()) && seen.add(r.rule.trim().toLowerCase()));
      return rules.map((r, i) => ({ code: code('BR', i), ...r }));
    }
    case 'stories': return [...f.stories].sort(byAge).map((s, i) => ({ code: code('US', i), title: s.title, asA: s.asA, iWant: s.iWant, soThat: s.soThat, criteria: lines(s.acceptanceCriteria), rules: lines(s.businessRules), priority: cap(s.priority), requirements: s.requirementIds.map((id) => reqCode.get(id)).filter(Boolean).join(', ') }));
    case 'applications': return f.applications.map((a) => ({ name: a.name, vendor: a.vendor, domain: a.domain, tier: cap(String(a.criticalTier ?? '')), description: a.description, businessOwner: a.businessOwner, technicalOwner: a.technicalOwner }));
    case 'functionalities': return f.functionalities.map((x) => ({ name: x.name, description: x.description, purpose: x.businessPurpose ?? '', roles: (x.userRoles ?? []).join(', '), inputs: lines(x.inputs), outputs: lines(x.outputs), application: appName.get(x.applicationId) ?? '' }));
    case 'components': return f.components.map((x) => ({ name: x.name, kind: cap(x.kind), description: x.description ?? '', application: appName.get(x.applicationId) ?? '' }));
    case 'test-cases': return testRows(f.tests, f);
    case 'defects': return f.defects.map((d, i) => ({ code: code('DEF', i), title: d.title, description: d.description, severity: cap(d.severity), priority: cap(d.priority), status: cap(d.status), assignedTo: d.assignedTo ?? '' }));
    case 'meetings': return f.meetings.map((m) => ({ title: m.title, date: m.meetingDate, attendees: m.attendees.join(', '), decisions: lines(m.decisions.map((d) => (d.text))) }));
    case 'notes': return f.project.notes.map((n) => ({ type: cap(n.kind), text: n.text, date: day(n.createdAt) }));
    default: return [];
  }
}

/** Set when a sheet names a requirement the project does not have, so the reference is not lost. */
export const UNLINKED = 'Requirement reference';
/** Keeps a team's own column apart from the app's fields, even when the names match. */
export const customKey = (title: string) => `custom:${title}`;

/** One row for each test case, ready for a document or a spreadsheet. `steps` is numbered; the raw steps are used when a sheet has a row per step. */
export function testRows(tests: TestCase[], f: Pick<Facts, 'project' | 'applications' | 'requirements'>): Row[] {
  const title = new Map(f.requirements.map((r) => [r.id, r.title]));
  return tests.map((t, i) => ({
    ...Object.fromEntries(Object.entries(t.custom ?? {}).map(([k, v]) => [customKey(k), v])), code: t.code ?? code('TC', i), scenario: t.scenario, steps: numbered(t.steps), expected: t.expectedResult, actual: t.actualResult ?? '', status: STATUS_WORD[t.status], priority: cap(t.priority),
    level: t.level.toUpperCase(), caseType: cap(t.caseType ?? ''), requirement: t.requirementIds.map((id) => title.get(id)).filter(Boolean).join(', ') || (t.custom?.[UNLINKED] ?? ''), project: f.project.name, application: f.applications.map((a) => a.name).join(', '),
  }));
}

export function approvalRows(l: Live): Row[] {
  return l.roles.map(({ role, label }) => {
    const last = l.approvals.filter((a) => a.role === role && a.version === l.document.version && a.decision !== 'pending').sort((a, b) => a.createdAt.localeCompare(b.createdAt)).pop();
    return { role: label, name: last?.approverName ?? '', decision: last ? cap(last.decision) : 'Waiting', date: day(last?.decidedAt), comment: last?.comment ?? '', signature: '' };
  });
}
function versionRows(l: Live): Row[] {
  const rows = [...l.versions].sort((a, b) => a.version - b.version).map((v) => ({ version: String(v.version), date: day(v.createdAt), note: v.note, author: '' }));
  if (!rows.some((r) => r.version === String(l.document.version))) rows.push({ version: String(l.document.version), date: day(l.document.updatedAt), note: 'Current version', author: '' });
  return rows;
}
function detailRows(l: Live): Array<[string, string]> {
  return [
    ['Project', l.project.name], ['Document', l.kindName], ['Version', String(l.document.version)], ['Status', cap(l.document.status)], ['Date', day(l.document.updatedAt)], ['Owner', l.project.owner], ['Sponsor', l.project.sponsor],
    ['Team', l.team], ['Applications', l.applications.join(', ')],
  ].filter((r): r is [string, string] => !!r[1]);
}

// ---------------------------------------------------------------- Markdown

const cell = (s: string) => s.replace(/\|/g, '\\|').replace(/\r?\n/g, '<br>').trim();
export function table(columns: TemplateColumn[], rows: Row[]): string {
  const head = `| ${columns.map((c) => cell(c.title) || ' ').join(' | ')} |\n| ${columns.map(() => '---').join(' | ')} |`;
  return [head, ...rows.map((r, i) => `| ${columns.map((c) => cell(c.field === 'number' ? String(i + 1) : r[c.field] ?? '') || ' ').join(' | ')} |`)].join('\n');
}
const DEFAULT_COLUMNS: Partial<Record<SectionSource, string[]>> = {
  requirements: ['code', 'title', 'description', 'priority'], functional: ['code', 'title', 'description', 'priority'], 'non-functional': ['code', 'title', 'description'], 'business-rules': ['code', 'rule', 'source'],
  stories: ['code', 'asA', 'iWant', 'soThat'], applications: ['name', 'vendor', 'businessOwner'], functionalities: ['name', 'description', 'roles'], components: ['name', 'kind', 'description'],
  'test-cases': ['code', 'scenario', 'expected', 'status'], defects: ['code', 'title', 'severity', 'status'], meetings: ['title', 'date', 'decisions'], notes: ['type', 'text', 'date'],
  approvals: ['role', 'name', 'decision', 'date'], versions: ['version', 'date', 'note'],
};
export const columnsFor = (s: Pick<TemplateSection, 'source' | 'columns'>): TemplateColumn[] =>
  s.columns.length ? s.columns : (DEFAULT_COLUMNS[s.source] ?? []).map((id) => ({ field: id, title: FIELDS[s.source]?.find((x) => x.id === id)?.label.replace(/ \(.*\)$/, '') ?? id }));

export const LIVE_SOURCES: SectionSource[] = ['approvals', 'versions', 'details'];
export const FILL_IN = '_To be completed._';

/** Text for a section filled from records; null when AI has to write it. */
export function renderSection(s: TemplateSection, f: Facts): string | null {
  if (s.source === 'text') return s.guidance.trim() || FILL_IN;
  if (s.source === 'blank') return s.columns.length ? table(s.columns, [{}, {}, {}]) : FILL_IN;
  if (LIVE_SOURCES.includes(s.source)) return `{{${s.source}}}`;
  if (s.source === 'process-flow') return f.flow?.trim() ? `\`\`\`mermaid\n${f.flow.trim()}\n\`\`\`` : null;
  if (s.source === 'ai') return null;
  const rows = rowsFor(s.source, f);
  return rows.length ? table(columnsFor(s), rows) : NOT_DOCUMENTED;
}

// ---------------------------------------------------------------- placeholders

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
export function placeholderValues(l: Live): Map<string, string> {
  const m = new Map<string, string>();
  const set = (names: string[], value: string) => names.forEach((n) => m.set(key(n), value));
  set(['project', 'project name', 'name of project', 'project title'], l.project.name);
  set(['document', 'document title', 'document name', 'title'], `${l.project.name}: ${l.kindName}`);
  set(['version', 'version number', 'version no', 'document version'], String(l.document.version));
  set(['status', 'document status'], cap(l.document.status));
  set(['date', 'document date', 'issue date', 'last updated', 'dd/mm/yyyy', 'yyyy-mm-dd', 'mm/dd/yyyy'], day(l.document.updatedAt));
  set(['owner', 'project owner', 'author', 'prepared by', 'business analyst'], l.project.owner);
  set(['sponsor', 'project sponsor'], l.project.sponsor);
  set(['team', 'team name'], l.team);
  set(['application', 'applications', 'application name', 'system', 'system name'], l.applications.join(', '));
  set(['target date', 'go live date'], l.project.targetDate);
  return m;
}
const PLACEHOLDER = /\{\{\s*([^{}]{2,40}?)\s*\}\}|<<\s*([^<>]{2,40}?)\s*>>|«\s*([^«»]{2,40}?)\s*»|<\s*([A-Za-z][^<>]{1,40}?)\s*>|\[\s*([A-Za-z][^[\]]{1,40}?)\s*\](?!\()/g;
export interface Swap { start: number; end: number; value: string }
/** Known placeholders such as {{project}}, <Project Name> or [Version]. Unknown ones, and ones with no value, are left as they are. */
export function findPlaceholders(text: string, values: Map<string, string>): Swap[] {
  const out: Swap[] = [];
  for (const m of text.matchAll(PLACEHOLDER)) {
    const v = values.get(key(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5] ?? ''));
    if (v) out.push({ start: m.index!, end: m.index! + m[0].length, value: v });
  }
  return out;
}
export function fillPlaceholders(text: string, values: Map<string, string>): string {
  let out = '';
  let at = 0;
  for (const s of findPlaceholders(text, values)) {
    out += text.slice(at, s.start) + s.value;
    at = s.end;
  }
  return out + text.slice(at);
}

/** The document as people read it: approvals, versions and details as they are right now. */
export function showLive(markdown: string, sections: TemplateSection[], live: Live): string {
  const values = placeholderValues(live);
  const order = new Map<string, number>();
  let fence = false;
  return markdown.split('\n').map((line) => {
    if (/^\s*```/.test(line)) fence = !fence;
    if (fence || !line.includes('{{')) return line;
    const m = /^\s*\{\{(approvals|versions|details)\}\}\s*$/.exec(line);
    if (!m) return line.replace(/\{\{[^{}]{2,40}\}\}/g, (x) => fillPlaceholders(x, values));
    const source = m[1] as SectionSource;
    const nth = order.get(source) ?? 0;
    order.set(source, nth + 1);
    const section = sections.filter((s) => s.source === source)[nth] ?? { source, columns: [] };
    if (source === 'details') return table([{ title: 'Item', field: 'item' }, { title: 'Detail', field: 'detail' }], detailRows(live).map(([item, detail]) => ({ item, detail })));
    return table(columnsFor(section), source === 'approvals' ? approvalRows(live) : versionRows(live));
  }).join('\n');
}
