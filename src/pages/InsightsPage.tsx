import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import { db } from '@/db/db';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import PageSkeleton from '@/components/ui/Skeleton';
import { buildInsights, type InsightSeverity } from '@/lib/insights';
import { cn } from '@/lib/cn';
import { plural } from '@/lib/plural';

const TONE: Record<InsightSeverity, { label: string; cls: string }> = {
  high: { label: 'High', cls: 'bg-error-container text-error' },
  medium: { label: 'Medium', cls: 'bg-warning-container text-warning' },
  low: { label: 'Low', cls: 'bg-surface-container text-on-surface-variant' },
};
const SHOWN = 8;

export default function InsightsPage() {
  const insights = useLiveQuery(async () => {
    const [applications, functionalities, projects, requirements, testCases, defects, artifacts, documents] = await Promise.all([
      db.applications.toArray(), db.functionalities.toArray(), db.projects.toArray(), db.requirements.toArray(),
      db.testCases.toArray(), db.defects.toArray(), db.artifacts.toArray(), db.deliveryDocuments.toArray(),
    ]);
    return buildInsights({ applications, functionalities, projects, requirements, testCases, defects, artifacts, documents });
  }, []);

  return (
    <div>
      <PageHeader title="Alerts" description="Gaps and risks found by checking your records. No AI is used and nothing leaves this browser." />
      {!insights ? (
        <PageSkeleton />
      ) : insights.length === 0 ? (
        <EmptyState icon={CheckCircle2} title="Nothing to flag" description="No gaps found in your applications, projects and tests." />
      ) : (
        <div className="space-y-4">
          {insights.map((i) => (
            <section key={i.id} className="card" aria-label={i.title}>
              <div className="flex flex-wrap items-center gap-2">
                <span className={cn('rounded-full px-2 py-0.5 text-label-md', TONE[i.severity].cls)}>{TONE[i.severity].label}</span>
                <h2 className="text-headline-md">{i.title}</h2>
                <span className="ml-auto text-label-md font-normal text-on-surface-variant">{plural(i.items.length, 'item')}</span>
              </div>
              <p className="mt-1 text-body-md text-on-surface-variant">{i.why}</p>
              <ul className="mt-3 divide-y divide-outline-variant">
                {i.items.slice(0, SHOWN).map((item) => (
                  <li key={item.id}>
                    <Link to={item.to} className="-mx-2 flex items-center gap-3 rounded px-2 py-2 hover:bg-surface-low">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate">{item.label}</span>
                        {item.note && <span className="block truncate text-label-md font-normal text-on-surface-variant">{item.note}</span>}
                      </span>
                      <ArrowRight size={16} aria-hidden className="shrink-0 text-on-surface-variant" />
                    </Link>
                  </li>
                ))}
              </ul>
              {i.items.length > SHOWN && <p className="mt-2 text-label-md font-normal text-on-surface-variant">and {i.items.length - SHOWN} more</p>}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
