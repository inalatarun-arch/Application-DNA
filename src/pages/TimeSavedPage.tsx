import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { Pause, Play, Timer, Trash2 } from 'lucide-react';
import { db, newId, nowIso } from '@/db/db';
import type { TimingEntry } from '@/db/types';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import { usePersistentState } from '@/hooks/usePersistentState';
import { ACTIVITIES, compareTimings, ENOUGH, formatMinutes, type Comparison } from '@/lib/timing';
import { formatDateTime } from '@/lib/format';
import { gsap, useGSAP, useListMotion } from '@/lib/motion';

const METHOD = { manual: 'By hand', app: 'With the app' } as const;

function Bars({ c, longest }: { c: Comparison; longest: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.from('[data-bar]', { scaleX: 0, transformOrigin: 'left center', duration: 0.8, ease: 'expo.out', stagger: 0.08, clearProps: 'transform' });
      });
      return () => mm.revert();
    },
    { scope: ref, dependencies: [c.manual, c.app], revertOnUpdate: true },
  );
  const row = (method: 'manual' | 'app', minutes: number, n: number) => (
    <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] items-center gap-3">
      <span className="text-body-md text-on-surface-variant">{METHOD[method]}</span>
      {n ? (
        <span className="flex min-w-0 flex-wrap items-center gap-x-2">
          <span data-bar className={method === 'app' ? 'h-3 rounded-sm bg-primary' : 'h-3 rounded-sm bg-outline'} style={{ width: `${Math.max(2, (minutes / longest) * 60)}%` }} />
          <span className="whitespace-nowrap font-medium tabular-nums">{formatMinutes(minutes)}</span>
          <span className="whitespace-nowrap text-label-md font-normal text-on-surface-variant">{n === 1 ? 'once' : `median of ${n}`}</span>
        </span>
      ) : <span className="text-body-md text-on-surface-variant">Not timed yet</span>}
    </div>
  );
  return (
    <div ref={ref} className="border-t border-outline-variant py-4 first:border-t-0 first:pt-0">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{c.activity}</h3>
        {c.saved !== undefined && (
          <p className="text-body-md">
            {c.saved > 0.02 ? <strong className="text-success">{Math.round(c.saved * 100)}% less time</strong> : c.saved < -0.02 ? <strong className="text-error">{Math.round(-c.saved * 100)}% more time</strong> : <strong>About the same</strong>}
            {!c.reliable && <span className="text-on-surface-variant"> so far. Time each at least {ENOUGH} times before you rely on this.</span>}
          </p>
        )}
      </div>
      <div className="space-y-1.5">{row('manual', c.manual, c.manualCount)}{row('app', c.app, c.appCount)}</div>
    </div>
  );
}

export default function TimeSavedPage() {
  const entries = useLiveQuery(() => db.timings.toArray(), []);
  const [activity, setActivity] = useState(ACTIVITIES[0]);
  const [method, setMethod] = useState<TimingEntry['method']>('manual');
  const [minutes, setMinutes] = useState('');
  const [note, setNote] = useState('');
  // Survives a reload, so a long piece of work can be timed across the day.
  const [startedAt, setStartedAt] = usePersistentState<number>('dna.timer.started', 0);
  const [now, setNow] = useState(Date.now());
  const list = useRef<HTMLUListElement>(null);
  const sorted = [...(entries ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  useListMotion(list, sorted.map((e) => e.id).join());

  useEffect(() => {
    if (!startedAt) return;
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);

  const elapsed = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const clock = `${Math.floor(elapsed / 3600)}:${String(Math.floor((elapsed % 3600) / 60)).padStart(2, '0')}:${String(elapsed % 60).padStart(2, '0')}`;
  const value = Number(minutes);
  const compared = compareTimings(entries ?? []);
  const longest = Math.max(1, ...compared.flatMap((c) => [c.manual, c.app]));

  const save = async () => {
    const at = nowIso();
    await db.timings.add({ id: newId(), createdAt: at, updatedAt: at, activity, method, minutes: Math.round(value * 10) / 10, note: note.trim() });
    setMinutes('');
    setNote('');
  };

  return (
    <div>
      <PageHeader title="Time saved" description="Time the same kind of work by hand and with the app. The comparison is your own evidence, not an estimate." />
      <section className="card mb-4" aria-label="Add a time">
        <div className="grid gap-4 md:grid-cols-[minmax(0,1.4fr)_auto_minmax(0,1fr)]">
          <div>
            <label htmlFor="t-act" className="field-label">Work</label>
            <select id="t-act" className="input" value={activity} onChange={(e) => setActivity(e.target.value)}>{ACTIVITIES.map((a) => <option key={a}>{a}</option>)}</select>
          </div>
          <fieldset>
            <legend className="field-label">Done</legend>
            <div className="flex rounded border border-outline-variant p-0.5">
              {(['manual', 'app'] as const).map((m) => (
                <label key={m} className="cursor-pointer rounded px-3 py-1.5 text-body-md transition-colors has-[:checked]:bg-primary has-[:checked]:text-on-primary has-[:focus-visible]:outline has-[:focus-visible]:outline-2">
                  <input type="radio" name="method" className="sr-only" checked={method === m} onChange={() => setMethod(m)} />{METHOD[m]}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="t-min" className="field-label">Minutes</label>
            <input id="t-min" className="input" type="number" min="0.1" step="any" inputMode="decimal" value={minutes} onChange={(e) => setMinutes(e.target.value)} />
          </div>
        </div>
        <div className="mt-4"><label htmlFor="t-note" className="field-label">Note (optional)</label><input id="t-note" className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Which project or document" /></div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="button" className="btn btn-primary" disabled={!(value > 0) || value > 6000} onClick={() => void save()}>Save time</button>
          {startedAt ? (
            <button type="button" className="btn btn-secondary" onClick={() => { setMinutes(String(Math.max(0.1, Math.round((Date.now() - startedAt) / 6000) / 10))); setStartedAt(0); }}><Pause size={15} aria-hidden />Stop at <span className="tabular-nums">{clock}</span></button>
          ) : (
            <button type="button" className="btn btn-secondary" onClick={() => setStartedAt(Date.now())}><Play size={15} aria-hidden />Start a timer</button>
          )}
        </div>
      </section>

      {entries && !entries.length ? (
        <EmptyState icon={Timer} title="Nothing timed yet" description="Start with one impact analysis done the usual way. Then do the next one here and compare." />
      ) : (
        <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
          <section className="card" aria-label="Comparison">{compared.map((c) => <Bars key={c.activity} c={c} longest={longest} />)}</section>
          <section className="card p-0">
            <h2 className="px-5 pt-4 text-body-lg font-semibold">Recorded times</h2>
            <ul ref={list} className="mt-2 max-h-[28rem] overflow-y-auto pb-2">
              {sorted.map((e) => (
                <li key={e.id} data-flip-id={e.id} className="flex items-center gap-2 px-5 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">{e.activity}, {METHOD[e.method].toLowerCase()}</span>
                    <span className="block truncate text-label-md font-normal text-on-surface-variant">{e.note || formatDateTime(e.createdAt)}</span>
                  </span>
                  <span className="whitespace-nowrap tabular-nums">{formatMinutes(e.minutes)}</span>
                  <button type="button" className="icon-btn" aria-label={`Delete ${e.activity}, ${formatMinutes(e.minutes)}`} onClick={() => void db.timings.delete(e.id)}><Trash2 size={14} aria-hidden /></button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
