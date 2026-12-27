import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCircle2, Circle, Download, Upload } from 'lucide-react';
import { db, nowIso } from '@/db/db';
import EmptyState from '@/components/ui/EmptyState';
import { MarkdownPreview } from '@/components/MarkdownPreview';
import { fileBase, saveText } from '@/lib/exporters';
import { matchResults, parseJUnit, releaseChecks, releaseNotes } from '@/lib/release';
import { plural } from '@/lib/plural';
import { cn } from '@/lib/cn';

const MAX_REPORT = 5 * 1024 * 1024;

export default function ReleaseTab() {
  const projects = useLiveQuery(() => db.projects.orderBy('name').toArray(), []);
  const [chosen, setChosen] = useState('');
  const [message, setMessage] = useState('');
  const project = projects?.find((p) => p.id === chosen) ?? projects?.[0];
  const data = useLiveQuery(async () => {
    if (!project) return undefined;
    const of = { projectId: project.id };
    const [requirements, tests, defects, impacts] = await Promise.all([
      db.requirements.where(of).toArray(), db.testCases.where(of).toArray(), db.defects.where(of).toArray(),
      db.artifacts.where(of).filter((a) => a.kind === 'impact-assessment').count(),
    ]);
    return { requirements, tests, defects, hasImpact: impacts > 0 };
  }, [project?.id]);

  if (projects && !projects.length) return <EmptyState icon={CheckCircle2} title="No projects yet" description="Create a project to prepare its release." />;
  if (!project || !data) return null;

  const checks = releaseChecks(data.requirements, data.tests, data.defects, data.hasImpact);
  const notes = releaseNotes(project, data.requirements, data.tests, data.defects, checks, new Date().toLocaleDateString('en-CA'));

  const importResults = async (file: File) => {
    setMessage('');
    if (file.size > MAX_REPORT) return setMessage('That report is larger than 5 MB.');
    const rows = parseJUnit(await file.text());
    if (!rows.length) return setMessage('No test cases found. Choose a JUnit XML report.');
    const { updates, unmatched } = matchResults(rows, data.tests);
    const at = nowIso();
    await db.transaction('rw', [db.testCases], async () => {
      for (const u of updates) await db.testCases.update(u.id, { status: u.status, updatedAt: at });
    });
    const failed = updates.filter((u) => u.status === 'failed').length;
    setMessage(
      `${plural(updates.length, 'test case')} updated (${failed} failed).` +
        (unmatched.length ? ` ${plural(unmatched.length, 'result')} matched no scenario in this project: ${unmatched.slice(0, 5).join('; ')}${unmatched.length > 5 ? '; ...' : ''}` : ''),
    );
  };

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          Project
          <select className="input w-auto" value={project.id} onChange={(e) => { setChosen(e.target.value); setMessage(''); }}>
            {projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <span className="flex-1" />
        <label className="btn btn-secondary cursor-pointer focus-within:outline focus-within:outline-2">
          <Upload size={15} aria-hidden />Import test results
          <input type="file" accept=".xml,text/xml,application/xml" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void importResults(f); }} />
        </label>
        <button type="button" className="btn btn-primary" onClick={() => saveText(`${fileBase(project.name, 'release-notes')}.md`, notes)}><Download size={15} aria-hidden />Download release notes</button>
        {message && <p role="status" className="w-full text-body-md">{message}</p>}
        <p className="w-full text-label-md font-normal text-on-surface-variant">Results are matched to test cases by scenario name. Reports are read in your browser.</p>
      </div>
      <section className="card">
        <h2 className="text-headline-md">{checks.every((c) => c.ok) ? 'Ready to release' : 'Not ready yet'}</h2>
        <ul className="mt-3 space-y-2">
          {checks.map((c) => (
            <li key={c.label} className="flex items-center gap-2">
              {c.ok ? <CheckCircle2 size={17} aria-label="Met" className="shrink-0 text-success" /> : <Circle size={17} aria-label="Not met" className="shrink-0 text-on-surface-variant" />}
              <span className={cn(!c.ok && 'font-medium')}>{c.label}</span>
              <span className="text-label-md font-normal text-on-surface-variant">{c.detail}</span>
            </li>
          ))}
        </ul>
      </section>
      <section className="card">
        <MarkdownPreview markdown={notes} />
      </section>
    </div>
  );
}
