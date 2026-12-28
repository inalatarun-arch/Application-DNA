import { Link } from 'react-router-dom';
import { Check, CloudOff, RefreshCw, TriangleAlert } from 'lucide-react';
import { useTeam } from '@/hooks/useTeam';
import { cn } from '@/lib/cn';
import { ROLE_LABEL } from '@/services/teamSession';

/** Whether changes have reached the team. Hidden until a team workspace is open. */
export default function SyncPill() {
  const { config, sync, waiting, canEdit } = useTeam();
  if (!config.workspace) return null;
  const trouble = sync.phase === 'offline' || sync.phase === 'error' || sync.phase === 'signed-out';
  const Icon = sync.phase === 'offline' ? CloudOff : trouble ? TriangleAlert : waiting || sync.phase === 'syncing' ? RefreshCw : Check;
  const text = !canEdit ? 'View only' : sync.phase === 'offline' ? 'Offline' : sync.phase === 'signed-out' ? 'Sign in again' : sync.phase === 'error' ? 'Not sharing' : waiting ? 'Sending' : 'Shared';
  return (
    <Link to="/team" title={trouble ? sync.message : `${config.workspace.name}, ${ROLE_LABEL[config.workspace.role]}`} className={cn('inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-label-md transition-colors duration-300', trouble ? 'border-warning/40 bg-warning-container text-warning' : 'border-outline-variant text-on-surface-variant hover:text-on-surface')}>
      <Icon size={13} aria-hidden className={cn(Icon === RefreshCw && 'animate-spin')} /><span className="max-md:sr-only">{text}</span>
    </Link>
  );
}
