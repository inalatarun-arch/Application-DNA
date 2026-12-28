import { useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Loader2, LogOut, RefreshCw } from 'lucide-react';
import { db } from '@/db/db';
import PageHeader from '@/components/ui/PageHeader';
import StatusBadge from '@/components/ui/StatusBadge';
import { useVault } from '@/components/useVault';
import { useTeam } from '@/hooks/useTeam';
import { useEnter, useListMotion } from '@/lib/motion';
import { plural } from '@/lib/plural';
import { kindOf } from '@/lib/recordKinds';
import { toast } from '@/lib/toast';
import { ROLE_LABEL, rpc, setTeamServer, signIn, signInWith, signInWithSso, signOut, signUp, type Workspace } from '@/services/teamSession';
import { countLocal, dismissIssue, getIssues, joinWorkspace, leaveWorkspace, restoreMine, syncNow } from '@/services/teamSync';
import AdminPanel from './AdminPanel';
import TeamHistory from './TeamHistory';

const GUIDE = 'https://github.com/inalatarun-arch/Application-DNA/blob/main/backend/README.md';
const say = (e: unknown) => (e instanceof Error ? e.message : 'That did not work. Try again.');

function ServerStep() {
  const [url, setUrl] = useState('');
  const [key, setKey] = useState('');
  const [error, setError] = useState('');
  return (
    <form className="card max-w-2xl" onSubmit={(e) => { e.preventDefault(); try { setTeamServer(url, key); } catch (err) { setError(say(err)); } }}>
      <h2 className="text-headline-md">Connect a team server</h2>
      <p className="mt-1 text-body-md text-on-surface-variant">Your data lives only in this browser today. A team server lets several people work on the same data, with roles. It runs on a Supabase project you or your company own. <a href={GUIDE} target="_blank" rel="noreferrer" className="underline">Setup steps</a></p>
      <div className="mt-4 space-y-4">
        <div><label htmlFor="ts-url" className="field-label">Project address</label><input id="ts-url" className="input" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://abcd.supabase.co" /></div>
        <div><label htmlFor="ts-key" className="field-label">Publishable (anon) key</label><input id="ts-key" className="input font-mono text-code" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /><p className="field-hint">This key is meant to be public. Never paste the secret or service key here.</p></div>
      </div>
      {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
      <button type="submit" className="btn btn-primary mt-4" disabled={!url.trim() || !key.trim()}>Continue</button>
    </form>
  );
}

function SignInStep({ server, after }: { server: string; after?: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [joining, setJoining] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [sent, setSent] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (e) {
      setError(say(e));
    } finally {
      setBusy(false);
    }
  };
  if (sent) return <div className="card max-w-md"><h2 className="text-headline-md">Check your email</h2><p className="mt-1 text-body-md text-on-surface-variant">Open the link we sent to {email} to confirm your address, then sign in here.</p><button type="button" className="btn btn-secondary mt-4" onClick={() => { setSent(false); setJoining(false); }}>Back to sign in</button></div>;
  return (
    <div className="card max-w-md">
      <h2 className="text-headline-md">{joining ? 'Create your account' : 'Sign in'}</h2>
      <div className="mt-4 grid gap-2">
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(() => signInWith('azure'))}>Continue with Microsoft</button>
        <button type="button" className="btn btn-secondary" disabled={busy} onClick={() => void run(() => signInWith('google'))}>Continue with Google</button>
      </div>
      <form className="mt-5 space-y-4 border-t border-outline-variant pt-5" onSubmit={(e) => { e.preventDefault(); void run(async () => { if (!joining) await signIn(email, password); else if (!(await signUp(email, password))) { setSent(true); return; } after?.(); }); }}>
        <div><label htmlFor="si-email" className="field-label">Email</label><input id="si-email" className="input" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></div>
        <div><label htmlFor="si-pass" className="field-label">Password</label><input id="si-pass" className="input" type="password" autoComplete={joining ? 'new-password' : 'current-password'} minLength={joining ? 8 : undefined} required value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        {error && <p role="alert" className="rounded bg-error-container px-3 py-2 text-error">{error}</p>}
        <button type="submit" className="btn btn-primary w-full" disabled={busy}>{busy && <Loader2 size={15} aria-hidden className="animate-spin" />}{joining ? 'Create account' : 'Sign in'}</button>
      </form>
      <div className="mt-4 flex flex-wrap justify-between gap-2 text-body-md">
        <button type="button" className="underline" onClick={() => { setJoining((j) => !j); setError(''); }}>{joining ? 'I already have an account' : 'Create an account'}</button>
        <button type="button" className="underline disabled:no-underline disabled:opacity-60" disabled={!email.includes('@') || busy} title="Enter your work email first" onClick={() => void run(() => signInWithSso(email))}>Use company single sign-on</button>
      </div>
      <p className="mt-4 truncate text-label-md font-normal text-on-surface-variant">Server: {server}</p>
    </div>
  );
}

function ChooseStep({ email }: { email: string }) {
  const [spaces, setSpaces] = useState<Workspace[] | null>(null);
  const [picked, setPicked] = useState<Workspace | null>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const local = useLiveQuery(countLocal, []);
  const load = useCallback(() => { rpc<Workspace[]>('my_workspaces').then(setSpaces).catch((e) => setError(say(e))); }, []);
  useEffect(load, [load]);
  const join = async (ws: Workspace, mode: 'upload' | 'replace') => {
    setBusy(true);
    setError('');
    try {
      await joinWorkspace(ws, mode);
    } catch (e) {
      setError(say(e));
    } finally {
      setBusy(false);
    }
  };
  if (picked) {
    const viewer = picked.role === 'viewer';
    return (
      <div className="card max-w-2xl">
        <h2 className="text-headline-md">Open {picked.name}</h2>
        <p className="mt-1 text-body-md text-on-surface-variant">This browser holds {plural(local ?? 0, 'record')}. What should happen to them?</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {!viewer && <button type="button" className="rounded-lg border border-outline-variant p-4 text-left transition-colors hover:border-primary/60 disabled:opacity-50" disabled={busy} onClick={() => void join(picked, 'upload')}><span className="block font-semibold">Share them with the team</span><span className="mt-1 block text-body-md text-on-surface-variant">Everyone in {picked.name} will see them, together with what is already there.</span></button>}
          <button type="button" className="rounded-lg border border-outline-variant p-4 text-left transition-colors hover:border-primary/60 disabled:opacity-50" disabled={busy} onClick={() => void join(picked, 'replace')}><span className="block font-semibold">Remove them and use the team&apos;s data</span><span className="mt-1 block text-body-md text-on-surface-variant">{local ? 'Export a backup in Settings first if you want to keep them.' : 'Nothing is lost: this browser is empty.'}</span></button>
        </div>
        {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
        <button type="button" className="btn btn-secondary mt-4" disabled={busy} onClick={() => setPicked(null)}>Back</button>
      </div>
    );
  }
  return (
    <div className="grid max-w-4xl items-start gap-4 md:grid-cols-2">
      <section className="card">
        <h2 className="text-headline-md">Your workspaces</h2>
        {!spaces && !error && <p role="status" className="mt-2 text-body-md text-on-surface-variant">Loading</p>}
        {spaces?.length === 0 && <p className="mt-2 text-body-md text-on-surface-variant">None yet. If someone invited you, check that they used {email}.</p>}
        <ul className="mt-3 space-y-2">{spaces?.map((w) => <li key={w.id}><button type="button" className="flex w-full items-center justify-between gap-3 rounded border border-outline-variant px-3 py-2.5 text-left transition-colors hover:border-primary/60" onClick={() => setPicked(w)}><span className="truncate font-medium">{w.name}</span><StatusBadge status="draft" label={ROLE_LABEL[w.role]} /></button></li>)}</ul>
        {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
        <button type="button" className="btn btn-secondary btn-sm mt-4" onClick={() => { setError(''); load(); }}>Refresh</button>
      </section>
      <form className="card" onSubmit={(e) => { e.preventDefault(); setError(''); rpc<Workspace>('create_workspace', { p_name: name }).then((w) => { setName(''); load(); setPicked(w); }).catch((err) => setError(say(err))); }}>
        <h2 className="text-headline-md">New workspace</h2>
        <p className="mt-1 text-body-md text-on-surface-variant">You become its admin and can invite people.</p>
        <label htmlFor="ws-new" className="field-label mt-4">Name</label>
        <input id="ws-new" className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit" className="btn btn-primary mt-4" disabled={!name.trim()}>Create workspace</button>
      </form>
    </div>
  );
}

function Issues() {
  const issues = useLiveQuery(getIssues, [], []);
  const ref = useRef<HTMLUListElement>(null);
  useListMotion(ref, issues.map((i) => i.id).join());
  if (!issues.length) return null;
  return (
    <section className="card border-warning/50" aria-label="Changes that were not saved">
      <h2 className="text-headline-md">{plural(issues.length, 'change')} did not reach the team</h2>
      <ul ref={ref} className="mt-3 divide-y divide-outline-variant">
        {issues.map((i) => (
          <li key={i.id} data-flip-id={i.id} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1 basis-64"><span className="block break-words font-medium">{kindOf(i.table)}: {i.label}</span><span className="block text-body-md text-on-surface-variant">{i.reason}</span></span>
            {i.mine && <button type="button" className="btn btn-secondary btn-sm" onClick={() => void restoreMine(i).then(() => toast('Your version is back and will be sent to the team.'))}>Use my version</button>}
            <button type="button" className="btn btn-ghost" onClick={() => void dismissIssue(i.id)}>Dismiss</button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Connected() {
  const { config, sync, waiting } = useTeam();
  const [leaving, setLeaving] = useState(false);
  const ws = config.workspace!;
  return (
    <div className="space-y-4">
      <section className="card">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-headline-md">{ws.name}</h2>
            <p className="mt-1 text-body-md text-on-surface-variant">Signed in as {config.email}. Your role: {ROLE_LABEL[ws.role]}.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-secondary" disabled={sync.phase === 'syncing'} onClick={() => void syncNow()}><RefreshCw size={15} aria-hidden className={sync.phase === 'syncing' ? 'animate-spin' : ''} />Sync now</button>
            <button type="button" className="btn btn-secondary" onClick={() => setLeaving((l) => !l)}><LogOut size={15} aria-hidden />Leave</button>
          </div>
        </div>
        <p role="status" className="mt-3 text-body-md">
          {sync.phase === 'offline' || sync.phase === 'error' || sync.phase === 'signed-out' ? <span className="text-warning">{sync.message}</span> : waiting ? `${plural(waiting, 'change')} on the way to the team.` : sync.lastAt ? `Everything is shared. Last checked ${new Date(sync.lastAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.` : 'Connecting to the team.'}
        </p>
        {leaving && (
          <div className="mt-4 rounded border border-outline-variant p-4">
            <p className="font-semibold">Stop sharing in this browser?</p>
            <p className="mt-1 text-body-md text-on-surface-variant">You stay a member and can come back.{waiting ? ` ${plural(waiting, 'change')} not sent yet will be lost for the team.` : ''}</p>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => void leaveWorkspace(false).then(signOut)}>Leave and remove the data here</button>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void leaveWorkspace(true).then(signOut)}>Leave and keep a private copy</button>
              <button type="button" className="btn btn-ghost" onClick={() => setLeaving(false)}>Cancel</button>
            </div>
          </div>
        )}
      </section>
      {sync.phase === 'signed-out' && <SignInStep server={config.url} after={() => void syncNow()} />}
      <Issues />
      {ws.role === 'admin' && <AdminPanel orgId={ws.id} me={config.email} />}
      <TeamHistory orgId={ws.id} />
    </div>
  );
}

export default function TeamPage() {
  const { config } = useTeam();
  const session = useVault('team');
  const step = config.workspace ? 'open' : !config.url ? 'server' : !session.hasVault ? 'signin' : 'choose';
  const ref = useRef<HTMLDivElement>(null);
  useEnter(ref, step);
  const records = useLiveQuery(() => db.applications.count(), []);
  return (
    <div>
      <PageHeader title="Team" description={config.workspace ? 'Who works here, what they may do, and what they changed.' : 'Work on the same data with other people. Until you connect, everything stays in this browser.'} />
      <div ref={ref}>
        {step === 'open' && <Connected />}
        {step === 'server' && <ServerStep />}
        {step === 'signin' && <SignInStep server={config.url} />}
        {step === 'choose' && <ChooseStep email={config.email} />}
        {(step === 'signin' || step === 'choose') && (
          <p className="mt-4 flex gap-4 text-body-md text-on-surface-variant">
            {step === 'choose' && <button type="button" className="underline" onClick={() => void signOut()}>Sign out {config.email}</button>}
            {step === 'signin' && records !== undefined && <button type="button" className="underline" onClick={() => { localStorage.removeItem('dna.team'); window.location.reload(); }}>Use a different server</button>}
          </p>
        )}
      </div>
    </div>
  );
}
