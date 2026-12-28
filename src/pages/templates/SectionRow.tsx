import { ArrowDown, ArrowUp, ChevronRight, Trash2 } from 'lucide-react';
import type { SectionSource, TemplateSection } from '@/db/types';
import { FIELDS, hasColumns, matchColumns } from '@/lib/templates/columns';
import { SOURCES } from '@/lib/templates/model';
import { cn } from '@/lib/cn';
import ColumnEditor from './ColumnEditor';

interface Props {
  s: TemplateSection;
  open: boolean;
  disabled: boolean;
  canRepeat: boolean;
  /** Only introduces the sections below it, so nothing has to fill it. */
  container: boolean;
  onToggle: () => void;
  onChange: (patch: Partial<TemplateSection>) => void;
  onMove: (dir: -1 | 1) => void;
  onRemove: () => void;
}
const GROUPS = ['Written', 'From your records'] as const;

export default function SectionRow({ s, open, disabled, canRepeat, container, onToggle, onChange, onMove, onRemove }: Props) {
  const name = s.title || 'this section';
  // New source, same table: the column titles stay and are matched to the new fields.
  const setSource = (source: SectionSource) => onChange({ source, columns: s.columns.length ? matchColumns(s.columns.map((c) => c.title), FIELDS[source] ?? [], 'blank') : [] });
  const body = `sec-${s.id}`;
  return (
    <li data-flip-id={s.id} className="border-b border-outline-variant last:border-0">
      <div className="flex flex-wrap items-center gap-2 px-3 py-2" style={{ paddingLeft: `${12 + (s.level - 1) * 22}px` }}>
        <button type="button" className="icon-btn h-7 w-7" aria-expanded={open} aria-controls={body} aria-label={`${open ? 'Close' : 'Open'} ${name}`} onClick={onToggle}><ChevronRight size={16} aria-hidden className={cn('transition-transform duration-200', open && 'rotate-90')} /></button>
        <span className={cn('min-w-0 flex-1 basis-40 truncate', s.level === 1 && 'font-semibold')}>{s.title || <em className="text-on-surface-variant">No heading</em>}{s.required && <span className="ml-2 text-label-md font-normal text-on-surface-variant">Required</span>}{s.repeat && <span className="ml-2 text-label-md font-normal text-on-surface-variant">Repeats</span>}</span>
        {container && !open ? <span className="px-2 text-label-md font-normal text-on-surface-variant">Heading only</span> : (
          <select className="input w-52 py-1" aria-label={`What fills ${name}`} disabled={disabled} value={s.source} onChange={(e) => setSource(e.target.value as SectionSource)}>
            {GROUPS.map((g) => <optgroup key={g} label={g}>{SOURCES.filter((x) => x.group === g).map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</optgroup>)}
          </select>
        )}
      </div>
      {open && (
        <div id={body} className="space-y-4 border-t border-outline-variant bg-surface-low px-4 py-4">
          <div className="grid gap-3 md:grid-cols-[1fr_140px]">
            <div><label htmlFor={`${body}-t`} className="field-label">Heading</label><input id={`${body}-t`} className="input" maxLength={200} disabled={disabled} value={s.title} onChange={(e) => onChange({ title: e.target.value })} /></div>
            <div><label htmlFor={`${body}-l`} className="field-label">Heading level</label><select id={`${body}-l`} className="input" disabled={disabled} value={s.level} onChange={(e) => onChange({ level: Number(e.target.value) })}>{[1, 2, 3, 4].map((l) => <option key={l} value={l}>{l}</option>)}</select></div>
          </div>
          {(s.source === 'ai' || s.source === 'text') && (
            <div>
              <label htmlFor={`${body}-g`} className="field-label">{s.source === 'ai' ? 'What the AI should write' : 'Text to put in every document'}</label>
              <textarea id={`${body}-g`} className="input min-h-24" maxLength={4000} disabled={disabled} value={s.guidance} onChange={(e) => onChange({ guidance: e.target.value })} placeholder={s.source === 'ai' ? 'e.g. The business problem in two or three sentences' : ''} />
              {s.source === 'text' && <p className="field-hint">You can use {'{{project}}'}, {'{{version}}'}, {'{{date}}'}, {'{{owner}}'}, {'{{sponsor}}'}, {'{{team}}'} and {'{{application}}'}.</p>}
            </div>
          )}
          {(hasColumns(s.source) || ((s.source === 'ai' || s.source === 'blank') && s.columns.length > 0)) && (
            <div>
              <p className="field-label">{s.source === 'ai' ? 'Table columns the AI fills' : 'Table columns'}</p>
              {hasColumns(s.source) && !s.columns.length && <p className="mb-2 text-body-md text-on-surface-variant">Uses the standard columns. Add your own to change them.</p>}
              <ColumnEditor source={s.source} columns={s.columns} disabled={disabled} onChange={(columns) => onChange({ columns })} />
            </div>
          )}
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <label className="flex items-center gap-2"><input type="checkbox" disabled={disabled} checked={s.required} onChange={(e) => onChange({ required: e.target.checked })} />Must not be empty</label>
            {canRepeat && <label className="flex items-center gap-2"><input type="checkbox" disabled={disabled} checked={!!s.repeat} onChange={(e) => onChange({ repeat: e.target.checked })} />Repeat for each functionality</label>}
            {!disabled && (
              <span className="ml-auto flex gap-1">
                <button type="button" className="icon-btn" aria-label={`Move ${name} up`} onClick={() => onMove(-1)}><ArrowUp size={16} aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label={`Move ${name} down`} onClick={() => onMove(1)}><ArrowDown size={16} aria-hidden /></button>
                <button type="button" className="icon-btn" aria-label={`Remove ${name}`} onClick={onRemove}><Trash2 size={16} aria-hidden /></button>
              </span>
            )}
          </div>
          {s.repeat && <p className="text-body-md text-on-surface-variant">Write [Functionality] in the heading where the name should go. Sections nested under this one repeat with it.</p>}
        </div>
      )}
    </li>
  );
}
