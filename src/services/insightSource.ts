/** Loads everything the rule-based checks need, in one place, for the Alerts page, the Assistant and the dashboard. */
import { db } from '@/db/db';
import { getSetting } from '@/db/settings';
import { buildInsights, type Insight } from '@/lib/insights';
import { AI_CONFLICTS_KEY, type AiConflictSet } from './conflictAI';

export async function loadInsights(): Promise<Insight[]> {
  const [applications, functionalities, components, projects, requirements, testCases, defects, artifacts, documents, codeLinks, testRuns, aiConflicts] = await Promise.all([
    db.applications.toArray(), db.functionalities.toArray(), db.technicalComponents.toArray(), db.projects.toArray(), db.requirements.toArray(), db.testCases.toArray(),
    db.defects.toArray(), db.artifacts.toArray(), db.deliveryDocuments.toArray(), db.codeLinks.toArray(), db.testRuns.toArray(), getSetting<AiConflictSet>(AI_CONFLICTS_KEY, {}),
  ]);
  return buildInsights({ applications, functionalities, components, projects, requirements, testCases, defects, artifacts, documents, codeLinks, testRuns, aiConflicts: Object.values(aiConflicts).flatMap((c) => c.found) });
}
