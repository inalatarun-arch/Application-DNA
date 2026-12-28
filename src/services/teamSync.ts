/**
 * Keeps this browser and the team workspace in step. The app always works on the local copy, so it stays fast and works
 * offline; changes go out and come in every few seconds. When two people change the same record, whoever saved first
 * wins and the other person's version is kept here so they can put it back.
 */
import Dexie, { type Table } from 'dexie';
import { db, newId, nowIso } from '@/db/db';
import { isSettling, labelOf, PRIVATE_TABLES, setSharing, silenceTransaction, syncKey } from '@/db/changeLog';
import { getSetting, setSetting } from '@/db/settings';
import type { OutboxEntry } from '@/db/types';
import { getTeamConfig, isSignedIn, rpc, setWorkspace, TeamError, type Role, type Workspace } from './teamSession';

const CURSOR = '@cursor';
const ISSUES = 'team.issues';
const EVERY_MS = 15_000;
const MAX_BATCH = 100;
const MAX_BATCH_CHARS = 3_000_000;

export interface SyncIssue {
  id: string;
  at: string;
  table: string;
  recordId: string;
  label: string;
  reason: string;
  /** This person's version, when it can be put back. */
  mine?: Record<string, unknown>;
}

export interface SyncState {
  phase: 'off' | 'idle' | 'syncing' | 'offline' | 'signed-out' | 'error';
  lastAt: number;
  message: string;
}

let state: SyncState = { phase: 'off', lastAt: 0, message: '' };
const listeners = new Set<() => void>();
const set = (patch: Partial<SyncState>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
export const getSyncState = () => state;
export const subscribeSync = (fn: () => void) => {
  listeners.add(fn);
  return () => void listeners.delete(fn);
};

const sharedTables = () => db.tables.filter((t) => !PRIVATE_TABLES.has(t.name));

interface PullRow {
  tbl: string;
  id: string;
  data: Record<string, unknown> | null;
  rev: number;
  deleted: boolean;
}
interface PushResult extends PullRow {
  ok?: boolean;
  conflict?: boolean;
  denied?: boolean;
  code?: 'role' | 'invalid';
  reason?: string;
}

const tableOf = (name: string): Table<Record<string, unknown>, string> | null => (!PRIVATE_TABLES.has(name) && db.tables.some((t) => t.name === name) ? db.table(name) : null);

async function applyRows(rows: PullRow[], cursor?: number): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    silenceTransaction();
    for (const r of rows) {
      const key = syncKey(r.tbl, r.id);
      const table = tableOf(r.tbl);
      // A change waiting here meets the server's version when it is pushed, where the conflict is handled.
      if (!table || isSettling(key) || (cursor !== undefined && (await db.outbox.get(key)))) continue;
      if (r.deleted) await table.delete(r.id);
      else if (r.data && r.data.id === r.id) await table.put(r.data);
      await db.syncRevisions.put({ key, rev: r.rev });
    }
    if (cursor !== undefined) await db.syncRevisions.put({ key: CURSOR, rev: cursor });
  });
}

async function pull(ws: Workspace): Promise<Role> {
  for (;;) {
    const since = (await db.syncRevisions.get(CURSOR))?.rev ?? 0;
    const page = await rpc<{ rows: PullRow[]; next: number; more: boolean; role: Role }>('sync_pull', { p_org: ws.id, p_since: since });
    await applyRows(page.rows, page.next);
    if (!page.more) return page.role;
  }
}

async function noteIssue(issue: Omit<SyncIssue, 'id' | 'at'>): Promise<void> {
  const old = await getSetting<SyncIssue[]>(ISSUES, []);
  await setSetting(ISSUES, [{ ...issue, id: newId(), at: nowIso() }, ...old].slice(0, 50));
}

/** Removes an entry only if the record has not changed again since it was read. */
async function settle(entry: OutboxEntry): Promise<void> {
  await db.transaction('rw', db.outbox, async () => {
    if ((await db.outbox.get(entry.key))?.at === entry.at) await db.outbox.delete(entry.key);
  });
}

async function push(ws: Workspace): Promise<void> {
  for (;;) {
    const waiting = await db.outbox.orderBy('at').limit(MAX_BATCH).toArray();
    if (!waiting.length) return;
    const batch: Array<{ entry: OutboxEntry; change: Record<string, unknown> }> = [];
    let size = 0;
    for (const entry of waiting) {
      const data = await tableOf(entry.table)?.get(entry.recordId);
      const base = (await db.syncRevisions.get(entry.key))?.rev ?? 0;
      if (!data && !base) {
        await settle(entry); // created and deleted before anyone else saw it
        continue;
      }
      const chars = data ? JSON.stringify(data).length : 0;
      if (batch.length && size + chars > MAX_BATCH_CHARS) break;
      size += chars;
      batch.push({ entry, change: { tbl: entry.table, id: entry.recordId, base, ...(data ? { data } : { deleted: true }) } });
    }
    if (!batch.length) continue;
    const results = await rpc<PushResult[]>('sync_push', { p_org: ws.id, p_changes: batch.map((b) => b.change) });
    for (let i = 0; i < batch.length; i++) {
      const { entry, change } = batch[i];
      const r = results[i];
      if (r.ok) {
        await db.syncRevisions.put({ key: entry.key, rev: r.rev });
        await settle(entry);
        continue;
      }
      const mine = change.data as Record<string, unknown> | undefined;
      const label = labelOf(mine ?? r.data ?? { id: r.id });
      await settle(entry);
      if (r.denied && r.code !== 'role') {
        await noteIssue({ table: r.tbl, recordId: r.id, label, reason: `${r.reason} It stays in this browser only.` });
        continue;
      }
      await applyRows([{ tbl: r.tbl, id: r.id, data: r.data ?? null, rev: r.rev, deleted: r.deleted }]);
      await noteIssue({
        table: r.tbl, recordId: r.id, label, mine: r.conflict ? mine : undefined,
        reason: r.conflict ? (r.deleted ? 'Someone deleted this while you were changing it.' : 'Someone saved this before you, so their version is showing.') : r.reason ?? 'Your role does not allow this change.',
      });
    }
  }
}

let running: Promise<void> | null = null;
let again = false;
let timer: ReturnType<typeof setTimeout> | undefined;

async function once(): Promise<void> {
  const ws = getTeamConfig().workspace;
  if (!ws) return;
  if (!isSignedIn()) return set({ phase: 'signed-out', message: 'Sign in again to keep sharing changes.' });
  set({ phase: 'syncing' });
  try {
    const work = async () => {
      const role = await pull(ws);
      if (role !== ws.role) {
        setWorkspace({ ...ws, role });
        setSharing(true, role === 'viewer', soon);
      }
      if (role !== 'viewer') await push(ws);
    };
    // One tab does the work at a time; the others see the results through the shared local database.
    await (navigator.locks ? navigator.locks.request('dna-team-sync', work) : work());
    set({ phase: 'idle', lastAt: Date.now(), message: '' });
  } catch (e) {
    const kind = e instanceof TeamError ? e.kind : 'other';
    set({ phase: kind === 'offline' ? 'offline' : kind === 'auth' ? 'signed-out' : 'error', message: e instanceof Error ? e.message : 'Sharing stopped unexpectedly.' });
  }
}

export function syncNow(): Promise<void> {
  if (running) {
    again = true;
    return running;
  }
  running = (async () => {
    do {
      again = false;
      await once();
    } while (again);
  })().finally(() => { running = null; });
  return running;
}

/** A short pause, so a burst of keystrokes becomes one request. */
function soon(): void {
  clearTimeout(timer);
  timer = setTimeout(() => void syncNow(), 1200);
}

/** Before the first screen: starts capturing changes, and blocks edits for viewers, without talking to the server yet. */
export function prepareSharing(): void {
  const ws = getTeamConfig().workspace;
  if (ws) setSharing(true, ws.role === 'viewer', soon);
}

let started = false;
export function startSync(): void {
  const ws = getTeamConfig().workspace;
  if (!ws) return;
  setSharing(true, ws.role === 'viewer', soon);
  set({ phase: 'idle' });
  void syncNow();
  if (started) return;
  started = true;
  setInterval(() => { if (document.visibilityState === 'visible' && getTeamConfig().workspace) void syncNow(); }, EVERY_MS);
  window.addEventListener('online', () => void syncNow());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') void syncNow(); });
}

async function clearShared(): Promise<void> {
  await db.transaction('rw', db.tables, async () => {
    silenceTransaction();
    for (const t of sharedTables()) await t.clear();
  });
}

export const countLocal = async () => (await Promise.all(sharedTables().map((t) => t.count()))).reduce((a, b) => a + b, 0);

/** Starts sharing. `upload` sends what is in this browser; `replace` swaps it for the team's data. */
export async function joinWorkspace(ws: Workspace, mode: 'upload' | 'replace'): Promise<void> {
  await db.outbox.clear();
  await db.syncRevisions.clear();
  if (mode === 'replace' || ws.role === 'viewer') await clearShared();
  else {
    const at = nowIso();
    for (const t of sharedTables()) {
      const ids = (await t.toCollection().primaryKeys()) as string[];
      await db.outbox.bulkPut(ids.map((recordId) => ({ key: syncKey(t.name, recordId), table: t.name, recordId, at })));
    }
  }
  setWorkspace(ws);
  startSync();
  await syncNow();
}

/** Stops sharing in this browser. The workspace itself is untouched. */
export async function leaveWorkspace(keepCopy: boolean): Promise<void> {
  setWorkspace(null);
  setSharing(false, false);
  await running?.catch(() => undefined);
  await db.outbox.clear();
  await db.syncRevisions.clear();
  await setSetting(ISSUES, []);
  if (!keepCopy) {
    await clearShared();
    await db.changeLog.clear();
  }
  set({ phase: 'off', message: '' });
}

export const getIssues = () => getSetting<SyncIssue[]>(ISSUES, []);
export const dismissIssue = async (id: string) => setSetting(ISSUES, (await getIssues()).filter((i) => i.id !== id));

/** Puts this person's version back on top of the one that won. */
export async function restoreMine(issue: SyncIssue): Promise<void> {
  const table = tableOf(issue.table);
  if (table && issue.mine) await Dexie.ignoreTransaction(() => table.put({ ...issue.mine, updatedAt: nowIso() }));
  await dismissIssue(issue.id);
}
