import { useState } from 'react';
import { Loader2, Search } from 'lucide-react';
import { SYSTEM_LABEL, searchItems, type ConnectorId, type ExternalItem } from '@/services/gateway';
import type { ExternalSystem } from '@/db/types';

type Searchable = Extract<ConnectorId, ExternalSystem>;

/** Finds items in one connected tool and lets the person tick the ones they want. */
export default function ToolSearch({ systems, picked, onPick, onSystem }: { systems: Searchable[]; picked: ExternalItem[]; onPick: (items: ExternalItem[]) => void; onSystem: (s: Searchable) => void }) {
  const [system, setSystem] = useState<Searchable>(systems[0]);
  const [text, setText] = useState('');
  const [project, setProject] = useState('');
  const [items, setItems] = useState<ExternalItem[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const search = async () => {
    setBusy(true);
    setError('');
    onPick([]);
    try {
      setItems(await searchItems(system, { text, project, limit: 50 }));
    } catch (e) {
      setItems(null);
      setError(e instanceof Error ? e.message : 'The search failed.');
    } finally {
      setBusy(false);
    }
  };
  const has = (i: ExternalItem) => picked.some((p) => p.key === i.key);
  return (
    <div>
      <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); void search(); }}>
        <div><label htmlFor="tl-sys" className="field-label">From</label><select id="tl-sys" className="input" value={system} onChange={(e) => { const s = e.target.value as Searchable; setSystem(s); onSystem(s); setItems(null); onPick([]); }}>{systems.map((s) => <option key={s} value={s}>{SYSTEM_LABEL[s]}</option>)}</select></div>
        {system === 'jira' && <div><label htmlFor="tl-proj" className="field-label">Project key</label><input id="tl-proj" className="input w-28" value={project} onChange={(e) => setProject(e.target.value)} placeholder="Any" /></div>}
        <div className="min-w-0 flex-1 basis-48"><label htmlFor="tl-text" className="field-label">Words to look for</label><input id="tl-text" className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Leave empty for the latest" /></div>
        <button type="submit" className="btn btn-secondary" disabled={busy}>{busy ? <Loader2 size={15} aria-hidden className="animate-spin" /> : <Search size={15} aria-hidden />}Search</button>
      </form>
      {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
      {items?.length === 0 && <p className="mt-4 text-body-md text-on-surface-variant">Nothing found.</p>}
      {!!items?.length && (
        <>
          <label className="mt-4 flex items-center gap-2 text-body-md"><input type="checkbox" checked={picked.length === items.length} onChange={(e) => onPick(e.target.checked ? items : [])} />Select all {items.length}</label>
          <ul className="mt-2 max-h-80 divide-y divide-outline-variant overflow-y-auto border-t border-outline-variant">
            {items.map((i) => (
              <li key={i.key}>
                <label className="flex cursor-pointer items-start gap-3 py-2.5">
                  <input type="checkbox" className="mt-1" checked={has(i)} onChange={() => onPick(has(i) ? picked.filter((p) => p.key !== i.key) : [...picked, i])} />
                  <span className="min-w-0"><span className="block break-words font-medium">{i.title}</span><span className="block text-label-md font-normal text-on-surface-variant">{[i.type === 'Page' || i.type === 'File' ? '' : i.key, i.type, i.status].filter(Boolean).join(', ')}</span></span>
                </label>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
