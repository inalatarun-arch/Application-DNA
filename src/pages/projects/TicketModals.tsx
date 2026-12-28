import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ExternalLink, Loader2 } from 'lucide-react';
import { db } from '@/db/db';
import type { Project, Requirement } from '@/db/types';
import Modal from '@/components/ui/Modal';
import { plural } from '@/lib/plural';
import { toast } from '@/lib/toast';
import { getGatewayUrl, importItems, sendRequirement, SYSTEM_LABEL, ticketText, type ExternalItem } from '@/services/gateway';
import ToolSearch from '../connections/ToolSearch';

function NotConnected() {
  return <p className="text-body-md">No tools are connected yet. <Link to="/connections?tab=tools" className="underline">Set up the gateway</Link> first.</p>;
}

export function ImportTicketsModal({ open, project, onClose }: { open: boolean; project: Project; onClose: () => void }) {
  const [system, setSystem] = useState<'jira' | 'azure' | 'servicenow'>('jira');
  const [picked, setPicked] = useState<ExternalItem[]>([]);
  const add = async () => {
    const r = await importItems(system, project.id, picked);
    toast([r.requirements ? `${plural(r.requirements, 'requirement')} added as drafts` : '', r.defects ? `${plural(r.defects, 'defect')} added` : '', r.skipped ? `${r.skipped} already here` : ''].filter(Boolean).join(', ') + '.');
    setPicked([]);
    onClose();
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Bring in tickets" footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!picked.length} onClick={() => void add()}>Add {plural(picked.length, 'ticket')}</button></>}>
      {!getGatewayUrl() ? <NotConnected /> : (
        <>
          <p className="mb-4 text-body-md text-on-surface-variant">Bugs and incidents become defects. Everything else becomes a draft requirement, linked to its ticket.</p>
          <ToolSearch systems={['jira', 'azure', 'servicenow']} picked={picked} onPick={setPicked} onSystem={(s) => setSystem(s as 'jira')} />
        </>
      )}
    </Modal>
  );
}

/** Shows exactly what will be created before anything leaves the app. */
export function SendTicketsModal({ open, requirements, onClose }: { open: boolean; requirements: Requirement[]; onClose: () => void }) {
  const [system, setSystem] = useState<'jira' | 'azure'>('jira');
  const [target, setTarget] = useState('');
  const [type, setType] = useState('Story');
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const links = useLiveQuery(() => db.externalLinks.toArray(), [], []);
  const ready = requirements.filter((r) => r.status === 'approved' && !links.some((l) => l.entityId === r.id && l.system === system));
  const chosen = ready.filter((r) => !off[r.id]);
  const send = async () => {
    setError('');
    let done = 0;
    try {
      for (const r of chosen) {
        setBusy(`${done + 1} of ${chosen.length}`);
        await sendRequirement(system, r, target, type);
        done++;
      }
      toast(`${plural(done, 'ticket')} created in ${SYSTEM_LABEL[system]}.`);
      onClose();
    } catch (e) {
      setError(`${done ? `${plural(done, 'ticket')} created, then it stopped. ` : ''}${e instanceof Error ? e.message : 'The ticket could not be created.'}`);
    } finally {
      setBusy('');
    }
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Create tickets" footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!chosen.length || !!busy || !getGatewayUrl()} onClick={() => void send()}>{busy && <Loader2 size={15} aria-hidden className="animate-spin" />}{busy ? `Creating ${busy}` : `Create ${plural(chosen.length, 'ticket')}`}</button></>}>
      {!getGatewayUrl() ? <NotConnected /> : (
        <>
          <div className="flex flex-wrap gap-3">
            <div><label htmlFor="st-sys" className="field-label">In</label><select id="st-sys" className="input" value={system} onChange={(e) => { const s = e.target.value as 'jira' | 'azure'; setSystem(s); setType(s === 'jira' ? 'Story' : 'User Story'); }}><option value="jira">Jira</option><option value="azure">Azure DevOps</option></select></div>
            {system === 'jira' && <div><label htmlFor="st-proj" className="field-label">Project key</label><input id="st-proj" className="input w-32" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Default" /></div>}
            <div><label htmlFor="st-type" className="field-label">Ticket type</label><input id="st-type" className="input w-40" value={type} onChange={(e) => setType(e.target.value)} /></div>
          </div>
          {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
          <p className="mt-4 text-body-md text-on-surface-variant">{ready.length ? 'These approved requirements have no ticket yet. Open one to see exactly what will be sent.' : 'Every approved requirement already has a ticket, or none is approved yet.'}</p>
          <ul className="mt-2 max-h-80 divide-y divide-outline-variant overflow-y-auto">
            {ready.map((r) => (
              <li key={r.id} className="flex items-start gap-3 py-2.5">
                <input type="checkbox" className="mt-1" aria-label={`Send ${r.title}`} checked={!off[r.id]} onChange={() => setOff((o) => ({ ...o, [r.id]: !o[r.id] }))} />
                <details className="min-w-0 flex-1"><summary className="cursor-pointer break-words font-medium">{r.title}</summary><p className="mt-1 whitespace-pre-wrap text-body-md text-on-surface-variant">{ticketText(r) || 'Title only.'}</p></details>
              </li>
            ))}
          </ul>
        </>
      )}
    </Modal>
  );
}

/** The tickets and pages tied to one record. */
export function LinkedItems({ entityId }: { entityId: string }) {
  const links = useLiveQuery(() => db.externalLinks.where('entityId').equals(entityId).toArray(), [entityId], []);
  if (!links.length) return null;
  return (
    <span className="flex flex-wrap gap-1.5">
      {links.map((l) => (
        <a key={l.id} href={l.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} title={`${SYSTEM_LABEL[l.system]}: ${l.title}`} className="inline-flex items-center gap-1 rounded border border-outline-variant px-1.5 py-0.5 text-label-md hover:border-primary/50">
          {l.system === 'confluence' ? 'Confluence page' : l.key}{l.status && <span className="font-normal text-on-surface-variant">{l.status}</span>}<ExternalLink size={11} aria-hidden />
        </a>
      ))}
    </span>
  );
}
