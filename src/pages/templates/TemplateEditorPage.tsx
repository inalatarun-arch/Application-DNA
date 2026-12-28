import { useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Copy, Download, FileUp, Loader2, Plus, Star, Trash2 } from 'lucide-react';
import ConfirmModal from '@/components/ui/ConfirmModal';
import Modal from '@/components/ui/Modal';
import PageHeader from '@/components/ui/PageHeader';
import PageSkeleton from '@/components/ui/Skeleton';
import SaveStatus from '@/components/ui/SaveStatus';
import EmptyState from '@/components/ui/EmptyState';
import { db, nowIso } from '@/db/db';
import { deleteTemplate, duplicateTemplate, getFileBytes, hasChanges, makeDefault, publishTemplate, replaceFile, sendBack, stopUsing } from '@/db/templates';
import type { DeliveryDocument, OrganizationTemplate, TemplateContent, TemplateSection } from '@/db/types';
import { useAutosave } from '@/hooks/useAutosave';
import { useGraphSource } from '@/hooks/useGraphSource';
import { KIND_LONG, isContainer, moveSection, newSection, problems } from '@/lib/templates/model';
import { useListMotion } from '@/lib/motion';
import { slug } from '@/lib/download';
import { toast } from '@/lib/toast';
import { DOCX, downloadTests, fillFromRecords, saveFile, toWord } from '@/services/documentExport';
import ColumnEditor from './ColumnEditor';
import ScopeFields from './ScopeFields';
import SectionRow from './SectionRow';
import { keepChoices, readUpload } from './readUpload';
import { TemplateState } from './TemplatesPage';
import { useTemplateData, type TemplateData } from './useTemplateData';

export default function TemplateEditorPage() {
  const { templateId = '' } = useParams();
  const data = useTemplateData();
  if (!data.loaded) return <PageSkeleton />;
  const t = data.rows!.find((x) => x.id === templateId);
  if (!t) return <><PageHeader title="Template not found" /><EmptyState icon={FileUp} title="This template no longer exists" description="It may have been deleted."><Link to="/templates" className="btn btn-primary">All templates</Link></EmptyState></>;
  // A new file brings new sections, so the editor starts again from what was saved.
  return <Editor key={`${t.id}-${t.fileId ?? ''}`} t={t} data={data} />;
}

const message = (e: unknown) => (e instanceof Error ? e.message : 'That did not work.');

function Editor({ t, data }: { t: OrganizationTemplate; data: TemplateData }) {
  const go = useNavigate();
  const { draft, update, state, flush } = useAutosave(db.organizationTemplates, t);
  const [openId, setOpenId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<'delete' | 'stop' | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState('');
  const [projectId, setProjectId] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const source = useGraphSource();
  const isTests = t.kind === 'testcases';
  const locked = data.viewOnly;
  const may = data.mayPublish(draft.scope);
  // Moving a template that is in use would change it for people who rely on it.
  const fixedPlace = locked || !!t.published;
  const issues = problems(draft.name, draft.kind, draft.scope, draft.scopeId, draft);
  const others = useLiveQuery(() => db.organizationTemplates.filter((x) => x.kind === t.kind && x.scope === t.scope && x.scopeId === t.scopeId && !!x.published && x.id !== t.id).toArray(), [t.kind, t.scope, t.scopeId], [] as OrganizationTemplate[]);
  const isDefault = !!t.published && others.every((x) => x.published!.defaultSince <= t.published!.defaultSince);
  const project = data.projects?.find((p) => p.id === projectId) ?? data.projects?.[0];
  useListMotion(list, draft.sections.map((s) => s.id).join());

  /** Editing something that waits for approval takes it back to a draft, so nobody approves text they did not see. */
  const edit = (patch: Partial<OrganizationTemplate>) => update(t.state === 'pending' ? { ...patch, state: 'draft' } : patch);
  const setSections = (sections: TemplateSection[]) => edit({ sections });
  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try {
      await flush();
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy('');
    }
  };

  const publish = () => run('publish', async () => {
    const r = await publishTemplate(t.id);
    toast(r === 'published' ? 'Published. New documents will use it.' : 'Sent for approval.');
  });
  const replace = (file: File | undefined) => file && run('file', async () => {
    const up = await readUpload(file, t.kind);
    await replaceFile(t.id, up.file, keepChoices(up.content, draft));
    toast('The new file is in place. Check the sections, then publish.');
  });
  const original = () => run('original', async () => {
    const bytes = await getFileBytes(draft.fileId);
    if (!bytes) throw new Error('The file is not in this browser yet. Try again once changes from your team have arrived.');
    saveFile(bytes, draft.fileName ?? 'template', 'application/octet-stream');
  });
  const tryIt = () => run('try', async () => {
    if (!project || !source) return;
    const content: TemplateContent = draft;
    const use = { ...content, id: t.id, name: draft.name, version: 0 };
    if (isTests) {
      const n = await downloadTests(use, project);
      if (!n) toast('This project has no test cases yet, so the sheet is empty.');
      return;
    }
    const kind = t.kind === 'signoff' ? 'brd' : (t.kind as DeliveryDocument['type']);
    const filled = await fillFromRecords(use, kind, project, source);
    const now = nowIso();
    const live = {
      document: { title: draft.name, version: 1, status: 'draft' as const, updatedAt: now }, kindName: KIND_LONG[t.kind], project, team: data.teams?.find((x) => x.id === project.teamId)?.name ?? '',
      applications: (data.applications ?? []).filter((a) => project.applicationIds.includes(a.id)).map((a) => a.name), approvals: [], roles: [{ role: 'business-analyst' as const, label: 'Business Analyst' }, { role: 'business-owner' as const, label: 'Business Owner' }], versions: [],
    };
    saveFile(await toWord(filled.markdown, use, live), `${slug(draft.name)}-sample.docx`, DOCX);
  });

  const add = () => {
    const s = newSection({ title: 'New section' });
    setSections([...draft.sections, s]);
    setOpenId(s.id);
  };
  const nothingToPublish = t.state === 'published' && !hasChanges({ ...t, ...draft, published: t.published });

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <Link to="/templates" className="text-body-md text-on-surface-variant hover:underline">Templates</Link>
          <h1 className="font-display text-headline-lg">{draft.name || 'Untitled template'}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-3 text-body-md text-on-surface-variant"><span>{KIND_LONG[t.kind]}, {data.place(draft)}</span><TemplateState t={t} />{!locked && <SaveStatus state={state} />}</div>
        </div>
        {!locked && (
          <div className="flex flex-wrap gap-2">
            {t.state === 'pending' && may ? (
              <><button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => { setNote(''); setRejecting(true); }}>Send back</button><button type="button" className="btn btn-primary" disabled={!!busy} onClick={() => void publish()}><CheckCircle2 size={16} aria-hidden />Approve and publish</button></>
            ) : t.state === 'pending' ? <span className="text-body-md text-on-surface-variant">{t.submittedBy ? `Sent by ${t.submittedBy}` : 'Sent for approval'}</span> : (
              <button type="button" className="btn btn-primary" disabled={!!busy || issues.length > 0 || nothingToPublish} onClick={() => void publish()}>{busy === 'publish' && <Loader2 size={16} className="animate-spin" aria-hidden />}{!may ? 'Send for approval' : t.published ? 'Publish changes' : 'Publish'}</button>
            )}
          </div>
        )}
      </div>
      {error && <p role="alert" className="mb-4 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
      {t.reviewNote && t.state === 'draft' && <p className="mb-4 rounded border border-warning/40 bg-warning-container px-3 py-2 text-warning">Sent back: {t.reviewNote}</p>}
      {issues.length > 0 && !locked && <ul className="mb-4 list-disc rounded border border-outline-variant bg-surface-low py-3 pl-8 pr-3 text-body-md" aria-label="Before you can publish">{issues.map((x) => <li key={x}>{x}</li>)}</ul>}

      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <section className="card h-fit p-0" aria-label={isTests ? 'Columns' : 'Sections'}>
          <div className="border-b border-outline-variant px-5 py-4">
            <h2 className="text-headline-md">{isTests ? 'Columns' : 'Sections'}</h2>
            <p className="mt-1 text-body-md text-on-surface-variant">{isTests ? 'Choose what goes into each column. A field of your own is kept with each test case, and the AI fills it when it writes new ones.' : 'Choose what fills each section. The first guess comes from the headings, so check it.'}</p>
          </div>
          {isTests ? (
            <div className="space-y-4 p-5">
              <ColumnEditor source="testcases" columns={draft.columns} disabled={locked} fixed={!!draft.fileId} onChange={(columns) => edit({ columns })} />
              {(draft.sheet || draft.columns.some((c) => c.field === 'stepNumber')) && <label className="flex items-center gap-2"><input type="checkbox" disabled={locked} checked={!!draft.sheet?.stepRows} onChange={(e) => edit({ sheet: { sheet: draft.sheet?.sheet ?? '', headerRow: draft.sheet?.headerRow ?? 1, stepRows: e.target.checked } })} />One row for each step</label>}
              {draft.sheet && draft.fileId && <p className="text-body-md text-on-surface-variant">Column titles are read from row {draft.sheet.headerRow} of the sheet &quot;{draft.sheet.sheet}&quot;. To change them, edit the file and upload it again.</p>}
            </div>
          ) : (
            <>
              <ul ref={list}>
                {draft.sections.map((s, i) => (
                  <SectionRow key={s.id} s={s} open={openId === s.id} disabled={locked} container={isContainer(draft.sections, i)} canRepeat={t.kind !== 'signoff'}
                    onToggle={() => setOpenId(openId === s.id ? '' : s.id)}
                    onChange={(patch) => setSections(draft.sections.map((x) => (x.id === s.id ? { ...x, ...patch } : x)))}
                    onMove={(dir) => setSections(moveSection(draft.sections, i, dir))}
                    onRemove={() => setSections(draft.sections.filter((x) => x.id !== s.id))} />
                ))}
              </ul>
              {!locked && <div className="px-5 py-3"><button type="button" className="btn btn-secondary" onClick={add}><Plus size={15} aria-hidden />Add section</button></div>}
            </>
          )}
        </section>

        <aside className="space-y-4">
          <section className="card" aria-label="Details">
            <h2 className="font-semibold">Details</h2>
            <div className="mt-3 space-y-3">
              <div><label htmlFor="tpl-name" className="field-label">Name</label><input id="tpl-name" className="input" maxLength={100} disabled={locked} value={draft.name} onChange={(e) => edit({ name: e.target.value })} /></div>
              <ScopeFields id="tpl" scope={draft.scope} scopeId={draft.scopeId} data={data} disabled={fixedPlace} onChange={(scope, scopeId) => edit({ scope, scopeId })} />
              {!!t.published && !locked && <p className="field-hint">To use it elsewhere, make a copy or stop using it first.</p>}
            </div>
          </section>
          <section className="card" aria-label="File">
            <h2 className="font-semibold">{isTests ? 'Excel file' : 'Word file'}</h2>
            {draft.fileId ? <p className="mt-2 truncate text-body-md" title={draft.fileName}>{draft.fileName}</p> : <p className="mt-2 text-body-md text-on-surface-variant">None. Downloads use our own styling until you add your {isTests ? 'workbook' : 'document'}.</p>}
            {draft.notes.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-5 text-body-md text-on-surface-variant">{draft.notes.map((n) => <li key={n}>{n}</li>)}</ul>}
            <div className="mt-3 flex flex-wrap gap-2">
              {!locked && <label className="btn btn-secondary cursor-pointer focus-within:border-primary">{busy === 'file' ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <FileUp size={15} aria-hidden />}{draft.fileId ? 'Replace file' : 'Add file'}<input type="file" className="sr-only" accept={isTests ? '.xlsx' : '.docx,.dotx'} onChange={(e) => { void replace(e.target.files?.[0]); e.target.value = ''; }} /></label>}
              {draft.fileId && <button type="button" className="btn btn-secondary" disabled={!!busy} onClick={() => void original()}><Download size={15} aria-hidden />Original</button>}
            </div>
            {!draft.fileId && draft.sections.length > 0 && !locked && <p className="field-hint">Adding a file replaces the section list with the headings in the file.</p>}
          </section>
          <section className="card" aria-label="Try it">
            <h2 className="font-semibold">Try it</h2>
            <p className="mt-1 text-body-md text-on-surface-variant">Download a sample filled from a project. {isTests ? '' : 'Sections written by AI are left empty.'}</p>
            {project ? (
              <><label htmlFor="try-project" className="field-label mt-3">Project</label><select id="try-project" className="input" value={project.id} onChange={(e) => setProjectId(e.target.value)}>{data.projects!.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
                <button type="button" className="btn btn-secondary mt-3" disabled={!!busy || !source} onClick={() => void tryIt()}>{busy === 'try' ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Download size={15} aria-hidden />}Download sample</button></>
            ) : <p className="mt-2 text-body-md">Create a project first.</p>}
          </section>
          {!locked && (
            <section className="card" aria-label="More">
              <h2 className="font-semibold">More</h2>
              {t.published && <p className="mt-2 text-body-md text-on-surface-variant">Version {t.published.version}, published by {t.published.by}.{others.length > 0 && (isDefault ? ' It is the one used here unless someone picks another.' : ' Another template is used here by default.')}</p>}
              <div className="mt-3 flex flex-col items-start gap-1">
                {t.published && !isDefault && may && <button type="button" className="btn btn-ghost" onClick={() => void run('default', async () => { await makeDefault(t.id); toast('It is now used by default.'); })}><Star size={14} aria-hidden />Use by default</button>}
                <button type="button" className="btn btn-ghost" onClick={() => void run('copy', async () => { go(`/templates/${await duplicateTemplate(t.id)}`); })}><Copy size={14} aria-hidden />Make a copy</button>
                {t.published && may && <button type="button" className="btn btn-ghost" onClick={() => setConfirm('stop')}>Stop using it</button>}
                {(!t.published || may) && <button type="button" className="btn btn-ghost" onClick={() => setConfirm('delete')}><Trash2 size={14} aria-hidden />Delete</button>}
              </div>
            </section>
          )}
        </aside>
      </div>

      <ConfirmModal open={confirm === 'delete'} title="Delete template" message={`Delete "${draft.name}"? Documents already written with it stay as they are.`} onCancel={() => setConfirm(null)} onConfirm={() => run('delete', async () => { setConfirm(null); await deleteTemplate(t.id); toast('Template deleted.'); go('/templates'); })} />
      <ConfirmModal open={confirm === 'stop'} title="Stop using this template" confirmLabel="Stop using it" message="New documents go back to the next template in line. This one becomes a draft, and documents already written stay as they are." onCancel={() => setConfirm(null)} onConfirm={() => run('stop', async () => { setConfirm(null); await stopUsing(t.id); })} />
      <Modal open={rejecting} size="sm" title="Send back" onClose={() => setRejecting(false)} footer={<><button type="button" className="btn btn-secondary" onClick={() => setRejecting(false)}>Cancel</button><button type="button" className="btn btn-primary" onClick={() => void run('back', async () => { setRejecting(false); await sendBack(t.id, note); })}>Send back</button></>}>
        <label htmlFor="back-note" className="field-label">What needs to change?</label>
        <textarea id="back-note" className="input min-h-24" value={note} onChange={(e) => setNote(e.target.value)} />
      </Modal>
    </div>
  );
}
