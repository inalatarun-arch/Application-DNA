import { useCallback, useEffect, useState } from 'react';
import { formatDateTime } from '@/lib/format';
import { kindOf } from '@/lib/recordKinds';
import { rpc } from '@/services/teamSession';

interface Entry {
  id: number;
  at: string;
  email: string;
  tbl: string;
  action: string;
  label: string;
  fields: string[];
}
const PAGE = 50;

/** Who changed what, as recorded by the server. */
export default function TeamHistory({ orgId }: { orgId: string }) {
  const [rows, setRows] = useState<Entry[] | null>(null);
  const [more, setMore] = useState(false);
  const [error, setError] = useState('');
  const load = useCallback(async (before: number | null) => {
    try {
      const page = await rpc<Entry[]>('workspace_history', { p_org: orgId, p_before: before, p_limit: PAGE });
      setRows((r) => (before === null ? page : [...(r ?? []), ...page]));
      setMore(page.length === PAGE);
      setError('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The history could not be loaded.');
    }
  }, [orgId]);
  useEffect(() => void load(null), [load]);
  return (
    <section className="card" aria-label="Team changes">
      <div className="flex items-center justify-between gap-3"><h2 className="text-headline-md">Who changed what</h2><button type="button" className="btn btn-ghost" onClick={() => void load(null)}>Refresh</button></div>
      {error && <p role="alert" className="mt-2 text-body-md text-error">{error}</p>}
      {rows?.length === 0 && <p className="mt-2 text-body-md text-on-surface-variant">No changes yet.</p>}
      <ul className="mt-2 divide-y divide-outline-variant">
        {rows?.map((c) => (
          <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 py-2">
            <span className="min-w-0 flex-1 basis-64 break-words"><span className="font-medium">{c.email}</span> {c.action} {kindOf(c.tbl).toLowerCase()} <span className="font-medium">{c.label}</span>{c.fields.length > 0 && <span className="text-on-surface-variant"> ({c.fields.join(', ')})</span>}</span>
            <span className="text-label-md font-normal text-on-surface-variant">{formatDateTime(c.at)}</span>
          </li>
        ))}
      </ul>
      {more && <button type="button" className="btn btn-secondary mt-3" onClick={() => void load(rows![rows!.length - 1].id)}>Show older changes</button>}
    </section>
  );
}
