import { useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { getTeamConfig, subscribeTeam } from '@/services/teamSession';
import { getSyncState, subscribeSync } from '@/services/teamSync';

/** The team workspace as the screens see it: who is signed in, where, and whether changes have been sent. */
export function useTeam() {
  const config = useSyncExternalStore(subscribeTeam, getTeamConfig);
  const sync = useSyncExternalStore(subscribeSync, getSyncState);
  const waiting = useLiveQuery(() => db.outbox.count(), [], 0);
  return { config, sync, waiting, canEdit: config.workspace?.role !== 'viewer' };
}
