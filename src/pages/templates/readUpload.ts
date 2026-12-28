import type { TemplateContent, TemplateKind } from '@/db/types';
import { MAX_TEMPLATE_BYTES } from '@/db/templates';
import { contentFromWord } from '@/lib/templates/fromWord';
import { titleKey } from '@/lib/templates/model';

export interface Upload { file: { name: string; bytes: Uint8Array }; content: TemplateContent }

/** Reads the file in the browser. The Word and Excel readers load only when someone uploads. */
export async function readUpload(file: File, kind: TemplateKind): Promise<Upload> {
  if (file.size > MAX_TEMPLATE_BYTES) throw new Error('The file is larger than 5 MB. Compress its pictures in Word or Excel and try again.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (kind === 'testcases') {
    if (ext !== 'xlsx') throw new Error(ext === 'xls' ? 'This is an older .xls file. In Excel, save it as .xlsx and upload that.' : 'Upload an Excel file (.xlsx).');
    const { readSheetTemplate } = await import('@/lib/sheetTemplate');
    const o = readSheetTemplate(bytes);
    return { file: { name: file.name, bytes }, content: { sections: [], columns: o.columns, sheet: o.layout, notes: o.notes } };
  }
  if (!['docx', 'dotx', 'doc', 'docm', 'dotm'].includes(ext)) throw new Error('Upload a Word file (.docx or .dotx).');
  const { readWordTemplate } = await import('@/lib/wordTemplate');
  return { file: { name: file.name, bytes }, content: contentFromWord(await readWordTemplate(bytes), kind) };
}

/** Choices made for a section or column carry over to the one with the same title in a newer file. */
export function keepChoices(next: TemplateContent, old: TemplateContent): TemplateContent {
  const left = [...old.sections];
  return {
    ...next,
    sections: next.sections.map((s) => {
      const i = left.findIndex((o) => titleKey(o.title) === titleKey(s.title));
      if (i < 0) return s;
      const [o] = left.splice(i, 1);
      return { ...s, id: o.id, source: o.source, required: o.required, repeat: o.repeat, guidance: o.guidance || s.guidance, columns: s.columns.map((c) => ({ ...c, field: o.columns.find((x) => titleKey(x.title) === titleKey(c.title))?.field ?? c.field })) };
    }),
    columns: next.columns.map((c) => ({ ...c, field: old.columns.find((x) => titleKey(x.title) === titleKey(c.title))?.field ?? c.field })),
  };
}
