import { useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { FileSpreadsheet, FileText, FileUp, LayoutTemplate, ListChecks, Scale, Users } from 'lucide-react';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';
import PageSkeleton from '@/components/ui/Skeleton';
import StatusBadge from '@/components/ui/StatusBadge';
import TabPanel from '@/components/ui/TabPanel';
import Tabs from '@/components/ui/Tabs';
import { hasChanges } from '@/db/templates';
import type { OrganizationTemplate, TemplateKind } from '@/db/types';
import { KINDS, KIND_LABEL, KIND_LONG, SCOPES, resolveTemplate } from '@/lib/templates/model';
import { useListMotion, useReveal } from '@/lib/motion';
import NewTemplateModal from './NewTemplateModal';
import RulesTab from './RulesTab';
import TeamsTab from './TeamsTab';
import { useTemplateData, type TemplateData } from './useTemplateData';

type Tab = 'templates' | 'teams' | 'rules';

export function TemplateState({ t }: { t: OrganizationTemplate }) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {t.published && <StatusBadge status="approved" label={`In use, v${t.published.version}`} />}
      {t.state === 'pending' ? <StatusBadge status="in-review" label="Waiting for approval" /> : !t.published ? <StatusBadge status="draft" label="Draft" /> : hasChanges(t) && <StatusBadge status="draft" label="Unpublished changes" />}
    </span>
  );
}

export default function TemplatesPage() {
  const data = useTemplateData();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'teams' ? 'teams' : params.get('tab') === 'rules' ? 'rules' : 'templates';
  const [kind, setKind] = useState<TemplateKind | ''>('');
  const [adding, setAdding] = useState<'upload' | 'ours' | null>(null);
  const last = useRef<'upload' | 'ours'>('upload');
  if (adding) last.current = adding;
  const root = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const rows = useMemo(() => (data.rows ?? []).filter((t) => !kind || t.kind === kind), [data.rows, kind]);
  useReveal(root, '[data-reveal]', { deps: [data.loaded, tab], y: 12, stagger: 0.05 });
  useListMotion(list, rows.map((r) => r.id).join());

  if (!data.loaded) return <PageSkeleton />;
  const all = data.rows!;
  return (
    <div>
      <PageHeader
        title="Templates"
        description="Use your own formats for documents and test cases. Each application or team can have its own."
        actions={!data.viewOnly && <div className="flex flex-wrap gap-2"><button type="button" className="btn btn-secondary" onClick={() => setAdding('ours')}>Start from our format</button><button type="button" className="btn btn-primary" onClick={() => setAdding('upload')}><FileUp size={16} aria-hidden />Upload a template</button></div>}
      />
      <Tabs<Tab> label="Template views" active={tab} onChange={(t) => setParams(t === 'templates' ? {} : { tab: t }, { replace: true })} tabs={[
        { id: 'templates', label: 'Templates', icon: LayoutTemplate, count: all.length }, { id: 'teams', label: 'Teams', icon: Users, count: data.teams!.length }, { id: 'rules', label: 'Publishing rules', icon: Scale },
      ]} />
      <TabPanel id={tab}>
        <div ref={root} className="mt-6 space-y-6">
          {tab === 'teams' && <TeamsTab data={data} />}
          {tab === 'rules' && <RulesTab data={data} />}
          {tab === 'templates' && (
            <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
              <div ref={list} className="space-y-6">
                {all.length === 0 ? (
                  <div data-reveal><EmptyState icon={LayoutTemplate} title="No templates of your own yet" description="Until you add one, documents use the Application DNA format. Upload a Word or Excel file your team already uses." /></div>
                ) : (
                  <>
                    <div role="group" aria-label="Filter by type" className="flex flex-wrap gap-1.5" data-reveal>
                      {(['', ...KINDS] as const).map((k) => <button key={k || 'all'} type="button" aria-pressed={kind === k} className={`btn btn-sm ${kind === k ? 'border-primary bg-primary-container text-on-surface' : 'btn-secondary'}`} onClick={() => setKind(k)}>{k ? KIND_LABEL[k] : 'All'}</button>)}
                    </div>
                    {rows.length === 0 && <p className="text-on-surface-variant">No templates of this type.</p>}
                    {SCOPES.map((scope) => {
                      const here = rows.filter((t) => t.scope === scope);
                      if (!here.length) return null;
                      return (
                        <section key={scope} className="card p-0" data-reveal data-flip-id={scope} aria-label={scope}>
                          <h2 className="border-b border-outline-variant px-5 py-3 font-semibold">{scope === 'organisation' ? 'Whole organisation' : scope === 'team' ? 'Teams' : 'Applications'}</h2>
                          <ul>
                            {here.map((t) => (
                              <li key={t.id} data-flip-id={t.id}>
                                <Link to={`/templates/${t.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 transition-colors hover:bg-surface-low">
                                  <span className="text-primary">{t.kind === 'testcases' ? <FileSpreadsheet size={18} aria-hidden /> : <FileText size={18} aria-hidden />}</span>
                                  <span className="min-w-0 flex-1 basis-48"><span className="block truncate font-medium">{t.name}</span><span className="block truncate text-label-md font-normal text-on-surface-variant">{KIND_LONG[t.kind]}{scope !== 'organisation' && `, ${data.place(t)}`}</span></span>
                                  <TemplateState t={t} />
                                </Link>
                              </li>
                            ))}
                          </ul>
                        </section>
                      );
                    })}
                  </>
                )}
              </div>
              <WhichOne data={data} />
            </div>
          )}
        </div>
      </TabPanel>
      <NewTemplateModal open={!!adding} mode={adding ?? last.current} data={data} onClose={() => setAdding(null)} />
    </div>
  );
}

/** Answers "which format will this project get?" before anyone generates a document. */
function WhichOne({ data }: { data: TemplateData }) {
  const [projectId, setProjectId] = useState('');
  const projects = data.projects ?? [];
  const project = projects.find((p) => p.id === projectId) ?? projects[0];
  return (
    <aside className="card h-fit" data-reveal aria-label="Which template is used">
      <h2 className="flex items-center gap-2 text-headline-md"><ListChecks size={18} aria-hidden className="text-primary" />What a project gets</h2>
      <p className="mt-1 text-body-md text-on-surface-variant">An application&apos;s template comes first, then the team&apos;s, then the organisation&apos;s.</p>
      {!project ? <p className="mt-4 text-body-md text-on-surface-variant">Create a project to see its templates here.</p> : (
        <>
          <label htmlFor="which-project" className="field-label mt-4">Project</label>
          <select id="which-project" className="input" value={project.id} onChange={(e) => setProjectId(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <dl className="mt-4 space-y-3">
            {KINDS.map((k) => {
              const r = resolveTemplate(k, project, data.rows ?? [], { applications: data.applications ?? [], teams: data.teams ?? [] });
              return (
                <div key={k}>
                  <dt className="text-label-md text-on-surface-variant">{KIND_LABEL[k]}</dt>
                  <dd>{r.auto ? r.auto.use.id ? <><Link to={`/templates/${r.auto.use.id}`} className="font-medium underline">{r.auto.use.name}</Link> <span className="text-on-surface-variant">({r.auto.where})</span></> : 'Application DNA format' : `You choose: ${r.clash.map((c) => c.where).join(' and ')} have different templates`}</dd>
                </div>
              );
            })}
          </dl>
        </>
      )}
    </aside>
  );
}
