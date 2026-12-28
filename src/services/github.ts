/** Reads GitHub from the browser: files, last commits and builds. Public repositories need no token. It never writes. */
import { db, newId, nowIso } from '@/db/db';
import type { CodeLink, TestRun } from '@/db/types';
import { deleteVault, getKey, getVaultSnapshot, saveKey } from '@/lib/vault';

const API = 'https://api.github.com';
const REPOS_KEY = 'dna.github.repos';

export class GitHubError extends Error {}

const token = () => {
  try {
    return getKey('github');
  } catch {
    return '';
  }
};
export const hasGitHubToken = () => getVaultSnapshot('github').hasVault;
export const saveGitHubToken = (t: string) => saveKey(t, 'device', undefined, 'github', 20);
export const forgetGitHubToken = () => deleteVault('github');

/** Accepts owner/name or any address inside a repository. */
export function parseRepo(raw: string): string {
  const m = /^(?:https?:\/\/(?:www\.)?github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9-]*))\/([A-Za-z0-9._-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(raw.trim());
  if (!m) throw new GitHubError('Enter a repository as owner/name, or paste its GitHub address.');
  return `${m[1]}/${m[2]}`;
}

async function get<T>(path: string, base = API): Promise<T> {
  const t = token();
  let res: Response;
  try {
    res = await fetch(`${base}${path}`, { headers: { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(t ? { Authorization: `Bearer ${t}` } : {}) }, signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new GitHubError('GitHub could not be reached. Check your connection.');
  }
  if (res.ok) return (await res.json()) as T;
  if (res.status === 401) throw new GitHubError('GitHub did not accept the token. It may have expired.');
  if (res.status === 429 || (res.status === 403 && res.headers.get('x-ratelimit-remaining') === '0')) {
    const at = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    throw new GitHubError(`GitHub's hourly limit is used up${at ? ` until ${new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}.${t ? '' : ' Adding a token raises it from 60 to 5,000 requests.'}`);
  }
  if (res.status === 404) throw new GitHubError(t ? 'GitHub could not find that, or the token has no access to it.' : 'GitHub could not find that. A private repository needs a token.');
  throw new GitHubError(`GitHub answered with an error (${res.status}).`);
}

export interface RepoInfo {
  repo: string;
  branch: string;
  private: boolean;
}

export async function repoInfo(repo: string): Promise<RepoInfo> {
  const r = await get<{ full_name: string; default_branch: string; private: boolean }>(`/repos/${repo}`);
  return { repo: r.full_name, branch: r.default_branch, private: r.private };
}

export async function listFiles(repo: string, branch: string): Promise<{ paths: string[]; cut: boolean }> {
  const t = await get<{ tree: Array<{ path: string; type: string }>; truncated: boolean }>(`/repos/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`);
  return { paths: t.tree.filter((x) => x.type === 'blob').map((x) => x.path), cut: t.truncated };
}

interface Commit {
  sha: string;
  commit: { message: string; committer: { date: string } | null };
}
async function lastCommit(repo: string, branch: string, path: string) {
  const [c] = await get<Commit[]>(`/repos/${repo}/commits?sha=${encodeURIComponent(branch)}&path=${encodeURIComponent(path)}&per_page=1`);
  return c ? { sha: c.sha, at: c.commit.committer?.date ?? '', message: c.commit.message.split('\n')[0].slice(0, 200) } : null;
}

export const codeUrl = (l: Pick<CodeLink, 'repo' | 'branch' | 'path'>) => `https://github.com/${l.repo}/blob/${encodeURIComponent(l.branch)}/${l.path.split('/').map(encodeURIComponent).join('/')}`;
export const commitUrl = (repo: string, sha: string) => `https://github.com/${repo}/commit/${sha}`;

/** Links a component to a file. The documentation counts as matching the file as it is now. */
export async function linkCode(component: { id: string; applicationId: string }, info: RepoInfo, path: string): Promise<void> {
  if (await db.codeLinks.where('componentId').equals(component.id).filter((l) => l.repo === info.repo && l.path === path).count()) return;
  const c = await lastCommit(info.repo, info.branch, path);
  if (!c) throw new GitHubError(`${path} has no history on ${info.branch}.`);
  const at = nowIso();
  await db.codeLinks.add({
    id: newId(), createdAt: at, updatedAt: at, componentId: component.id, applicationId: component.applicationId, repo: info.repo, branch: info.branch, path,
    commitSha: c.sha, commitAt: c.at, commitMessage: c.message, checkedAt: at, reviewedSha: c.sha,
  });
}

export const isStale = (l: CodeLink) => l.commitSha !== l.reviewedSha;
export const markReviewed = (l: CodeLink) => db.codeLinks.update(l.id, { reviewedSha: l.commitSha, updatedAt: nowIso() });

/** Looks up the newest commit of every linked file, a few at a time. */
export async function checkLinks(links: CodeLink[], onProgress: (done: number) => void = () => undefined): Promise<{ changed: number; missing: number }> {
  let changed = 0;
  let missing = 0;
  let done = 0;
  const queue = [...links];
  const work = async () => {
    for (let l = queue.shift(); l; l = queue.shift()) {
      const c = await lastCommit(l.repo, l.branch, l.path);
      if (!c) missing++;
      else {
        if (c.sha !== l.commitSha) changed++;
        await db.codeLinks.update(l.id, { commitSha: c.sha, commitAt: c.at, commitMessage: c.message, checkedAt: nowIso(), ...(c.sha !== l.commitSha ? { updatedAt: nowIso() } : {}) });
      }
      onProgress(++done);
    }
  };
  await Promise.all(Array.from({ length: Math.min(4, links.length) }, work));
  return { changed, missing };
}

interface Run {
  id: number;
  name: string | null;
  display_title: string;
  head_sha: string;
  head_branch: string | null;
  status: string;
  conclusion: string | null;
  html_url: string;
  run_started_at?: string;
  created_at: string;
}
export async function listBuilds(repo: string): Promise<Run[]> {
  return (await get<{ workflow_runs: Run[] }>(`/repos/${repo}/actions/runs?per_page=20`)).workflow_runs;
}
export type { Run as GitHubBuild };

export const outcomeOf = (r: Pick<Run, 'status' | 'conclusion'>): TestRun['outcome'] =>
  r.status !== 'completed' ? 'running' : r.conclusion === 'success' ? 'passed' : ['failure', 'timed_out', 'startup_failure'].includes(r.conclusion ?? '') ? 'failed' : 'other';

/** Records a build against a project. Recording it again updates the same entry. */
export async function recordBuild(projectId: string, repo: string, r: Run): Promise<void> {
  const at = nowIso();
  const id = `gh-${projectId}-${r.id}`;
  const old = await db.testRuns.get(id);
  await db.testRuns.put({ id, createdAt: old?.createdAt ?? at, updatedAt: at, projectId, source: 'github', name: `${repo}: ${r.name ?? 'Build'}`, url: r.html_url, commit: r.head_sha, ranAt: r.run_started_at ?? r.created_at, outcome: outcomeOf(r), results: [], unmatched: 0 });
}

export function savedRepos(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(REPOS_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
export function rememberRepo(repo: string): void {
  localStorage.setItem(REPOS_KEY, JSON.stringify([repo, ...savedRepos().filter((r) => r !== repo)].slice(0, 10)));
}
