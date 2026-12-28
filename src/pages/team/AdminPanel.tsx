import { useCallback, useEffect, useRef, useState } from 'react';
import { Trash2, UserPlus } from 'lucide-react';
import { formatDateTime } from '@/lib/format';
import { useListMotion } from '@/lib/motion';
import { toast } from '@/lib/toast';
import { getTeamConfig, ROLE_LABEL, rpc, setWorkspace, type Role } from '@/services/teamSession';

interface Admin {
  name: string;
  retentionDays: number;
  aiMonthlyRequests: number | null;
  records: number;
  members: Array<{ userId: string; email: string; role: Role; addedAt: string; aiRequests: number }>;
  invites: Array<{ email: string; role: Role; createdAt: string }>;
}
const ROLES: Role[] = ['viewer', 'editor', 'approver', 'admin'];
const MEANS: Record<Role, string> = { viewer: 'reads', editor: 'edits, cannot approve', approver: 'edits and approves', admin: 'everything, and manages people' };

export default function AdminPanel({ orgId, me }: { orgId: string; me: string }) {
  const [data, setData] = useState<Admin | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('editor');
  const [form, setForm] = useState({ name: '', days: '365', ai: '' });
  const list = useRef<HTMLUListElement>(null);

  const load = useCallback(async () => {
    try {
      const d = await rpc<Admin>('workspace_admin', { p_org: orgId });
      setData(d);
      setForm({ name: d.name, days: String(d.retentionDays), ai: d.aiMonthlyRequests === null ? '' : String(d.aiMonthlyRequests) });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The members could not be loaded.');
    }
  }, [orgId]);
  useEffect(() => void load(), [load]);
  useListMotion(list, data ? [...data.members.map((m) => m.userId), ...data.invites.map((i) => i.email)].join() : '');

  const act = async (fn: string, args: Record<string, unknown>, done: string) => {
    setError('');
    try {
      await rpc(fn, { p_org: orgId, ...args });
      if (done) toast(done);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That change was not saved.');
    }
    await load();
  };

  if (!data) return error ? <p role="alert" className="rounded bg-error-container px-3 py-2 text-error">{error}</p> : <div className="card"><div className="skeleton h-24" /></div>;
  return (
    <>
      <section className="card" aria-label="Members">
        <h2 className="text-headline-md">Members</h2>
        <p className="mt-1 text-body-md text-on-surface-variant">{ROLES.map((r) => `${ROLE_LABEL[r]}: ${MEANS[r]}`).join('. ')}.</p>
        <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void act('invite_member', { p_email: email, p_role: role }, `${email} can now join. Ask them to sign in with that address.`).then(() => setEmail('')); }}>
          <div className="min-w-0 flex-1 basis-56"><label htmlFor="inv-email" className="field-label">Invite by email</label><input id="inv-email" type="email" required className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
          <div><label htmlFor="inv-role" className="field-label">Role</label><select id="inv-role" className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></div>
          <button type="submit" className="btn btn-primary"><UserPlus size={15} aria-hidden />Invite</button>
        </form>
        <p className="field-hint">No email is sent. Tell the person yourself.</p>
        {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
        <ul ref={list} className="mt-4 divide-y divide-outline-variant">
          {data.members.map((m) => (
            <li key={m.userId} data-flip-id={m.userId} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1 basis-48"><span className="block truncate font-medium">{m.email}{m.email === me.toLowerCase() && <span className="font-normal text-on-surface-variant"> (you)</span>}</span><span className="block text-label-md font-normal text-on-surface-variant">{m.aiRequests} AI requests this month. Joined {formatDateTime(m.addedAt)}</span></span>
              <select className="input w-auto" aria-label={`Role of ${m.email}`} value={m.role} onChange={(e) => void act('set_member', { p_user: m.userId, p_role: e.target.value }, 'Role changed.')}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
              <button type="button" className="icon-btn" aria-label={`Remove ${m.email}`} disabled={m.email === me.toLowerCase()} onClick={() => void act('set_member', { p_user: m.userId, p_role: null }, `${m.email} was removed.`)}><Trash2 size={15} aria-hidden /></button>
            </li>
          ))}
          {data.invites.map((i) => (
            <li key={i.email} data-flip-id={i.email} className="flex flex-wrap items-center gap-3 py-2">
              <span className="min-w-0 flex-1"><span className="block truncate">{i.email}</span><span className="block text-label-md font-normal text-on-surface-variant">Invited as {ROLE_LABEL[i.role].toLowerCase()}, has not signed in yet</span></span>
              <button type="button" className="btn btn-ghost" onClick={() => void act('cancel_invite', { p_email: i.email }, 'Invitation cancelled.')}>Cancel invitation</button>
            </li>
          ))}
        </ul>
      </section>
      <form className="card" aria-label="Workspace settings" onSubmit={(e) => {
        e.preventDefault();
        void act('update_workspace', { p_name: form.name, p_retention_days: Number(form.days), p_ai_monthly_requests: form.ai.trim() === '' ? null : Number(form.ai) }, 'Workspace settings saved.').then(() => {
          const ws = getTeamConfig().workspace;
          if (ws) setWorkspace({ ...ws, name: form.name.trim() });
        });
      }}>
        <h2 className="text-headline-md">Workspace settings</h2>
        <div className="mt-4 grid gap-4 md:grid-cols-3">
          <div><label htmlFor="wk-name" className="field-label">Name</label><input id="wk-name" className="input" required maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div><label htmlFor="wk-days" className="field-label">Keep change history for (days)</label><input id="wk-days" className="input" type="number" required min={30} max={3650} value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} /></div>
          <div><label htmlFor="wk-ai" className="field-label">AI requests per member per month</label><input id="wk-ai" className="input" type="number" min={0} value={form.ai} onChange={(e) => setForm({ ...form, ai: e.target.value })} placeholder="No limit" /><p className="field-hint">Applies to AI sent through the gateway.</p></div>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3"><button type="submit" className="btn btn-primary">Save settings</button><p className="text-body-md text-on-surface-variant">{data.records.toLocaleString()} shared records</p></div>
      </form>
    </>
  );
}
