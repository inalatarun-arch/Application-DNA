/** Matches the column titles in a team's own table or spreadsheet to the fields the app can fill. */
import type { SectionSource, TemplateColumn } from '@/db/types';

export interface FieldDef { id: string; label: string; match: RegExp }
const f = (id: string, label: string, match: RegExp): FieldDef => ({ id, label, match });

const NUMBER = f('number', 'Row number', /^(s\.?\s*no\.?|sr\.?\s*no\.?|sl\.?\s*no\.?|no\.?|#|serial( number)?|row)$/i);
const PRIORITY = f('priority', 'Priority', /priority|moscow|importance/i);
const STATUS = f('status', 'Status', /status|state/i);

const REQUIREMENT: FieldDef[] = [
  f('code', 'ID', /\b(id|ref|reference|code|key|number)\b|^(br|fr|req)\s*(#|no\.?)$|^(req|requirement)\s*(#|no\.?)$/i),
  f('criteria', 'Acceptance criteria', /acceptance|criteria/i), PRIORITY, STATUS,
  f('kind', 'Type', /type|category|kind/i), f('functionalities', 'Functionalities', /functionalit|feature|module|process area/i),
  f('description', 'Description', /desc|detail|explanation/i), f('title', 'Title', /requirement|title|name|summary|statement/i), NUMBER,
];
export const FIELDS: Partial<Record<SectionSource, FieldDef[]>> = {
  requirements: REQUIREMENT, functional: REQUIREMENT, 'non-functional': REQUIREMENT,
  'business-rules': [f('code', 'ID', /\b(id|ref|code|number)\b|rule\s*(#|no\.?)$/i), f('source', 'Where it comes from', /source|origin|requirement|reference/i), f('rule', 'Rule', /rule|desc|statement|detail/i), NUMBER],
  stories: [
    f('code', 'ID', /\b(id|ref|code|number)\b/i), f('criteria', 'Acceptance criteria', /acceptance|criteria/i), f('rules', 'Business rules', /rules?/i), PRIORITY,
    f('asA', 'As a', /as an?\b|role|actor|persona/i), f('iWant', 'I want', /want|goal|need/i), f('soThat', 'So that', /so that|benefit|value|reason/i),
    f('requirements', 'Requirements', /requirement/i), f('title', 'Title', /story|title|name|summary/i), NUMBER,
  ],
  applications: [
    f('businessOwner', 'Business owner', /business owner|owner/i), f('technicalOwner', 'Technical owner', /technical owner|it owner|support/i), f('vendor', 'Platform', /vendor|platform|technology/i),
    f('domain', 'Domain', /domain|area|department/i), f('tier', 'Criticality', /tier|critical/i), f('description', 'Description', /desc|purpose|impact|detail/i), f('name', 'Name', /application|system|name/i), NUMBER,
  ],
  functionalities: [
    f('purpose', 'Purpose', /purpose|value|why/i), f('roles', 'Roles', /role|actor|user/i), f('inputs', 'Inputs', /input/i), f('outputs', 'Outputs', /output/i), f('application', 'Application', /application|system/i),
    f('description', 'Description', /desc|detail/i), f('name', 'Name', /functionality|function|feature|name/i), NUMBER,
  ],
  components: [f('kind', 'Type', /type|kind|category/i), f('application', 'Application', /application|system/i), f('description', 'Description', /desc|purpose|detail|change/i), f('name', 'Name', /component|object|name/i), NUMBER],
  'test-cases': [],
  defects: [
    f('code', 'ID', /\b(id|ref|code|number)\b/i), f('severity', 'Severity', /severity/i), PRIORITY, STATUS, f('assignedTo', 'Assigned to', /assign|owner/i),
    f('description', 'Description', /desc|detail/i), f('title', 'Title', /defect|issue|bug|title|summary|name/i), NUMBER,
  ],
  meetings: [f('date', 'Date', /date|when/i), f('attendees', 'Attendees', /attend|participant|who/i), f('decisions', 'Decisions', /decision|outcome/i), f('title', 'Meeting', /meeting|title|subject|name/i), NUMBER],
  notes: [f('type', 'Type', /type|category|kind/i), f('date', 'Logged on', /date|logged|raised/i), f('text', 'Detail', /risk|assumption|dependency|issue|desc|detail|note/i), NUMBER],
  approvals: [
    f('signature', 'Signature (left empty)', /signature|^sign$|initial/i), f('date', 'Date', /date/i), f('decision', 'Decision', /decision|status|approved|outcome/i), f('comment', 'Comment', /comment|remark|note/i),
    f('role', 'Role', /role|title|designation|position|department|function/i), f('name', 'Name', /name|approver|reviewer|signatory|approved by/i), NUMBER,
  ],
  versions: [
    f('version', 'Version', /version|rev(ision)?\b|\bno\b|#/i), f('date', 'Date', /date/i), f('author', 'Author (left empty)', /author|by|name|prepared/i), f('note', 'Change', /change|desc|note|detail|summary|reason|comment/i),
  ],
};

export const TEST_FIELDS: FieldDef[] = [
  f('stepNumber', 'Step number', /^step\s*(no\.?|number|#|id)?$/i),
  f('requirement', 'Requirement title', /requirement|user story|traceab|\breq\b/i),
  f('code', 'Test case ID', /\b(tc|test( ?case)?)?\s*(id|ref|#|no\.?|number)$/i),
  f('expected', 'Expected result', /expected/i), f('actual', 'Actual result', /actual/i),
  f('steps', 'Steps', /steps?|procedure|action/i),
  f('status', 'Status', /status|pass\s*\/\s*fail|result|outcome/i), PRIORITY,
  f('caseType', 'Positive, negative or boundary', /case type|positive|negative|^type$|test type/i), f('level', 'Test level', /level|phase|suite|cycle/i),
  f('scenario', 'Scenario', /scenario|test case|description|title|summary|objective|^name$|condition/i),
  f('project', 'Project', /project/i), f('application', 'Application', /application|system|module/i), NUMBER,
];
FIELDS['test-cases'] = TEST_FIELDS.filter((x) => !['stepNumber'].includes(x.id));

/**
 * Matches each title to a field, using every field once. What is left over stays empty in a document,
 * and becomes the team's own field in a test case sheet, so nothing they track is lost.
 */
export function matchColumns(titles: string[], fields: FieldDef[], leftover: 'blank' | 'custom'): TemplateColumn[] {
  const used = new Set<string>();
  const out = titles.map((title) => {
    const exact = fields.find((x) => !used.has(x.id) && x.label.toLowerCase() === title.trim().toLowerCase());
    const hit = exact ?? fields.find((x) => !used.has(x.id) && x.match.test(title.trim()));
    if (hit) used.add(hit.id);
    return { title: title.trim(), field: hit?.id ?? leftover };
  });
  return out;
}

/** Fields offered in the column editor. */
export const fieldOptions = (source: SectionSource | 'testcases'): Array<{ id: string; label: string }> => [
  ...(source === 'testcases' ? TEST_FIELDS : FIELDS[source] ?? []).map(({ id, label }) => ({ id, label })),
  source === 'testcases' ? { id: 'custom', label: 'A field of our own' } : { id: 'blank', label: 'Leave empty' },
  ...(source === 'testcases' ? [{ id: 'blank', label: 'Leave empty' }] : []),
];
export const hasColumns = (s: SectionSource) => !!FIELDS[s];
