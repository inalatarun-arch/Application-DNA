import { readFileSync, writeFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import * as XLSX from 'xlsx';
import type { DeliveryApproval, OrganizationTemplate, Project, Requirement, TemplateContent } from '@/db/types';
import type { GraphSource } from '@/lib/graphModel';
import { createZip, readZip } from '@/lib/zip';
import { fillWordTemplate, readWordTemplate } from '@/lib/wordTemplate';
import { fillSheetTemplate, readCases, readSheetTemplate, splitSteps } from '@/lib/sheetTemplate';
import { parseBlocks } from '@/lib/docx';
import { matchColumns, FIELDS } from './columns';
import { contentFromWord } from './fromWord';
import { fillPlaceholders, placeholderValues, showLive, testRows, type Facts, type Live } from './data';
import { builtIn, canPublish, guessSource, KINDS, moveSection, newSection, problems, resolveTemplate } from './model';
import { expandSections, generateFromTemplate, readMarked, readiness } from './pipeline';

beforeAll(() => { Object.assign(globalThis, { DOMParser, XMLSerializer }); });
const file = (n: string) => new Uint8Array(readFileSync(`e2e/fixtures/${n}`));
const part = async (bytes: Uint8Array, name: string) => new TextDecoder().decode((await readZip(bytes)).get(name)!);
const wellFormed = (xml: string) => { const errs: string[] = []; new DOMParser({ onError: (l: string, m: string) => { if (l !== 'warning') errs.push(m); }, errorHandler: { error: (m: string) => errs.push(m), fatalError: (m: string) => errs.push(m) } } as never).parseFromString(xml, 'text/xml'); return errs; };

const AT = '2026-12-01T00:00:00.000Z';
const project = { id: 'p', name: 'Payments & Limits', description: '', status: 'active', priority: 'high', owner: 'Asha Rao', sponsor: 'Meera', targetDate: '', applicationIds: ['a1'], moduleIds: [], functionalityIds: [], notes: [{ id: 'n', kind: 'risk', text: 'Freeze | in December', createdAt: AT }], createdAt: AT, updatedAt: AT } as Project;
const req = (id: string, title: string, kind = 'functional', status = 'approved') => ({ id, projectId: 'p', kind, title, description: `${title} in full`, acceptanceCriteria: ['One', 'Two'], status, functionalityIds: [], priority: 'high', createdAt: AT, updatedAt: AT }) as unknown as Requirement;
const facts = (patch: Partial<Facts> = {}): Facts => ({ project, team: 'Payments', applications: [], functionalities: [], components: [], requirements: [req('r1', 'Hold large payments'), req('r2', 'Fast pages', 'non-functional'), req('r3', 'Dropped', 'functional', 'rejected')], stories: [], tests: [], defects: [], meetings: [], ...patch });
const live = (patch: Partial<Live> = {}): Live => ({ document: { title: 'x', version: 3, status: 'in-review', updatedAt: AT }, kindName: 'Business requirements document', project, team: 'Payments', applications: ['Oracle'], approvals: [], roles: [{ role: 'business-owner', label: 'Business Owner' }], versions: [], ...patch });
const source = { applications: [], modules: [], screens: [], functionalities: [], components: [], requirements: [] } as unknown as GraphSource;

const tpl = (id: string, scope: OrganizationTemplate['scope'], scopeId = '', since = '1', published = true): OrganizationTemplate => {
  const content: TemplateContent = { sections: [newSection({ title: 'A' })], columns: [], notes: [] };
  return { id, name: id, kind: 'brd', scope, scopeId, state: 'published', ...content, createdAt: AT, updatedAt: AT, ...(published ? { published: { ...content, name: id, version: 1, by: '', at: AT, defaultSince: since } } : {}) };
};
const names = { applications: [{ id: 'a1', name: 'Oracle' }, { id: 'a2', name: 'SAP' }], teams: [{ id: 't1', name: 'Payments' }] };

describe('which template is used', () => {
  const rows = [tpl('org', 'organisation'), tpl('team', 'team', 't1'), tpl('app', 'application', 'a1'), tpl('draft', 'application', 'a1', '9', false), tpl('app2', 'application', 'a2')];
  const pick = (p: Partial<Project>, r = rows) => resolveTemplate('brd', { applicationIds: [], ...p }, r, names);
  it('goes application, team, organisation, built-in', () => {
    expect(pick({ applicationIds: ['a1'], teamId: 't1' }).auto?.use.id).toBe('app');
    expect(pick({ applicationIds: ['other'], teamId: 't1' }).auto?.use.id).toBe('team');
    expect(pick({}).auto?.use.id).toBe('org');
    expect(pick({}, []).auto).toMatchObject({ scope: 'built-in', use: { id: '' } });
  });
  it('asks when two applications of one project have their own', () => {
    const r = pick({ applicationIds: ['a1', 'a2'] });
    expect(r.auto).toBeUndefined();
    expect(r.clash.map((c) => c.where)).toEqual(['Oracle', 'SAP']);
  });
  it('uses the one most recently made the default, and ignores rows from older versions', () => {
    expect(pick({}, [tpl('old', 'organisation', '', '2026-01'), tpl('new', 'organisation', '', '2026-05')]).auto?.use.id).toBe('new');
    expect(pick({}, [{ id: 'legacy', type: 'tdd', markdownHeadings: '# A' } as never]).auto?.scope).toBe('built-in');
  });
});

describe('who may publish', () => {
  it('follows the workspace rules, with safe defaults', () => {
    expect([canPublish('editor', 'application', undefined), canPublish('editor', 'team', undefined), canPublish('approver', 'team', undefined), canPublish('approver', 'organisation', undefined), canPublish('admin', 'organisation', undefined)]).toEqual([true, false, true, false, true]);
    expect(canPublish('editor', 'organisation', { organisation: 'editor' })).toBe(true);
    expect(canPublish('viewer', 'application', { application: 'editor' })).toBe(false);
    expect(canPublish(undefined, 'organisation', { organisation: 'admin' })).toBe(true);
  });
});

describe('built-in formats', () => {
  it('are complete and could be published as they are', () => {
    for (const k of KINDS) expect(problems('x', k, 'organisation', '', builtIn(k))).toEqual([]);
    expect(builtIn('frd').sections.filter((s) => s.repeat)).toHaveLength(1);
  });
  it('reports what is missing', () => {
    expect(problems('', 'testcases', 'team', '', { sections: [], columns: [], notes: [] })).toHaveLength(4);
    expect(problems('x', 'signoff', 'organisation', '', { sections: [newSection()], columns: [], notes: [] })[0]).toMatch(/approvals/);
  });
});

describe('sections', () => {
  const s = (title: string, level: number) => newSection({ title, level });
  const list = [s('A', 1), s('A1', 2), s('B', 1), s('B1', 2), s('C', 1)];
  const titles = (x: typeof list) => x.map((y) => y.title).join(' ');
  it('move together with what is under them', () => {
    expect(titles(moveSection(list, 0, 1))).toBe('B B1 A A1 C');
    expect(titles(moveSection(list, 2, -1))).toBe('B B1 A A1 C');
    expect(titles(moveSection(list, 1, 1))).toBe(titles(list));
    expect(titles(moveSection(list, 4, 1))).toBe(titles(list));
  });
  it('guess their source from the heading', () => {
    expect(['4.2 Non-Functional Requirements', 'Business Rules', 'Revision History', '6. Sign-off', 'Functional Requirements', 'Purpose', 'Impacted Systems'].map(guessSource)).toEqual(['non-functional', 'business-rules', 'versions', 'approvals', 'functional', 'ai', 'applications']);
  });
  it('match table titles to fields once each', () => {
    expect(matchColumns(['S.No', 'Req ID', 'Requirement', 'MoSCoW priority', 'Regulatory reference'], FIELDS.requirements!, 'blank').map((c) => c.field)).toEqual(['number', 'code', 'title', 'priority', 'blank']);
    expect(matchColumns(['Name', 'Designation', 'Signature', 'Date'], FIELDS.approvals!, 'blank').map((c) => c.field)).toEqual(['name', 'role', 'signature', 'date']);
  });
});

describe('writing from a template', () => {
  const template = { ...builtIn('brd'), sections: [newSection({ title: 'Purpose', guidance: 'Why' }), newSection({ title: 'Purpose', guidance: 'Why again' }), newSection({ title: 'Needs', source: 'requirements', columns: [{ title: 'No', field: 'number' }, { title: 'Need', field: 'title' }, { title: 'Reg', field: 'blank' }] }), newSection({ title: 'Log', source: 'notes' }), newSection({ title: 'Legal', source: 'text', guidance: 'Kept for {{project}}.' }), newSection({ title: 'Sign', source: 'approvals' })] };
  const run = (generate?: Parameters<typeof generateFromTemplate>[1]['generate'], f = facts()) => generateFromTemplate({ template, kindName: 'BRD', facts: f, source, background: '' }, { generate });
  it('fills records exactly and keeps two sections with the same heading apart', async () => {
    const r = await run(async () => ({ text: '[[S0]]\nPurpose\nFirst.\n\n[[S1]]\n## Sub\nSecond.', model: 'm' }));
    expect(r.markdown).toContain('# Purpose\n\nFirst.\n\n# Purpose\n\n**Sub**\nSecond.');
    expect(r.markdown).toContain('| 1 | Hold large payments |   |\n| 2 | Fast pages |   |');
    expect(r.markdown).not.toContain('Dropped');
    expect(r.markdown).toContain('Freeze \\| in December');
    expect(r.markdown).toContain('{{approvals}}');
  });
  it('works without AI and says what is left', async () => {
    const r = await run();
    expect(r.markdown.match(/_To be completed\._/g)).toHaveLength(2);
    expect(r.notes.join()).toMatch(/2 sections are written by AI/);
  });
  it('asks again for sections the model skipped, then marks them', async () => {
    let calls = 0;
    const r = await run(async () => ({ text: ++calls === 1 ? '[[S0]]\nFirst.' : 'nothing useful', model: 'm' }));
    expect(calls).toBe(2);
    expect(r.missing).toEqual(['Purpose']);
  });
  it('stops on a failure instead of saving an empty document', async () => {
    await expect(run(async () => { throw new Error('Quota'); })).rejects.toThrow('Quota');
  });
  it('repeats a group for each functionality', () => {
    const fns = [{ id: 'f1', name: 'Pay' }, { id: 'f2', name: 'Refund' }] as never;
    const out = expandSections([newSection({ title: '3.n [Functionality]', level: 2, repeat: true }), newSection({ title: '3.n.1 Rules', level: 3 }), newSection({ title: 'End' })], fns);
    expect(out.map((x) => x.title)).toEqual(['3.1 Pay', '3.1.1 Rules', '3.2 Refund', '3.2.1 Rules', 'End']);
    expect(expandSections([newSection({ title: 'Each', repeat: true })], fns).map((x) => x.title)).toEqual(['Each: Pay', 'Each: Refund']);
  });
  it('reads markers in the forms models use', () => {
    expect([...readMarked('intro\n**[[S1]]**\nA\n# [[S2]]\nB\n```\n# not a heading\n```')]).toEqual([[1, 'A'], [2, 'B\n```\n# not a heading\n```']]);
  });
  it('lists required sections that are empty, and what AI wrote', () => {
    const sections = [newSection({ title: 'A', guidance: 'x', required: true }), newSection({ title: 'B', guidance: 'x' }), newSection({ title: 'C', source: 'text', required: true })];
    expect(readiness('# A\n\n_Not documented._\n\n# B\n\ntext\n\n# C\n\nfixed', sections)).toEqual({ empty: ['A'], byAi: ['B'] });
  });
});

describe('approvals and placeholders', () => {
  const decided = (decision: string, version: number, at: string) => ({ id: at, documentId: 'd', version, role: 'business-owner', approverName: 'Asha', decision, comment: '', decidedAt: at, createdAt: at, updatedAt: at }) as DeliveryApproval;
  it('show the decision on this version only', () => {
    const md = '# Sign\n\n{{approvals}}';
    expect(showLive(md, [], live({ approvals: [decided('approved', 2, AT)] }))).toContain('| Business Owner |   | Waiting |');
    expect(showLive(md, [], live({ approvals: [decided('rejected', 3, '2026-12-01'), decided('approved', 3, '2026-12-02')] }))).toContain('| Business Owner | Asha | Approved | 2026-12-02 |');
  });
  it('fill what is known and leave the rest', () => {
    const v = placeholderValues(live());
    expect(fillPlaceholders('{{project}} v<Version> [Contract Ref] a < b > c <<Project Name>>', v)).toBe('Payments & Limits v3 [Contract Ref] a < b > c Payments & Limits');
  });
});

describe('a company Word file', () => {
  // The second file is the first one saved again by another program, which lays the same document out differently inside.
  it.each(['harbour-brd.docx', 'harbour-brd-resaved.docx'])('%s is read as sections, instructions and tables', async (name) => {
    const o = await readWordTemplate(file(name));
    expect(o.sections.map((s) => [s.level, s.title])).toEqual([[1, '1. Purpose of this document'], [1, '2. Business need'], [2, '2.1 Problem'], [2, '2.2 Goals'], [1, '3. Regulatory statement'], [1, '4. Business requirements'], [1, '5. Applications affected'], [1, '6. Sign-off']]);
    const c = contentFromWord(o, 'brd');
    expect(c.sections.map((s) => s.source)).toEqual(['ai', 'ai', 'ai', 'ai', 'text', 'requirements', 'applications', 'approvals']);
    expect(c.sections[5].columns.map((x) => x.field)).toEqual(['code', 'title', 'priority', 'blank']);
    expect(c.sections[4].guidance).toMatch(/seven years/);
  });
  it.each(['harbour-brd.docx', 'harbour-brd-resaved.docx'])('%s keeps its cover, header, styles, tables and page setup when filled', async (name) => {
    const o = await readWordTemplate(file(name));
    const c = contentFromWord(o, 'brd');
    const run = await generateFromTemplate({ template: { ...builtIn('brd'), ...c }, kindName: 'BRD', facts: facts({ applications: [{ id: 'a1', name: 'Oracle <EBS>', vendor: 'Oracle', businessOwner: 'Ravi' } as never] }), source, background: '' }, { generate: async () => ({ text: '[[S0]]\nTo record **needs**.\n\n1. One\n2. Two\n\n- dot\n\n```mermaid\nflowchart TD\n a-->b\n```\n[[S2]]\nSlow.\n[[S3]]\nFast.', model: 'm' }) });
    const md = showLive(run.markdown, c.sections, live());
    const png = new Uint8Array([1, 2, 3]);
    const out = await fillWordTemplate(file(name), md, { title: 'T & C', values: placeholderValues(live()), sections: c.sections, images: new Map([['flowchart TD\n a-->b', { png, width: 100, height: 50 }]]) });
    writeFileSync(`/tmp/filled-${name}`, out);
    const doc = await part(out, 'word/document.xml');
    for (const name of ['word/document.xml', 'word/numbering.xml', 'word/settings.xml', '[Content_Types].xml', 'word/_rels/document.xml.rels', 'word/header1.xml', 'docProps/core.xml']) expect([name, wellFormed(await part(out, name))]).toEqual([name, []]);
    const text = doc.replace(/<[^>]+>/g, '');
    expect(text).toContain('Business Requirements: Payments &amp; Limits');
    expect(text).toContain('[Contract Ref]');
    expect(text).toContain('Oracle &lt;EBS&gt;');
    expect(text).not.toContain('Describe in two sentences');
    expect(text).not.toContain('One row for each requirement');
    expect(doc.match(/7A1F3D/g)!.length).toBeGreaterThanOrEqual(11);
    expect(doc).toContain('w:orient="landscape"');
    expect(doc.match(/<w:sectPr/g)).toHaveLength(2);
    const files = await readZip(out);
    expect([...files].filter(([n]) => /header\d*\.xml$/.test(n)).map(([, d]) => new TextDecoder().decode(d)).join()).toContain('Payments &amp; Limits');
    expect(await part(out, 'word/settings.xml')).toContain('w:updateFields');
    expect((await readZip(out)).get('word/media/dna-image1.png')).toEqual(png);
    // The result can itself be uploaded again.
    expect((await readWordTemplate(out)).sections).toHaveLength(8);
  });
  it('guesses headings when there are no styles, and says so', async () => {
    const o = await readWordTemplate(file('no-heading-styles.docx'));
    expect(o.sections.map((s) => [s.level, s.title])).toEqual([[1, '1. Overview'], [1, '2. Design'], [2, '2.1 Data']]);
    expect(o.notes[0]).toMatch(/guessed/);
  });
  it('copes with what Word itself writes: content controls, automatic numbers, merged cells, tracked changes', async () => {
    const files = await readZip(file('harbour-signoff.docx'));
    const p = (text: string, pPr = '') => `<w:p>${pPr && `<w:pPr>${pPr}</w:pPr>`}<w:r><w:t>${text}</w:t></w:r></w:p>`;
    const h = (text: string, extra = '') => p(text, `<w:pStyle w:val="Heading1"/>${extra}`);
    const cell = (text: string, span = '') => `<w:tc><w:tcPr><w:tcW w:w="100" w:type="dxa"/>${span}</w:tcPr>${p(text)}</w:tc>`;
    const body = [
      `<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Cover Pages"/></w:docPartObj></w:sdtPr><w:sdtContent>${p('&lt;&lt;Project Name&gt;&gt;')}<w:p><w:r><mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006"><mc:Fallback><w:pict><v:textbox xmlns:v="urn:schemas-microsoft-com:vml"><w:txbxContent>${p('Version [Version]')}</w:txbxContent></v:textbox></w:pict></mc:Fallback></mc:AlternateContent></w:r></w:p></w:sdtContent></w:sdt>`,
      `<w:sdt><w:sdtPr><w:docPartObj><w:docPartGallery w:val="Table of Contents"/></w:docPartObj></w:sdtPr><w:sdtContent>${h('Contents')}${p('Old entry')}</w:sdtContent></w:sdt>`,
      h('Scope', '<w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr>'), `<w:p><w:r><w:t>Describe the </w:t></w:r><w:del w:id="1" w:author="x"><w:r><w:delText>old</w:delText></w:r></w:del><w:ins w:id="2" w:author="x"><w:r><w:t>new scope.</w:t></w:r></w:ins></w:p>`,
      h('Approvals'), `<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="100"/><w:gridCol w:w="100"/><w:gridCol w:w="100"/></w:tblGrid><w:tr>${cell('Approvals', '<w:gridSpan w:val="3"/>')}</w:tr><w:tr>${cell('Approver name', '<w:gridSpan w:val="2"/>')}${cell('Date')}</w:tr></w:tbl>`,
      '<w:sectPr><w:pgSz w:w="12240" w:h="15840"/></w:sectPr>',
    ].join('');
    const open = /<w:document[^>]*>/.exec(new TextDecoder().decode(files.get('word/document.xml')))![0];
    files.set('word/document.xml', new TextEncoder().encode(`<?xml version="1.0"?>${open}<w:body>${body}</w:body></w:document>`));
    const made = createZip([...files].map(([name, data]) => ({ name, data })));
    const o = await readWordTemplate(made);
    expect(o.sections).toEqual([{ level: 1, title: 'Scope', text: 'Describe the new scope.', columns: [] }, { level: 1, title: 'Approvals', text: '', columns: ['Approver name', 'Date'] }]);
    expect(o.notes.join()).toMatch(/tracked changes/);
    const c = contentFromWord(o, 'brd');
    const out = await fillWordTemplate(made, showLive('# Scope\n\nAll of it.\n\n# Approvals\n\n{{approvals}}', c.sections, live()), { title: 't', values: placeholderValues(live()), sections: c.sections });
    writeFileSync('/tmp/filled-word-features.docx', out);
    const doc = await part(out, 'word/document.xml');
    expect(wellFormed(doc)).toEqual([]);
    const text = doc.replace(/<[^>]+>/g, '|').replace(/\|+/g, '|');
    expect(text).toContain('Payments &amp; Limits');
    expect(text).toContain('Version 3');
    expect(text).toContain('Old entry');
    expect(text).not.toContain('new scope');
    // The heading keeps its automatic number, and the merged title cell does not leak into the new table.
    expect(doc).toMatch(/Heading1"\/><w:numPr><w:ilvl w:val="0"\/><w:numId w:val="1"\/>/);
    expect(doc).not.toContain('gridSpan');
  });
  it('explains files it cannot use', async () => {
    await expect(readWordTemplate(new Uint8Array([0xd0, 0xcf, 1, 2]))).rejects.toThrow(/older .doc/);
    await expect(readWordTemplate(new TextEncoder().encode('hello there, this is not a zip file'))).rejects.toThrow(/damaged/);
    await expect(readWordTemplate(createZip([{ name: 'a.txt', data: 'x' }]))).rejects.toThrow(/not a Word document/);
    const files = await readZip(file('harbour-signoff.docx'));
    await expect(readWordTemplate(createZip([...files, ['word/vbaProject.bin', new Uint8Array(3)] as const].map(([name, data]) => ({ name, data }))))).rejects.toThrow(/macros/);
  });
});

describe('a company spreadsheet', () => {
  it('is matched to the test case fields', () => {
    const o = readSheetTemplate(file('harbour-tests.xlsx'));
    expect(o.layout).toEqual({ sheet: 'Test Cases & Results', headerRow: 4, stepRows: false });
    expect(o.columns.map((c) => c.field)).toEqual(['code', 'scenario', 'custom', 'steps', 'custom', 'expected', 'priority', 'status', 'requirement']);
    expect(readSheetTemplate(file('harbour-tests-by-step.xlsx')).layout.stepRows).toBe(true);
  });
  it('brings its test cases in, own fields included', () => {
    const o = readSheetTemplate(file('harbour-tests.xlsx'));
    const { cases } = readCases(file('harbour-tests.xlsx'), o.columns, o.layout, facts().requirements);
    expect(cases).toHaveLength(2);
    expect(cases[0]).toMatchObject({ code: 'HB-7', status: 'passed', priority: 'high', requirementIds: ['r1'], steps: ['Open Payments', 'Enter 6,000', 'Save'], custom: { Preconditions: 'Clerk is signed in', 'Test Data': 'Supplier 1001' } });
    // A reference the project does not know is kept and comes back out.
    expect(testRows([cases[1] as never], facts())[0].requirement).toBe('FS 4.2');
    expect(cases[1]).toMatchObject({ status: 'not-run', priority: 'low', steps: ['Open Payments', 'Enter 100', 'Save'] });
  });
  it('joins one row per step into test cases', () => {
    const f = file('harbour-tests-by-step.xlsx');
    const o = readSheetTemplate(f);
    expect(readCases(f, o.columns, o.layout, []).cases.map((c) => [c.scenario, c.steps, c.expectedResult, c.status])).toEqual([['Approve a payment', ['Open the payment', 'Press Approve'], 'It opens\nIt is approved', 'not-run'], ['Reject a payment', ['Press Reject'], 'It is rejected', 'failed']]);
  });
  it.each(['harbour-tests.xlsx', 'harbour-tests-resaved.xlsx'])('%s gets its test cases written back in', async (name) => {
    const f = file(name);
    const o = readSheetTemplate(f);
    const tests = Array.from({ length: 5 }, (_, i) => ({ id: `t${i}`, projectId: 'p', requirementIds: ['r1'], level: 'sit', scenario: `Case ${i} & <b>`, steps: ['Do', '=1+1'], expectedResult: '=HYPERLINK("x")', status: 'passed', priority: 'high', custom: { Preconditions: 'Ready' }, createdAt: AT, updatedAt: AT })) as never[];
    const rows = testRows(tests, facts()).map((values, i) => ({ values, steps: (tests[i] as { steps: string[] }).steps }));
    const out = await fillSheetTemplate(f, o.layout, o.columns, rows, placeholderValues(live()));
    writeFileSync(`/tmp/filled-${name}`, out);
    const book = XLSX.read(out, { type: 'array' });
    const got = XLSX.utils.sheet_to_json<string[]>(book.Sheets['Test Cases & Results'], { header: 1, defval: '' });
    expect(got[0][0]).toBe('Harbour Bank test cases: Payments & Limits');
    expect(got[1][1]).toBe('2026-12-01');
    expect(got[4]).toEqual(['TC-001', 'Case 0 & <b>', 'Ready', '1. Do\n2. =1+1', '', '=HYPERLINK("x")', 'High', 'Pass', 'Hold large payments']);
    expect(got).toHaveLength(9);
    // Text that looks like a formula stays text.
    expect(book.Sheets['Test Cases & Results'].F5.f).toBeUndefined();
    const table = [...(await readZip(out)).keys()].find((n) => n.startsWith('xl/tables/'));
    if (table) expect(await part(out, table)).toContain('ref="A4:I9"');
    const sheet = await part(out, 'xl/worksheets/sheet2.xml');
    expect(sheet).toContain('sqref="H5:H9"');
    for (const n of ['xl/worksheets/sheet2.xml', 'xl/styles.xml', ...(table ? [table] : [])]) expect(wellFormed(await part(out, n))).toEqual([]);
    expect(readCases(out, o.columns, o.layout, facts().requirements).cases).toHaveLength(5);
  });
  it('writes one row per step, and a plain workbook when there is no file', async () => {
    const rows = [{ values: { code: 'TC-001', scenario: 'S', expected: 'E' }, steps: ['a', 'b'] }];
    const o = readSheetTemplate(file('harbour-tests-by-step.xlsx'));
    const by = XLSX.read(await fillSheetTemplate(file('harbour-tests-by-step.xlsx'), o.layout, o.columns, rows, new Map()), { type: 'array' });
    expect(XLSX.utils.sheet_to_json<unknown[]>(by.Sheets['Test Cases & Results'], { header: 1, defval: '' }).slice(4)).toEqual([['TC-001', 'S', 1, 'a', '', ''], ['', '', 2, 'b', 'E', '']]);
    const plain = await fillSheetTemplate(null, undefined, builtIn('testcases').columns, rows, new Map());
    writeFileSync('/tmp/plain-tests.xlsx', plain);
    expect(readSheetTemplate(plain).layout.headerRow).toBe(1);
  });
  it('refuses a sheet with no test case titles', () => {
    const b = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(b, XLSX.utils.aoa_to_sheet([['Colour', 'Shape'], ['Red', 'Round']]), 'x');
    expect(() => readSheetTemplate(XLSX.write(b, { type: 'array', bookType: 'xlsx' }))).toThrow(/No row with test case column titles/);
  });
  it('splits steps written in one cell', () => {
    expect(splitSteps('1. Open 2. Pay 3. Done')).toEqual(['Open', 'Pay', 'Done']);
    expect(splitSteps('Pay 2. 50 dollars')).toEqual(['Pay 2. 50 dollars']);
    expect(splitSteps('- A\n- B')).toEqual(['A', 'B']);
  });
});

it('zip reading refuses a damaged file', async () => {
  const z = createZip([{ name: 'a', data: 'abc' }]);
  expect(new TextDecoder().decode((await readZip(z)).get('a')!)).toBe('abc');
  await expect(readZip(z.slice(0, 40))).rejects.toThrow(/damaged/);
  expect(parseBlocks('# A')).toHaveLength(1);
});
