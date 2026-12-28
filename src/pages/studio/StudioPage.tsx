import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Download, FileText, History, Loader2, RefreshCw, Sparkles, Table2, Users, XCircle } from 'lucide-react';
import { approvedRoles, missingRoles } from '@/lib/approvals';
import { db, newId, nowIso } from '@/db/db';
import {
  DEFAULT_APPROVAL_MATRIX, buildRtm, getRequiredRoles, setRequiredRoles, createDocument, decideDocument, restoreDocumentVersion,
  saveDocumentVersion, saveGeneratedStories, submitDocument,
} from '@/db/delivery';
import type { DeliveryApproval, DeliveryApprovalRole, DeliveryDocument, DeliveryDocumentType, DeliveryDocumentVersion, DeliveryStory, Requirement, RequirementTrace } from '@/db/types';
import PageHeader from '@/components/ui/PageHeader';
import PublishButton from './PublishButton';
import { MarkdownPreview } from '@/components/MarkdownPreview';
import { useApiKey } from '@/hooks/useApiKey';
import { useGraphSource } from '@/hooks/useGraphSource';
import { usePersistentState } from '@/hooks/usePersistentState';
import { downloadBlob, slug } from '@/lib/download';
import { DIGEST_LABEL, type DigestLevel } from '@/lib/repoDigest';
import { describeError, isGeminiError } from '@/services/geminiService';
import { generateFdd, generateTdd, generateWithTemplate, reviseDocument, type DocRun } from '@/services/documentAI';
import { DOCX, fillFromRecords, gatherMore, latestFlow, saveFile, toWord } from '@/services/documentExport';
import { isOutdated, loadLive, resolveFor, templateOf } from '@/db/templates';
import { showLive } from '@/lib/templates/data';
import { readiness } from '@/lib/templates/pipeline';
import { DEFAULT_TDD_TITLES } from '@/lib/fddTemplate';
import type { TemplateChoice } from '@/lib/templates/model';
import { Link, useSearchParams } from 'react-router-dom';
import { generateStories } from '@/services/storyAI';
import PageSkeleton from '@/components/ui/Skeleton';
import EmptyState from '@/components/ui/EmptyState';

const esc = (v: string) => v.replace(/\|/g, '\\|').replace(/\n/g, ' ');
const LABEL: Record<DeliveryDocumentType, string> = { brd: 'BRD', frd: 'FDD / FRD', tdd: 'TDD' };
const TYPES: DeliveryDocumentType[] = ['brd', 'frd', 'tdd'];
const BUILT_IN = 'built-in';

export default function StudioPage() {
  const apiKey = useApiKey();
  const source = useGraphSource();
  const [projectId, setProjectId] = usePersistentState('eih.studio.project', '');
  const [params] = useSearchParams();
  const [type, setType] = usePersistentState<DeliveryDocumentType>('eih.studio.type', TYPES.find((t) => t === params.get('type')) ?? 'frd');
  /** Template picked by hand; empty follows the rules. */
  const [picked, setPicked] = useState('');
  const [signPicked, setSignPicked] = useState('');
  const [level, setLevel] = usePersistentState<DigestLevel>('eih.studio.level', 'standard');
  const [busy, setBusy] = useState('');
  const [progress, setProgress] = useState<{ done: number; total: number; label: string } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [run, setRun] = useState<DocRun | null>(null);
  const [reviewer, setReviewer] = useState('');
  const [role, setRole] = useState<DeliveryApprovalRole>('business-owner');
  const [comment, setComment] = useState('');
  const [text, setText] = useState('');
  const [dirty, setDirty] = useState(false);
  const [view, setView] = useState<'edit' | 'preview'>('preview');
  const [instruction, setInstruction] = useState('');
  const [undoStack, setUndoStack] = useState<string[]>([]);
  const abort = useRef<AbortController | null>(null);

  const projects = useLiveQuery(() => db.projects.orderBy('name').toArray(), [], []);
  const docs = useLiveQuery(() => (projectId ? db.deliveryDocuments.where('projectId').equals(projectId).toArray() : Promise.resolve([] as DeliveryDocument[])), [projectId], [] as DeliveryDocument[]);
  const doc = docs.find((d) => d.type === type);
  const fddDoc = docs.find((d) => d.type === 'frd');
  const approvals = useLiveQuery(() => (doc ? db.deliveryApprovals.where('documentId').equals(doc.id).sortBy('createdAt') : Promise.resolve([] as DeliveryApproval[])), [doc?.id], [] as DeliveryApproval[]);
  const requiredRoles = useLiveQuery(getRequiredRoles, [], [] as DeliveryApprovalRole[]);
  const signedOff = approvedRoles(approvals, doc?.version ?? 0);
  const waitingFor = missingRoles(requiredRoles, signedOff).map((r) => DEFAULT_APPROVAL_MATRIX.find((m) => m.role === r)?.label ?? r);
  const toggleRole = (r: DeliveryApprovalRole) => {
    const next = requiredRoles.includes(r) ? requiredRoles.filter((x) => x !== r) : [...requiredRoles, r];
    if (next.length) void setRequiredRoles(next);
  };
  const versions = useLiveQuery(() => (doc ? db.deliveryDocumentVersions.where('documentId').equals(doc.id).sortBy('version').then((v) => v.reverse()) : Promise.resolve([] as DeliveryDocumentVersion[])), [doc?.id, doc?.version], [] as DeliveryDocumentVersion[]);
  const reqs = useLiveQuery(() => (projectId ? db.requirements.where('projectId').equals(projectId).toArray() : Promise.resolve([] as Requirement[])), [projectId], [] as Requirement[]);
  const stories = useLiveQuery(() => (projectId ? db.deliveryStories.where('projectId').equals(projectId).toArray() : Promise.resolve([] as DeliveryStory[])), [projectId], [] as DeliveryStory[]);
  const rtm = useLiveQuery(() => (projectId ? buildRtm(projectId) : Promise.resolve([] as RequirementTrace[])), [projectId], [] as RequirementTrace[]);
  const project = projects?.find((p) => p.id === projectId);

  const choices = useLiveQuery(() => resolveFor(type, project), [type, project?.id, project?.teamId, project?.applicationIds?.join()]);
  const signChoices = useLiveQuery(() => resolveFor('signoff', project), [project?.id, project?.teamId, project?.applicationIds?.join()]);
  const idOf = (c: TemplateChoice) => c.use.id || BUILT_IN;
  const chosen = choices && (choices.choices.find((c) => idOf(c) === picked) ?? choices.auto);
  const signWith = signChoices && (signChoices.choices.find((c) => idOf(c) === signPicked) ?? signChoices.auto ?? signChoices.clash[0]);
  const outdated = useLiveQuery(() => (doc ? isOutdated(doc) : false), [doc?.id, doc?.template?.version], false);
  const live = useLiveQuery(() => (doc && project ? loadLive(doc, project) : undefined), [doc?.id, doc?.version, doc?.status, doc?.updatedAt, project?.updatedAt]);
  const sections = useMemo(() => (doc?.template?.sections ?? []), [doc]);
  /** Approvals, versions and details filled in as they are now. */
  const shown = useMemo(() => (live && text.includes('{{') ? showLive(text, sections, live) : text), [live, text, sections]);
  const ready = useMemo(() => readiness(text, sections), [text, sections]);

  // Show what is stored whenever the project, document type or stored version changes.
  useEffect(() => { setText(doc?.content ?? ''); setDirty(false); setUndoStack([]); }, [doc?.id, doc?.version, projectId, type]);
  useEffect(() => { setRun(null); setPicked(''); setSignPicked(''); }, [projectId, type]);

  const headings = useMemo(() => text.split('\n').filter((x) => /^#{1,3} /.test(x)).join('\n'), [text]);
  const cancel = () => abort.current?.abort();
  const working = busy !== '';

  const guard = async (label: string, fn: (signal: AbortSignal) => Promise<void>) => {
    setBusy(label);
    setError('');
    setNotice('');
    const controller = new AbortController();
    abort.current = controller;
    try {
      await fn(controller.signal);
    } catch (err) {
      if (isGeminiError(err) && err.code === 'ABORTED') setNotice('Cancelled. Nothing was changed.');
      else setError(describeError(err));
    } finally {
      setBusy('');
      setProgress(null);
      abort.current = null;
    }
  };

  /** The app's own FDD and TDD have their own writers. Everything else goes through the template. */
  const ownWriter = !!chosen && !chosen.use.id && type !== 'brd';
  const generate = () => {
    if (!project || !source || !chosen) return;
    void guard('generate', async (signal) => {
      const use = chosen.use;
      const futureFlow = await latestFlow(project.id);
      const input = { project, requirements: reqs, stories, source, futureFlow, level };
      const step = (done: number, total: number, label: string) => setProgress({ done, total, label });
      const result = !ownWriter
        ? await generateWithTemplate({ template: use, kind: type, input, more: await gatherMore(project), fdd: fddDoc?.content ?? '', ai: !!apiKey }, step, signal)
        : type === 'frd' ? await generateFdd(input, step, signal) : await generateTdd(input, fddDoc?.content ?? '', DEFAULT_TDD_TITLES.map((t) => `# ${t}`).join('\n'), signal);
      const d = doc ?? await createDocument(project.id, type, `${project.name} - ${type.toUpperCase()}`);
      await db.transaction('rw', [db.deliveryDocuments, db.deliveryDocumentVersions], async () => {
        if (d.content) await db.deliveryDocumentVersions.add({ id: newId(), documentId: d.id, version: d.version, content: d.content, note: 'Before regeneration', createdAt: nowIso() });
        await db.deliveryDocuments.update(d.id, { content: result.markdown, version: d.version + 1, updatedAt: nowIso(), status: 'draft', generatedAt: nowIso(), templateId: use.id, template: ownWriter ? undefined : use });
      });
      setRun(result);
      setNotice(result.model
        ? `Generated with ${result.model}: ${result.tokens.prompt.toLocaleString()} input and ${result.tokens.output.toLocaleString()} output tokens.${type !== 'frd' || futureFlow ? '' : ' No future-state flow exists yet, so the model drew the process.'}`
        : 'Filled in from your records.');
    });
  };

  const makeStories = () => {
    if (!projectId) return;
    void guard('stories', async (signal) => {
      const approved = reqs.filter((r) => r.status === 'approved');
      if (!approved.length) throw new Error('Approve at least one requirement in the project backlog first. Stories are written from approved requirements only.');
      const covered = new Set(stories.flatMap((s) => s.requirementIds));
      const todo = approved.filter((r) => !covered.has(r.id));
      if (!todo.length) { setNotice('Every approved requirement already has a story.'); return; }
      const out = await generateStories(todo, stories, signal);
      const saved = await saveGeneratedStories(projectId, out.drafts);
      setNotice(`The AI wrote ${saved.created} stor${saved.created === 1 ? 'y' : 'ies'} for ${todo.length} requirement${todo.length === 1 ? '' : 's'}${saved.skipped ? `; ${saved.skipped} skipped as duplicates` : ''}${out.ignored ? `; ${out.ignored} unusable item${out.ignored === 1 ? '' : 's'} ignored` : ''}.`);
    });
  };

  const revise = () => {
    if (!instruction.trim() || !text.trim()) return;
    void guard('revise', async (signal) => {
      const r = await reviseDocument(text, instruction, signal);
      if (!r.applied.length) { setNotice(r.note || `No section was changed.${r.skipped.length ? ` Skipped: ${r.skipped.slice(0, 2).join('; ')}.` : ''}`); return; }
      setUndoStack((s) => [...s.slice(-9), text]);
      setText(r.markdown);
      setDirty(true);
      setInstruction('');
      setNotice(`Changed ${r.applied.length} section${r.applied.length === 1 ? '' : 's'}: ${r.applied.slice(0, 4).join(', ')}${r.applied.length > 4 ? '…' : ''}. ${r.tokens.prompt != null ? `${r.tokens.prompt} input and ${r.tokens.output ?? 0} output tokens. ` : ''}${r.skipped.length ? `${r.skipped.length} skipped. ` : ''}Save a version to keep it.`);
    });
  };

  const save = async () => {
    if (!doc) return;
    await saveDocumentVersion(doc.id, text, 'Manual save');
    setDirty(false);
    setNotice('Saved as a new version.');
  };

  const downloadDocx = () => {
    if (!project || !text.trim() || !live) return;
    void guard('docx', async () => saveFile(await toWord(text, templateOf(doc, type), live), `${slug(project.name)}-${type}.docx`, DOCX));
  };
  const downloadSignoff = () => {
    if (!project || !source || !live || !signWith) return;
    void guard('docx', async () => {
      const page = await fillFromRecords(signWith.use, type, project, source);
      saveFile(await toWord(page.markdown, signWith.use, live), `${slug(project.name)}-${type}-sign-off.docx`, DOCX);
    });
  };

  const exportRtm = () =>
    downloadBlob(new Blob([`# Requirements Traceability Matrix\n\n| Requirement | Story | Design Component | Document | Test Cases |\n|---|---|---|---|---|\n${rtm.map((x) => `|${esc(reqs.find((r) => r.id === x.requirementId)?.title ?? x.requirementId)}|${esc(stories.find((s) => s.id === x.storyId)?.title ?? 'not documented')}|${esc(x.designComponentId || 'not documented')}|${esc(x.documentId || 'not documented')}|${x.testCaseIds.length}|`).join('\n')}`], { type: 'text/markdown' }), `${slug(project?.name ?? 'project')}-rtm.md`);

  if (!projects) return <PageSkeleton />;

  return (
    <div>
      <PageHeader title="Document Studio" description="Write, revise, approve and download delivery documents in the format your organisation uses." />
      <div className="card mb-4 flex flex-wrap items-end gap-3">
        <label className="text-sm">Project
          <select className="input mt-1 block min-w-64" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
            <option value="">Select a project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="text-sm">Document
          <select className="input mt-1 block" value={type} onChange={(e) => setType(e.target.value as DeliveryDocumentType)}>
            {TYPES.map((t) => <option key={t} value={t}>{LABEL[t]}</option>)}
          </select>
        </label>
        {project && choices && (
          <label className="text-sm">Template
            <select className="input mt-1 block max-w-72" value={chosen ? idOf(chosen) : ''} onChange={(e) => setPicked(e.target.value)}>
              {!chosen && <option value="">Choose a template</option>}
              {choices.choices.map((c) => <option key={idOf(c)} value={idOf(c)}>{c.use.id ? `${c.use.name} (${c.where})` : c.use.name}</option>)}
            </select>
          </label>
        )}
        <label className="text-sm">Detail sent to the AI
          <select className="input mt-1 block" value={level} onChange={(e) => setLevel(e.target.value as DigestLevel)}>
            {(Object.keys(DIGEST_LABEL) as DigestLevel[]).map((l) => <option key={l} value={l}>{DIGEST_LABEL[l]}</option>)}
          </select>
        </label>
        {working && busy !== 'docx' ? (
          <button type="button" className="btn btn-secondary" onClick={cancel}><Loader2 size={15} className="animate-spin" aria-hidden />Cancel</button>
        ) : (
          <>
            <button type="button" className="btn btn-secondary" disabled={!projectId || !apiKey || working} onClick={makeStories}><Users size={15} aria-hidden />Write user stories</button>
            <button type="button" className="btn btn-primary" disabled={!projectId || !chosen || (ownWriter && !apiKey) || working || !source} onClick={generate}>
              {doc?.content ? <RefreshCw size={15} aria-hidden /> : <FileText size={15} aria-hidden />}{doc?.content ? 'Regenerate' : 'Generate'}
            </button>
          </>
        )}
        <button type="button" className="btn btn-secondary" disabled={!doc || !dirty || working} onClick={() => void save()}>Save version</button>
        <button type="button" className="btn btn-secondary" disabled={!text.trim() || working || !live} onClick={downloadDocx}><Download size={15} aria-hidden />Word</button>
        <button type="button" className="btn btn-secondary" disabled={!text.trim()} onClick={() => downloadBlob(new Blob([shown], { type: 'text/markdown' }), `${slug(project?.name ?? 'project')}-${type}.md`)}><Download size={15} aria-hidden />Markdown</button>
        <button type="button" className="btn btn-secondary" disabled={!projectId} onClick={exportRtm}><Table2 size={15} aria-hidden />RTM</button>
        <PublishButton doc={doc} text={shown} unsaved={dirty} />
      </div>
      {!apiKey && <p className="mb-4 text-body-md text-on-surface-variant">{project && chosen && !ownWriter ? 'No AI key is set. The document is filled from your records, and sections written by AI are left for you.' : 'Unlock or configure AI in Settings to generate and revise. Editing, versions, approval and downloads work without it.'}</p>}
      {project && choices && !choices.auto && !picked && <p role="status" className="mb-4 rounded border border-warning/40 bg-warning-container p-3 text-body-md text-warning">{choices.clash.map((c) => c.where).join(' and ')} have their own templates. Choose which one this document follows.</p>}
      {doc?.template && project && <p className="mb-4 text-body-md text-on-surface-variant">Written with {doc.template.id ? <Link to={`/templates/${doc.template.id}`} className="underline">{doc.template.name}, version {doc.template.version}</Link> : `the ${doc.template.name}`}.{outdated && ' The template has changed since. Regenerate to use the new version.'}</p>}
      {progress && (
        <div role="status" className="mb-4 rounded border border-outline-variant bg-surface-low p-3 text-body-md">
          <div className="mb-2 flex justify-between"><span>{progress.label}</span><span className="tabular-nums">{progress.done} of {progress.total}</span></div>
          <div className="h-1.5 overflow-hidden rounded bg-surface-container"><div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%` }} /></div>
        </div>
      )}
      {notice && <p role="status" className="mb-4 rounded border border-outline-variant bg-surface-low p-3 text-body-md">{notice}</p>}
      {run?.notes.map((n) => <p key={n} className="mb-2 text-body-md text-on-surface-variant">{n}</p>)}
      {run && run.missing.length > 0 && (
        <details className="mb-4 rounded border border-outline-variant">
          <summary className="cursor-pointer px-4 py-2 text-body-md font-medium">{run.missing.length} section{run.missing.length === 1 ? '' : 's'} had no supporting information</summary>
          <ul className="list-disc space-y-1 border-t border-outline-variant py-3 pl-8 pr-4 text-body-md text-on-surface-variant">{run.missing.map((m) => <li key={m}>{m}</li>)}</ul>
        </details>
      )}
      {error && <div role="alert" className="mb-4 rounded border border-error bg-error-container p-3 text-body-md text-error">{error}</div>}

      {!project ? <EmptyState icon={FileText} title="Pick a project to start" description="Documents are generated from a project's linked applications, requirements and approvals. Choose one above, or create a project first." /> : (
        <div className="grid gap-4 xl:grid-cols-[1fr_320px]">
          <section className="card space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="group" aria-label="View" className="flex rounded border border-outline-variant">
                {(['preview', 'edit'] as const).map((v) => (
                  <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={`px-3 py-1.5 text-body-md first:rounded-l last:rounded-r ${view === v ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:bg-surface-container'}`}>{v === 'edit' ? 'Edit Markdown' : 'Preview'}</button>
                ))}
              </div>
              {undoStack.length > 0 && <button type="button" className="btn btn-secondary px-3 py-1.5" onClick={() => { const prev = undoStack[undoStack.length - 1]; setUndoStack((s) => s.slice(0, -1)); setText(prev); setDirty(true); }}>Undo last AI change</button>}
            </div>
            {view === 'edit' || !text.trim() ? (
              <textarea aria-label="Document Markdown" className="min-h-[640px] w-full border-0 bg-transparent font-mono text-sm outline-none" value={text} onChange={(e) => { setText(e.target.value); setDirty(true); }} placeholder={`Generate a ${LABEL[type]} or write Markdown here.`} />
            ) : (
              <div className="max-h-[75dvh] overflow-auto rounded border border-outline-variant bg-surface-lowest p-5"><MarkdownPreview markdown={shown} /></div>
            )}
            {view === 'edit' && /\{\{(approvals|versions|details)\}\}/.test(text) && <p className="text-label-md font-normal text-on-surface-variant">Lines such as {'{{approvals}}'} fill themselves in. Leave them where they are.</p>}
            <form className="flex flex-wrap items-end gap-2 border-t border-outline-variant pt-3" onSubmit={(e) => { e.preventDefault(); revise(); }}>
              <div className="min-w-[240px] flex-1">
                <label htmlFor="doc-instruction" className="field-label">Ask AI to change this document</label>
                <input id="doc-instruction" className="input" maxLength={800} value={instruction} onChange={(e) => setInstruction(e.target.value)} disabled={!apiKey || !text.trim()} placeholder="e.g. Add a rule that payments above 10,000 need a second approver" />
              </div>
              <button type="submit" className="btn btn-primary" disabled={!apiKey || !instruction.trim() || !text.trim() || working}>{busy === 'revise' ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Sparkles size={15} aria-hidden />}Revise</button>
            </form>
          </section>
          <aside className="space-y-4">
            {text.trim() && (ready.empty.length > 0 || ready.byAi.length > 0) && (
              <section className="card" aria-label="Check before you send it">
                <h2 className="font-semibold">Check before you send it</h2>
                {ready.empty.length > 0 && <><p className="mt-2 text-sm font-medium text-error">Required, but empty</p><ul className="list-disc pl-5 text-sm">{ready.empty.map((x) => <li key={x}>{x}</li>)}</ul></>}
                {ready.byAi.length > 0 && <details className="mt-2 text-sm"><summary className="cursor-pointer">{ready.byAi.length === 1 ? '1 section was written by AI' : `${ready.byAi.length} sections were written by AI`}</summary><ul className="mt-1 list-disc pl-5">{ready.byAi.map((x) => <li key={x}>{x}</li>)}</ul></details>}
              </section>
            )}
            <section className="card">
              <h2 className="font-semibold">Approval</h2>
              <p className="mt-2 text-sm">Status: {doc?.status ?? 'draft'}{dirty ? ' (unsaved edits)' : ''}</p>
              <details className="mt-2 text-sm">
                <summary className="cursor-pointer">Needs sign-off from {requiredRoles.length} {requiredRoles.length === 1 ? 'role' : 'roles'}</summary>
                {DEFAULT_APPROVAL_MATRIX.map((r) => (
                  <label key={r.role} className="mt-1 flex items-center gap-2">
                    <input type="checkbox" checked={requiredRoles.includes(r.role)} disabled={requiredRoles.length === 1 && requiredRoles.includes(r.role)} onChange={() => toggleRole(r.role)} />
                    {r.label}
                  </label>
                ))}
              </details>
              {doc?.status === 'in-review' && waitingFor.length > 0 && <p className="mt-2 text-xs">Waiting for: {waitingFor.join(', ')}</p>}
              {doc?.status === 'draft' && <button type="button" className="btn btn-primary mt-3 w-full" disabled={dirty} onClick={() => void submitDocument(doc.id)}>Submit for approval</button>}
              {doc?.status === 'draft' && dirty && <p className="mt-1 text-xs text-on-surface-variant">Save a version before submitting.</p>}
              {doc?.status === 'in-review' && (
                <>
                  <select aria-label="Approver role" className="input mt-3 w-full" value={role} onChange={(e) => setRole(e.target.value as DeliveryApprovalRole)}>
                    {DEFAULT_APPROVAL_MATRIX.map((r) => <option key={r.role} value={r.role}>{r.label}</option>)}
                  </select>
                  <input aria-label="Reviewer name" className="input mt-2 w-full" placeholder="Reviewer name" value={reviewer} onChange={(e) => setReviewer(e.target.value)} />
                  <textarea aria-label="Comment" className="input mt-2 w-full" placeholder="Comment" value={comment} onChange={(e) => setComment(e.target.value)} />
                  <div className="mt-2 flex gap-2">
                    <button type="button" className="btn btn-primary" onClick={() => void decideDocument(doc.id, role, reviewer, 'approved', comment).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not record the decision.'))}><CheckCircle2 size={14} aria-hidden />Approve</button>
                    <button type="button" className="btn btn-secondary" onClick={() => void decideDocument(doc.id, role, reviewer, 'rejected', comment).catch((e: unknown) => setError(e instanceof Error ? e.message : 'Could not record the decision.'))}><XCircle size={14} aria-hidden />Reject</button>
                  </div>
                </>
              )}
              {approvals.map((a) => <p key={a.id} className="mt-2 border-t pt-2 text-xs">{a.role}: {a.decision}, {a.approverName || 'system'}<br />{a.comment}</p>)}
              {doc && signWith && (
                <div className="mt-3 border-t pt-3">
                  {signChoices.choices.length > 1 && <label className="mb-2 block text-sm">Sign-off format<select className="input mt-1" value={idOf(signWith)} onChange={(e) => setSignPicked(e.target.value)}>{signChoices.choices.map((c) => <option key={idOf(c)} value={idOf(c)}>{c.use.id ? `${c.use.name} (${c.where})` : c.use.name}</option>)}</select></label>}
                  <button type="button" className="btn btn-secondary w-full" disabled={working || !live || !source} onClick={downloadSignoff}><Download size={15} aria-hidden />Sign-off page</button>
                </div>
              )}
            </section>
            <section className="card">
              <h2 className="flex items-center gap-2 font-semibold"><History size={15} aria-hidden />Version history</h2>
              {versions.length === 0 && <p className="mt-2 text-xs text-on-surface-variant">No earlier versions.</p>}
              {versions.map((v) => (
                <div key={v.id} className="mt-2 flex items-center justify-between gap-2 border-t pt-2 text-xs">
                  <span>v{v.version} · {v.note}</span>
                  {doc && <button type="button" className="underline" onClick={() => void restoreDocumentVersion(doc.id, v.id)}>Restore</button>}
                </div>
              ))}
            </section>
            <section className="card"><h2 className="font-semibold">Outline</h2><pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap text-xs">{headings || 'No document yet.'}</pre></section>
            <section className="card"><h2 className="font-semibold">Traceability</h2><p className="mt-1 text-sm">{rtm.length} trace record(s)</p><p className="text-xs text-on-surface-variant">Stories: {stories.length} · Requirements: {reqs.length}</p></section>
          </aside>
        </div>
      )}
    </div>
  );
}
