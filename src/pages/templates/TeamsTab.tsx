import { useRef, useState } from 'react';
import { Pencil, Plus, Trash2, Users } from 'lucide-react';
import ConfirmModal from '@/components/ui/ConfirmModal';
import { db, nowIso } from '@/db/db';
import { deleteTeam, saveTeam } from '@/db/templates';
import type { Team } from '@/db/types';
import { useListMotion } from '@/lib/motion';
import { toast } from '@/lib/toast';
import type { TemplateData } from './useTemplateData';

const message = (e: unknown) => (e instanceof Error ? e.message : 'That was not saved.');

export default function TeamsTab({ data }: { data: TemplateData }) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [removing, setRemoving] = useState<Team | null>(null);
  const [error, setError] = useState('');
  const list = useRef<HTMLUListElement>(null);
  const teams = data.teams ?? [];
  const projects = data.projects ?? [];
  useListMotion(list, teams.map((t) => t.id).join());
  const act = async (fn: () => Promise<void>) => {
    setError('');
    try { await fn(); } catch (e) { setError(message(e)); }
  };
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="card" data-reveal aria-label="Teams">
        <h2 className="text-headline-md">Teams</h2>
        <p className="mt-1 text-body-md text-on-surface-variant">A team can have its own templates. Projects run by the team use them.</p>
        {data.mayManage ? (
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void act(async () => { await saveTeam(name); setName(''); }); }}>
            <div className="min-w-0 flex-1 basis-48"><label htmlFor="team-name" className="field-label">New team</label><input id="team-name" className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Payments" /></div>
            <button type="submit" className="btn btn-primary" disabled={!name.trim()}><Plus size={15} aria-hidden />Add team</button>
          </form>
        ) : <p className="mt-4 text-body-md">Only an admin can add or change teams.</p>}
        {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
        <ul ref={list} className="mt-4 divide-y divide-outline-variant">
          {teams.map((t) => {
            const count = projects.filter((p) => p.teamId === t.id).length;
            return (
              <li key={t.id} data-flip-id={t.id} className="flex flex-wrap items-center gap-2 py-2">
                {editing?.id === t.id ? (
                  <form className="flex flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); void act(async () => { await saveTeam(editing.name, t.id); setEditing(null); }); }}>
                    <input className="input" aria-label={`Rename ${t.name}`} autoFocus value={editing.name} onChange={(e) => setEditing({ id: t.id, name: e.target.value })} />
                    <button type="submit" className="btn btn-primary">Save</button><button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>Cancel</button>
                  </form>
                ) : (
                  <>
                    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{t.name}</span><span className="block text-label-md font-normal text-on-surface-variant">{count === 1 ? '1 project' : `${count} projects`}</span></span>
                    {data.mayManage && <><button type="button" className="icon-btn" aria-label={`Rename ${t.name}`} onClick={() => setEditing({ id: t.id, name: t.name })}><Pencil size={15} aria-hidden /></button><button type="button" className="icon-btn" aria-label={`Delete ${t.name}`} onClick={() => setRemoving(t)}><Trash2 size={15} aria-hidden /></button></>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
        {teams.length === 0 && <p className="flex items-center gap-2 text-body-md text-on-surface-variant"><Users size={16} aria-hidden />No teams yet.</p>}
      </section>
      <section className="card h-fit" data-reveal aria-label="Projects and their teams">
        <h2 className="text-headline-md">Projects</h2>
        <p className="mt-1 text-body-md text-on-surface-variant">Choose which team runs each project.</p>
        {projects.length === 0 ? <p className="mt-4 text-body-md text-on-surface-variant">No projects yet.</p> : (
          <ul className="mt-4 space-y-2">
            {projects.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center gap-3">
                <label htmlFor={`pt-${p.id}`} className="min-w-0 flex-1 basis-40 truncate">{p.name}</label>
                <select id={`pt-${p.id}`} className="input w-44" disabled={data.viewOnly || !teams.length} value={p.teamId ?? ''} onChange={(e) => void act(async () => { await db.projects.update(p.id, { teamId: e.target.value, updatedAt: nowIso() }); })}>
                  <option value="">No team</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </li>
            ))}
          </ul>
        )}
      </section>
      <ConfirmModal open={!!removing} title="Delete team" message={`Delete "${removing?.name}"? Its projects stay, without a team.`} onCancel={() => setRemoving(null)} onConfirm={() => act(async () => { const t = removing!; setRemoving(null); await deleteTeam(t.id); toast('Team deleted.'); })} />
    </div>
  );
}
