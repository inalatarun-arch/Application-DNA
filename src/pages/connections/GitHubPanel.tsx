import { useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { CheckCheck, ExternalLink, GitCommitHorizontal, Link2, Loader2, RefreshCw, Trash2 } from 'lucide-react';
import { db } from '@/db/db';
import EmptyState from '@/components/ui/EmptyState';
import StatusBadge from '@/components/ui/StatusBadge';
import { useVault } from '@/components/useVault';
import { suggestFiles, type CodeSuggestion } from '@/lib/codeMatch';
import { formatDateTime } from '@/lib/format';
import { useListMotion } from '@/lib/motion';
import { plural } from '@/lib/plural';
import { toast } from '@/lib/toast';
import {
  checkLinks, codeUrl, commitUrl, forgetGitHubToken, isStale, linkCode, listBuilds, listFiles, markReviewed, outcomeOf, parseRepo, recordBuild, rememberRepo, repoInfo, saveGitHubToken, savedRepos,
  type GitHubBuild, type RepoInfo,
} from '@/services/github';

export default function GitHubPanel() {
  const vault = useVault('github');
  const [token, setToken] = useState('');
  const [address, setAddress] = useState(savedRepos()[0] ?? '');
  const [appId, setAppId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [info, setInfo] = useState<RepoInfo | null>(null);
  const [files, setFiles] = useState<string[]>([]);
  const [chosen, setChosen] = useState<Record<string, boolean>>({});
  const [suggestions, setSuggestions] = useState<CodeSuggestion[] | null>(null);
  const [builds, setBuilds] = useState<GitHubBuild[] | null>(null);
  const [projectId, setProjectId] = useState('');
  const list = useRef<HTMLUListElement>(null);

  const apps = useLiveQuery(() => db.applications.orderBy('name').toArray(), []);
  const projects = useLiveQuery(() => db.projects.orderBy('name').toArray(), []);
  const components = useLiveQuery(() => db.technicalComponents.toArray(), []);
  const links = useLiveQuery(() => db.codeLinks.toArray(), []);
  const componentOf = useMemo(() => new Map((components ?? []).map((c) => [c.id, c])), [components]);
  const sorted = [...(links ?? [])].sort((a, b) => Number(isStale(b)) - Number(isStale(a)) || a.path.localeCompare(b.path));
  useListMotion(list, sorted.map((l) => `${l.id}${isStale(l)}`).join());

  const run = async (name: string, work: () => Promise<void>) => {
    setBusy(name);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'GitHub could not be read.');
    } finally {
      setBusy('');
    }
  };

  const open = async () => {
    const found = await repoInfo(parseRepo(address));
    rememberRepo(found.repo);
    setInfo(found);
    return found;
  };

  const match = () => run('match', async () => {
    const found = await open();
    const { paths, cut } = await listFiles(found.repo, found.branch);
    const linked = new Set((links ?? []).filter((l) => l.repo === found.repo).map((l) => l.componentId));
    const wanted = (components ?? []).filter((c) => (!appId || c.applicationId === appId) && !linked.has(c.id));
    const out = suggestFiles(wanted, paths);
    setFiles(paths);
    setSuggestions(out);
    setChosen(Object.fromEntries(out.map((s) => [s.componentId, s.score >= 0.8])));
    if (cut) setError('This repository is very large, so GitHub sent only part of its file list.');
  });

  const link = () => run('link', async () => {
    const picked = (suggestions ?? []).filter((s) => chosen[s.componentId]);
    for (const s of picked) {
      const c = componentOf.get(s.componentId);
      if (c && info) await linkCode(c, info, s.path);
    }
    toast(`${plural(picked.length, 'component')} linked to code.`);
    setSuggestions(null);
  });

  const check = () => run('check', async () => {
    const { changed, missing } = await checkLinks(links ?? [], (n) => setBusy(`check ${n}`));
    toast(`${changed ? `${plural(changed, 'file')} changed since the last check.` : 'No linked file has changed.'}${missing ? ` ${plural(missing, 'file')} no longer exist.` : ''}`);
  });

  const count = Object.values(chosen).filter(Boolean).length;
  return (
    <div className="space-y-4">
      <section className="card">
        <h2 className="text-headline-md">Repository</h2>
        <p className="mt-1 max-w-2xl text-body-md text-on-surface-variant">Link documented components to the files that implement them. When a file changes, the component shows up in Alerts. This only reads from GitHub.</p>
        <div className="mt-4 grid gap-4 md:grid-cols-2">
          <div><label htmlFor="gh-repo" className="field-label">Repository</label><input id="gh-repo" className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="owner/name or a GitHub address" /></div>
          <div>
            <label htmlFor="gh-app" className="field-label">Match components from</label>
            <select id="gh-app" className="input" value={appId} onChange={(e) => setAppId(e.target.value)}><option value="">All applications</option>{apps?.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary" disabled={!address.trim() || !!busy} onClick={() => void match()}>{busy === 'match' ? <Loader2 size={15} aria-hidden className="animate-spin" /> : <Link2 size={15} aria-hidden />}Find matching files</button>
          <button type="button" className="btn btn-secondary" disabled={!address.trim() || !!busy} onClick={() => void run('builds', async () => setBuilds(await listBuilds((await open()).repo)))}>{busy === 'builds' ? <Loader2 size={15} aria-hidden className="animate-spin" /> : <GitCommitHorizontal size={15} aria-hidden />}Show builds</button>
        </div>
        {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}

        <details className="mt-5">
          <summary className="cursor-pointer text-body-md">Access token {vault.hasVault ? '(saved)' : '(only for private repositories)'}</summary>
          <p className="mt-2 max-w-2xl text-body-md text-on-surface-variant">Public repositories work without one. For a private one, create a fine-grained token on GitHub that can read Contents, Metadata and Actions, and nothing else. It is stored encrypted in this browser and sent only to GitHub.</p>
          {vault.hasVault ? (
            <button type="button" className="btn btn-secondary btn-sm mt-3" onClick={() => void forgetGitHubToken()}>Remove token</button>
          ) : (
            <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); void run('token', async () => { await saveGitHubToken(token); setToken(''); toast('GitHub token saved.'); }); }}>
              <input type="password" autoComplete="off" aria-label="GitHub token" className="input max-w-sm" value={token} onChange={(e) => setToken(e.target.value)} />
              <button type="submit" className="btn btn-secondary" disabled={!token.trim()}>Save token</button>
            </form>
          )}
        </details>
      </section>

      {suggestions && (
        <section className="card" aria-label="Suggested matches">
          <h2 className="text-headline-md">{suggestions.length ? `${plural(suggestions.length, 'possible match', 'possible matches')}` : 'No matches found'}</h2>
          <p className="mt-1 text-body-md text-on-surface-variant">{suggestions.length ? 'Matched by name. Untick any that are wrong, or correct the path.' : 'No file name resembles a component that is not linked yet. You can still link a file from the component\'s own page.'}</p>
          <ul className="mt-3 max-h-96 divide-y divide-outline-variant overflow-y-auto">
            {suggestions.map((s) => (
              <li key={s.componentId} className="grid items-center gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
                <label className="flex min-w-0 items-center gap-2"><input type="checkbox" checked={!!chosen[s.componentId]} onChange={(e) => setChosen((c) => ({ ...c, [s.componentId]: e.target.checked }))} /><span className="truncate font-medium">{componentOf.get(s.componentId)?.name}</span></label>
                <input className="input py-1 font-mono text-code" list="gh-files" aria-label={`File for ${componentOf.get(s.componentId)?.name}`} value={s.path} onChange={(e) => setSuggestions((xs) => xs!.map((x) => (x.componentId === s.componentId ? { ...x, path: e.target.value } : x)))} />
              </li>
            ))}
          </ul>
          <datalist id="gh-files">{files.slice(0, 2000).map((f) => <option key={f} value={f} />)}</datalist>
          <div className="mt-4 flex gap-2">
            {suggestions.length > 0 && <button type="button" className="btn btn-primary" disabled={!count || !!busy} onClick={() => void link()}>{busy === 'link' && <Loader2 size={15} aria-hidden className="animate-spin" />}Link {plural(count, 'component')}</button>}
            <button type="button" className="btn btn-secondary" onClick={() => setSuggestions(null)}>Close</button>
          </div>
        </section>
      )}

      {builds && (
        <section className="card" aria-label="Builds">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-headline-md">Recent builds of {info?.repo}</h2>
            <label className="flex items-center gap-2 text-body-md">Record against<select className="input w-auto" value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">Choose a project</option>{projects?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
          </div>
          {builds.length === 0 && <p className="mt-3 text-body-md text-on-surface-variant">This repository has no builds.</p>}
          <ul className="mt-3 divide-y divide-outline-variant">
            {builds.map((b) => {
              const o = outcomeOf(b);
              return (
                <li key={b.id} className="flex flex-wrap items-center gap-3 py-2">
                  <StatusBadge status={o === 'running' ? 'in-progress' : o === 'other' ? 'draft' : o} label={o === 'running' ? 'Running' : o === 'other' ? b.conclusion ?? 'Unknown' : o === 'passed' ? 'Passed' : 'Failed'} />
                  <span className="min-w-0 flex-1 basis-48"><span className="block truncate">{b.name}: {b.display_title}</span><span className="block text-label-md font-normal text-on-surface-variant">{b.head_branch}, {formatDateTime(b.created_at)}</span></span>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!projectId} onClick={() => void recordBuild(projectId, info!.repo, b).then(() => toast('Build recorded. It now shows under Testing, Release.'))}>Record</button>
                  <a className="icon-btn" href={b.html_url} target="_blank" rel="noreferrer" aria-label="Open on GitHub"><ExternalLink size={15} aria-hidden /></a>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {links?.length === 0 ? (
        <EmptyState icon={Link2} title="No code linked yet" description="Enter a repository above and pick which files belong to which components." />
      ) : (
        <section className="card" aria-label="Linked code">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-headline-md">Linked code</h2>
            <button type="button" className="btn btn-secondary" disabled={!!busy || !links?.length} onClick={() => void check()}><RefreshCw size={15} aria-hidden className={busy.startsWith('check') ? 'animate-spin' : ''} />{busy.startsWith('check ') ? `Checked ${busy.slice(6)} of ${links?.length}` : 'Check for changes'}</button>
          </div>
          <ul ref={list} className="mt-3 divide-y divide-outline-variant">
            {sorted.map((l) => {
              const c = componentOf.get(l.componentId);
              const stale = isStale(l);
              return (
                <li key={l.id} data-flip-id={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-3">
                  <span className="min-w-0 flex-1 basis-64">
                    {c ? <Link to={`/applications/${l.applicationId}/technical/${l.componentId}`} className="font-medium hover:underline">{c.name}</Link> : <span className="text-on-surface-variant">Component deleted</span>}
                    <a href={codeUrl(l)} target="_blank" rel="noreferrer" className="block truncate font-mono text-code text-on-surface-variant hover:underline">{l.repo}/{l.path}</a>
                    <a href={commitUrl(l.repo, l.commitSha)} target="_blank" rel="noreferrer" className="block truncate text-label-md font-normal text-on-surface-variant hover:underline">{l.commitMessage}, {formatDateTime(l.commitAt)}</a>
                  </span>
                  <StatusBadge status={stale ? 'in-review' : 'approved'} label={stale ? 'Code changed' : 'Up to date'} />
                  {stale && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void markReviewed(l)}><CheckCheck size={14} aria-hidden />Documentation is right</button>}
                  <button type="button" className="icon-btn" aria-label={`Unlink ${l.path}`} onClick={() => void db.codeLinks.delete(l.id)}><Trash2 size={14} aria-hidden /></button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
