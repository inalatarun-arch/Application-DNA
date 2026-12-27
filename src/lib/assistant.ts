/**
 * The Assistant's working loop. It asks the model for one step at a time, runs lookups itself and
 * returns an answer with proposed changes. It never writes: proposals wait for the user's approval.
 * The model and the repository are passed in, so the loop can be tested without either.
 */
import type { AssistantProposal } from '@/db/types';

export interface SourceRef {
  id: string;
  label: string;
  to: string;
}

export interface ToolResult {
  text: string;
  refs?: SourceRef[];
  proposal?: AssistantProposal;
}

export interface AssistantTools {
  overview(): Promise<ToolResult>;
  search(query: string): Promise<ToolResult>;
  read(id: string): Promise<ToolResult>;
  list(type: string, projectId?: string): Promise<ToolResult>;
  alerts(): Promise<ToolResult>;
  assessImpact(projectId: string): Promise<ToolResult>;
  /** Returns a ready proposal, or the reason it cannot be used. */
  checkProposal(raw: Record<string, unknown>): Promise<AssistantProposal | string>;
}

export interface AssistantRequest {
  question: string;
  brief: string;
  memory: string[];
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
}

export interface AssistantReply {
  text: string;
  steps: string[];
  sources: SourceRef[];
  proposals: AssistantProposal[];
}

export const MAX_STEPS = 6;
const MAX_HISTORY = 6;
const MAX_RESULT = 8_000;
const MAX_NOTES = 30_000;

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n)}...(cut)` : s);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

export function buildPrompt(req: AssistantRequest, overview: string, notes: string[], lastStep: boolean): string {
  const history = req.history.slice(-MAX_HISTORY).map((t) => `${t.role === 'user' ? 'USER' : 'YOU'}: ${clip(t.text, 1500)}`);
  // Keep the newest lookups when the notes grow past the budget.
  const kept: string[] = [];
  let used = 0;
  for (let i = notes.length - 1; i >= 0; i--) {
    if (used + notes[i].length > MAX_NOTES) break;
    kept.unshift(notes[i]);
    used += notes[i].length;
  }
  return [
    `ROLE: ${req.brief}`,
    req.memory.length ? `WHAT THE USER ASKED YOU TO REMEMBER\n${req.memory.map((m) => `- ${m}`).join('\n')}` : '',
    `REPOSITORY OVERVIEW\n${overview}`,
    history.length ? `EARLIER IN THIS CONVERSATION\n${history.join('\n')}` : '',
    kept.length ? `LOOKUPS SO FAR\n${kept.join('\n\n')}` : '',
    `QUESTION\n${req.question}`,
    lastStep ? 'This is your last step: reply with action "final" now.' : 'Reply with your next step.',
  ].filter(Boolean).join('\n\n');
}

export async function runAssistant(
  req: AssistantRequest,
  tools: AssistantTools,
  ask: (prompt: string) => Promise<unknown>,
  onStep: (label: string) => void = () => undefined,
): Promise<AssistantReply> {
  const seen = new Map<string, SourceRef>();
  const notes: string[] = [];
  const steps: string[] = [];
  const proposals: AssistantProposal[] = [];
  const done = new Set<string>();
  const remember = (r: ToolResult) => r.refs?.forEach((ref) => seen.set(ref.id, ref));

  const overview = await tools.overview();
  remember(overview);

  for (let step = 1; step <= MAX_STEPS; step++) {
    const raw = await ask(buildPrompt(req, overview.text, notes, step === MAX_STEPS));
    const reply = isRecord(raw) ? raw : {};
    const action = str(reply.action) || (str(reply.answer) ? 'final' : '');

    if (action === 'final') {
      const rejected: string[] = [];
      for (const item of Array.isArray(reply.proposals) ? reply.proposals : []) {
        if (!isRecord(item)) continue;
        const checked = await tools.checkProposal(item);
        if (typeof checked === 'string') rejected.push(checked);
        else proposals.push(checked);
      }
      let text = str(reply.answer) || (proposals.length ? 'Here is what I propose.' : 'I could not produce an answer. Try rephrasing the question.');
      if (rejected.length) text += `\n\nNot offered for approval: ${[...new Set(rejected)].join('; ')}.`;
      // Only records actually looked at can be cited, so an invented id never becomes a link.
      const cited = Array.isArray(reply.sources) ? reply.sources.map(str) : [];
      const sources = [...new Set(cited)].flatMap((id) => seen.get(id) ?? []);
      return { text, steps, sources, proposals };
    }

    if (step === MAX_STEPS) break;

    const query = str(reply.query);
    const id = str(reply.id);
    const projectId = str(reply.projectId);
    const type = str(reply.type);
    const key = [action, query, id, type, projectId].join('|');
    if (done.has(key)) {
      notes.push(`(${action} was already run with the same input. Use the results above and answer.)`);
      continue;
    }
    done.add(key);

    let label: string;
    let run: () => Promise<ToolResult>;
    if (action === 'search' && query) { label = `Searched for "${query}"`; run = () => tools.search(query); }
    else if (action === 'read' && id) { label = `Read ${seen.get(id)?.label ?? 'a record'}`; run = () => tools.read(id); }
    else if (action === 'list' && type) { label = `Listed ${type}`; run = () => tools.list(type, projectId || undefined); }
    else if (action === 'alerts') { label = 'Checked alerts'; run = () => tools.alerts(); }
    else if (action === 'assess_impact' && projectId) { label = 'Ran an impact assessment'; run = () => tools.assessImpact(projectId); }
    else {
      notes.push('(That reply was not a valid action. Follow the JSON format.)');
      continue;
    }

    onStep(label);
    steps.push(label);
    const result = await run();
    remember(result);
    if (result.proposal) proposals.push(result.proposal);
    notes.push(`[${label}]\n${clip(result.text, MAX_RESULT)}`);
  }

  return { text: 'I ran out of steps before finishing. Ask a narrower question, or name the project.', steps, sources: [], proposals };
}
