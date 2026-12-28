/** Runs the steps behind a delivery pack: impact assessment, missing tests, contradictions, risks and sign-off. */
import { db, nowIso } from '@/db/db';
import { DEFAULT_APPROVAL_MATRIX, getRequiredRoles } from '@/db/delivery';
import type { Requirement } from '@/db/types';
import { collectStatements, findConflicts } from '@/lib/conflicts';
import { buildPack } from '@/lib/deliveryPack';
import type { GraphSource } from '@/lib/graphModel';
import { computeScope } from '@/lib/projectScope';
import { releaseChecks } from '@/lib/release';
import type { GeneratedCase } from '@/lib/testModel';
import { describeError, isGeminiError } from './geminiService';
import { assessImpact, type ImpactAssessment } from './impactAI';
import { generateTestCases } from './testAI';

/** Each one is a separate AI request, so the pack stays affordable on a free plan. */
const MAX_DRAFTED = 3;

export interface PackResult {
  markdown: string;
  impact: ImpactAssessment;
  model: string;
  drafted: Array<{ requirement: Requirement; cases: GeneratedCase[] }>;
  problems: string[];
}

export async function prepareDeliveryPack(projectId: string, change: string, onStep: (label: string) => void, signal?: AbortSignal): Promise<PackResult> {
  const project = await db.projects.get(projectId);
  if (!project) throw new Error('No project has that id.');
  const [applications, modules, screens, functionalities, components, requirements, tests, defects, meetings, code, required] = await Promise.all([
    db.applications.toArray(), db.modules.toArray(), db.screens.toArray(), db.functionalities.toArray(), db.technicalComponents.toArray(), db.requirements.toArray(),
    db.testCases.where({ projectId }).toArray(), db.defects.toArray(), db.meetings.where({ projectId }).toArray(), db.codeLinks.toArray(), getRequiredRoles(),
  ]);
  const own = requirements.filter((r) => r.projectId === projectId && r.status !== 'rejected');
  const at = nowIso();
  // A change that is not written up yet is assessed as if it were a draft requirement.
  const asked: Requirement[] = change ? [{ id: 'requested-change', createdAt: at, updatedAt: at, projectId, kind: 'functional', title: change.split(/[.\n]/)[0].slice(0, 160), description: change, acceptanceCriteria: [], status: 'draft', functionalityIds: [] }] : [];
  if (!own.length && !asked.length) throw new Error('That project has no requirements yet, and no change was described, so there is nothing to assess.');

  onStep('Assessing the impact');
  const source: GraphSource = { applications, modules, screens, functionalities, components, requirements };
  const scope = computeScope(project, source, own);
  const run = await assessImpact(project, [...asked, ...own], scope, source, 'standard', signal);

  const covered = new Set(tests.flatMap((t) => t.requirementIds));
  const untested = own.filter((r) => !covered.has(r.id) && r.kind !== 'epic' && r.kind !== 'feature').sort((a, b) => Number(b.status === 'approved') - Number(a.status === 'approved'));
  const drafted: PackResult['drafted'] = [];
  const problems: string[] = [];
  for (const requirement of untested.slice(0, MAX_DRAFTED)) {
    onStep(`Drafting tests for "${requirement.title.slice(0, 60)}"`);
    try {
      const { cases } = await generateTestCases(requirement, undefined, 'sit', [], signal);
      if (cases.length) drafted.push({ requirement, cases });
    } catch (e) {
      if (isGeminiError(e) && e.code === 'ABORTED') throw e;
      // The impact assessment is already done and worth having, so keep going without these tests.
      problems.push(`Tests for "${requirement.title}" could not be drafted: ${describeError(e)}`);
      break;
    }
  }

  onStep('Checking rules, risks and sign-off');
  const inScope = [...new Map([...scope.directComponents, ...scope.dependencyComponents.map((d) => d.component)].map((c) => [c.id, c])).values()];
  const ids = new Set(inScope.map((c) => c.id));
  const touched = new Set([...scope.functionalities, ...scope.outsideFunctionalities].map((f) => f.id));
  const markdown = buildPack({
    project, change, on: at.slice(0, 10), requirements: own, impact: run.assessment, drafted, untestedLeft: untested.length - drafted.length,
    conflicts: findConflicts(collectStatements([...asked, ...own], functionalities.filter((f) => touched.has(f.id)))),
    components: inScope, code, pastDefects: defects.filter((d) => d.technicalComponentIds.some((id) => ids.has(id))).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    openQuestions: meetings.flatMap((m) => m.openQuestions).slice(0, 15),
    approvers: required.map((r) => DEFAULT_APPROVAL_MATRIX.find((m) => m.role === r)?.label ?? r),
    checks: releaseChecks(own, tests, defects.filter((d) => d.projectId === projectId), true),
  });
  return { markdown, impact: run.assessment, model: run.model, drafted, problems };
}
