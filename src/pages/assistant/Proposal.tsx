import { useState } from 'react';
import { Check, ChevronDown, X } from 'lucide-react';
import type { AssistantProposal } from '@/db/types';
import Collapse from '@/components/ui/Collapse';
import { MarkdownPreview } from '@/components/MarkdownPreview';
import { cn } from '@/lib/cn';
import { plural } from '@/lib/plural';

function Detail({ p }: { p: AssistantProposal }) {
  const d = p.data as Record<string, never>;
  const list = (items: string[] | undefined) => !!items?.length && <ul className="mt-1 list-disc pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
  switch (p.type) {
    case 'add_requirement':
      return <><p>{d.description}</p>{list(d.acceptanceCriteria)}<p className="mt-1">Priority: {d.priority}. Added as a draft.</p></>;
    case 'log_defect':
      return <><p>{d.description}</p><p className="mt-1">Severity: {d.severity}</p></>;
    case 'add_test_cases': {
      const cases = d.cases as unknown as Array<{ scenario: string; steps: string[]; expectedResult: string }>;
      return <ol className="list-decimal pl-5">{cases.map((c, i) => <li key={i} className="mt-1"><span className="font-medium">{c.scenario}</span>{list(c.steps)}<span className="block">Expected: {c.expectedResult}</span></li>)}</ol>;
    }
    case 'save_impact': {
      const a = d.assessment as unknown as { summary: string; functional: unknown[]; technical: unknown[]; risks: unknown[]; gaps: unknown[] };
      return <><p>{a.summary}</p><p className="mt-1">{plural(a.functional.length, 'functional impact')}, {plural(a.technical.length, 'technical impact')}, {plural(a.risks.length, 'risk')}, {plural(a.gaps.length, 'gap')}.</p></>;
    }
    case 'save_pack':
      return <MarkdownPreview markdown={String(d.markdown)} />;
    case 'create_ticket':
      return <p className="whitespace-pre-wrap">{d.preview || 'The ticket will hold the requirement title only.'}</p>;
    default:
      return <p>{d.note}</p>;
  }
}

/** One change the Assistant wants to make. Once decided, it folds down to its outcome. */
export default function Proposal({ p, busy, onDecide }: { p: AssistantProposal; busy: boolean; onDecide: (approve: boolean) => void }) {
  const pending = p.status === 'pending';
  const [open, setOpen] = useState(pending);
  const decide = (approve: boolean) => {
    onDecide(approve);
    setOpen(false);
  };
  return (
    <section className={cn('mt-3 rounded-lg border p-3 transition-colors duration-300', p.status === 'approved' ? 'border-success/40 bg-success-container/40' : 'border-outline-variant')} aria-label={p.summary}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-start gap-2 text-left">
        <span className="min-w-0 flex-1 break-words font-semibold">{p.summary}</span>
        <ChevronDown size={16} aria-hidden className={cn('mt-0.5 shrink-0 text-on-surface-variant transition-transform duration-300', open && 'rotate-180')} />
      </button>
      <Collapse open={open}>
        <div className={cn('mt-1 overflow-y-auto break-words text-body-md text-on-surface-variant', p.type === 'save_pack' ? 'max-h-[28rem]' : 'max-h-64')}><Detail p={p} /></div>
      </Collapse>
      {pending ? (
        <div className="mt-3 flex gap-2">
          <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => decide(true)}><Check size={14} aria-hidden />Approve</button>
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => decide(false)}><X size={14} aria-hidden />Reject</button>
        </div>
      ) : (
        <p className={cn('mt-1 text-label-md', p.status === 'approved' ? 'text-success' : 'text-on-surface-variant')}>{p.status === 'approved' ? 'Approved and saved' : 'Rejected'}</p>
      )}
    </section>
  );
}
