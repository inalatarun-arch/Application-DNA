import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { History } from 'lucide-react';
import { db } from '@/db/db';
import { MAX_CHANGES } from '@/db/changeLog';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import PageSkeleton from '@/components/ui/Skeleton';
import { formatDateTime } from '@/lib/format';

const PAGE = 100;
const KIND: Record<string, string> = {
  applications: 'Application', modules: 'Module', screens: 'Screen', screenMedia: 'Screen image', functionalities: 'Functionality',
  technicalComponents: 'Component', projects: 'Project', requirements: 'Requirement', artifacts: 'Artifact', testCases: 'Test case',
  defects: 'Defect', meetings: 'Meeting', candidates: 'Suggestion', deliveryDocuments: 'Document', deliveryDocumentVersions: 'Document version',
  deliveryApprovals: 'Approval', organizationTemplates: 'Template', deliveryStories: 'Story', requirementTraces: 'Trace link',
};

export default function HistoryPage() {
  const [shown, setShown] = useState(PAGE);
  const [onlyAssistant, setOnlyAssistant] = useState(false);
  const data = useLiveQuery(async () => {
    const all = db.changeLog.orderBy('at').reverse();
    const rows = await (onlyAssistant ? all.filter((c) => c.actor === 'assistant') : all).limit(shown + 1).toArray();
    return { rows: rows.slice(0, shown), more: rows.length > shown };
  }, [shown, onlyAssistant]);

  // Keep the log bounded so it never dominates backups.
  useEffect(() => {
    void (async () => {
      const extra = (await db.changeLog.count()) - MAX_CHANGES;
      if (extra > 0) await db.changeLog.bulkDelete(await db.changeLog.orderBy('at').limit(extra).primaryKeys());
    })();
  }, []);

  return (
    <div>
      <PageHeader title="Change history" description="Every record created, changed or deleted in this browser, newest first." />
      <label className="mb-4 inline-flex items-center gap-2 text-body-md">
        <input type="checkbox" checked={onlyAssistant} onChange={(e) => setOnlyAssistant(e.target.checked)} />
        Only changes made by the Assistant
      </label>
      {!data ? (
        <PageSkeleton />
      ) : data.rows.length === 0 ? (
        <EmptyState icon={History} title="No changes recorded" description="Changes made from now on appear here." />
      ) : (
        <section className="card p-0">
          <ul className="divide-y divide-outline-variant">
            {data.rows.map((c) => (
              <li key={c.id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-5 py-2.5">
                <span className="min-w-0 flex-1 basis-64">
                  <span className="text-on-surface-variant">{KIND[c.table] ?? c.table} {c.action}: </span>
                  <span className="break-words font-medium">{c.label}</span>
                  {c.fields.length > 0 && <span className="block text-label-md font-normal text-on-surface-variant">Changed {c.fields.join(', ')}</span>}
                </span>
                {c.actor === 'assistant' && <span className="rounded-full bg-primary-container px-2 py-0.5 text-label-md">Assistant</span>}
                <span className="text-label-md font-normal text-on-surface-variant">{formatDateTime(c.at)}</span>
              </li>
            ))}
          </ul>
          {data.more && (
            <div className="border-t border-outline-variant p-3 text-center">
              <button type="button" className="btn btn-secondary" onClick={() => setShown((n) => n + PAGE)}>Show older changes</button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
