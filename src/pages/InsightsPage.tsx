import { useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, CheckCircle2, ChevronDown, Loader2, MessageSquare, Scale, Send } from 'lucide-react';
import { db } from '@/db/db';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import PageSkeleton from '@/components/ui/Skeleton';
import { useApiKey } from '@/hooks/useApiKey';
import type { Insight, InsightSeverity } from '@/lib/insights';
import { cn } from '@/lib/cn';
import { useListMotion, useReveal } from '@/lib/motion';
import { plural } from '@/lib/plural';
import { toast } from '@/lib/toast';
import { checkConflictsWithAi } from '@/services/conflictAI';
import { getGatewayUrl, notifyTeams, subscribeGateway } from '@/services/gateway';
import { describeError } from '@/services/geminiService';
import { loadInsights } from '@/services/insightSource';

const TONE: Record<InsightSeverity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bg-error-container text-error' },
  medium: { label: 'Medium', cls: 'bg-warning-container text-warning' },
  low: { label: 'Low', cls: 'bg-surface-container text-on-surface-variant' },
};
const SHOWN = 5;

const asText = (list: Insight[]) => list.map((i) => `**${i.title}** (${TONE[i.severity].label.toLowerCase()})\n${i.items.slice(0, 5).map((x) => `- ${x.label}`).join('\n')}${i.items.length > 5 ? `\n- and ${i.items.length - 5} more` : ''}`).join('\n\n');

function RuleCheck() {
  const apiKey = useApiKey();
  const projects = useLiveQuery(() => db.projects.orderBy('name').toArray(), [], []);
  const [chosen, setChosen] = useState('');
  const [busy, setBusy] = useState(false);
  const id = chosen || projects[0]?.id;
  if (!id) return null;
  const run = async () => {
    setBusy(true);
    try {
      const found = await checkConflictsWithAi(id);
      toast(found.length ? `${plural(found.length, 'possible conflict')} found. See "Rules that contradict each other".` : 'The AI found no conflicting rules in this project.');
    } catch (e) {
      toast(describeError(e), 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="mb-6 flex flex-wrap items-center gap-3" onSubmit={(e) => { e.preventDefault(); void run(); }}>
      <label htmlFor="rc-project" className="text-body-md">Compare the business rules of</label>
      <select id="rc-project" className="input w-auto max-w-full" value={id} onChange={(e) => setChosen(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
      <button type="submit" className="btn btn-secondary" disabled={busy || !apiKey} title={apiKey ? undefined : 'Add an AI key in Settings first'}>{busy ? <Loader2 size={15} aria-hidden className="animate-spin" /> : <Scale size={15} aria-hidden />}{busy ? 'Comparing' : 'Compare with AI'}</button>
    </form>
  );
}

function Alert({ insight: i }: { insight: Insight }) {
  const [all, setAll] = useState(false);
  const items = all ? i.items : i.items.slice(0, SHOWN);
  const ask = `Look into this alert and suggest what to do: ${i.title}. It covers: ${i.items.slice(0, 5).map((x) => x.label).join('; ')}`;
  return (
    <section className="card" aria-label={i.title}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={cn('rounded-full px-2 py-0.5 text-label-md', TONE[i.severity].cls)}>{TONE[i.severity].label}</span>
        <h2 className="text-headline-md">{i.title}</h2>
        <span className="text-label-md font-normal text-on-surface-variant">{plural(i.items.length, 'item')}</span>
        <Link to={`/assistant?q=${encodeURIComponent(ask.slice(0, 1200))}`} className="btn btn-ghost btn-sm ml-auto"><MessageSquare size={14} aria-hidden />Ask the Assistant</Link>
      </div>
      <p className="mt-1 text-body-md text-on-surface-variant">{i.why}</p>
      <ul className="mt-3 divide-y divide-outline-variant">
        {items.map((item) => (
          <li key={item.id}>
            <Link to={item.to} className="group -mx-2 flex items-center gap-3 rounded px-2 py-2 hover:bg-surface-low">
              <span className="min-w-0 flex-1">
                <span className="block truncate">{item.label}</span>
                {item.note && <span className="block text-label-md font-normal text-on-surface-variant">{item.note}</span>}
              </span>
              <ArrowRight size={16} aria-hidden className="shrink-0 text-on-surface-variant transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transform-none" />
            </Link>
          </li>
        ))}
      </ul>
      {i.items.length > SHOWN && <button type="button" aria-expanded={all} onClick={() => setAll(!all)} className="btn btn-ghost btn-sm mt-2"><ChevronDown size={14} aria-hidden className={cn('transition-transform duration-200', all && 'rotate-180')} />{all ? 'Show fewer' : `Show ${i.items.length - SHOWN} more`}</button>}
    </section>
  );
}

export default function InsightsPage() {
  const insights = useLiveQuery(loadInsights, []);
  const url = useSyncExternalStore(subscribeGateway, getGatewayUrl);
  const list = useRef<HTMLDivElement>(null);
  useReveal(list, '[data-flip-id]', { deps: [insights !== undefined], y: 12 });
  useListMotion(list, (insights ?? []).map((i) => i.id).join('|'));
  return (
    <div>
      <PageHeader
        title="Alerts"
        description="Gaps and risks found by checking your records. These checks run in your browser without AI."
        actions={url && insights?.length ? <button type="button" className="btn btn-secondary" onClick={() => void notifyTeams({ title: 'Application DNA alerts', text: asText(insights) }).then(() => toast('Posted to Teams.'), (e: Error) => toast(e.message, 'error'))}><Send size={15} aria-hidden />Post to Teams</button> : undefined}
      />
      <RuleCheck />
      <div ref={list} className="space-y-4">
        {!insights ? <PageSkeleton /> : insights.length === 0 ? (
          <EmptyState icon={CheckCircle2} title="Nothing to flag" description="No gaps found in your applications, projects and tests." />
        ) : insights.map((i) => <div key={i.id} data-flip-id={i.id}><Alert insight={i} /></div>)}
      </div>
    </div>
  );
}
