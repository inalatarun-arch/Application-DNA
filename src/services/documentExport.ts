/** Word and Excel files in the format each project uses. The Word and Excel writers load only when someone downloads. */
import type { Table } from 'dexie';
import { db } from '@/db/db';
import { getFileBytes } from '@/db/templates';
import type { Project, TemplateUse } from '@/db/types';
import { generateWithTemplate } from './documentAI';
import { dataUrlToImage, mermaidToImage } from '@/lib/docImages';
import { markdownToDocx, type DocxImage } from '@/lib/docx';
import { downloadBlob, slug } from '@/lib/download';
import type { GraphSource } from '@/lib/graphModel';
import { placeholderValues, showLive, testRows, usableRequirements, type Facts, type Live } from '@/lib/templates/data';

export const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const saveFile = (bytes: Uint8Array, name: string, type: string) => downloadBlob(new Blob([bytes.slice().buffer as ArrayBuffer], { type }), name);

/** Pictures for the Word file: every Mermaid block as a drawn diagram, every wireframe line as the stored screenshot when there is one. */
async function collectImages(markdown: string): Promise<Map<string, DocxImage>> {
  const images = new Map<string, DocxImage>();
  for (const m of markdown.matchAll(/```mermaid\n([\s\S]*?)```/g)) {
    const src = m[1].trim();
    if (images.has(src)) continue;
    const img = await mermaidToImage(src).catch(() => null);
    if (img) images.set(src, img);
  }
  for (const m of markdown.matchAll(/!\[[^\]]*\]\(wireframe:([^)\s]+)\)/g)) {
    const key = `wireframe:${m[1]}`;
    if (images.has(key) || m[1] === 'none') continue;
    const media = await db.screenMedia.where('screenId').equals(m[1]).toArray();
    const pick = media.find((x) => x.kind === 'wireframe') ?? media[0];
    const img = pick ? await dataUrlToImage(pick.dataUrl) : null;
    if (img) images.set(key, img);
  }
  return images;
}

/** The document as a Word file, in the template's own file when it has one. */
export async function toWord(markdown: string, use: TemplateUse, live: Live): Promise<Uint8Array> {
  const shown = showLive(markdown, use.sections, live);
  const title = `${live.project.name}: ${live.kindName}`;
  const images = await collectImages(shown);
  if (!use.fileId) return markdownToDocx(shown, { title, subtitle: `Version ${live.document.version}`, headerText: live.project.name, images });
  const file = await getFileBytes(use.fileId);
  if (!file) throw new Error(`The Word file behind "${use.name}" is not in this browser yet. If your team shared it, wait for the changes to arrive and try again. The Markdown download works now.`);
  const { fillWordTemplate } = await import('@/lib/wordTemplate');
  return fillWordTemplate(file, shown, { title, images, values: placeholderValues(live), sections: use.sections });
}

export async function gatherMore(project: Project): Promise<Pick<Facts, 'team' | 'tests' | 'defects' | 'meetings'>> {
  const of = <T,>(t: Table<T, string>) => t.where('projectId').equals(project.id).toArray();
  const [tests, defects, meetings, team] = await Promise.all([of(db.testCases), of(db.defects), of(db.meetings), project.teamId ? db.teams.get(project.teamId) : undefined]);
  return { tests, defects, meetings, team: team?.name ?? '' };
}

export async function latestFlow(projectId: string): Promise<string | undefined> {
  return (await db.artifacts.where('projectId').equals(projectId).filter((a) => a.kind === 'diagram').toArray()).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]?.content;
}

/** Fills a template from records only, for the sign-off page and for trying a template out. No AI is used. */
export async function fillFromRecords(use: TemplateUse, kind: 'brd' | 'frd' | 'tdd', project: Project, source: GraphSource) {
  const [requirements, stories, more, futureFlow] = await Promise.all([db.requirements.where('projectId').equals(project.id).toArray(), db.deliveryStories.where('projectId').equals(project.id).toArray(), gatherMore(project), latestFlow(project.id)]);
  return generateWithTemplate({ template: use, kind, input: { project, requirements, stories, source, futureFlow, level: 'lean' }, more, fdd: '', ai: false });
}

export async function downloadTests(use: TemplateUse, project: Project): Promise<number> {
  const [tests, applications, requirements, team] = await Promise.all([
    db.testCases.where('projectId').equals(project.id).sortBy('createdAt'), db.applications.where('id').anyOf(project.applicationIds ?? []).toArray(), db.requirements.where('projectId').equals(project.id).toArray(), project.teamId ? db.teams.get(project.teamId) : undefined,
  ]);
  const file = await getFileBytes(use.fileId);
  if (use.fileId && !file) throw new Error(`The Excel file behind "${use.name}" is not in this browser yet. If your team shared it, wait for the changes to arrive and try again.`);
  const { fillSheetTemplate } = await import('@/lib/sheetTemplate');
  const rows = testRows(tests, { project, applications, requirements: usableRequirements({ requirements }) }).map((values, i) => ({ values, steps: tests[i].steps }));
  const now = new Date().toISOString();
  const values = placeholderValues({ document: { title: '', version: 1, status: 'draft', updatedAt: now }, kindName: 'Test cases', project, team: team?.name ?? '', applications: applications.map((a) => a.name), approvals: [], roles: [], versions: [] });
  saveFile(await fillSheetTemplate(file, use.sheet, use.columns, rows, values), `${slug(project.name)}-test-cases.xlsx`, XLSX);
  return tests.length;
}
