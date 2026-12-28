import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, FileUp, Loader2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { db, newId, nowIso } from '@/db/db';
import { MAX_TEMPLATE_BYTES, resolveFor } from '@/db/templates';
import type { Project, TemplateColumn } from '@/db/types';
import { useTeam } from '@/hooks/useTeam';
import { titleKey } from '@/lib/templates/model';
import { toast } from '@/lib/toast';
import { downloadTests } from '@/services/documentExport';
import ColumnEditor from '@/pages/templates/ColumnEditor';
import type { SheetOutline } from '@/lib/sheetTemplate';

interface Incoming { name: string; bytes: Uint8Array; outline: SheetOutline; columns: TemplateColumn[] }

/** Test cases out to, and in from, the team's own spreadsheet. */
export default function TestSheets({ projects }: { projects: Project[] }) {
  const { canEdit } = useTeam();
  const [projectId, setProjectId] = useState('');
  const [picked, setPicked] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [incoming, setIncoming] = useState<Incoming | null>(null);
  const project = projects.find((p) => p.id === projectId) ?? projects[0];
  const options = useLiveQuery(() => resolveFor('testcases', project), [project?.id, project?.teamId, project?.applicationIds?.join()]);
  const count = useLiveQuery(() => (project ? db.testCases.where('projectId').equals(project.id).count() : 0), [project?.id], 0);
  const chosen = options && (options.choices.find((c) => (c.use.id || 'built-in') === picked) ?? options.auto);
  if (!project) return null;

  const run = async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try { await fn(); } catch (e) { setError(e instanceof Error ? e.message : 'That did not work.'); } finally { setBusy(''); }
  };
  const read = (file: File | undefined) => file && run('read', async () => {
    if (file.size > MAX_TEMPLATE_BYTES) throw new Error('The file is larger than 5 MB. Split it into smaller files.');
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { readSheetTemplate } = await import('@/lib/sheetTemplate');
    const outline = readSheetTemplate(bytes);
    // Titles the team already matched in its template keep that match.
    const known = new Map((chosen?.use.columns ?? []).map((c) => [titleKey(c.title), c.field]));
    setIncoming({ name: file.name, bytes, outline, columns: outline.columns.map((c) => ({ ...c, field: known.get(titleKey(c.title)) ?? c.field })) });
  });

  return (
    <section className="card" aria-label="Test case spreadsheet">
      <h2 className="text-headline-md">Spreadsheet</h2>
      <p className="mt-1 text-body-md text-on-surface-variant">Download a project&apos;s test cases in your own Excel format, or bring in cases you already have.</p>
      <div className="mt-4 flex flex-wrap items-end gap-3">
        <div><label htmlFor="ts-project" className="field-label">Project</label><select id="ts-project" className="input w-56" value={project.id} onChange={(e) => { setProjectId(e.target.value); setPicked(''); }}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></div>
        {options && (
          <div><label htmlFor="ts-template" className="field-label">Format</label>
            <select id="ts-template" className="input w-64" value={chosen ? chosen.use.id || 'built-in' : ''} onChange={(e) => setPicked(e.target.value)}>
              {!chosen && <option value="">Choose a format</option>}
              {options.choices.map((c) => <option key={c.use.id || 'built-in'} value={c.use.id || 'built-in'}>{c.use.id ? `${c.use.name} (${c.where})` : c.use.name}</option>)}
            </select>
          </div>
        )}
        <button type="button" className="btn btn-secondary" disabled={!chosen || !count || !!busy} onClick={() => void run('download', async () => { await downloadTests(chosen!.use, project); })}>{busy === 'download' ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <Download size={15} aria-hidden />}Download Excel</button>
        {canEdit && <label className="btn btn-secondary cursor-pointer focus-within:border-primary">{busy === 'read' ? <Loader2 size={15} className="animate-spin" aria-hidden /> : <FileUp size={15} aria-hidden />}Bring in test cases<input type="file" className="sr-only" accept=".xlsx,.xls,.csv" onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} /></label>}
      </div>
      <p className="field-hint">{count === 1 ? '1 test case' : `${count} test cases`} in this project. Change the format in <Link to="/templates" className="underline">Templates</Link>.</p>
      {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
      {incoming && <BringIn key={incoming.name} incoming={incoming} project={project} onClose={() => setIncoming(null)} />}
    </section>
  );
}

function BringIn({ incoming, project, onClose }: { incoming: Incoming; project: Project; onClose: () => void }) {
  const [columns, setColumns] = useState(incoming.columns);
  const [stepRows, setStepRows] = useState(incoming.outline.layout.stepRows);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const layout = { ...incoming.outline.layout, stepRows };
  const found = useLiveQuery(async () => {
    const { readCases } = await import('@/lib/sheetTemplate');
    const requirements = await db.requirements.where('projectId').equals(project.id).toArray();
    const read = readCases(incoming.bytes, columns, layout, requirements);
    const have = new Set((await db.testCases.where('projectId').equals(project.id).toArray()).map((t) => `${t.code ?? ''}|${t.scenario.trim().toLowerCase()}`));
    const fresh = read.cases.filter((c) => !have.has(`${c.code ?? ''}|${c.scenario.trim().toLowerCase()}`));
    return { fresh, repeated: read.cases.length - fresh.length, skipped: read.skipped };
  }, [columns, stepRows]);
  const mapped = columns.some((c) => c.field === 'scenario');
  const save = async () => {
    if (!found) return;
    setBusy(true);
    try {
      // Kept in the order of the sheet, which is also the order they are downloaded in.
      const start = Date.now();
      await db.testCases.bulkAdd(found.fresh.map((c, i) => { const at = new Date(start + i).toISOString(); return { id: newId(), createdAt: at, updatedAt: nowIso(), projectId: project.id, ...c }; }));
      toast(found.fresh.length === 1 ? '1 test case added.' : `${found.fresh.length} test cases added.`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The test cases were not saved.');
      setBusy(false);
    }
  };
  return (
    <Modal open size="lg" title="Bring in test cases" onClose={onClose} footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={busy || !mapped || !found?.fresh.length} onClick={() => void save()}>{found?.fresh.length ? `Add ${found.fresh.length} test ${found.fresh.length === 1 ? 'case' : 'cases'}` : 'Nothing to add'}</button></>}>
      <p className="text-body-md">From {incoming.name}, into {project.name}. Check that each column goes to the right place.</p>
      <div className="mt-4"><ColumnEditor source="testcases" columns={columns} disabled={false} fixed onChange={setColumns} /></div>
      <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={stepRows} onChange={(e) => setStepRows(e.target.checked)} />One row for each step</label>
      {!mapped ? <p className="mt-4 text-error">Match one column to Scenario.</p> : found && (
        <>
          {(found.repeated > 0 || found.skipped > 0) && <p className="mt-4 text-body-md text-on-surface-variant">{[found.repeated && `${found.repeated} already in this project`, found.skipped && `${found.skipped} ${found.skipped === 1 ? 'row has' : 'rows have'} no scenario`].filter(Boolean).join('. ')}. {found.repeated + found.skipped === 1 ? 'It is' : 'They are'} left out.</p>}
          {found.fresh.length > 0 && (
            <div className="mt-4 rounded border border-outline-variant">
              <ul className="divide-y divide-outline-variant">{found.fresh.slice(0, 4).map((c, i) => <li key={i} className="px-3 py-2"><span className="font-medium">{c.code ? `${c.code}: ` : ''}{c.scenario}</span><span className="block text-label-md font-normal text-on-surface-variant">{c.steps.length} {c.steps.length === 1 ? 'step' : 'steps'}, {c.requirementIds.length ? 'linked to a requirement' : 'no requirement found'}</span></li>)}</ul>
              {found.fresh.length > 4 && <p className="border-t border-outline-variant px-3 py-2 text-body-md text-on-surface-variant">and {found.fresh.length - 4} more</p>}
            </div>
          )}
        </>
      )}
      {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
    </Modal>
  );
}
