import { Plus, Trash2 } from 'lucide-react';
import type { SectionSource, TemplateColumn } from '@/db/types';
import { fieldOptions } from '@/lib/templates/columns';

interface Props { source: SectionSource | 'testcases'; columns: TemplateColumn[]; disabled: boolean; /** Columns of an uploaded sheet: titles and order belong to the file. */ fixed?: boolean; onChange: (c: TemplateColumn[]) => void }

/** Which field fills each column. */
export default function ColumnEditor({ source, columns, disabled, fixed, onChange }: Props) {
  const options = fieldOptions(source);
  const set = (i: number, patch: Partial<TemplateColumn>) => onChange(columns.map((c, k) => (k === i ? { ...c, ...patch } : c)));
  return (
    <div>
      <div className="grid gap-2">
        {columns.map((c, i) => (
          <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
            {fixed ? <span className="truncate px-1 font-medium" title={c.title}>{c.title}</span> : <input className="input" aria-label={`Title of column ${i + 1}`} disabled={disabled} maxLength={80} value={c.title} onChange={(e) => set(i, { title: e.target.value })} />}
            <select className="input" aria-label={`What fills ${c.title || `column ${i + 1}`}`} disabled={disabled} value={options.some((o) => o.id === c.field) ? c.field : 'blank'} onChange={(e) => set(i, { field: e.target.value })}>{options.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
            {fixed ? <span /> : <button type="button" className="icon-btn" disabled={disabled} aria-label={`Remove column ${c.title || i + 1}`} onClick={() => onChange(columns.filter((_, k) => k !== i))}><Trash2 size={15} aria-hidden /></button>}
          </div>
        ))}
      </div>
      {!fixed && !disabled && <button type="button" className="btn btn-ghost mt-2" onClick={() => onChange([...columns, { title: '', field: source === 'testcases' ? 'custom' : 'blank' }])}><Plus size={14} aria-hidden />Add column</button>}
    </div>
  );
}
