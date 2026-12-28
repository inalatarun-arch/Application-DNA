/** Saving, publishing and using templates, and the teams they belong to. */
import { db, newId, nowIso } from './db';
import { getRequiredRoles, DEFAULT_APPROVAL_MATRIX } from './delivery';
import type { DeliveryDocument, OrganizationTemplate, Project, Publisher, PublishedTemplate, Team, TemplateContent, TemplateFile, TemplateKind, TemplateRules, TemplateScope } from './types';
import { getTeamConfig } from '@/services/teamSession';
import { KIND_LONG, asUse, builtIn, canManageTeams, canPublish, emptyContent, problems, resolveTemplate, usable, type AnyRole, type Resolution } from '@/lib/templates/model';
import type { Live } from '@/lib/templates/data';

/** Undefined when working alone: there is no one to ask. */
export const myRole = (): AnyRole | undefined => getTeamConfig().workspace?.role;
const me = () => getTeamConfig().email || 'you';

export const getRules = () => db.workspaceRules.get('templates');
export async function setRule(scope: TemplateScope, who: Publisher): Promise<void> {
  if (!canManageTeams(myRole())) throw new Error('Only an admin can change who publishes templates.');
  const old = await getRules();
  const now = nowIso();
  const base: TemplateRules = old ?? { id: 'templates', organisation: 'admin', team: 'approver', application: 'editor', createdAt: now, updatedAt: now };
  await db.workspaceRules.put({ ...base, [scope]: who, updatedAt: now });
}

const pickContent = (t: TemplateContent): TemplateContent => ({ sections: t.sections, columns: t.columns, notes: t.notes, ...(t.sheet ? { sheet: t.sheet } : {}), ...(t.fileId ? { fileId: t.fileId, fileName: t.fileName } : {}) });
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** Whether the working copy differs from what people are using. */
export const hasChanges = (t: OrganizationTemplate): boolean => !t.published || t.published.name !== t.name || !same(pickContent(t), pickContent(t.published));

// ------------------------------------------------------------------ files

export const MAX_TEMPLATE_BYTES = 5 * 1024 * 1024;
function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
export async function getFileBytes(id: string | undefined): Promise<Uint8Array | null> {
  const f = id ? await db.templateFiles.get(id) : undefined;
  return f ? Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0)) : null;
}

// ------------------------------------------------------------------ templates

export interface NewTemplate {
  name: string;
  kind: TemplateKind;
  scope: TemplateScope;
  scopeId: string;
  content: TemplateContent;
  file?: { name: string; bytes: Uint8Array };
}
const fileRow = (templateId: string, f: { name: string; bytes: Uint8Array }): TemplateFile => {
  const now = nowIso();
  return { id: newId(), templateId, name: f.name, size: f.bytes.length, data: toBase64(f.bytes), createdAt: now, updatedAt: now };
};

export async function createTemplate(t: NewTemplate): Promise<string> {
  const now = nowIso();
  const id = newId();
  const file = t.file && fileRow(id, t.file);
  await db.transaction('rw', [db.organizationTemplates, db.templateFiles], async () => {
    if (file) await db.templateFiles.add(file);
    await db.organizationTemplates.add({
      id, createdAt: now, updatedAt: now, name: t.name.trim(), kind: t.kind, scope: t.scope, scopeId: t.scope === 'organisation' ? '' : t.scopeId, state: 'draft',
      ...pickContent(t.content), ...(file ? { fileId: file.id, fileName: file.name } : {}),
    });
  });
  return id;
}

/** Swaps in a newer version of the same file. What people chose for a section with the same heading is kept. */
export async function replaceFile(id: string, file: { name: string; bytes: Uint8Array }, content: TemplateContent): Promise<void> {
  const row = fileRow(id, file);
  await db.transaction('rw', [db.organizationTemplates, db.templateFiles], async () => {
    await db.templateFiles.add(row);
    await db.organizationTemplates.update(id, { ...pickContent(content), sheet: content.sheet, fileId: row.id, fileName: row.name, state: 'draft', updatedAt: nowIso() });
  });
}

async function load(id: string): Promise<OrganizationTemplate> {
  const t = await db.organizationTemplates.get(id);
  if (!t) throw new Error('The template no longer exists.');
  return t;
}

/** Publishes, or sends for approval when the person's role is below the rule for this level. */
export async function publishTemplate(id: string): Promise<'published' | 'pending'> {
  const t = await load(id);
  const missing = problems(t.name, t.kind, t.scope, t.scopeId, t);
  if (missing.length) throw new Error(missing[0]);
  const now = nowIso();
  if (!canPublish(myRole(), t.scope, await getRules())) {
    await db.organizationTemplates.update(id, { state: 'pending', submittedBy: me(), reviewNote: undefined, updatedAt: now });
    return 'pending';
  }
  const published: PublishedTemplate = { ...pickContent(t), name: t.name, version: (t.published?.version ?? 0) + 1, by: me(), at: now, defaultSince: t.published?.defaultSince ?? now };
  await db.organizationTemplates.update(id, { state: 'published', published, reviewNote: undefined, submittedBy: undefined, updatedAt: now });
  return 'published';
}

export async function sendBack(id: string, note: string): Promise<void> {
  await load(id);
  await db.organizationTemplates.update(id, { state: 'draft', reviewNote: note.trim() || 'Sent back without a comment.', updatedAt: nowIso() });
}

async function change(id: string, patch: (t: OrganizationTemplate) => Partial<OrganizationTemplate>): Promise<void> {
  const t = await load(id);
  if (!canPublish(myRole(), t.scope, await getRules())) throw new Error('Your role cannot change a published template at this level.');
  await db.organizationTemplates.update(id, { ...patch(t), updatedAt: nowIso() });
}
export const stopUsing = (id: string) => change(id, () => ({ published: undefined, state: 'draft' }));
export const makeDefault = (id: string) => change(id, (t) => ({ published: t.published && { ...t.published, defaultSince: nowIso() } }));

export async function duplicateTemplate(id: string): Promise<string> {
  const t = await load(id);
  const bytes = await getFileBytes(t.fileId);
  return createTemplate({ name: `${t.name} (copy)`, kind: t.kind, scope: t.scope, scopeId: t.scopeId, content: t, file: bytes && t.fileName ? { name: t.fileName, bytes } : undefined });
}

/** Files stay while a document written with them is around, so it can still be downloaded in its own style. */
export async function deleteTemplate(id: string): Promise<void> {
  const t = await load(id);
  if (t.published && !canPublish(myRole(), t.scope, await getRules())) throw new Error('Your role cannot delete a published template at this level.');
  await db.transaction('rw', [db.organizationTemplates, db.templateFiles, db.deliveryDocuments], async () => {
    const used = new Set((await db.deliveryDocuments.toArray()).map((d) => d.template?.fileId));
    await db.organizationTemplates.delete(id);
    const files = await db.templateFiles.where('templateId').equals(id).primaryKeys();
    await db.templateFiles.bulkDelete(files.filter((f) => !used.has(f)));
  });
}

export async function resolveFor(kind: TemplateKind, project: Pick<Project, 'applicationIds' | 'teamId'> | undefined): Promise<Resolution> {
  const [rows, applications, teams] = await Promise.all([db.organizationTemplates.toArray(), db.applications.toArray(), db.teams.toArray()]);
  return resolveTemplate(kind, project, rows, { applications, teams });
}
/** The template behind a document. Documents without one use the app's own format. */
export const templateOf = (d: DeliveryDocument | undefined, kind: TemplateKind) => d?.template ?? builtIn(kind);
/** True when the template was published again after the document was written. */
export async function isOutdated(d: DeliveryDocument): Promise<boolean> {
  if (!d.template?.id) return false;
  const t = await db.organizationTemplates.get(d.template.id);
  return !!t?.published && asUse(t.id, t.published).version > d.template.version;
}

/** Everything a document shows that changes while it is reviewed. */
export async function loadLive(doc: DeliveryDocument, project: Project): Promise<Live> {
  const [approvals, versions, roles, applications, team] = await Promise.all([
    db.deliveryApprovals.where('documentId').equals(doc.id).toArray(), db.deliveryDocumentVersions.where('documentId').equals(doc.id).toArray(), getRequiredRoles(),
    db.applications.where('id').anyOf(project.applicationIds ?? []).toArray(), project.teamId ? db.teams.get(project.teamId) : undefined,
  ]);
  return { document: doc, kindName: KIND_LONG[doc.type], project, team: team?.name ?? '', applications: applications.map((a) => a.name), approvals, versions, roles: DEFAULT_APPROVAL_MATRIX.filter((r) => roles.includes(r.role)) };
}

// ------------------------------------------------------------------ teams

const adminOnly = () => {
  if (!canManageTeams(myRole())) throw new Error('Only an admin can manage teams.');
};
export async function saveTeam(name: string, id?: string): Promise<void> {
  adminOnly();
  const clean = name.trim();
  if (!clean) throw new Error('Give the team a name.');
  if ((await db.teams.toArray()).some((t) => t.id !== id && t.name.toLowerCase() === clean.toLowerCase())) throw new Error('There is already a team with that name.');
  const now = nowIso();
  if (id) await db.teams.update(id, { name: clean, updatedAt: now });
  else await db.teams.add({ id: newId(), name: clean, description: '', createdAt: now, updatedAt: now } satisfies Team);
}
export async function deleteTeam(id: string): Promise<void> {
  adminOnly();
  await db.transaction('rw', [db.teams, db.projects, db.organizationTemplates], async () => {
    const owned = usable(await db.organizationTemplates.toArray()).filter((t) => t.scope === 'team' && t.scopeId === id).length;
    if (owned) throw new Error(`This team still has ${owned === 1 ? 'a template' : `${owned} templates`}. Move or delete ${owned === 1 ? 'it' : 'them'} first.`);
    await db.projects.filter((p) => p.teamId === id).modify({ teamId: '', updatedAt: nowIso() });
    await db.teams.delete(id);
  });
}

export { emptyContent };
