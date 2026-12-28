/**
 * Someone's own Word file as a template.
 *  - readWordTemplate: finds its headings, instructions and tables, and says what cannot be carried over.
 *  - fillWordTemplate: writes a finished document into that same file, so the cover, styles, logo, header, footer,
 *    numbering and page setup stay theirs. Only the text under the headings is replaced.
 */
import { createZip, readZip, ZipError } from './zip';
import { xmlAttr, xmlText } from './xml';
import { imageXml, inlineRuns, parseBlocks, runXml, type Block, type DocxImage, type RunStyle } from './docx';
import { findPlaceholders, type Swap } from './templates/data';
import { titleKey } from './templates/model';

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const DOC = 'word/document.xml';

export class WordTemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WordTemplateError';
  }
}

export interface WordSection {
  level: number;
  title: string;
  /** Text found under the heading, usually instructions. */
  text: string;
  /** Column titles of the first table under the heading. */
  columns: string[];
}
export interface WordOutline {
  sections: WordSection[];
  notes: string[];
}

// ---------------------------------------------------------------- small DOM helpers (the same calls work in Node, for tests)

const dec = new TextDecoder();
const parse = (bytes: Uint8Array): Document => new DOMParser().parseFromString(dec.decode(bytes).replace(/^\uFEFF/, ''), 'application/xml');
const xml = (n: Node) => new XMLSerializer().serializeToString(n);
const kids = (n: Node | null | undefined, name?: string): Element[] => {
  const out: Element[] = [];
  for (let c = n?.firstChild ?? null; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || c.nodeName === name)) out.push(c as Element);
  return out;
};
const kid = (n: Node | null | undefined, name: string) => kids(n, name)[0];
const all = (n: Element | Document, name: string) => Array.from(n.getElementsByTagName(name)) as Element[];
const val = (n: Element | undefined, attr = 'w:val') => n?.getAttribute(attr) ?? '';

function textOf(n: Element): string {
  let out = '';
  const walk = (x: Node) => {
    for (let c = x.firstChild; c; c = c.nextSibling) {
      if (c.nodeName === 'w:t') out += c.textContent ?? '';
      else if (c.nodeName === 'w:tab') out += ' ';
      else if (c.nodeName === 'w:br' || c.nodeName === 'w:cr') out += ' ';
      // Deleted text, field codes and text boxes are not part of what people read here.
      else if (!['w:del', 'w:instrText', 'w:pPr', 'w:rPr', 'mc:AlternateContent', 'w:pict', 'w:drawing'].includes(c.nodeName)) walk(c);
    }
  };
  walk(n);
  return out.replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- reading the structure

interface Style { name: string; basedOn: string; outline: number | null }
function readStyles(files: Map<string, Uint8Array>): Map<string, Style> {
  const out = new Map<string, Style>();
  const raw = files.get('word/styles.xml');
  if (!raw) return out;
  for (const s of all(parse(raw), 'w:style')) {
    if (val(s, 'w:type') !== 'paragraph') continue;
    const lvl = kid(kid(s, 'w:pPr'), 'w:outlineLvl');
    out.set(val(s, 'w:styleId'), { name: val(kid(s, 'w:name')), basedOn: val(kid(s, 'w:basedOn')), outline: lvl ? Number(val(lvl)) : null });
  }
  return out;
}

function headingLevel(p: Element, styles: Map<string, Style>): number {
  const pPr = kid(p, 'w:pPr');
  const direct = kid(pPr, 'w:outlineLvl');
  if (direct) return Number(val(direct)) < 9 ? Number(val(direct)) + 1 : 0;
  let id = val(kid(pPr, 'w:pStyle'));
  for (let hop = 0; id && hop < 10; hop++) {
    const s = styles.get(id);
    if (!s) return 0;
    if (/^(toc|title$|subtitle$)/i.test(s.name)) return 0;
    const m = /^heading (\d)$/i.exec(s.name);
    if (m) return Number(m[1]);
    if (s.outline !== null) return s.outline < 9 ? s.outline + 1 : 0;
    id = s.basedOn;
  }
  return 0;
}

const isToc = (n: Element) =>
  (n.nodeName === 'w:sdt' && all(n, 'w:docPartGallery').some((g) => /table of contents/i.test(val(g)))) || (n.nodeName === 'w:p' && (all(n, 'w:instrText').some((i) => /^\s*TOC\b/.test(i.textContent ?? ''))));
const isTocLine = (p: Element, styles: Map<string, Style>) => /^toc \d|^toc heading/i.test(styles.get(val(kid(kid(p, 'w:pPr'), 'w:pStyle')))?.name ?? '');
const CONTENTS = /^(table of )?contents$/i;

/** Headings made by hand: a short bold line, or a short numbered line, on its own. */
function looksLikeHeading(p: Element): number {
  const text = textOf(p);
  if (!text || text.length > 90 || /[.;:,]$/.test(text)) return 0;
  const num = /^(\d+(?:\.\d+){0,3})[.)]?\s+\S/.exec(text);
  const runs = all(p, 'w:r').filter((r) => textOf(r));
  const bold = runs.length > 0 && runs.every((r) => { const b = kid(kid(r, 'w:rPr'), 'w:b'); return !!b && !/^(0|false)$/.test(val(b)); });
  if (num && bold) return Math.min(num[1].split('.').length, 4);
  if (bold) return 1;
  return 0;
}

interface Node2 { el: Element; keep: boolean }
interface Part { heading: Element | null; level: number; title: string; body: Node2[] }
interface Loaded { files: Map<string, Uint8Array>; doc: Document; styles: Map<string, Style>; parts: Part[]; sect: Element | null; guessed: boolean }

async function load(bytes: Uint8Array): Promise<Loaded> {
  if (bytes[0] === 0xd0 && bytes[1] === 0xcf) throw new WordTemplateError('This is an older .doc file or it is protected with a password. In Word, remove the password and save it as .docx.');
  let files: Map<string, Uint8Array>;
  try {
    files = await readZip(bytes);
  } catch (e) {
    throw new WordTemplateError(e instanceof ZipError ? e.message : 'The file could not be opened.');
  }
  const raw = files.get(DOC);
  if (!raw) throw new WordTemplateError('This is not a Word document. Upload a .docx or .dotx file.');
  if ([...files.keys()].some((n) => /vbaProject/i.test(n))) throw new WordTemplateError('This file contains macros. In Word, save it as a normal document (.docx) and upload that.');
  const doc = parse(raw);
  if (doc.documentElement?.namespaceURI !== W) throw new WordTemplateError('This file is saved in the Strict Open XML format. In Word, save it as a normal Word document (.docx).');
  const styles = readStyles(files);
  const body = kid(doc.documentElement, 'w:body');
  if (!body) throw new WordTemplateError('The document has no text.');

  // Content controls that wrap whole blocks are opened up, except the table of contents.
  const nodes: Element[] = [];
  const flatten = (parent: Element) => {
    for (const el of kids(parent)) {
      if (el.nodeName === 'w:sdt' && !isToc(el)) flatten(kid(el, 'w:sdtContent') ?? el);
      else if (['w:p', 'w:tbl', 'w:sdt', 'w:sectPr'].includes(el.nodeName)) nodes.push(el);
    }
  };
  flatten(body);
  const sect = nodes.length && nodes[nodes.length - 1].nodeName === 'w:sectPr' ? nodes.pop()! : null;

  const styled = nodes.some((n) => n.nodeName === 'w:p' && headingLevel(n, styles) > 0 && textOf(n) && !CONTENTS.test(textOf(n)));
  const parts: Part[] = [{ heading: null, level: 0, title: '', body: [] }];
  let tocDepth = 0;
  for (const el of nodes) {
    const last = parts[parts.length - 1];
    if (el.nodeName === 'w:p') {
      // A field-based table of contents runs over many paragraphs, from its "begin" to the matching "end".
      const inToc = tocDepth > 0 || isToc(el);
      if (inToc) {
        for (const f of all(el, 'w:fldChar')) tocDepth += val(f, 'w:fldCharType') === 'begin' ? 1 : val(f, 'w:fldCharType') === 'end' ? -1 : 0;
        last.body.push({ el, keep: true });
        continue;
      }
      const text = textOf(el);
      const level = text ? (styled ? headingLevel(el, styles) : looksLikeHeading(el)) : 0;
      if (level && !CONTENTS.test(text) && !isTocLine(el, styles)) {
        // A section break stored in the heading itself moves to the end of its content.
        parts.push({ heading: el, level, title: text, body: kid(kid(el, 'w:pPr'), 'w:sectPr') ? [{ el, keep: true }] : [] });
        continue;
      }
      last.body.push({ el, keep: !!kid(kid(el, 'w:pPr'), 'w:sectPr') || isTocLine(el, styles) || CONTENTS.test(text) });
    } else last.body.push({ el, keep: el.nodeName === 'w:sdt' });
  }
  return { files, doc, styles, parts, sect, guessed: !styled };
}

const firstTable = (p: Part) => p.body.find((n) => n.el.nodeName === 'w:tbl')?.el;
/** The row with the column titles: the first one with more than one filled cell. */
function headerRow(tbl: Element): Element | undefined {
  return kids(tbl, 'w:tr').find((r) => kids(r, 'w:tc').filter((c) => textOf(c)).length > 1);
}

export async function readWordTemplate(bytes: Uint8Array): Promise<WordOutline> {
  const { files, doc, parts, guessed } = await load(bytes);
  const real = parts.slice(1);
  if (!real.length) throw new WordTemplateError('No headings were found. In Word, give your section titles a Heading style, then upload the file again.');
  const min = Math.min(...real.map((p) => p.level));
  const sections = real.map((p): WordSection => {
    const table = firstTable(p);
    const head = table && headerRow(table);
    const text = p.body.filter((n) => n.el.nodeName === 'w:p' && !n.keep).map((n) => textOf(n.el)).filter(Boolean).join('\n');
    return { level: Math.min(p.level - min + 1, 4), title: p.title, text: text.length > 2000 ? `${text.slice(0, 1999)}…` : text, columns: head ? kids(head, 'w:tc').map((c) => textOf(c)) : [] };
  });

  const notes: string[] = [];
  const body = kid(doc.documentElement, 'w:body')!;
  const inBody = real.flatMap((p) => p.body.filter((n) => !n.keep).map((n) => n.el));
  const count = (name: string, els: Element[]) => els.reduce((n, e) => n + (e.nodeName === name ? 1 : 0) + all(e, name).length, 0);
  if (guessed) notes.push('The file uses no Heading styles, so sections were guessed from bold and numbered lines. Check the list carefully.');
  if (count('w:txbxContent', inBody)) notes.push('Text boxes inside sections are replaced. Text boxes on the cover page stay.');
  const pictures = count('w:drawing', inBody) + count('w:pict', inBody);
  if (pictures) notes.push(`${pictures === 1 ? 'A picture' : `${pictures} pictures`} inside the sections will be replaced by the new content. Pictures on the cover page, in the header and in the footer stay.`);
  if (all(body, 'w:ins').length || all(body, 'w:del').length) notes.push('The file has tracked changes. Accept or reject them in Word first, so the template is clean.');
  if (files.has('word/comments.xml') && all(body, 'w:commentReference').length) notes.push('Comments in the file are not carried over.');
  if (count('w:footnoteReference', inBody)) notes.push('Footnotes inside sections are not carried over.');
  if (all(body, 'w:altChunk').length) notes.push('Part of the file is embedded from another document and is not read.');
  return { sections, notes };
}

// ---------------------------------------------------------------- writing

/** Replaces placeholders even when Word has split one over several runs. */
function swapInParagraph(p: Element, values: Map<string, string>): boolean {
  const ts = all(p, 'w:t');
  const text = ts.map((t) => t.textContent ?? '').join('');
  const swaps: Swap[] = findPlaceholders(text, values);
  if (!swaps.length) return false;
  let at = 0;
  for (const t of ts) {
    const own = t.textContent ?? '';
    const from = at;
    const to = at + own.length;
    at = to;
    let out = '';
    let cur = from;
    for (const s of swaps) {
      if (s.end <= from || s.start >= to) continue;
      out += own.slice(cur - from, Math.max(s.start, from) - from);
      if (s.start >= from) out += s.value;
      cur = Math.min(s.end, to);
    }
    out += own.slice(Math.max(cur, from) - from);
    if (out !== own) {
      t.textContent = out;
      t.setAttribute('xml:space', 'preserve');
    }
  }
  return true;
}
/** Placeholders in every paragraph under `root`, innermost first so text boxes are not handled twice. */
function swapAll(root: Element | Document, values: Map<string, string>): boolean {
  let hit = false;
  for (const p of [...(root.nodeName === 'w:p' ? [root as Element] : []), ...all(root, 'w:p')].reverse()) hit = swapInParagraph(p, values) || hit;
  return hit;
}

const without = (el: Element, names: string[]) => {
  const c = el.cloneNode(true) as Element;
  for (const k of kids(c)) if (names.includes(k.nodeName)) c.removeChild(k);
  return c;
};
const propsMap = (rPr: Element | undefined): Map<string, string> => new Map(kids(rPr).filter((k) => !['w:rPrChange', 'w:ins', 'w:del', 'w:moveFrom', 'w:moveTo'].includes(k.nodeName)).map((k) => [k.nodeName, xml(k)]));
const firstRun = (p: Element) => all(p, 'w:r').find((r) => textOf(r));

interface ParaLook { pPr: string; run: RunStyle }
const paraLook = (p: Element): ParaLook => {
  const pPr = kid(p, 'w:pPr');
  return { pPr: pPr ? xml(without(pPr, ['w:sectPr', 'w:pPrChange', 'w:rPr'])) : '', run: { base: propsMap(kid(firstRun(p), 'w:rPr')) } };
};
interface CellLook { tcPr: Element | undefined; look: ParaLook }
interface TableLook { tblPr: string; width: number; grid: number[]; head: CellLook[]; body: CellLook[]; headRow: string; titles: string[] }

function tableLook(tbl: Element): TableLook | null {
  const rows = kids(tbl, 'w:tr');
  const head = headerRow(tbl) ?? rows[0];
  if (!head) return null;
  const cells = (r: Element | undefined): CellLook[] => kids(r, 'w:tc').map((c) => ({ tcPr: kid(c, 'w:tcPr'), look: paraLook(kid(c, 'w:p') ?? c) }));
  const grid = kids(kid(tbl, 'w:tblGrid'), 'w:gridCol').map((g) => Number(val(g, 'w:w')) || 0);
  const next = rows[rows.indexOf(head) + 1];
  const tblPr = kid(tbl, 'w:tblPr');
  const titles = kids(head, 'w:tc').map((c) => textOf(c));
  const clean = grid.length === titles.length && grid.every((g) => g > 0) ? grid : [];
  const headCells = cells(head);
  // Without an example row, body cells copy the header's borders but not its shading or bold.
  const plain = headCells.map((c) => ({ tcPr: c.tcPr && without(c.tcPr, ['w:shd']), look: { pPr: c.look.pPr, run: { base: new Map([...(c.look.run.base ?? [])].filter(([k]) => !['w:b', 'w:bCs', 'w:color'].includes(k))) } } }));
  const trPr = kid(head, 'w:trPr');
  return { tblPr: tblPr ? xml(without(tblPr, ['w:tblPrChange', 'w:tblCaption', 'w:tblDescription'])) : '', width: grid.reduce((a, b) => a + b, 0), grid: clean, head: headCells, body: next && kids(next, 'w:tc').length === titles.length ? cells(next) : plain, headRow: trPr ? xml(trPr) : '<w:trPr><w:tblHeader/></w:trPr>', titles };
}

export interface FillSection { title: string; level: number; wordIndex?: number; repeat?: boolean }
export interface FillOptions {
  title: string;
  images?: Map<string, DocxImage>;
  /** Placeholder values, by normalised name. */
  values: Map<string, string>;
  sections: FillSection[];
}

export async function fillWordTemplate(bytes: Uint8Array, markdown: string, opts: FillOptions): Promise<Uint8Array> {
  const { files, doc, styles, parts, sect } = await load(bytes);
  const real = parts.slice(1);
  const blocks = parseBlocks(markdown);

  // ---- page size, for picture and table widths
  const pg = kid(sect, 'w:pgSz');
  const mar = kid(sect, 'w:pgMar');
  const textWidth = Math.max(4000, (Number(val(pg, 'w:w')) || 11906) - (Number(val(mar, 'w:left')) || 1134) - (Number(val(mar, 'w:right')) || 1134));

  // ---- examples to copy the look from
  const styleId = (re: RegExp) => [...styles].find(([, s]) => re.test(s.name))?.[0];
  const headingLook = (level: number): ParaLook => {
    const min = Math.min(...real.map((p) => p.level));
    const want = level + min - 1;
    const sample = real.find((p) => p.level === want);
    if (sample) return paraLook(sample.heading!);
    const id = styleId(new RegExp(`^heading ${want}$`, 'i'));
    if (id) return { pPr: `<w:pPr><w:pStyle w:val="${xmlAttr(id)}"/></w:pPr>`, run: {} };
    const deepest = [...real].sort((a, b) => b.level - a.level)[0];
    return paraLook(deepest.heading!);
  };
  const bodyLook: ParaLook = (() => {
    const count = new Map<string, number>();
    for (const p of real) for (const { el, keep } of p.body) {
      if (el.nodeName !== 'w:p' || keep || !textOf(el)) continue;
      const pPr = kid(el, 'w:pPr');
      if (kid(pPr, 'w:numPr')) continue;
      const id = val(kid(pPr, 'w:pStyle'));
      if (/list|quote|caption/i.test(styles.get(id)?.name ?? '')) continue;
      count.set(id, (count.get(id) ?? 0) + 1);
    }
    const id = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { pPr: id ? `<w:pPr><w:pStyle w:val="${xmlAttr(id)}"/></w:pPr>` : '', run: {} };
  })();
  const listStyle = styleId(/^list paragraph$/i);
  const tables = real.map((p) => { const t = firstTable(p); return t ? tableLook(t) : null; });
  const sampleTable = tables.find((t) => t && t.head.length > 1) ?? null;
  const gridStyle = files.has('word/styles.xml') && /w:styleId="TableGrid"/.test(dec.decode(files.get('word/styles.xml')!));

  const para = (look: ParaLook, runs: string, extra = '') => `<w:p>${extra ? (look.pPr ? look.pPr.replace(/<\/w:pPr>$|\/>$/, (m) => (m === '/>' ? `>${extra}</w:pPr>` : `${extra}</w:pPr>`)) : `<w:pPr>${extra}</w:pPr>`) : look.pPr}${runs}</w:p>`;

  // ---- numbering for lists
  const numberingFile = files.get('word/numbering.xml');
  let numbering = numberingFile ? dec.decode(numberingFile) : '';
  const ids = (re: RegExp) => [...numbering.matchAll(re)].map((m) => Number(m[1]));
  const baseAbs = Math.max(0, ...ids(/w:abstractNumId="(\d+)"/g)) + 1;
  const baseNum = Math.max(0, ...ids(/<w:num [^>]*w:numId="(\d+)"/g)) + 1;
  let ordered = 0;
  let listsUsed = false;

  // ---- tables
  const tableXml = (rows: string[][], own: TableLook | null): string => {
    const cols = Math.max(...rows.map((r) => r.length), 1);
    const look = own && own.titles.length === cols ? own : null;
    const from = look ?? sampleTable;
    const total = look?.width || textWidth;
    const grid = look?.grid.length ? look.grid : Array.from({ length: cols }, () => Math.floor(total / cols));
    const border = (n: string) => `<w:${n} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`;
    const tblPr = from?.tblPr || `<w:tblPr>${gridStyle ? '<w:tblStyle w:val="TableGrid"/>' : ''}<w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(border).join('')}</w:tblBorders></w:tblPr>`;
    const cell = (text: string, ri: number, ci: number) => {
      const set = ri === 0 ? from?.head : from?.body;
      const ex = set?.[Math.min(ci, set.length - 1)];
      const extra = ex?.tcPr ? kids(without(ex.tcPr, ['w:tcW', 'w:gridSpan', 'w:vMerge', 'w:hMerge', 'w:tcPrChange'])).map(xml).join('') : '';
      const run: RunStyle = ex ? { ...ex.look.run } : { b: ri === 0 };
      const chunks = text.split(/<br\s*\/?>/i);
      return `<w:tc><w:tcPr><w:tcW w:w="${grid[ci]}" w:type="dxa"/>${extra}</w:tcPr>${chunks.map((c) => para(ex?.look ?? { pPr: '', run }, inlineRuns(c.trim(), run))).join('')}</w:tc>`;
    };
    const body = rows.map((r, ri) => `<w:tr>${ri === 0 ? from?.headRow ?? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${Array.from({ length: cols }, (_, ci) => cell(r[ci] ?? '', ri, ci)).join('')}</w:tr>`).join('');
    return `<w:tbl>${tblPr}<w:tblGrid>${grid.map((g) => `<w:gridCol w:w="${g}"/>`).join('')}</w:tblGrid>${body}</w:tbl><w:p/>`;
  };

  // ---- content
  const media: Array<{ name: string; data: Uint8Array }> = [];
  const picture = (img: DocxImage) => {
    media.push({ name: `dna-image${media.length + 1}.png`, data: img.png });
    return imageXml(9000 + media.length, `rIdDna${media.length}`, img, Math.round(textWidth * 635));
  };
  const out: string[] = [];
  let current: number | undefined;
  const emitKept = (part: Part) => part.body.filter((n) => n.keep).forEach((n) => {
    const sp = n.el.nodeName === 'w:p' ? kid(kid(n.el, 'w:pPr'), 'w:sectPr') : undefined;
    out.push(sp ? `<w:p><w:pPr>${xml(sp)}</w:pPr></w:p>` : xml(n.el));
  });
  let through = 0;
  /** Section breaks and contents lists stay between the same sections, even when a section was removed. */
  const passTo = (index: number) => {
    for (; through < index && through < real.length; through++) emitKept(real[through]);
  };

  const keyOf = opts.sections.map((s) => titleKey(s.title));
  const repeatAt = opts.sections.findIndex((s) => s.repeat);
  let pointer = 0;
  const locate = (title: string, level: number): FillSection | undefined => {
    const k = titleKey(title);
    const find = (from: number) => keyOf.findIndex((x, i) => i >= from && x === k && opts.sections[i].level === level);
    let i = find(pointer);
    if (i < 0) i = find(0);
    if (i < 0 && repeatAt >= 0 && opts.sections[repeatAt].level === level) i = repeatAt;
    if (i >= 0) pointer = i + 1;
    return i >= 0 ? opts.sections[i] : undefined;
  };

  const heading = (b: Extract<Block, { t: 'heading' }>) => {
    const s = locate(b.text, b.level);
    const part = s?.wordIndex !== undefined ? real[s.wordIndex] : undefined;
    current = part ? s!.wordIndex : undefined;
    if (part) {
      passTo(s!.wordIndex!);
      if (titleKey(part.title) === titleKey(b.text)) {
        // Unchanged heading: the original paragraph, so its numbering and bookmarks stay.
        const p = part.heading!.cloneNode(true) as Element;
        const sp = kid(kid(p, 'w:pPr'), 'w:sectPr');
        if (sp) sp.parentNode!.removeChild(sp);
        out.push(xml(p));
        return;
      }
      const look = paraLook(part.heading!);
      out.push(para(look, inlineRuns(b.text, look.run)));
      return;
    }
    const look = headingLook(b.level);
    out.push(para(look, inlineRuns(b.text, look.run)));
  };

  for (const b of blocks) {
    switch (b.t) {
      case 'heading': heading(b); break;
      case 'para': out.push(para(bodyLook, inlineRuns(b.text, b.quote ? { i: true, base: new Map() } : bodyLook.run))); break;
      case 'list': {
        listsUsed = true;
        const num = b.ordered ? baseNum + ++ordered : baseNum;
        const look: ParaLook = listStyle ? { pPr: `<w:pPr><w:pStyle w:val="${xmlAttr(listStyle)}"/></w:pPr>`, run: {} } : bodyLook;
        for (const it of b.items) out.push(para(look, inlineRuns(it.text), `<w:numPr><w:ilvl w:val="${it.level}"/><w:numId w:val="${num}"/></w:numPr>`));
        break;
      }
      case 'table': out.push(tableXml(b.rows, current !== undefined ? tables[current] : null)); break;
      case 'image': {
        const img = opts.images?.get(b.key);
        if (img) {
          out.push(picture(img));
          if (b.alt) out.push(para(bodyLook, runXml(b.alt, { i: true }), '<w:jc w:val="center"/>'));
        } else out.push(para(bodyLook, runXml(`[${b.alt || 'Image'}]`, { i: true })));
        break;
      }
      case 'rule': break;
      case 'code': {
        const img = b.lang === 'mermaid' ? opts.images?.get(b.text.trim()) : undefined;
        if (img) out.push(picture(img));
        else for (const line of b.text.split('\n')) out.push(para(bodyLook, runXml(line || ' ', { code: true })));
        break;
      }
    }
  }
  passTo(real.length);

  // ---- cover, header and footer
  const front = parts[0].body.map(({ el }) => { swapAll(el, opts.values); return xml(el); });
  const setXml = (name: string, d: Document) => files.set(name, new TextEncoder().encode(xml(d)));
  for (const name of files.keys()) {
    if (!/^word\/(header|footer)\d*\.xml$/.test(name)) continue;
    const d = parse(files.get(name)!);
    if (swapAll(d, opts.values)) setXml(name, d);
  }

  // ---- put the package back together
  const source = dec.decode(files.get(DOC)!);
  let open = /<w:document\b[^>]*>/.exec(source)?.[0];
  if (!open) throw new WordTemplateError('The document could not be read.');
  for (const [prefix, uri] of [['r', REL], ['wp', 'http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing']]) if (!open.includes(`xmlns:${prefix}=`)) open = open.replace(/>$/, ` xmlns:${prefix}="${uri}">`);
  const background = kid(doc.documentElement, 'w:background');
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${open}${background ? xml(background) : ''}<w:body>${front.join('')}${out.join('')}${sect ? xml(sect) : ''}</w:body></w:document>`;

  const enc = new TextEncoder();
  const text = (name: string) => (files.has(name) ? dec.decode(files.get(name)!) : '');
  const addRel = (id: string, type: string, target: string) => {
    const name = 'word/_rels/document.xml.rels';
    const now = text(name) || `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
    const line = `<Relationship Id="${id}" Type="${REL}/${type}" Target="${target}"/>`;
    files.set(name, enc.encode(/<\/Relationships>/.test(now) ? now.replace('</Relationships>', `${line}</Relationships>`) : now.replace(/<Relationships([^>]*)\/>/, `<Relationships$1>${line}</Relationships>`)));
  };
  let types = text('[Content_Types].xml').replace('wordprocessingml.template.main+xml', 'wordprocessingml.document.main+xml');

  if (listsUsed) {
    const lvl = (i: number, fmt: string, t: string) => `<w:lvl w:ilvl="${i}"><w:start w:val="1"/><w:numFmt w:val="${fmt}"/><w:lvlText w:val="${t}"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="${720 + i * 360}" w:hanging="360"/></w:pPr></w:lvl>`;
    const abs = (id: number, levels: string) => `<w:abstractNum w:abstractNumId="${id}"><w:multiLevelType w:val="hybridMultilevel"/>${levels}</w:abstractNum>`;
    const newAbs = abs(baseAbs, ['•', '◦', '▪'].map((c, i) => lvl(i, 'bullet', c)).join('')) + abs(baseAbs + 1, [lvl(0, 'decimal', '%1.'), lvl(1, 'lowerLetter', '%2.'), lvl(2, 'lowerRoman', '%3.')].join(''));
    const nums = `<w:num w:numId="${baseNum}"><w:abstractNumId w:val="${baseAbs}"/></w:num>${Array.from({ length: ordered }, (_, i) => `<w:num w:numId="${baseNum + i + 1}"><w:abstractNumId w:val="${baseAbs + 1}"/><w:lvlOverride w:ilvl="0"><w:startOverride w:val="1"/></w:lvlOverride></w:num>`).join('')}`;
    if (!numbering || /<w:numbering[^>]*\/>/.test(numbering)) {
      if (!numbering) {
        addRel('rIdDnaNum', 'numbering', 'numbering.xml');
        types = types.replace('</Types>', '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/></Types>');
      }
      numbering = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="${W}">${newAbs}${nums}</w:numbering>`;
    } else {
      // The format wants every abstractNum before the first num, and numIdMacAtCleanup last.
      const firstNum = numbering.search(/<w:num\s/);
      const closing = numbering.search(/<w:numIdMacAtCleanup|<\/w:numbering>/);
      const cut = firstNum >= 0 ? firstNum : closing;
      numbering = numbering.slice(0, cut) + newAbs + numbering.slice(cut, closing) + nums + numbering.slice(closing);
    }
    files.set('word/numbering.xml', enc.encode(numbering));
  }
  media.forEach((m, i) => {
    files.set(`word/media/${m.name}`, m.data);
    addRel(`rIdDna${i + 1}`, 'image', `media/${m.name}`);
  });
  if (media.length && !/Extension="png"/i.test(types)) types = types.replace(/(<Types[^>]*>)/, '$1<Default Extension="png" ContentType="image/png"/>');
  files.set('[Content_Types].xml', enc.encode(types));
  files.set(DOC, enc.encode(documentXml));

  // Word rebuilds the contents list and page numbers when the file is opened.
  const hasToc = parts.some((p) => p.body.some((n) => isToc(n.el)));
  if (hasToc && files.has('word/settings.xml') && !/w:updateFields/.test(text('word/settings.xml'))) files.set('word/settings.xml', enc.encode(text('word/settings.xml').replace(/<w:(?:hdrShapeDefaults|footnotePr|endnotePr|compat|docVars|rsids|attachedSchema|themeFontLang|clrSchemeMapping|shapeDefaults|decimalSymbol|listSeparator)\b|<m:mathPr\b|<\/w:settings>/, (m) => `<w:updateFields w:val="true"/>${m}`)));
  const core = text('docProps/core.xml');
  if (core) files.set('docProps/core.xml', enc.encode(/<dc:title>[\s\S]*?<\/dc:title>|<dc:title\/>/.test(core) ? core.replace(/<dc:title>[\s\S]*?<\/dc:title>|<dc:title\/>/, () => `<dc:title>${xmlText(opts.title)}</dc:title>`) : core));

  // Word looks for the content types first.
  const first = ['[Content_Types].xml', '_rels/.rels'];
  const names = [...first.filter((n) => files.has(n)), ...[...files.keys()].filter((n) => !first.includes(n))];
  return createZip(names.map((name) => ({ name, data: files.get(name)! })));
}
