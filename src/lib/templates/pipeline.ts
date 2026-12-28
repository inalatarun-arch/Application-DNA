/**
 * Writes a document from any template. Sections filled from records are exact and need no AI; the rest is asked for in
 * small batches. Each section has its own marker, so repeated or reworded headings can never mix sections up.
 */
import type { Functionality, TemplateSection, TemplateUse } from '@/db/types';
import type { GraphSource } from '@/lib/graphModel';
import { NOT_DOCUMENTED } from '@/lib/fddTemplate';
import { functionalityEvidenceBlock, reqLines, storiesText, traceCodes, type DocRun, type GenResult } from '@/lib/fddPipeline';
import { TEMPLATE_SYSTEM } from '@/prompts';
import { FILL_IN, renderSection, type Facts } from './data';
import { endOfGroup, isContainer } from './model';

export interface TemplateRunInput {
  template: TemplateUse;
  kindName: string;
  facts: Facts;
  source: GraphSource;
  /** Repository digest and any other background, already sized for a prompt. */
  background: string;
}
export interface TemplateDeps {
  /** Absent when no AI key is set: AI sections are then left to fill in by hand. */
  generate?: (prompt: string, system: string, signal?: AbortSignal) => Promise<GenResult>;
}
type Progress = (done: number, total: number, label: string) => void;

const BATCH = 6;
export const MAX_REPEATS = 30;
const DRAW = 'A Mermaid flowchart of the future process in a ```mermaid fence, then two or three sentences explaining it.';

interface Item { section: TemplateSection; title: string; fn?: Functionality; body: string | null }

const fill = (text: string, fn: Functionality, n: number) => text.replace(/(\d+)\.n\b/g, `$1.${n}`).replace(/\b(FR-)n\b/g, `$1${n}`).replace(/\[\s*(?:functionality|function|feature)(?: name| title)?\s*\]|<\s*(?:functionality|function|feature)(?: name| title)?\s*>|\{\{\s*(?:functionality|feature)(?: name)?\s*\}\}/gi, fn.name);

/** Repeated groups become one copy for each functionality. */
export function expandSections(sections: TemplateSection[], fns: Functionality[]): Array<{ section: TemplateSection; title: string; fn?: Functionality }> {
  const out: Array<{ section: TemplateSection; title: string; fn?: Functionality }> = [];
  for (let i = 0; i < sections.length;) {
    if (!sections[i].repeat) {
      out.push({ section: sections[i], title: sections[i].title });
      i++;
      continue;
    }
    const group = sections.slice(i, endOfGroup(sections, i));
    fns.forEach((fn, k) => group.forEach((section, g) => {
      const title = fill(section.title, fn, k + 1);
      // A repeated heading that never names the functionality would give several identical headings.
      out.push({ section: { ...section, guidance: fill(section.guidance, fn, k + 1) }, title: g === 0 && !title.includes(fn.name) ? `${title}: ${fn.name}` : title, fn });
    }));
    i += group.length;
  }
  return out;
}

/** Reads "[[S3]]" blocks. Headings the model adds anyway become bold lines, so they cannot break the structure. */
export function readMarked(text: string): Map<number, string> {
  const out = new Map<number, string>();
  let at = -1;
  let fence = false;
  const buf: string[] = [];
  const close = () => {
    const body = buf.splice(0).join('\n').trim();
    if (at >= 0 && body) out.set(at, body);
  };
  for (const line of text.replace(/\r/g, '').split('\n')) {
    const m = /^\s*(?:#+\s*)?\**\[\[\s*S(\d+)\s*\]\]\**\s*(.*)$/.exec(line);
    if (m) {
      close();
      at = Number(m[1]);
      fence = false;
      continue;
    }
    if (/^\s*```/.test(line)) fence = !fence;
    const h = fence ? null : /^#{1,6}\s+(.*)$/.exec(line);
    buf.push(h ? `**${h[1].replace(/\*\*/g, '')}**` : line);
  }
  close();
  return out;
}

/** A heading the model repeats as the first line of its answer is dropped. */
const dropEcho = (body: string, title: string) => {
  const [first, ...rest] = body.split('\n');
  const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
  return plain(first) === plain(title) ? rest.join('\n').trim() : body;
};

export async function generateFromTemplate(input: TemplateRunInput, deps: TemplateDeps, onProgress?: Progress, signal?: AbortSignal): Promise<DocRun> {
  const { template, facts, source, background } = input;
  const notes: string[] = [];
  const failed: string[] = [];
  const missing: string[] = [];
  const tokens = { prompt: 0, output: 0 };
  let model = '';
  const { usable, reqCode, storyCode } = traceCodes(facts.requirements, facts.stories);

  let fns = facts.functionalities;
  const repeats = template.sections.some((s) => s.repeat);
  if (repeats && fns.length > MAX_REPEATS) {
    notes.push(`The repeated sections cover ${MAX_REPEATS} of ${fns.length} functionalities in scope, those linked to requirements first. Narrow the project scope to cover the rest.`);
    fns = fns.slice(0, MAX_REPEATS);
  }
  if (repeats && !fns.length) notes.push('No functionality is in scope, so the repeated sections were left out. Link applications or modules to the project.');

  const expanded = expandSections(template.sections, fns);
  const flat = expanded.map((x) => x.section);
  const items: Item[] = expanded.map((x, i) => ({ ...x, body: isContainer(flat, i) ? '' : renderSection(x.section, facts) }));

  // Batches never mix functionalities, so each prompt carries only the evidence it needs.
  const todo = items.map((item, i) => ({ item, i })).filter(({ item }) => item.body === null);
  const batches: Array<typeof todo> = [];
  for (const t of todo) {
    const last = batches[batches.length - 1];
    if (last && last.length < (t.item.fn ? 10 : BATCH) && last[0].item.fn?.id === t.item.fn?.id) last.push(t);
    else batches.push([t]);
  }

  if (batches.length && !deps.generate) {
    todo.forEach(({ item }) => { item.body = FILL_IN; });
    notes.push(`${todo.length} section${todo.length === 1 ? ' is' : 's are'} written by AI and ${todo.length === 1 ? 'was' : 'were'} left for you to complete, because no AI key is set. Everything else came from your records.`);
  } else {
    const head = [
      `DOCUMENT: ${input.kindName}`,
      `PROJECT: ${facts.project.name}${facts.project.description ? ` | ${facts.project.description.replace(/\s+/g, ' ').slice(0, 500)}` : ''}`,
      `OWNER: ${facts.project.owner || 'not documented'}; SPONSOR: ${facts.project.sponsor || 'not documented'}`,
      `APPLICATIONS: ${facts.applications.map((a) => a.name).join(', ') || 'not documented'}`,
      `REQUIREMENTS\n${reqLines(facts.requirements, reqCode)}`,
      `USER STORIES\n${storiesText(facts.stories, storyCode, reqCode)}`,
      `PROJECT LOG\n${facts.project.notes.slice(0, 20).map((n) => `- ${n.kind}: ${n.text}`).join('\n') || '(none)'}`,
    ].join('\n\n');
    let done = 0;
    for (const batch of batches) {
      const fn = batch[0].item.fn;
      onProgress?.(done, batches.length, fn ? fn.name : batch.length === 1 ? batch[0].item.title : `${batch[0].item.title} to ${batch[batch.length - 1].item.title}`);
      const ask = batch.map(({ item, i }) => `[[S${i}]] ${item.title}\n${item.section.source === 'process-flow' ? DRAW : item.section.guidance.trim() || 'Write what a reader expects under this heading, in one to three short paragraphs or bullets.'}${item.section.columns.length ? `\nTable columns: ${item.section.columns.map((c) => c.title).join(' | ')}` : ''}`).join('\n\n');
      const facts2 = fn ? `EVIDENCE FOR "${fn.name}"\n${functionalityEvidenceBlock(fn, source, reqCode, usable)}` : `REPOSITORY FACTS\n${background}`;
      const prompt = `${head}\n\n${facts2}\n\nSECTIONS TO WRITE\n${ask}`;
      let got = new Map<number, string>();
      let error: unknown;
      for (let attempt = 0; attempt < 2 && batch.some(({ i }) => !got.has(i)); attempt++) {
        try {
          const r = await deps.generate!(prompt, TEMPLATE_SYSTEM, signal);
          model = r.model || model;
          tokens.prompt += r.usage?.promptTokens ?? 0;
          tokens.output += r.usage?.outputTokens ?? 0;
          const found = readMarked(r.text);
          // One section and no marker: the whole answer is that section.
          if (!found.size && batch.length === 1 && r.text.trim()) found.set(batch[0].i, readMarked(`[[S${batch[0].i}]]\n${r.text}`).get(batch[0].i) ?? '');
          got = new Map([...found, ...got]);
          error = undefined;
        } catch (e) {
          if (signal?.aborted || (e as { code?: string }).code === 'ABORTED') throw e;
          error = e;
        }
      }
      // Nothing at all came back on the very first request: that is a real failure, not a gap in the facts.
      if (error && done === 0) throw error;
      if (error) failed.push(fn ? fn.name : batch.map(({ item }) => item.title).join(', '));
      for (const { item, i } of batch) item.body = dropEcho(got.get(i) ?? '', item.title) || NOT_DOCUMENTED;
      done++;
    }
    onProgress?.(done, batches.length, 'Done');
  }

  const out: string[] = [];
  for (const it of items) {
    out.push(`${'#'.repeat(Math.min(it.section.level, 6))} ${it.title}`);
    if (it.body) out.push(it.body);
    if (it.body === NOT_DOCUMENTED || /^\W*not documented\W*$/i.test(it.body ?? '')) missing.push(it.title);
  }
  if (failed.length) notes.push(`${failed.length} part${failed.length === 1 ? '' : 's'} could not be written and ${failed.length === 1 ? 'is' : 'are'} marked "not documented". Ask AI to revise the document, or generate it again.`);
  return { markdown: out.join('\n\n'), model, tokens, missing, failed, notes };
}

/** What to look at before the document goes out: required sections with nothing in them, and sections AI wrote. */
export function readiness(markdown: string, sections: TemplateSection[]): { empty: string[]; byAi: string[] } {
  const bodies = new Map<string, string>();
  let current = '';
  let fence = false;
  const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  for (const line of markdown.split('\n')) {
    if (/^\s*```/.test(line)) fence = !fence;
    const h = fence ? null : /^#{1,6}\s+(.*)$/.exec(line);
    if (h) {
      current = plain(h[1]);
      if (!bodies.has(current)) bodies.set(current, '');
    } else if (current) bodies.set(current, `${bodies.get(current)}${line}\n`);
  }
  const hollow = (b: string | undefined) => !b || !b.trim() || b.trim() === NOT_DOCUMENTED || b.trim() === FILL_IN || /^\W*not documented\W*$/i.test(b.trim());
  const plainSections = sections.filter((s, i) => !isContainer(sections, i) && !s.repeat);
  return {
    empty: plainSections.filter((s) => s.required && hollow(bodies.get(plain(s.title)))).map((s) => s.title),
    byAi: plainSections.filter((s) => s.source === 'ai' && !hollow(bodies.get(plain(s.title)))).map((s) => s.title),
  };
}
