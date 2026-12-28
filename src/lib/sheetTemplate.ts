/**
 * Someone's own test case spreadsheet as a template: find its header row, bring its test cases in, and write test cases
 * back into the same workbook. SheetJS reads; writing edits the sheet's XML directly, because SheetJS drops all styling.
 */
import * as XLSX from 'xlsx';
import { createZip, readZip, ZipError } from './zip';
import { XML_DECL, xmlText } from './xml';
import { TEST_FIELDS, matchColumns } from './templates/columns';
import { UNLINKED, customKey, findPlaceholders, fillPlaceholders, type Row } from './templates/data';
import type { Requirement, SheetLayout, TemplateColumn, TestCase, TestLevel, TestStatus } from '@/db/types';

export class SheetTemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SheetTemplateError';
  }
}
export interface SheetOutline { layout: SheetLayout; columns: TemplateColumn[]; notes: string[]; dataRows: number }

const MAX_ROWS = 5000;
const known = (columns: TemplateColumn[]) => columns.filter((c) => c.field !== 'custom').length;

function openBook(bytes: Uint8Array): XLSX.WorkBook {
  try {
    const book = XLSX.read(bytes, { type: 'array', cellDates: true });
    if (!book.SheetNames.length) throw new Error();
    return book;
  } catch (e) {
    throw new SheetTemplateError(/password/i.test(String((e as Error).message)) ? 'The spreadsheet is protected with a password. Remove the password in Excel and try again.' : 'The spreadsheet could not be read. Save it as .xlsx and try again.');
  }
}
const grid = (sheet: XLSX.WorkSheet): string[][] => {
  const range = XLSX.utils.decode_range(sheet['!ref'] ?? 'A1');
  // Start at A1 so row and column numbers match what people see in Excel.
  return (XLSX.utils.sheet_to_json(sheet, { header: 1, raw: false, defval: '', blankrows: true, range: { s: { r: 0, c: 0 }, e: { r: Math.min(range.e.r, MAX_ROWS + 60), c: Math.min(range.e.c, 200) } }, dateNF: 'yyyy-mm-dd' }) as unknown[][]).map((r) => r.map((v) => String(v ?? '').trim()));
};

/** The header is the row, on any sheet, whose cells match the most test case fields. */
export function readSheetTemplate(bytes: Uint8Array): SheetOutline {
  const book = openBook(bytes);
  let best: { sheet: string; row: number; columns: TemplateColumn[]; score: number; rows: string[][] } | null = null;
  for (const name of book.SheetNames) {
    const rows = grid(book.Sheets[name]);
    rows.slice(0, 40).forEach((cells, row) => {
      const at = cells.map((title, col) => ({ title: title.replace(/\s+/g, ' '), col })).filter((x) => x.title && x.title.length <= 60);
      if (at.length < 2) return;
      const columns = matchColumns(at.map((x) => x.title), TEST_FIELDS, 'custom').map((c, i) => ({ ...c, col: at[i].col }));
      const score = known(columns) * 10 + (columns.some((c) => c.field === 'steps') ? 5 : 0) + (columns.some((c) => c.field === 'expected') ? 5 : 0);
      if (!best || score > best.score) best = { sheet: name, row, columns, score, rows };
    });
  }
  const found = best as { sheet: string; row: number; columns: TemplateColumn[]; score: number; rows: string[][] } | null;
  if (!found || known(found.columns) < 2) throw new SheetTemplateError('No row with test case column titles was found. The sheet needs a row with titles such as Test Case ID, Scenario, Steps and Expected Result.');
  const below = found.rows.slice(found.row + 1).filter((r) => r.some(Boolean)).length;
  const notes: string[] = [];
  if (book.SheetNames.length > 1) notes.push(`Test cases go into the sheet "${found.sheet}". The other sheets stay as they are.`);
  if (below) notes.push(`${below === 1 ? 'One row' : `${below} rows`} below the column titles will be replaced when you download test cases.`);
  return { layout: { sheet: found.sheet, headerRow: found.row + 1, stepRows: found.columns.some((c) => c.field === 'stepNumber') }, columns: found.columns, notes, dataRows: below };
}

// ---------------------------------------------------------------- bringing test cases in

export interface ImportedCase {
  scenario: string;
  steps: string[];
  expectedResult: string;
  actualResult?: string;
  status: TestStatus;
  priority: 'low' | 'medium' | 'high';
  level: TestLevel;
  caseType?: TestCase['caseType'];
  requirementIds: string[];
  code?: string;
  custom?: Record<string, string>;
}

/** "1. Open it 2. Save it", or one step per line. */
export function splitSteps(text: string): string[] {
  const strip = (s: string) => s.replace(/^\s*(?:step\s*)?\d{1,3}\s*[.):-]\s*|^\s*[-•*]\s+/i, '').trim();
  const byLine = text.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (byLine.length > 1) return byLine.map(strip).filter(Boolean);
  const numbered = text.split(/\s+(?=\d{1,2}[.)]\s+\S)/);
  return (numbered.length > 1 && /^\s*1[.)]\s/.test(text) ? numbered : [text]).map(strip).filter(Boolean);
}
const status = (s: string): TestStatus => (/\b(pass|passed|ok|success)/i.test(s) ? 'passed' : /\bfail/i.test(s) ? 'failed' : /\b(block|on hold)/i.test(s) ? 'blocked' : 'not-run');
const priority = (s: string): ImportedCase['priority'] => (/^(p?[01]\b|high|critical|urgent|must)/i.test(s.trim()) ? 'high' : /^(p?[3-5]\b|low|could|minor)/i.test(s.trim()) ? 'low' : 'medium');
const level = (s: string): TestLevel => (/\bunit/i.test(s) ? 'unit' : /regress/i.test(s) ? 'regression' : /\buat|acceptance/i.test(s) ? 'uat' : 'sit');

export function readCases(bytes: Uint8Array, columns: TemplateColumn[], layout: SheetLayout, requirements: Requirement[]): { cases: ImportedCase[]; skipped: number } {
  const book = openBook(bytes);
  const sheet = book.Sheets[layout.sheet] ?? book.Sheets[book.SheetNames[0]];
  const rows = grid(sheet).slice(layout.headerRow);
  const reqs = requirements.filter((r) => r.status !== 'rejected');
  // Only by title: a number such as REQ-001 in someone else's sheet may mean a different requirement.
  const byTitle = new Map(reqs.map((r) => [r.title.trim().toLowerCase(), r.id]));
  const linked = (text: string) => [...new Set([byTitle.get(text.trim().toLowerCase()), ...text.split(/[,;\n]/).flatMap((x) => [byTitle.get(x.trim().toLowerCase())])].filter((x): x is string => !!x))];
  const cases: ImportedCase[] = [];
  let skipped = 0;
  let open: ImportedCase | null = null;
  const lastCode = { value: '' };
  for (const cells of rows) {
    if (!cells.some(Boolean)) continue;
    const v: Record<string, string> = {};
    const custom: Record<string, string> = {};
    columns.forEach((c, i) => {
      const text = cells[c.col ?? i] ?? '';
      if (c.field === 'custom') { if (text) custom[c.title] = text; } else v[c.field] = text;
    });
    const step = v.steps ?? '';
    const sameCase: ImportedCase | null = layout.stepRows && open && (!v.scenario || v.scenario === open.scenario) && (!v.code || v.code === lastCode.value) ? open : null;
    if (sameCase) {
      if (step) sameCase.steps.push(...splitSteps(step));
      if (v.expected) sameCase.expectedResult = [sameCase.expectedResult, v.expected].filter(Boolean).join('\n');
      if (v.actual) sameCase.actualResult = [sameCase.actualResult, v.actual].filter(Boolean).join('\n');
      continue;
    }
    if (!v.scenario) {
      skipped++;
      continue;
    }
    const requirementIds = linked(v.requirement ?? '');
    if (v.requirement && !requirementIds.length) custom[UNLINKED] = v.requirement;
    lastCode.value = v.code ?? '';
    open = {
      scenario: v.scenario, steps: splitSteps(step), expectedResult: v.expected ?? '', ...(v.actual ? { actualResult: v.actual } : {}), status: status(v.status ?? ''), priority: priority(v.priority ?? ''), level: level(v.level ?? ''),
      ...(/negative/i.test(v.caseType ?? '') ? { caseType: 'negative' as const } : /boundary/i.test(v.caseType ?? '') ? { caseType: 'boundary' as const } : /positive/i.test(v.caseType ?? '') ? { caseType: 'positive' as const } : {}),
      requirementIds, ...(v.code ? { code: v.code } : {}), ...(Object.keys(custom).length ? { custom } : {}),
    };
    cases.push(open);
  }
  return { cases, skipped };
}

// ---------------------------------------------------------------- writing test cases out

export interface SheetRow { values: Row; steps: string[] }
type Cell = string | number;

function lay(columns: TemplateColumn[], cases: SheetRow[], stepRows: boolean): Cell[][] {
  const at = (c: TemplateColumn, r: SheetRow, n: number): Cell => (c.field === 'number' ? n : c.field === 'custom' ? r.values[customKey(c.title)] ?? '' : c.field === 'blank' ? '' : r.values[c.field] ?? '');
  return cases.flatMap((r, i) => {
    if (!stepRows) return [columns.map((c) => (c.field === 'stepNumber' ? '' : at(c, r, i + 1)))];
    const steps = r.steps.length ? r.steps : [''];
    return steps.map((s, k) => columns.map((c): Cell => {
      if (c.field === 'stepNumber') return k + 1;
      if (c.field === 'steps') return s;
      // The app keeps one expected result per test case, so it goes next to the last step.
      if (c.field === 'expected' || c.field === 'actual') return k === steps.length - 1 ? at(c, r, i + 1) : '';
      return k === 0 ? at(c, r, i + 1) : '';
    }));
  });
}

const letter = (c: number) => XLSX.utils.encode_col(c);
const colOf = (ref: string) => XLSX.utils.decode_cell(ref.replace(/\$/g, '')).c;

/** A plain workbook with styled column titles, used when the team has no file of its own. */
export function plainWorkbook(columns: TemplateColumn[]): Uint8Array {
  const wide = new Set(['scenario', 'steps', 'expected', 'actual', 'requirement']);
  const cell = (c: TemplateColumn, i: number) => `<c r="${letter(i)}1" s="1" t="inlineStr"><is><t xml:space="preserve">${xmlText(c.title)}</t></is></c>`;
  const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  const rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const pkg = 'http://schemas.openxmlformats.org/package/2006';
  const edge = ['left', 'right', 'top', 'bottom'].map((n) => `<${n} style="thin"><color rgb="FFC6CFCC"/></${n}>`).join('');
  return createZip([
    { name: '[Content_Types].xml', data: `${XML_DECL}<Types xmlns="${pkg}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>` },
    { name: '_rels/.rels', data: `${XML_DECL}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
    { name: 'xl/workbook.xml', data: `${XML_DECL}<workbook xmlns="${main}" xmlns:r="${rel}"><sheets><sheet name="Test cases" sheetId="1" r:id="rId1"/></sheets></workbook>` },
    { name: 'xl/_rels/workbook.xml.rels', data: `${XML_DECL}<Relationships xmlns="${pkg}/relationships"><Relationship Id="rId1" Type="${rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${rel}/styles" Target="styles.xml"/></Relationships>` },
    { name: 'xl/styles.xml', data: `${XML_DECL}<styleSheet xmlns="${main}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0C6E64"/></patternFill></fill></fills><borders count="2"><border/><border>${edge}</border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf><xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment vertical="top" wrapText="1"/></xf></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
    { name: 'xl/worksheets/sheet1.xml', data: `${XML_DECL}<worksheet xmlns="${main}"><dimension ref="A1:${letter(columns.length - 1)}2"/><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns.map((c, i) => `<col min="${i + 1}" max="${i + 1}" width="${wide.has(c.field) ? 38 : 16}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${columns.map(cell).join('')}</row><row r="2">${columns.map((_, i) => `<c r="${letter(i)}2" s="2"/>`).join('')}</row></sheetData><autoFilter ref="A1:${letter(columns.length - 1)}2"/></worksheet>` },
  ]);
}

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '';
const lastRow = (ref: string, row: number) => ref.replace(/(\d+)(?!.*\d)/, String(row));

export async function fillSheetTemplate(bytes: Uint8Array | null, layout: SheetLayout | undefined, columns: TemplateColumn[], cases: SheetRow[], values: Map<string, string>): Promise<Uint8Array> {
  const own = bytes && layout;
  const cols = columns.map((c, i) => ({ ...c, col: own ? c.col ?? i : i }));
  const head = own ? layout.headerRow : 1;
  let files: Map<string, Uint8Array>;
  try {
    files = await readZip(own ? bytes : plainWorkbook(columns));
  } catch (e) {
    throw new SheetTemplateError(e instanceof ZipError ? e.message : 'The spreadsheet could not be opened.');
  }
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const text = (n: string) => (files.has(n) ? dec.decode(files.get(n)!) : '');
  const put = (n: string, s: string) => files.set(n, enc.encode(s));

  // ---- which file holds the sheet
  const decode = (s: string) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const sheets = text('xl/workbook.xml').match(/<(?:\w+:)?sheet\s[^>]*>/g) ?? [];
  const tag = sheets.find((s) => decode(attr(s, 'name')) === layout?.sheet) ?? sheets[0] ?? '';
  const target = (text('xl/_rels/workbook.xml.rels').match(/<Relationship\s[^>]*>/g) ?? []).find((r) => attr(r, 'Id') === attr(tag, 'r:id'));
  const path = target ? attr(target, 'Target').replace(/^\/xl\//, '') : '';
  const name = `xl/${path}`;
  let xml = text(name);
  if (!xml || !/<sheetData/.test(xml)) throw new SheetTemplateError(`The sheet "${layout?.sheet ?? ''}" was not found in the template file. Upload the file again.`);

  // ---- keep everything down to the header, replace what is below
  const data = /<sheetData\s*\/>|<sheetData>[\s\S]*?<\/sheetData>/.exec(xml)![0];
  const rowsXml = data.match(/<row\b[^>]*\/>|<row\b[\s\S]*?<\/row>/g) ?? [];
  const numberOf = (r: string) => Number(attr(/^<row\b[^>]*>/.exec(r)![0], 'r'));
  const kept = rowsXml.filter((r) => numberOf(r) <= head);
  const sample = rowsXml.find((r) => numberOf(r) === head + 1) ?? '';
  const styleAt = new Map([...sample.matchAll(/<c\b[^>]*>/g)].map((m) => [colOf(attr(m[0], 'r') || 'A1'), attr(m[0], 's')]));
  const colStyle = [...xml.matchAll(/<col\b[^>]*>/g)].map((m) => ({ min: Number(attr(m[0], 'min')) - 1, max: Number(attr(m[0], 'max')) - 1, s: attr(m[0], 'style') }));

  // Long steps need wrapping, so each style in use gets a wrapped copy.
  const wrapped = new Map<string, string>();
  let styles = text('xl/styles.xml');
  const wrap = (s: string): string => {
    const known = wrapped.get(s);
    if (known !== undefined) return known;
    const block = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles);
    if (!block) return s;
    const xfs = block[1].match(/<xf\b[^>]*\/>|<xf\b[\s\S]*?<\/xf>/g) ?? [];
    const src = xfs[Number(s) || 0];
    if (!src) return s;
    if (/wrapText="(1|true)"/.test(src)) {
      wrapped.set(s, s || '0');
      return s || '0';
    }
    const open = /^<xf\b[^>]*>/.exec(src)![0].replace(/\/?>$/, '').replace(/\sapplyAlignment="[^"]*"/, '');
    const inner = /\/>$/.test(src) && !/<\/xf>$/.test(src) ? '' : src.replace(/^<xf\b[^>]*>|<\/xf>$/g, '');
    const align = /<alignment\b[^>]*\/>/.exec(inner)?.[0];
    const next = align ? inner.replace(align, align.replace(/\swrapText="[^"]*"/, '').replace(/\/>$/, ' wrapText="1"/>')) : `<alignment vertical="top" wrapText="1"/>${inner}`;
    const id = String(xfs.length);
    styles = styles.replace(block[0], () => block[0].replace(/count="\d+"/, `count="${xfs.length + 1}"`).replace('</cellXfs>', () => `${open} applyAlignment="1">${next}</xf></cellXfs>`));
    wrapped.set(s, id);
    return id;
  };
  const styleOf = (col: number) => wrap(styleAt.get(col) || colStyle.find((c) => col >= c.min && col <= c.max)?.s || '0');

  const laid = lay(cols, cases, !!layout?.stepRows);
  const order = cols.map((c, i) => ({ col: c.col!, i })).sort((a, b) => a.col - b.col);
  const made = laid.map((cells, k) => {
    const r = head + 1 + k;
    return `<row r="${r}">${order.map(({ col, i }) => {
      const v = cells[i];
      const at = `r="${letter(col)}${r}" s="${styleOf(col)}"`;
      if (v === '') return `<c ${at}/>`;
      return typeof v === 'number' ? `<c ${at}><v>${v}</v></c>` : `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xmlText(v.slice(0, 32000))}</t></is></c>`;
    }).join('')}</row>`;
  });
  // Placeholders in titles above the table, wherever the file keeps its text.
  const swap = (s: string) => s.replace(/(<t\b[^>]*>)([^<]*)(<\/t>)/g, (m, a: string, t: string, b: string) => (findPlaceholders(decode(t), values).length ? `${a}${xmlText(fillPlaceholders(decode(t), values))}${b}` : m));
  const end = Math.max(head + 1, head + laid.length);
  xml = xml.replace(data, () => `<sheetData>${swap(kept.join(''))}${made.join('')}</sheetData>`);
  if (styles) put('xl/styles.xml', styles);

  // ---- things that point at rows
  const rowsIn = (ref: string) => [...ref.matchAll(/\d+/g)].map((m) => Number(m[0]));
  xml = xml.replace(/<mergeCells\b[\s\S]*?<\/mergeCells>/, (m) => {
    const keep = (m.match(/<mergeCell\b[^>]*>/g) ?? []).filter((c) => Math.max(...rowsIn(attr(c, 'ref'))) <= head);
    return keep.length ? `<mergeCells count="${keep.length}">${keep.join('')}</mergeCells>` : '';
  });
  xml = xml.replace(/<hyperlinks>[\s\S]*?<\/hyperlinks>/, (m) => {
    const keep = (m.match(/<hyperlink\b[^>]*>/g) ?? []).filter((c) => Math.max(...rowsIn(attr(c, 'ref'))) <= head);
    return keep.length ? `<hyperlinks>${keep.join('')}</hyperlinks>` : '';
  });
  // Drop-down lists and conditional colours that covered the example rows now cover every test case.
  xml = xml.replace(/<(dataValidation|conditionalFormatting)\b[^>]*>/g, (m) => m.replace(/sqref="([^"]*)"/, (_, refs: string) => `sqref="${refs.split(' ').map((ref) => {
    const n = rowsIn(ref);
    if (!n.length || n[0] !== head + 1 || Math.max(...n) >= end) return ref;
    return ref.includes(':') ? lastRow(ref, end) : `${ref}:${ref.replace(/\d+/, String(end))}`;
  }).join(' ')}"`));
  xml = xml.replace(/<dimension\b[^>]*\/>/, (m) => m.replace(/ref="([^"]*)"/, (_, ref: string) => `ref="${ref.includes(':') ? lastRow(ref, end) : ref}"`));
  const stretch = (ref: string) => (rowsIn(ref)[0] === head && ref.includes(':') ? lastRow(ref, end) : ref);
  xml = xml.replace(/<autoFilter\b[^>]*>/, (m) => m.replace(/ref="([^"]*)"/, (_, ref: string) => `ref="${stretch(ref)}"`));
  put(name, xml);
  const rels = text(name.replace(/([^/]+)$/, '_rels/$1.rels'));
  for (const r of rels.match(/<Relationship\s[^>]*>/g) ?? []) {
    if (!/\/table"/.test(r)) continue;
    const file = `xl/tables/${attr(r, 'Target').split('/').pop()}`;
    const t = text(file);
    if (t) put(file, t.replace(/<(table|autoFilter)\b[^>]*>/g, (m) => m.replace(/\sref="([^"]*)"/, (_, ref: string) => ` ref="${stretch(ref)}"`)));
  }
  // The saved calculation order may list cells that are gone; Excel rebuilds it.
  if (files.delete('xl/calcChain.xml')) {
    put('[Content_Types].xml', text('[Content_Types].xml').replace(/<Override\b[^>]*calcChain[^>]*\/>/, ''));
    put('xl/_rels/workbook.xml.rels', text('xl/_rels/workbook.xml.rels').replace(/<Relationship\b[^>]*calcChain[^>]*\/>/, ''));
  }

  if (files.has('xl/sharedStrings.xml')) put('xl/sharedStrings.xml', swap(text('xl/sharedStrings.xml')));

  return createZip([...files].map(([n, d]) => ({ name: n, data: d })));
}
