/**
 * Hooks on every table. They keep the change history, queue changes for the team workspace, and refuse edits
 * from people with view-only access, whichever screen the change came from.
 * Entries are written after the change commits, so a rolled-back change leaves no trace.
 */
import Dexie, { type Transaction } from 'dexie';
import type { ChangeEntry, OutboxEntry } from './types';

/** Private to one person or one browser: never logged, never shared. */
export const PRIVATE_TABLES = new Set(['changeLog', 'settings', 'assistantTasks', 'aiUsage', 'timings', 'outbox', 'syncRevisions']);
export const MAX_CHANGES = 3000;

export class ReadOnlyError extends Error {
  constructor() {
    super('You have view access to this workspace, so changes are not saved. Ask an admin for edit access.');
    this.name = 'ReadOnlyError';
  }
  /** Dexie appends this to its own message, which already says the same thing. */
  toString() {
    return '';
  }
}

let actor: ChangeEntry['actor'] = 'you';
let sharing = false;
let readOnly = false;
let onQueued: () => void = () => undefined;

/** Runs a write with its changes attributed to the Assistant. */
export async function asAssistant<T>(run: () => Promise<T>): Promise<T> {
  actor = 'assistant';
  try {
    return await run();
  } finally {
    actor = 'you';
  }
}

const silent = new WeakSet<Transaction>();

/**
 * Call first inside a transaction that replaces data in bulk (restoring a backup, applying changes from the server).
 * Only that transaction is exempt, so an edit the person makes at the same moment is still recorded and shared.
 */
export function silenceTransaction(): void {
  const current = Dexie.currentTransaction as Transaction | null;
  if (current) silent.add(current);
}

/** Records changed in the last instant whose outbox entry is still being written. */
const settling = new Map<string, number>();
export const isSettling = (key: string) => settling.has(key);

/** Set by the team workspace: whether changes are queued for the server, and whether this person may edit. */
export function setSharing(on: boolean, viewOnly: boolean, queued: () => void = () => undefined): void {
  sharing = on;
  readOnly = on && viewOnly;
  onQueued = queued;
}

export const isReadOnly = () => readOnly;

export function labelOf(record: Record<string, unknown>): string {
  for (const key of ['name', 'title', 'scenario', 'originalName', 'fileName', 'path', 'role']) {
    const v = record[key];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 120);
  }
  return String(record.id ?? '');
}

export const syncKey = (table: string, id: string) => `${table}|${id}`;

export function installChangeLog(db: Dexie): void {
  const pending = new WeakMap<Transaction, { log: ChangeEntry[]; out: OutboxEntry[] }>();

  const release = (entries: OutboxEntry[]) => {
    for (const { key } of entries.splice(0)) {
      const left = (settling.get(key) ?? 1) - 1;
      if (left > 0) settling.set(key, left);
      else settling.delete(key);
    }
  };

  const queue = (trans: Transaction, table: string, action: ChangeEntry['action'], record: Record<string, unknown>, fields: string[] = []) => {
    if (silent.has(trans)) return;
    if (readOnly) throw new ReadOnlyError();
    let batch = pending.get(trans);
    if (!batch) {
      const mine: { log: ChangeEntry[]; out: OutboxEntry[] } = { log: [], out: [] };
      batch = mine;
      pending.set(trans, mine);
      trans.on('complete', () => {
        // Bookkeeping: failing to write it must never break the change itself.
        void Dexie.ignoreTransaction(async () => {
          await db.table('changeLog').bulkAdd(mine.log);
          if (mine.out.length) {
            await db.table('outbox').bulkPut(mine.out);
            onQueued();
          }
        })
          .catch(() => undefined)
          .finally(() => release(mine.out));
      });
      trans.on('abort', () => release(mine.out));
      trans.on('error', () => release(mine.out));
    }
    const at = new Date().toISOString();
    const recordId = String(record.id ?? '');
    batch.log.push({ id: crypto.randomUUID(), at, table, recordId, action, label: labelOf(record), fields, actor });
    if (sharing) {
      const key = syncKey(table, recordId);
      batch.out.push({ key, table, recordId, at });
      settling.set(key, (settling.get(key) ?? 0) + 1);
    }
  };

  for (const table of db.tables) {
    if (PRIVATE_TABLES.has(table.name)) continue;
    const name = table.name;
    table.hook('creating', (_key, obj, trans) => queue(trans, name, 'created', obj as Record<string, unknown>));
    table.hook('updating', (mods, _key, obj, trans) => {
      const fields = Object.keys(mods as object).filter((f) => f !== 'updatedAt');
      if (fields.length) queue(trans, name, 'updated', obj as Record<string, unknown>, fields);
    });
    table.hook('deleting', (_key, obj, trans) => queue(trans, name, 'deleted', (obj ?? {}) as Record<string, unknown>));
  }
}
