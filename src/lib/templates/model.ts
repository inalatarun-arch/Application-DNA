/**
 * Document templates: what a section can hold, the app's own formats, who may publish, and which template a project uses.
 * Pure and dependency-free, so every rule here can be tested on its own.
 */
import type {
  OrganizationTemplate, Project, Publisher, PublishedTemplate, SectionSource, Team, TemplateColumn, TemplateContent, TemplateKind,
  TemplateRules, TemplateScope, TemplateSection, TemplateUse,
} from '@/db/types';
import { DEFAULT_TDD_TITLES, FDD_PART_CLOSING, FDD_PART_OVERVIEW, SECTION_3_HEADING, functionalitySections, type TplSection } from '@/lib/fddTemplate';

export const KINDS: TemplateKind[] = ['brd', 'frd', 'tdd', 'testcases', 'signoff'];
export const KIND_LABEL: Record<TemplateKind, string> = { brd: 'BRD', frd: 'FDD / FRD', tdd: 'TDD', testcases: 'Test cases', signoff: 'Sign-off page' };
export const KIND_LONG: Record<TemplateKind, string> = {
  brd: 'Business requirements document', frd: 'Functional design document', tdd: 'Technical design document', testcases: 'Test cases', signoff: 'Sign-off page',
};
export const SCOPES: TemplateScope[] = ['organisation', 'team', 'application'];
export const SCOPE_LABEL: Record<TemplateScope, string> = { organisation: 'Whole organisation', team: 'One team', application: 'One application' };

// ---------------------------------------------------------------- sections

export const SOURCES: Array<{ id: SectionSource; label: string; group: 'Written' | 'From your records' }> = [
  { id: 'ai', label: 'Written by AI', group: 'Written' },
  { id: 'text', label: 'My own text', group: 'Written' },
  { id: 'blank', label: 'Left empty to fill in', group: 'Written' },
  { id: 'details', label: 'Document details', group: 'From your records' },
  { id: 'requirements', label: 'All requirements', group: 'From your records' },
  { id: 'functional', label: 'Functional requirements', group: 'From your records' },
  { id: 'non-functional', label: 'Non-functional requirements', group: 'From your records' },
  { id: 'business-rules', label: 'Business rules', group: 'From your records' },
  { id: 'stories', label: 'User stories', group: 'From your records' },
  { id: 'process-flow', label: 'Process flow diagram', group: 'From your records' },
  { id: 'applications', label: 'Applications', group: 'From your records' },
  { id: 'functionalities', label: 'Functionalities', group: 'From your records' },
  { id: 'components', label: 'Technical components', group: 'From your records' },
  { id: 'test-cases', label: 'Test cases', group: 'From your records' },
  { id: 'defects', label: 'Defects', group: 'From your records' },
  { id: 'meetings', label: 'Meetings and decisions', group: 'From your records' },
  { id: 'notes', label: 'Project risks and notes', group: 'From your records' },
  { id: 'approvals', label: 'Approvals', group: 'From your records' },
  { id: 'versions', label: 'Version history', group: 'From your records' },
];
export const sourceLabel = (s: SectionSource) => SOURCES.find((x) => x.id === s)?.label ?? s;

/** Compares headings without numbering, case or punctuation. */
export const titleKey = (t: string) => t.toLowerCase().replace(/^\s*(?:section\s+)?\d+(?:\.(?:\d+|n))*[.)]?\s+/, '').replace(/[^\p{L}\p{N}]+/gu, '');

const GUESS: Array<[RegExp, SectionSource]> = [
  [/\b(sign[- ]?offs?|approvals?|approvers?|authori[sz]ation|signatures?)\b/i, 'approvals'],
  [/\b(revision|version|change|document) (history|log|record)\b|\bamendment/i, 'versions'],
  [/\bdocument (control|details|information|properties)\b/i, 'details'],
  [/\bnon[- ]?functional\b|\bNFRs?\b/i, 'non-functional'],
  [/\b(user|agile) stor(y|ies)\b/i, 'stories'],
  [/\bbusiness rules?\b/i, 'business-rules'],
  [/\bfunctional requirements?\b/i, 'functional'],
  [/\b(business|detailed|solution|system|stakeholder) requirements?\b|^requirements?$/i, 'requirements'],
  [/\b(process (flow|diagram|map|model)|to[- ]?be process|future (state|process)|workflow diagram)\b/i, 'process-flow'],
  [/\b(test cases?|test scenarios?)\b/i, 'test-cases'],
  [/\b(known (issues|defects)|defects?|issue log)\b/i, 'defects'],
  [/\b(technical components?|component list|objects? list|technical objects?)\b/i, 'components'],
  [/\b(impacted|affected|in[- ]scope) (applications?|systems?)\b|\b(applications?|systems?) (impacted|affected|in[- ]scope)\b|^(applications?|systems?)$/i, 'applications'],
  [/\bfunctionalit(y|ies) list\b|^functionalities$/i, 'functionalities'],
  [/\b(meetings?|decision log|decisions)\b/i, 'meetings'],
];
/** A first guess from the heading; the person can change it. Anything unknown is written by AI from the template's own instructions. */
export const guessSource = (title: string): SectionSource => GUESS.find(([re]) => re.test(title.replace(/^\s*\d+(\.\d+)*[.)]?\s+/, '').trim()))?.[1] ?? 'ai';

export const newSection = (patch: Partial<TemplateSection> = {}): TemplateSection => ({
  id: crypto.randomUUID(), level: 1, title: 'New section', guidance: '', source: 'ai', required: false, columns: [], ...patch,
});
export const emptyContent = (): TemplateContent => ({ sections: [], columns: [], notes: [] });

/** Index just past the last section nested under `i`. */
export function endOfGroup(sections: TemplateSection[], i: number): number {
  let end = i + 1;
  while (end < sections.length && sections[end].level > sections[i].level) end++;
  return end;
}
/** A heading that only introduces the sections below it. */
export const isContainer = (sections: TemplateSection[], i: number) => !sections[i].guidance.trim() && sections[i].source === 'ai' && (sections[i + 1]?.level ?? 0) > sections[i].level;

/** Moves a section, with everything under it, past its neighbour at the same level. */
export function moveSection(sections: TemplateSection[], i: number, dir: -1 | 1): TemplateSection[] {
  const end = endOfGroup(sections, i);
  const group = sections.slice(i, end);
  if (dir === 1) {
    if (end >= sections.length || sections[end].level < sections[i].level) return sections;
    const next = endOfGroup(sections, end);
    return [...sections.slice(0, i), ...sections.slice(end, next), ...group, ...sections.slice(next)];
  }
  let prev = i - 1;
  while (prev >= 0 && sections[prev].level > sections[i].level) prev--;
  if (prev < 0 || sections[prev].level < sections[i].level) return sections;
  return [...sections.slice(0, prev), ...group, ...sections.slice(prev, i), ...sections.slice(end)];
}

/** Reasons a template cannot be published yet. */
export function problems(name: string, kind: TemplateKind, scope: TemplateScope, scopeId: string, c: TemplateContent): string[] {
  const out: string[] = [];
  if (!name.trim()) out.push('Give the template a name.');
  if (scope !== 'organisation' && !scopeId) out.push(scope === 'team' ? 'Choose the team it belongs to.' : 'Choose the application it belongs to.');
  if (kind === 'testcases') {
    if (!c.columns.length) out.push('Add at least one column.');
    if (!c.columns.some((x) => x.field === 'scenario')) out.push('Match one column to the test scenario.');
    const custom = c.columns.filter((x) => x.field === 'custom').map((x) => titleKey(x.title));
    if (new Set(custom).size < custom.length) out.push('Two of your own fields have the same name.');
  } else {
    if (!c.sections.length) out.push('Add at least one section.');
    if (c.sections.some((s) => !s.title.trim())) out.push('Give every section a heading.');
    if (kind === 'signoff' && !c.sections.some((s) => s.source === 'approvals')) out.push('Add a section filled from approvals, so the names and decisions have a place to go.');
  }
  return out;
}

// ---------------------------------------------------------------- the app's own formats

const mk = (level: number, title: string, source: SectionSource, guidance = '', extra: Partial<TemplateSection> = {}): Omit<TemplateSection, 'id'> => ({ level, title, source, guidance, required: false, columns: [], ...extra });
const c = (title: string, field: string): TemplateColumn => ({ title, field });

const BRD = [
  mk(1, 'Document Control', 'details'),
  mk(2, 'Version History', 'versions', '', { columns: [c('Version', 'version'), c('Date', 'date'), c('Change', 'note')] }),
  mk(1, 'Executive Summary', 'ai', 'Two short paragraphs a sponsor can read on their own: the problem, the proposed change and the result expected.', { required: true }),
  mk(1, 'Business Context', 'ai'),
  mk(2, 'Background and Problem Statement', 'ai', 'The business problem in two to five sentences, from the requirements and project description.', { required: true }),
  mk(2, 'Business Objectives', 'ai', 'Bullets of measurable outcomes. Give a target only when the source gives one.', { required: true }),
  mk(1, 'Scope', 'ai'),
  mk(2, 'In Scope', 'ai', 'Bullets of what the project delivers.', { required: true }),
  mk(2, 'Out of Scope', 'ai', 'Bullets of what the project does not cover.'),
  mk(2, 'Applications Affected', 'applications', '', { columns: [c('Application', 'name'), c('Platform', 'vendor'), c('Business owner', 'businessOwner'), c('Technical owner', 'technicalOwner')] }),
  mk(1, 'Stakeholders', 'ai', 'Markdown table with exactly these columns: Stakeholder | Role | Interest in this project.'),
  mk(1, 'Current Process', 'ai', 'How the work is done today, in numbered steps, with the pain points.'),
  mk(1, 'Future Process', 'process-flow'),
  mk(1, 'Business Requirements', 'requirements', '', { required: true, columns: [c('ID', 'code'), c('Requirement', 'title'), c('Description', 'description'), c('Priority', 'priority'), c('Acceptance criteria', 'criteria')] }),
  mk(1, 'Business Rules', 'business-rules', '', { columns: [c('ID', 'code'), c('Rule', 'rule'), c('Source', 'source')] }),
  mk(1, 'Non-Functional Requirements', 'non-functional', '', { columns: [c('ID', 'code'), c('Requirement', 'title'), c('Description', 'description')] }),
  mk(1, 'Risks, Assumptions and Dependencies', 'notes', '', { columns: [c('Type', 'type'), c('Detail', 'text'), c('Logged', 'date')] }),
  mk(1, 'Glossary', 'ai', 'Markdown table with exactly these columns: Term | Definition. Only terms used in the supplied facts.'),
  mk(1, 'Approval', 'approvals', '', { columns: [c('Role', 'role'), c('Name', 'name'), c('Decision', 'decision'), c('Date', 'date')] }),
];

const SIGNOFF = [
  mk(1, 'Document Sign-off', 'details'),
  mk(1, 'Approval Statement', 'text', 'By signing below, the approvers confirm that they have reviewed {{document}}, version {{version}}, and agree that it is complete and correct for the project {{project}}.'),
  mk(1, 'Approvals', 'approvals', '', { required: true, columns: [c('Role', 'role'), c('Name', 'name'), c('Decision', 'decision'), c('Date', 'date'), c('Signature', 'signature'), c('Comments', 'comment')] }),
];

const TEST_COLUMNS = [c('Test Case ID', 'code'), c('Requirement', 'requirement'), c('Test Scenario', 'scenario'), c('Test Steps', 'steps'), c('Expected Result', 'expected'), c('Actual Result', 'actual'), c('Status', 'status'), c('Priority', 'priority'), c('Level', 'level')];

const fromFdd = (s: TplSection): Omit<TemplateSection, 'id'> => mk(s.level, `${s.num ? `${s.num} ` : ''}${s.title}`, s.num === '2.1' ? 'process-flow' : 'ai', s.hint);
const FRD = [
  ...FDD_PART_OVERVIEW.map(fromFdd),
  fromFdd(SECTION_3_HEADING),
  ...functionalitySections(1, '[Functionality]').map((s, i) => ({ ...fromFdd({ ...s, num: s.num.replace(/^3\.1/, '3.n'), hint: s.hint.replace(/FR-1\.1/, 'FR-n.1') }), ...(i === 0 ? { repeat: true } : {}) })),
  ...FDD_PART_CLOSING.map(fromFdd),
];
const TDD_HINT: Record<string, string> = {
  Architecture: 'How the solution fits together: layers, main components and how they talk to each other.',
  Components: 'Markdown table with exactly these columns: Component | Type | Change | Reason.',
  'Data Design': 'Tables and columns that are read or written, and what changes.',
  APIs: 'Each interface with its purpose, inputs, outputs and errors.',
  Integrations: 'Systems outside the application, the direction of each flow and how failures are handled.',
  'Error Handling': 'What can fail, what the user sees and how it is recovered.',
  Deployment: 'Order of deployment, configuration and rollback.',
  Security: 'Access, data protection and audit.',
  Performance: 'Expected volumes and how the design copes with them.',
};
const TDD = DEFAULT_TDD_TITLES.map((title) => mk(1, title, 'ai', TDD_HINT[title] ?? ''));

const BUILT_IN: Record<TemplateKind, Array<Omit<TemplateSection, 'id'>>> = { brd: BRD, frd: FRD, tdd: TDD, testcases: [], signoff: SIGNOFF };
export function builtIn(kind: TemplateKind): TemplateUse {
  return {
    ...emptyContent(), id: '', version: 1, name: 'Application DNA format',
    sections: BUILT_IN[kind].map((s, i) => ({ ...s, id: `${kind}-${i}`, columns: s.columns.map((x) => ({ ...x })) })),
    columns: kind === 'testcases' ? TEST_COLUMNS.map((x) => ({ ...x })) : [],
  };
}

// ---------------------------------------------------------------- who may publish

export const DEFAULT_RULES: Record<TemplateScope, Publisher> = { organisation: 'admin', team: 'approver', application: 'editor' };
const RANK = { viewer: 0, editor: 1, approver: 2, admin: 3 } as const;
export type AnyRole = keyof typeof RANK;
export const PUBLISHER_LABEL: Record<Publisher, string> = { editor: 'Any editor', approver: 'Approvers and admins', admin: 'Admins only' };

/** Someone working alone, without a team workspace, may do everything. */
export const canPublish = (role: AnyRole | undefined, scope: TemplateScope, rules: Partial<TemplateRules> | undefined): boolean =>
  role === undefined || RANK[role] >= RANK[rules?.[scope] ?? DEFAULT_RULES[scope]];
export const canManageTeams = (role: AnyRole | undefined) => role === undefined || role === 'admin';

// ---------------------------------------------------------------- which template a project uses

/** Rows from older versions have no kind and are skipped. */
export const usable = (rows: OrganizationTemplate[]) => rows.filter((t) => KINDS.includes(t.kind) && SCOPES.includes(t.scope));
export const asUse = (id: string, p: PublishedTemplate): TemplateUse => ({ id, name: p.name, version: p.version, sections: p.sections, columns: p.columns, sheet: p.sheet, fileId: p.fileId, fileName: p.fileName, notes: p.notes });

export interface TemplateChoice {
  use: TemplateUse;
  scope: TemplateScope | 'built-in';
  /** Team or application name. */
  where: string;
}
export interface Resolution {
  /** The one to use without asking. Undefined when the project's applications disagree. */
  auto?: TemplateChoice;
  /** Applications whose templates differ, when there is no single answer. */
  clash: TemplateChoice[];
  /** Everything that may be picked, most specific first. */
  choices: TemplateChoice[];
}

const newestFirst = (a: OrganizationTemplate, b: OrganizationTemplate) => b.published!.defaultSince.localeCompare(a.published!.defaultSince) || a.id.localeCompare(b.id);

/** Application first, then team, then organisation, then the app's own format. */
export function resolveTemplate(kind: TemplateKind, project: Pick<Project, 'applicationIds' | 'teamId'> | undefined, rows: OrganizationTemplate[], names: { applications: Array<{ id: string; name: string }>; teams: Pick<Team, 'id' | 'name'>[] }): Resolution {
  const live = usable(rows).filter((t) => t.kind === kind && t.published).sort(newestFirst);
  const at = (scope: TemplateScope, id: string, where: string): TemplateChoice[] =>
    live.filter((t) => t.scope === scope && (scope === 'organisation' || t.scopeId === id)).map((t) => ({ use: asUse(t.id, t.published!), scope, where }));
  const perApp = (project?.applicationIds ?? []).map((id) => at('application', id, names.applications.find((a) => a.id === id)?.name ?? 'Application')).filter((x) => x.length);
  const team = project?.teamId ? at('team', project.teamId, names.teams.find((t) => t.id === project.teamId)?.name ?? 'Team') : [];
  const org = at('organisation', '', 'Whole organisation');
  const own: TemplateChoice = { use: builtIn(kind), scope: 'built-in', where: 'Application DNA' };
  const choices = [...perApp.flat(), ...team, ...org, own];
  const firsts = perApp.map((x) => x[0]);
  const clash = firsts.length > 1 ? firsts : [];
  return { auto: clash.length ? undefined : firsts[0] ?? team[0] ?? org[0] ?? own, clash, choices };
}
