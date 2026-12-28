/**
 * Sign-in for the shared team workspace (Supabase Auth over plain HTTPS, no extra library).
 * The refresh token is encrypted in the vault; the access token stays in memory and is renewed when it is about to end.
 */
import { deleteVault, getKey, getVaultSnapshot, saveKey, unlock } from '@/lib/vault';

export type Role = 'viewer' | 'editor' | 'approver' | 'admin';
export const ROLE_LABEL: Record<Role, string> = { viewer: 'Viewer', editor: 'Editor', approver: 'Approver', admin: 'Admin' };

export interface Workspace {
  id: string;
  name: string;
  role: Role;
}

export interface TeamConfig {
  url: string;
  anonKey: string;
  email: string;
  /** Set once this browser shares its data with a workspace. */
  workspace: Workspace | null;
}

const STORE = 'dna.team';
const PKCE = 'dna.team.pkce';
const EMPTY: TeamConfig = { url: '', anonKey: '', email: '', workspace: null };

export class TeamError extends Error {
  constructor(message: string, readonly kind: 'auth' | 'offline' | 'denied' | 'other' = 'other') {
    super(message);
    this.name = 'TeamError';
  }
}

let config: TeamConfig = read();
let access: { token: string; until: number } | null = null;
const listeners = new Set<() => void>();

function read(): TeamConfig {
  try {
    return { ...EMPTY, ...(JSON.parse(localStorage.getItem(STORE) ?? '{}') as Partial<TeamConfig>) };
  } catch {
    return EMPTY;
  }
}

function write(patch: Partial<TeamConfig>): void {
  config = { ...config, ...patch };
  try {
    localStorage.setItem(STORE, JSON.stringify(config));
  } catch {
    /* private browsing: the session lasts until the tab closes */
  }
  listeners.forEach((l) => l());
}

export const getTeamConfig = () => config;
export const isTeamConnected = () => !!config.workspace;
export const isSignedIn = () => !!config.url && getVaultSnapshot('team').hasVault;
export function subscribeTeam(fn: () => void): () => void {
  listeners.add(fn);
  const other = (e: StorageEvent) => {
    if (e.key !== STORE) return;
    config = read();
    fn();
  };
  window.addEventListener('storage', other);
  return () => {
    listeners.delete(fn);
    window.removeEventListener('storage', other);
  };
}
export const setWorkspace = (workspace: Workspace | null) => write({ workspace });

export function setTeamServer(url: string, anonKey: string): void {
  const clean = url.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^/]+$/i.test(clean) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) throw new TeamError('Enter the project address, for example https://abcd.supabase.co');
  const key = anonKey.trim();
  if (!key) throw new TeamError('Enter the publishable (anon) key.');
  // The service key skips every permission check, so it must never sit in a browser.
  if (key.startsWith('sb_secret_') || roleInKey(key) === 'service_role') throw new TeamError('That is the secret service key. Use the publishable (anon) key instead, and replace the secret key if you shared it.');
  write({ url: clean, anonKey: key });
}

function roleInKey(key: string): string {
  try {
    return (JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as { role?: string }).role ?? '';
  } catch {
    return '';
  }
}

interface Session {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  user?: { email?: string };
}

async function post<T>(path: string, body: unknown, token = config.anonKey): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${config.url}${path}`, {
      method: 'POST', headers: { apikey: config.anonKey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new TeamError('The team workspace could not be reached. Your changes are safe in this browser and will be sent later.', 'offline');
  }
  const text = await res.text();
  let data: { msg?: string; message?: string; error_description?: string } & Record<string, unknown> = {};
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    /* not JSON: handled below */
  }
  if (res.ok) return data as T;
  const message = data?.msg ?? data?.error_description ?? data?.message ?? `The team workspace answered with an error (${res.status}).`;
  throw new TeamError(message, res.status === 401 ? 'auth' : res.status === 403 || res.status === 400 ? 'denied' : res.status >= 500 || res.status === 429 ? 'offline' : 'other');
}

async function keep(s: Session): Promise<void> {
  if (!s.access_token || !s.refresh_token) throw new TeamError('The sign-in did not complete. Try again.', 'auth');
  access = { token: s.access_token, until: Date.now() + ((s.expires_in ?? 3600) - 60) * 1000 };
  await saveKey(s.refresh_token, 'device', undefined, 'team', 6);
  write({ email: s.user?.email ?? config.email });
}

export async function signIn(email: string, password: string): Promise<void> {
  await keep(await post<Session>('/auth/v1/token?grant_type=password', { email: email.trim(), password }));
}

/** Returns false when the person must first confirm their address from the email they were sent. */
export async function signUp(email: string, password: string): Promise<boolean> {
  const s = await post<Session>(`/auth/v1/signup?redirect_to=${encodeURIComponent(here())}`, { email: email.trim(), password });
  if (!s.access_token) return false;
  await keep(s);
  return true;
}

const here = () => window.location.origin + window.location.pathname;
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function challenge(): Promise<string> {
  const verifier = b64url(crypto.getRandomValues(new Uint8Array(48)));
  sessionStorage.setItem(PKCE, verifier);
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

/** Leaves the page for Microsoft or Google; `finishSignIn` completes it on return. */
export async function signInWith(provider: 'azure' | 'google'): Promise<void> {
  const q = new URLSearchParams({ provider, redirect_to: here(), code_challenge: await challenge(), code_challenge_method: 's256', ...(provider === 'azure' ? { scopes: 'email' } : {}) });
  window.location.assign(`${config.url}/auth/v1/authorize?${q}`);
}

/** Company single sign-on (SAML), found by email domain. */
export async function signInWithSso(domain: string): Promise<void> {
  const clean = domain.trim().toLowerCase().replace(/^.*@/, '');
  const { url } = await post<{ url?: string }>('/auth/v1/sso', { domain: clean, redirect_to: here(), skip_http_redirect: true, code_challenge: await challenge(), code_challenge_method: 's256' });
  if (!url || !/^https:\/\//i.test(url)) throw new TeamError(`Single sign-on is not set up for ${clean}.`);
  window.location.assign(url);
}

/** Call once at start-up. Returns a message when a sign-in just finished or failed. */
export async function finishSignIn(): Promise<{ ok: boolean; message: string } | null> {
  const q = new URLSearchParams(window.location.search);
  const code = q.get('code');
  const failed = q.get('error_description');
  if (!code && !failed) return null;
  const verifier = sessionStorage.getItem(PKCE);
  sessionStorage.removeItem(PKCE);
  window.history.replaceState(null, '', here() + (window.location.hash.startsWith('#/') ? window.location.hash : '#/team'));
  if (failed) return { ok: false, message: failed };
  if (!verifier || !config.url) return null;
  try {
    await keep(await post<Session>('/auth/v1/token?grant_type=pkce', { auth_code: code, code_verifier: verifier }));
    return { ok: true, message: `Signed in as ${config.email}.` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : 'The sign-in failed.' };
  }
}

async function renew(): Promise<string> {
  // Another tab may have renewed meanwhile, which replaces the stored token, so read it again inside the lock.
  const work = async () => {
    if (access && access.until > Date.now()) return access.token;
    await unlock(undefined, 'team').catch(() => { throw new TeamError('Sign in again.', 'auth'); });
    try {
      await keep(await post<Session>('/auth/v1/token?grant_type=refresh_token', { refresh_token: getKey('team') }));
    } catch (e) {
      if (e instanceof TeamError && e.kind === 'denied') throw new TeamError('Your session has ended. Sign in again.', 'auth');
      throw e;
    }
    return access!.token;
  };
  return navigator.locks ? navigator.locks.request('dna-team-renew', work) : work();
}

let renewing: Promise<string> | null = null;
export async function accessToken(): Promise<string> {
  if (access && access.until > Date.now()) return access.token;
  if (!isSignedIn()) throw new TeamError('Sign in first.', 'auth');
  renewing ??= renew().finally(() => { renewing = null; });
  return renewing;
}

export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  try {
    return await post<T>(`/rest/v1/rpc/${fn}`, args, await accessToken());
  } catch (e) {
    if (!(e instanceof TeamError) || e.kind !== 'auth' || !access) throw e;
    access = null; // ended early, for example after a password change: renew once
    return post<T>(`/rest/v1/rpc/${fn}`, args, await accessToken());
  }
}

export async function signOut(): Promise<void> {
  const token = access?.token;
  access = null;
  await deleteVault('team');
  write({ email: '', workspace: null });
  if (token) await post('/auth/v1/logout?scope=local', {}, token).catch(() => undefined);
}
