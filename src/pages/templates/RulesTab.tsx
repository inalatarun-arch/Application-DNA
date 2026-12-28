import { useState } from 'react';
import { setRule } from '@/db/templates';
import type { Publisher, TemplateScope } from '@/db/types';
import { DEFAULT_RULES, PUBLISHER_LABEL, SCOPES } from '@/lib/templates/model';
import type { TemplateData } from './useTemplateData';

const TITLE: Record<TemplateScope, string> = { organisation: 'Templates for the whole organisation', team: 'Templates for one team', application: 'Templates for one application' };
const EFFECT: Record<Publisher, string> = { editor: 'Editors publish straight away. No approval is needed.', approver: 'Editors send theirs for approval. An approver or admin publishes.', admin: 'Everyone else sends theirs for approval. An admin publishes.' };

export default function RulesTab({ data }: { data: TemplateData }) {
  const [error, setError] = useState('');
  return (
    <section className="card max-w-3xl" data-reveal aria-label="Publishing rules">
      <h2 className="text-headline-md">Who can publish a template</h2>
      <p className="mt-1 text-body-md text-on-surface-variant">Anyone who can edit may draft one. These rules decide who can put it into use.</p>
      <div className="mt-5 space-y-5">
        {SCOPES.map((s) => {
          const value = data.rules?.[s] ?? DEFAULT_RULES[s];
          return (
            <div key={s} className="grid items-start gap-x-6 gap-y-1 md:grid-cols-[1fr_220px]">
              <div><label htmlFor={`rule-${s}`} className="font-medium">{TITLE[s]}</label><p className="text-body-md text-on-surface-variant">{EFFECT[value]}</p></div>
              <select id={`rule-${s}`} className="input" disabled={!data.mayManage} value={value} onChange={(e) => { setError(''); void setRule(s, e.target.value as Publisher).catch((x: unknown) => setError(x instanceof Error ? x.message : 'That was not saved.')); }}>
                {(Object.keys(PUBLISHER_LABEL) as Publisher[]).map((p) => <option key={p} value={p}>{PUBLISHER_LABEL[p]}</option>)}
              </select>
            </div>
          );
        })}
      </div>
      {error && <p role="alert" className="mt-4 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
      <p className="mt-5 rounded border border-outline-variant bg-surface-low px-3 py-2 text-body-md">{!data.shared ? 'You are working alone, so you can publish everything. The rules apply once you share a workspace on the Team page.' : data.mayManage ? 'The server checks these rules too, so they cannot be skipped.' : 'Only an admin can change these rules.'}</p>
    </section>
  );
}
