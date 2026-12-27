/** The repository lookups and approved writes available to the Assistant. */
import { db, newId, nowIso } from '@/db/db';
import { asAssistant } from '@/db/changeLog';
import { addRequirement } from '@/db/projects';
import { getSetting, setSetting } from '@/db/settings';
import type { AssistantProposal, TestLevel } from '@/db/types';
import { balanced, rank } from '@/lib/retrieval';
import { buildInsights } from '@/lib/insights';
import { computeScope } from '@/lib/projectScope';
import { plural } from '@/lib/plural';
import type { GraphSource } from '@/lib/graphModel';
import type { AssistantTools, SourceRef, ToolResult } from '@/lib/assistant';
import { compact } from '@/prompts';
import { assessImpact } from './impactAI';

export const MEMORY_KEY = 'assistant.memory';
const MAX_MEMORY = 30;

export const getMemory = () => getSetting<string[]>(MEMORY_KEY, []);
export const forgetNote = async (note: string) => setSetting(MEMORY_KEY, (await getMemory()).filter((n) => n !== note));

const str = (v: unknown, max = 4000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const strs = (v: unknown) => (Array.isArray(v) ? v.map((x) => str(x, 600)).filter(Boolean).slice(0, 30) : []);
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

interface Entry extends SourceRef {
  kind: string;
  data: unknown;
  projectId?: string;
}

async function loadEntries(): Promise<Entry[]> {
  const [apps, mods, screens, funcs, comps, projects, reqs, tests, defects, meetings, documents] = await Promise.all([
    db.applications.toArray(), db.modules.toArray(), db.screens.toArray(), db.functionalities.toArray(), db.technicalComponents.toArray(),
    db.projects.toArray(), db.requirements.toArray(), db.testCases.toArray(), db.defects.toArray(), db.meetings.toArray(), db.deliveryDocuments.toArray(),
  ]);
  const fnName = new Map(funcs.map((f) => [f.id, f.name]));
  const names = (ids: string[] | undefined) => (ids ?? []).map((id) => fnName.get(id)).filter(Boolean);
  const project = (id: string) => `/projects/${id}`;
  const entry = (kind: string, id: string, label: string, to: string, data: unknown, projectId?: string): Entry => ({ kind, id, label, to, data, projectId });
  return [
    ...apps.map((x) => entry('application', x.id, x.name, `/applications/${x.id}`, { vendor: x.vendor, domain: x.domain, description: x.description, stack: x.technicalStack, businessOwner: x.businessOwner })),
    ...mods.map((x) => entry('module', x.id, x.name, `/applications/${x.applicationId}/modules/${x.id}`, { description: x.description })),
    ...screens.map((x) => entry('screen', x.id, x.name, `/applications/${x.applicationId}/screens/${x.id}`, { purpose: x.purpose, process: x.businessProcess, fields: (x.uiElements ?? []).slice(0, 30).map((u) => u.name), rules: x.validationRules, approval: x.approvalLogic, upstream: x.upstreamSystems, downstream: x.downstreamSystems })),
    ...funcs.map((x) => entry('functionality', x.id, x.name, `/applications/${x.applicationId}`, { description: x.description, purpose: x.businessPurpose, roles: x.userRoles, inputs: x.inputs, outputs: x.outputs, exceptions: x.exceptions, upstream: x.upstreamSystems, downstream: x.downstreamSystems })),
    ...comps.map((x) => entry('component', x.id, x.name, `/applications/${x.applicationId}/technical/${x.id}`, { kind: x.kind, description: x.description, usedBy: names(x.functionalityIds), columns: x.columns?.map((c) => c.name), metadata: x.metadata })),
    ...projects.map((x) => entry('project', x.id, x.name, project(x.id), { description: x.description, status: x.status, priority: x.priority, targetDate: x.targetDate }, x.id)),
    ...reqs.map((x) => entry('requirement', x.id, x.title, project(x.projectId), { kind: x.kind, status: x.status, priority: x.priority, description: x.description, acceptanceCriteria: x.acceptanceCriteria, functionalities: names(x.functionalityIds) }, x.projectId)),
    ...tests.map((x) => entry('test case', x.id, x.scenario, '/testing', { level: x.level, status: x.status, steps: x.steps, expected: x.expectedResult, requirementIds: x.requirementIds }, x.projectId)),
    ...defects.map((x) => entry('defect', x.id, x.title, '/testing', { severity: x.severity, status: x.status, description: x.description, analysis: x.aiAnalysis }, x.projectId)),
    ...meetings.map((x) => entry('meeting', x.id, x.title, project(x.projectId), { date: x.meetingDate, summary: x.summary, keyPoints: x.keyPoints, decisions: x.decisions, actions: x.actionItems, openQuestions: x.openQuestions }, x.projectId)),
    ...documents.map((x) => entry('document', x.id, x.title, '/studio', { type: x.type, status: x.status, content: x.content }, x.projectId)),
  ];
}

const line = (e: Entry, max: number) => `[${e.kind}] id=${e.id} "${e.label}" ${compact(e.data, max)}`;
const result = (entries: Entry[], max: number, none: string): ToolResult => ({
  text: entries.length ? entries.map((e) => line(e, max)).join('\n') : none,
  refs: entries.map(({ id, label, to }) => ({ id, label, to })),
});

const LIST_KIND: Record<string, string> = { applications: 'application', projects: 'project', requirements: 'requirement', testcases: 'test case', defects: 'defect' };
const LIST_MAX = 60;
const SEARCH_MAX = 20;

const proposal = (type: AssistantProposal['type'], summary: string, data: Record<string, unknown>): AssistantProposal => ({ id: newId(), type, summary, data, status: 'pending' });

export function createAssistantTools(signal?: AbortSignal): AssistantTools {
  return {
    async overview() {
      const all = await loadEntries();
      const top = all.filter((e) => e.kind === 'application' || e.kind === 'project').slice(0, 60);
      const counts = new Map<string, number>();
      for (const e of all) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
      return {
        text: `${[...counts].map(([k, n]) => `${n} x ${k}`).join(', ') || 'The repository is empty.'}\n${top.map((e) => `[${e.kind}] id=${e.id} "${e.label}"`).join('\n')}`,
        refs: top.map(({ id, label, to }) => ({ id, label, to })),
      };
    },
    async search(query) {
      const all = await loadEntries();
      const byKey = new Map(all.map((e) => [e.id, e]));
      const hits = rank(all.map((e) => ({ kind: e.id, name: e.label, text: compact(e.data, 2000) })), query);
      // rank() carries `kind` through, so the record id travels in it.
      const grouped = hits.map((h) => ({ score: h.score, group: byKey.get(h.kind)!.kind, entry: byKey.get(h.kind)! }));
      const out = result(balanced(grouped, SEARCH_MAX).map((h) => h.entry), 500, 'No records matched.');
      if (hits.length > SEARCH_MAX) out.text += `\n(showing ${SEARCH_MAX} of ${hits.length} matches; search more precisely or use list)`;
      return out;
    },
    async read(id) {
      return result((await loadEntries()).filter((e) => e.id === id), 7000, 'No record has that id.');
    },
    async list(type, projectId) {
      const kind = LIST_KIND[type.toLowerCase()];
      if (!kind) return { text: 'Unknown list type.' };
      const found = (await loadEntries()).filter((e) => e.kind === kind && (!projectId || e.projectId === projectId));
      const out = result(found.slice(0, LIST_MAX), 250, 'None found.');
      if (found.length > LIST_MAX) out.text += `\n(showing ${LIST_MAX} of ${found.length})`;
      return out;
    },
    async alerts() {
      const [applications, functionalities, projects, requirements, testCases, defects, artifacts, documents] = await Promise.all([
        db.applications.toArray(), db.functionalities.toArray(), db.projects.toArray(), db.requirements.toArray(),
        db.testCases.toArray(), db.defects.toArray(), db.artifacts.toArray(), db.deliveryDocuments.toArray(),
      ]);
      const insights = buildInsights({ applications, functionalities, projects, requirements, testCases, defects, artifacts, documents });
      return {
        text: insights.map((i) => `${i.severity.toUpperCase()}: ${i.title} (${i.items.length})\n${i.items.slice(0, 8).map((x) => `  id=${x.id} "${x.label}"`).join('\n')}`).join('\n') || 'No alerts.',
        refs: insights.flatMap((i) => i.items.slice(0, 8).map(({ id, label, to }) => ({ id, label, to }))),
      };
    },
    async assessImpact(projectId) {
      const project = await db.projects.get(projectId);
      if (!project) return { text: 'No project has that id.' };
      const [applications, modules, screens, functionalities, components, requirements] = await Promise.all([
        db.applications.toArray(), db.modules.toArray(), db.screens.toArray(), db.functionalities.toArray(), db.technicalComponents.toArray(), db.requirements.toArray(),
      ]);
      const source: GraphSource = { applications, modules, screens, functionalities, components, requirements };
      const own = requirements.filter((r) => r.projectId === projectId);
      if (!own.length) return { text: 'That project has no requirements, so there is nothing to assess.' };
      const run = await assessImpact(project, own, computeScope(project, source, own), source, 'standard', signal);
      return {
        text: compact(run.assessment, 7000),
        refs: [{ id: project.id, label: project.name, to: `/projects/${project.id}` }],
        proposal: proposal('save_impact', `Save the impact assessment to ${project.name}`, { projectId, assessment: run.assessment, model: run.model }),
      };
    },
    async checkProposal(raw) {
      const type = str(raw.type);
      if (type === 'add_requirement') {
        const project = await db.projects.get(str(raw.projectId));
        const title = str(raw.title, 200);
        if (!project) return 'a requirement named a project that does not exist';
        if (!title) return 'a requirement had no title';
        return proposal('add_requirement', `Add requirement "${title}" to ${project.name}`, {
          projectId: project.id, title, description: str(raw.description), acceptanceCriteria: strs(raw.acceptanceCriteria),
          priority: oneOf(raw.priority, ['low', 'medium', 'high'] as const, 'medium'),
        });
      }
      if (type === 'add_test_cases') {
        const requirement = await db.requirements.get(str(raw.requirementId));
        if (!requirement) return 'test cases named a requirement that does not exist';
        const cases = (Array.isArray(raw.cases) ? raw.cases : []).filter(isRecord).slice(0, 20).map((c) => ({
          scenario: str(c.scenario, 300), steps: strs(c.steps), expectedResult: str(c.expectedResult, 1000),
          priority: oneOf(c.priority, ['low', 'medium', 'high'] as const, 'medium'),
        })).filter((c) => c.scenario && c.expectedResult);
        if (!cases.length) return 'the test cases were incomplete';
        const level = oneOf(raw.level, ['unit', 'sit', 'regression', 'uat'] as const, 'sit');
        return proposal('add_test_cases', `Add ${plural(cases.length, `${level.toUpperCase()} test case`)} for "${requirement.title}"`, { requirementId: requirement.id, level, cases });
      }
      if (type === 'log_defect') {
        const project = await db.projects.get(str(raw.projectId));
        const title = str(raw.title, 200);
        const description = str(raw.description);
        if (!project) return 'a defect named a project that does not exist';
        if (!title || !description) return 'a defect had no title or description';
        const linked = await db.requirements.get(str(raw.requirementId));
        return proposal('log_defect', `Log defect "${title}" on ${project.name}`, {
          projectId: project.id, title, description, severity: oneOf(raw.severity, ['low', 'medium', 'high', 'critical'] as const, 'medium'),
          requirementId: linked?.projectId === project.id ? linked.id : undefined,
        });
      }
      if (type === 'remember') {
        const note = str(raw.note, 300);
        return note ? proposal('remember', `Remember: ${note}`, { note }) : 'an empty note';
      }
      return 'a kind of change the Assistant cannot make';
    },
  };
}

/** Performs one approved proposal. Targets are re-checked because time may have passed. */
export async function applyProposal(p: AssistantProposal): Promise<void> {
  const d = p.data;
  await asAssistant(async () => {
    if (p.type === 'remember') {
      const notes = await getMemory();
      await setSetting(MEMORY_KEY, [...notes.filter((n) => n !== d.note), str(d.note, 300)].slice(-MAX_MEMORY));
      return;
    }
    if (p.type === 'add_test_cases') {
      const requirement = await db.requirements.get(str(d.requirementId));
      if (!requirement) throw new Error('That requirement has since been deleted.');
      const at = nowIso();
      const cases = d.cases as Array<{ scenario: string; steps: string[]; expectedResult: string; priority: 'low' | 'medium' | 'high' }>;
      await db.testCases.bulkAdd(cases.map((c) => ({ ...c, id: newId(), createdAt: at, updatedAt: at, projectId: requirement.projectId, requirementIds: [requirement.id], level: d.level as TestLevel, status: 'not-run' as const })));
      return;
    }
    const project = await db.projects.get(str(d.projectId));
    if (!project) throw new Error('That project has since been deleted.');
    const at = nowIso();
    if (p.type === 'add_requirement') {
      await addRequirement(project.id, {
        title: str(d.title, 200), description: str(d.description), acceptanceCriteria: strs(d.acceptanceCriteria),
        priority: d.priority as 'low' | 'medium' | 'high', source: 'Assistant',
      });
    } else if (p.type === 'log_defect') {
      const severity = d.severity as 'low' | 'medium' | 'high' | 'critical';
      await db.defects.add({
        id: newId(), createdAt: at, updatedAt: at, projectId: project.id, title: str(d.title, 200), description: str(d.description),
        severity, priority: severity === 'critical' ? 'high' : severity, status: 'open',
        requirementId: str(d.requirementId) || undefined, technicalComponentIds: [], screenshots: [],
      });
    } else if (p.type === 'save_impact') {
      const earlier = await db.artifacts.where('projectId').equals(project.id).filter((a) => a.kind === 'impact-assessment').toArray();
      const version = earlier.reduce((n, a) => Math.max(n, a.version), 0) + 1;
      await db.artifacts.add({
        id: newId(), createdAt: at, updatedAt: at, projectId: project.id, kind: 'impact-assessment', title: `Impact assessment v${version}`,
        content: JSON.stringify(d.assessment), version, status: 'draft', approvals: [], generatedBy: { model: str(d.model), at },
      });
    }
  });
}
