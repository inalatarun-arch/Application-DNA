import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCheck, Link2, Loader2, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import type { TechnicalComponent } from '@/db/types';
import Section from '@/components/ui/Section';
import StatusBadge from '@/components/ui/StatusBadge';
import { formatDateTime } from '@/lib/format';
import { toast } from '@/lib/toast';
import { checkLinks, codeUrl, commitUrl, isStale, linkCode, markReviewed, parseRepo, rememberRepo, repoInfo, savedRepos } from '@/services/github';

/** The files behind one component, and whether they changed since someone last checked this page. */
export default function CodeSection({ component }: { component: TechnicalComponent }) {
  const links = useLiveQuery(() => db.codeLinks.where('componentId').equals(component.id).toArray(), [component.id], []);
  const [repo, setRepo] = useState(savedRepos()[0] ?? '');
  const [path, setPath] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'GitHub could not be read.');
    } finally {
      setBusy(false);
    }
  };
  const add = () => run(async () => {
    const info = await repoInfo(parseRepo(repo));
    await linkCode(component, info, path.trim().replace(/^\/+/, ''));
    rememberRepo(info.repo);
    setPath('');
  });
  return (
    <Section title="Code" description="Link the files that implement this. You are told when they change, so this page does not go out of date unnoticed.">
      {links.length > 0 && (
        <ul className="divide-y divide-outline-variant">
          {links.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-3 py-2.5 first:pt-0">
              <span className="min-w-0 flex-1 basis-64">
                <a href={codeUrl(l)} target="_blank" rel="noreferrer" className="block truncate font-mono text-code hover:underline">{l.path}</a>
                <a href={commitUrl(l.repo, l.commitSha)} target="_blank" rel="noreferrer" className="block truncate text-label-md font-normal text-on-surface-variant hover:underline">{l.commitMessage}, {formatDateTime(l.commitAt)}</a>
              </span>
              <StatusBadge status={isStale(l) ? 'in-review' : 'approved'} label={isStale(l) ? 'Code changed' : 'Up to date'} />
              {isStale(l) && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void markReviewed(l)}><CheckCheck size={14} aria-hidden />Documentation is right</button>}
              <button type="button" className="icon-btn" aria-label={`Unlink ${l.path}`} onClick={() => void db.codeLinks.delete(l.id)}><Trash2 size={14} aria-hidden /></button>
            </li>
          ))}
        </ul>
      )}
      <form className="grid items-end gap-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <div><label htmlFor="cs-repo" className="field-label">Repository</label><input id="cs-repo" className="input" value={repo} onChange={(e) => setRepo(e.target.value)} placeholder="owner/name" /></div>
        <div><label htmlFor="cs-path" className="field-label">File</label><input id="cs-path" className="input font-mono text-code" value={path} onChange={(e) => setPath(e.target.value)} placeholder="src/invoices/approve.ts" /></div>
        <div className="flex gap-2">
          <button type="submit" className="btn btn-secondary" disabled={busy || !repo.trim() || !path.trim()}>{busy ? <Loader2 size={15} aria-hidden className="animate-spin" /> : <Link2 size={15} aria-hidden />}Link</button>
          {links.length > 0 && <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void run(async () => { const { changed } = await checkLinks(links); toast(changed ? 'The code changed. Compare it with this page.' : 'No change since the last check.'); })}>Check now</button>}
        </div>
      </form>
      {error && <p role="alert" className="rounded bg-error-container px-3 py-2 text-error">{error}</p>}
    </Section>
  );
}
