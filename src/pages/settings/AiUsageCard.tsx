import { useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '@/db/db';
import { setSetting } from '@/db/settings';
import { AI_FEATURES } from '@/config/ai';
import { budgetState, LIMIT_KEY, monthOf, NO_LIMIT, summarise, type AiLimit } from '@/lib/aiBudget';
import { cn } from '@/lib/cn';
import { gsap, useGSAP } from '@/lib/motion';
import { toast } from '@/lib/toast';
import { getAiLimit } from '@/services/aiMeter';

const nameOf = (id: string) => AI_FEATURES.find((f) => f.id === id)?.label ?? 'Other';
const n = (v: number) => v.toLocaleString();

export default function AiUsageCard() {
  const entries = useLiveQuery(() => db.aiUsage.where('month').equals(monthOf()).toArray(), [], []);
  const limit = useLiveQuery(getAiLimit, [], NO_LIMIT);
  const [draft, setDraft] = useState<AiLimit>(NO_LIMIT);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => setDraft(limit), [limit]);
  const s = summarise(entries, limit);
  const state = budgetState(s.total, limit);
  const share = limit.monthlyTokens ? Math.min(1, s.total / limit.monthlyTokens) : 0;
  useGSAP(() => {
    const mm = gsap.matchMedia();
    mm.add({ ok: '(prefers-reduced-motion: no-preference)', still: '(prefers-reduced-motion: reduce)' }, (c) => {
      gsap.to(bar.current, { scaleX: share, duration: c.conditions?.ok ? 0.8 : 0, ease: 'expo.out' });
    });
  }, [share]);
  const dirty = JSON.stringify(draft) !== JSON.stringify(limit);
  const field = (id: string, label: string, key: 'monthlyTokens' | 'inputPerMillion' | 'outputPerMillion', hint?: string) => (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <input id={id} className="input" type="number" min={0} step="any" value={draft[key] || ''} onChange={(e) => setDraft({ ...draft, [key]: Math.max(0, Number(e.target.value) || 0) })} placeholder={key === 'monthlyTokens' ? 'No limit' : 'Not set'} />
      {hint && <p className="field-hint">{hint}</p>}
    </div>
  );
  return (
    <section className="card" aria-labelledby="usage-title">
      <h2 id="usage-title" className="text-headline-md">AI usage and limit</h2>
      <p className="mt-1 text-body-md text-on-surface-variant">Counted in this browser, this calendar month. Your prompts are not kept.</p>
      <p className="mt-4 text-body-lg"><span className="font-display text-[1.75rem] leading-9 tabular-nums">{n(s.total)}</span> tokens in {n(s.requests)} {s.requests === 1 ? 'request' : 'requests'}{s.cost > 0 && <>, about {s.cost.toLocaleString(undefined, { style: 'currency', currency: limit.currency })}</>}</p>
      {limit.monthlyTokens > 0 && (
        <>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-container" role="progressbar" aria-label="Share of monthly limit used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}><div ref={bar} className={cn('h-full w-full origin-left scale-x-0 rounded-full', state === 'reached' ? 'bg-error' : state === 'near' ? 'bg-warning' : 'bg-primary')} /></div>
          <p className={cn('mt-1.5 text-body-md', state === 'reached' ? 'text-error' : state === 'near' ? 'text-warning' : 'text-on-surface-variant')}>{state === 'reached' ? 'Limit reached. AI features are paused until next month, or until you raise it.' : `${Math.round(share * 100)}% of ${n(limit.monthlyTokens)} tokens used.`}</p>
        </>
      )}
      {s.byFeature.length > 0 && (
        <table className="mt-4 w-full max-w-xl text-body-md">
          <caption className="sr-only">Usage by feature</caption>
          <tbody>{s.byFeature.slice(0, 8).map((f) => <tr key={f.feature} className="border-t border-outline-variant"><th scope="row" className="py-1.5 text-left font-normal">{nameOf(f.feature)}</th><td className="py-1.5 text-right tabular-nums text-on-surface-variant">{n(f.requests)} {f.requests === 1 ? 'request' : 'requests'}</td><td className="py-1.5 pl-4 text-right tabular-nums">{n(f.tokens)}</td></tr>)}</tbody>
        </table>
      )}
      {s.anyEstimated && <p className="mt-2 text-label-md font-normal text-on-surface-variant">Your provider did not report some of these, so they are estimated from text length.</p>}
      <form className="mt-5 border-t border-outline-variant pt-5" onSubmit={(e) => { e.preventDefault(); void setSetting(LIMIT_KEY, draft).then(() => toast('AI limit saved.')); }}>
        <div className="grid gap-4 md:grid-cols-3">
          {field('lim', 'Monthly limit (tokens)', 'monthlyTokens', 'AI stops when this is used up.')}
          {field('pin', 'Input price per million', 'inputPerMillion', 'From your provider. Optional.')}
          {field('pout', 'Output price per million', 'outputPerMillion')}
        </div>
        <div className="mt-4 flex items-end gap-3">
          <div><label htmlFor="cur" className="field-label">Currency</label><select id="cur" className="input" value={draft.currency} onChange={(e) => setDraft({ ...draft, currency: e.target.value })}>{['USD', 'INR', 'EUR', 'GBP'].map((c) => <option key={c}>{c}</option>)}</select></div>
          <button type="submit" className="btn btn-primary" disabled={!dirty}>Save limit</button>
        </div>
      </form>
    </section>
  );
}
