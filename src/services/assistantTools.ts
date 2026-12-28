/** The repository lookups and approved writes available to the Assistant. */
import { db, newId, nowIso } from '@/db/db';
import { asAssistant } from '@/db/changeLog';
import { addRequirement } from '@/db/projects';
import { getSetting, setSetting } from '@/db/settings';
import type { AssistantProposal, Project, TestLevel } from '@/db/types';
import { balanced, rank } from '@/lib/retrieval';
import { computeScope } from '@/lib/projectScope';
import { plural } from '@/lib/plural';
import type { GraphSource } from '@/lib/graphModel';
import type { AssistantAction, AssistantTools, SourceRef, ToolResult } from '@/lib/assistant';
import { collectStatements, findConflicts } from '@/lib/conflicts';
import { similarDefects } from '@/lib/defectPatterns';
import { statusReport } from '@/lib/statusReport';
import { compact } from '@/prompts';
import { prepareDeliveryPack } from './deliveryPack';
import { getGatewayUrl, linksFor, sendRequirement, SYSTEM_LABEL, ticketText } from './gateway';
import { assessImpact } from './impactAI';
import { loadInsights } from './insightSource';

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

/** What the built-in specialists can do. Custom specialists use a subset chosen by the user. */
export const ALL_ACTIONS = ['search', 'read', 'list', 'alerts', 'conflicts', 'similar_defects', 'status_report', 'assess_impact', 'delivery_pack'];
export const ALL_PROPOSALS: AssistantProposal['type'][] = ['add_requirement', 'add_test_cases', 'log_defect', 'create_ticket', 'remember'];

const projectRef = (p: Project): SourceRef => ({ id: p.id, label: p.name, to: `/projects/${p.id}` });
const noProject: ToolResult = { text: 'No project has that id.' };

function buildActions(signal?: AbortSignal): Record<string, AssistantAction> {
  return {
    search: {
      needs: ['query'], label: (a) => `Searched for "${a.query}"`,
      async run({ query }) {
        const all = await loadEntries();
        const byKey = new Map(all.map((e) => [e.id, e]));
        // rank() carries `kind` through, so the record id travels in it.
        const hits = rank(all.map((e) => ({ kind: e.id, name: e.label, text: compact(e.data, 2000) })), query);
        const grouped = hits.map((h) => ({ score: h.score, group: byKey.get(h.kind)!.kind, entry: byKey.get(h.kind)! }));
        const out = result(balanced(grouped, SEARCH_MAX).map((h) => h.entry), 500, 'No records matched.');
        if (hits.length > SEARCH_MAX) out.text += `\n(showing ${SEARCH_MAX} of ${hits.length} matches; search more precisely or use list)`;
        return out;
      },
    },
    read: {
      needs: ['id'], label: (a, nameOf) => `Read ${nameOf(a.id)}`,
      run: async ({ id }) => result((await loadEntries()).filter((e) => e.id === id), 7000, 'No record has that id.'),
    },
    list: {
      needs: ['type'], label: (a) => `Listed ${a.type}`,
      async run({ type, projectId }) {
        const kind = LIST_KIND[type.toLowerCase()];
        if (!kind) return { text: 'Unknown list type.' };
        const found = (await loadEntries()).filter((e) => e.kind === kind && (!projectId || e.projectId === projectId));
        const out = result(found.slice(0, LIST_MAX), 250, 'None found.');
        if (found.length > LIST_MAX) out.text += `\n(showing ${LIST_MAX} of ${found.length})`;
        return out;
      },
    },
    alerts: {
      label: () => 'Checked alerts',
      async run() {
        const insights = await loadInsights();
        return {
          text: insights.map((i) => `${i.severity.toUpperCase()}: ${i.title} (${i.items.length})\n${i.items.slice(0, 8).map((x) => `  id=${x.id} "${x.label}"${x.note ? ` (${x.note})` : ''}`).join('\n')}`).join('\n') || 'No alerts.',
          refs: insights.flatMap((i) => i.items.slice(0, 8).map(({ id, label, to }) => ({ id, label, to }))),
        };
      },
    },
    conflicts: {
      label: () => 'Looked for contradicting rules',
      async run({ projectId }) {
        const [requirements, functionalities] = await Promise.all([db.requirements.toArray(), db.functionalities.toArray()]);
        const found = findConflicts(collectStatements(requirements, functionalities)).filter((c) => !projectId || c.a.group === projectId);
        return {
          text: found.map((c) => `id=${c.a.recordId} "${c.a.text}" AGAINST id=${c.b.recordId} "${c.b.text}": ${c.reason}`).join('\n') || 'No contradictions found by comparing wording and numbers.',
          refs: found.flatMap((c) => [c.a, c.b].map((x) => ({ id: x.recordId, label: x.recordLabel, to: x.to }))),
        };
      },
    },
    similar_defects: {
      needs: ['id'], label: (a, nameOf) => `Compared ${nameOf(a.id)} with earlier defects`,
      async run({ id }) {
        const all = await db.defects.toArray();
        const target = all.find((d) => d.id === id);
        if (!target) return { text: 'No defect has that id.' };
        const found = similarDefects(target, all, 5);
        return {
          text: found.map((s) => `id=${s.defect.id} "${s.defect.title}" [${s.defect.status}, ${s.why}] ${compact({ description: s.defect.description, analysis: s.defect.aiAnalysis }, 800)}`).join('\n') || 'No earlier defect looks like this one.',
          refs: found.map((s) => ({ id: s.defect.id, label: s.defect.title, to: '/testing?tab=defects' })),
        };
      },
    },
    status_report: {
      needs: ['projectId'], label: (a, nameOf) => `Worked out the status of ${nameOf(a.projectId)}`,
      async run({ projectId }) {
        const report = await loadStatus(projectId);
        return report ? { text: report.markdown, refs: [projectRef(report.project)] } : noProject;
      },
    },
    assess_impact: {
      needs: ['projectId'], label: () => 'Ran an impact assessment',
      async run({ projectId }) {
        const project = await db.projects.get(projectId);
        if (!project) return noProject;
        const [applications, modules, screens, functionalities, components, requirements] = await Promise.all([
          db.applications.toArray(), db.modules.toArray(), db.screens.toArray(), db.functionalities.toArray(), db.technicalComponents.toArray(), db.requirements.toArray(),
        ]);
        const source: GraphSource = { applications, modules, screens, functionalities, components, requirements };
        const own = requirements.filter((r) => r.projectId === projectId);
        if (!own.length) return { text: 'That project has no requirements, so there is nothing to assess.' };
        const run = await assessImpact(project, own, computeScope(project, source, own), source, 'standard', signal);
        return {
          text: compact(run.assessment, 7000), refs: [projectRef(project)],
          proposals: [proposal('save_impact', `Save the impact assessment to ${project.name}`, { projectId, assessment: run.assessment, model: run.model })],
        };
      },
    },
    delivery_pack: {
      needs: ['projectId'], label: () => 'Prepared a delivery pack',
      async run({ projectId, change = '' }, onStep) {
        const project = await db.projects.get(projectId);
        if (!project) return noProject;
        const pack = await prepareDeliveryPack(projectId, change, onStep, signal);
        return {
          text: `${pack.markdown}${pack.problems.length ? `\n\nPROBLEMS\n${pack.problems.join('\n')}` : ''}\n\n(The full document is attached to your answer. Summarise the decisions the user must make; do not repeat it.)`,
          refs: [projectRef(project)],
          proposals: [
            proposal('save_pack', `Save the delivery pack to ${project.name}`, { projectId, markdown: pack.markdown, assessment: pack.impact, model: pack.model }),
            ...pack.drafted.map((d) => proposal('add_test_cases', `Add ${plural(d.cases.length, 'SIT test case')} for "${d.requirement.title}"`, { requirementId: d.requirement.id, level: 'sit', cases: d.cases })),
          ],
        };
      },
    },
  };
}

/** Everything the status report needs for one project. */
export async function loadStatus(projectId: string) {
  const project = await db.projects.get(projectId);
  if (!project) return null;
  const [requirements, tests, defects, meetings, links, runs, impacts] = await Promise.all([
    db.requirements.where({ projectId }).toArray(), db.testCases.where({ projectId }).toArray(), db.defects.where({ projectId }).toArray(), db.meetings.where({ projectId }).toArray(),
    db.externalLinks.where({ projectId }).toArray(), db.testRuns.where({ projectId }).toArray(), db.artifacts.where({ projectId }).filter((a) => a.kind === 'impact-assessment').count(),
  ]);
  return { project, ...statusReport({ project, requirements, tests, defects, meetings, links, runs, hasImpact: impacts > 0 }) };
}

export function createAssistantTools(allow: { actions: string[]; proposals: string[] }, signal?: AbortSignal): AssistantTools {
  const all = buildActions(signal);
  return {
    actions: Object.fromEntries(allow.actions.filter((a) => a in all).map((a) => [a, all[a]])),
    async overview() {
      const entries = await loadEntries();
      const top = entries.filter((e) => e.kind === 'application' || e.kind === 'project').slice(0, 60);
      const counts = new Map<string, number>();
      for (const e of entries) counts.set(e.kind, (counts.get(e.kind) ?? 0) + 1);
      return {
        text: `${[...counts].map(([k, n]) => `${n} x ${k}`).join(', ') || 'The repository is empty.'}\n${top.map((e) => `[${e.kind}] id=${e.id} "${e.label}"`).join('\n')}`,
        refs: top.map(({ id, label, to }) => ({ id, label, to })),
      };
    },
    async checkProposal(raw) {
      const type = str(raw.type);
      if (type && !allow.proposals.includes(type)) return 'a kind of change this specialist may not make';
      if (type === 'create_ticket') {
        const system = oneOf(raw.system, ['jira', 'azure'] as const, 'jira');
        const requirement = await db.requirements.get(str(raw.requirementId));
        if (!requirement) return 'a ticket named a requirement that does not exist';
        if (!getGatewayUrl()) return `${SYSTEM_LABEL[system]} is not connected yet`;
        const linked = (await linksFor(requirement.id)).find((l) => l.system === system);
        if (linked) return `"${requirement.title}" already has ticket ${linked.key}`;
        return proposal('create_ticket', `Create a ${SYSTEM_LABEL[system]} ticket for "${requirement.title}"`, { system, requirementId: requirement.id, preview: ticketText(requirement) });
      }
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
    if (p.type === 'create_ticket') {
      const requirement = await db.requirements.get(str(d.requirementId));
      if (!requirement) throw new Error('That requirement has since been deleted.');
      // An empty project uses the default set on the gateway.
      await sendRequirement(d.system === 'azure' ? 'azure' : 'jira', requirement, '', requirement.kind === 'epic' ? 'Epic' : d.system === 'azure' ? 'User Story' : 'Story');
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
    } else if (p.type === 'save_impact' || p.type === 'save_pack') {
      if (p.type === 'save_pack') {
        const before = await db.artifacts.where('projectId').equals(project.id).filter((a) => a.kind === 'delivery-pack').toArray();
        const n = before.reduce((x, a) => Math.max(x, a.version), 0) + 1;
        await db.artifacts.add({ id: newId(), createdAt: at, updatedAt: at, projectId: project.id, kind: 'delivery-pack', title: `Delivery pack v${n}`, content: str(d.markdown, 400_000), version: n, status: 'draft', approvals: [], generatedBy: { model: str(d.model), at } });
      }
      const earlier = await db.artifacts.where('projectId').equals(project.id).filter((a) => a.kind === 'impact-assessment').toArray();
      const version = earlier.reduce((n, a) => Math.max(n, a.version), 0) + 1;
      await db.artifacts.add({
        id: newId(), createdAt: at, updatedAt: at, projectId: project.id, kind: 'impact-assessment', title: `Impact assessment v${version}`,
        content: JSON.stringify(d.assessment), version, status: 'draft', approvals: [], generatedBy: { model: str(d.model), at },
      });
    }
  });
}
