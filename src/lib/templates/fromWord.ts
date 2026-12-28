/** Turns what was found in a Word file into an editable template, with a first guess for each section. */
import type { TemplateContent, TemplateKind } from '@/db/types';
import type { WordOutline } from '@/lib/wordTemplate';
import { FIELDS, matchColumns } from './columns';
import { guessSource, newSection } from './model';

/** Words that mark text as an instruction to the writer. Anything else is the company's own wording and is kept. */
const INSTRUCTION = /[<[{«]|\b(describe|explain|list|provide|insert|enter|specify|identify|outline|summari[sz]e|include|define|document|state|add|write|give|note|capture|fill|complete|mention|detail|replace|delete)\b|^(what|how|who|which|why|one row)\b|\be\.g\.|\bfor example\b|\bshould\b|\bthis section\b|lorem ipsum/i;
export const isInstruction = (text: string) => !text.trim() || INSTRUCTION.test(text);

export function contentFromWord(o: WordOutline, kind: TemplateKind): TemplateContent {
  return {
    columns: [], notes: o.notes,
    sections: o.sections.map((s, i) => {
      let source = guessSource(s.title);
      if (source === 'ai' && s.text && !s.columns.length && !isInstruction(s.text)) source = 'text';
      // "Approvers", "Reviewed by": in a sign-off page any table of names is for approvals.
      if (kind === 'signoff' && source !== 'approvals' && s.columns.some((c) => /approver|signature|sign|decision/i.test(c))) source = 'approvals';
      const fields = FIELDS[source];
      return newSection({
        level: s.level, title: s.title, source, wordIndex: i, guidance: source === 'ai' || source === 'text' ? s.text : '',
        columns: s.columns.length ? matchColumns(s.columns.filter(Boolean), fields ?? [], 'blank') : [],
      });
    }),
  };
}
