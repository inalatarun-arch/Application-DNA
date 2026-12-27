/**
 * Change history. Database hooks record every create, update and delete, whichever screen made it.
 * Entries are written after the change commits, so a rolled-back change leaves no trace.
 */
import Dexie, { type Transaction } from 'dexie';
import type { ChangeEntry } from './types';

const UNTRACKED = new Set(['changeLog', 'settings', 'assistantTasks']);
export const MAX_CHANGES = 3000;

let actor: ChangeEntry['actor'] = 'you';
let paused = 0;

/** Runs a write with its changes attributed to the Assistant. */
export async function asAssistant<T>(run: () => Promise<T>): Promise<T> {
  actor = 'assistant';
  try {
    return await run();
  } finally {
    actor = 'you';
  }
}

/** For bulk replacement such as restoring a backup, where a per-record history would be noise. */
export async function withoutChangeLog<T>(run: () => Promise<T>): Promise<T> {
  paused++;
  try {
    return await run();
  } finally {
    paused--;
  }
}

export function labelOf(record: Record<string, unknown>): string {
  for (const key of ['name', 'title', 'scenario', 'originalName', 'fileName', 'role']) {
    const v = record[key];
    if (typeof v === 'string' && v.trim()) return v.trim().slice(0, 120);
  }
  return String(record.id ?? '');
}

export function installChangeLog(db: Dexie): void {
  const pending = new WeakMap<Transaction, ChangeEntry[]>();

  const queue = (trans: Transaction, table: string, action: ChangeEntry['action'], record: Record<string, unknown>, fields: string[] = []) => {
    if (paused) return;
    let list = pending.get(trans);
    if (!list) {
      const batch: ChangeEntry[] = [];
      list = batch;
      pending.set(trans, batch);
      trans.on('complete', () => {
        // History is a convenience: failing to write it must never break the change itself.
        void Dexie.ignoreTransaction(() => db.table('changeLog').bulkAdd(batch)).catch(() => undefined);
      });
    }
    list.push({ id: crypto.randomUUID(), at: new Date().toISOString(), table, recordId: String(record.id ?? ''), action, label: labelOf(record), fields, actor });
  };

  for (const table of db.tables) {
    if (UNTRACKED.has(table.name)) continue;
    const name = table.name;
    table.hook('creating', (_key, obj, trans) => queue(trans, name, 'created', obj as Record<string, unknown>));
    table.hook('updating', (mods, _key, obj, trans) => {
      const fields = Object.keys(mods as object).filter((f) => f !== 'updatedAt');
      if (fields.length) queue(trans, name, 'updated', obj as Record<string, unknown>, fields);
    });
    table.hook('deleting', (_key, obj, trans) => queue(trans, name, 'deleted', (obj ?? {}) as Record<string, unknown>));
  }
}
