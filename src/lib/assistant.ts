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
  proposals?: AssistantProposal[];
}

export type Args = Record<string, string>;

export interface AssistantAction {
  /** Arguments that must be present. */
  needs?: string[];
  /** Shown to the user while it runs and kept with the answer. */
  label(args: Args, nameOf: (id: string) => string): string;
  run(args: Args, onStep: (label: string) => void): Promise<ToolResult>;
}

export interface AssistantTools {
  overview(): Promise<ToolResult>;
  actions: Record<string, AssistantAction>;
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

export const MAX_STEPS = 7;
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

/**
 * Turns [[record id]] marks into numbered links and lists the records in the order they are cited.
 * Only records that were actually looked at can be cited, so an invented id disappears instead of becoming a link.
 */
export function linkCitations(text: string, seen: Map<string, SourceRef>, alsoUsed: string[]): { text: string; sources: SourceRef[] } {
  const order: SourceRef[] = [];
  const numberOf = (id: string): number => {
    const ref = seen.get(id);
    if (!ref) return 0;
    const at = order.indexOf(ref);
    return at >= 0 ? at + 1 : order.push(ref);
  };
  const linked = text.replace(/\s*\[\[([^\]]+)\]\]/g, (_m, ids: string) => {
    const marks = ids.split(/[,;]\s*/).map((id) => ({ id: id.trim(), n: numberOf(id.trim()) })).filter((x) => x.n);
    return marks.length ? ` ${marks.map((x) => `[${x.n}](#${seen.get(x.id)!.to})`).join(' ')}` : '';
  });
  alsoUsed.forEach(numberOf);
  return { text: linked, sources: order };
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
  const nameOf = (id: string) => seen.get(id)?.label ?? 'a record';
  const remember = (r: ToolResult) => r.refs?.forEach((ref) => seen.set(ref.id, ref));

  const overview = await tools.overview();
  remember(overview);

  for (let step = 1; step <= MAX_STEPS; step++) {
    const raw = await ask(buildPrompt(req, overview.text, notes, step === MAX_STEPS));
    const reply = isRecord(raw) ? raw : {};
    const name = str(reply.action) || (str(reply.answer) ? 'final' : '');

    if (name === 'final') {
      const rejected: string[] = [];
      for (const item of Array.isArray(reply.proposals) ? reply.proposals : []) {
        if (!isRecord(item)) continue;
        const checked = await tools.checkProposal(item);
        if (typeof checked === 'string') rejected.push(checked);
        else proposals.push(checked);
      }
      let text = str(reply.answer) || (proposals.length ? 'Here is what I propose.' : 'I could not produce an answer. Try rephrasing the question.');
      if (rejected.length) text += `\n\nNot offered for approval: ${[...new Set(rejected)].join('; ')}.`;
      return { ...linkCitations(text, seen, Array.isArray(reply.sources) ? reply.sources.map(str) : []), steps, proposals };
    }

    if (step === MAX_STEPS) break;

    const args: Args = {};
    for (const [k, v] of Object.entries(reply)) if (k !== 'action' && str(v)) args[k] = str(v);
    const action = Object.hasOwn(tools.actions, name) ? tools.actions[name] : undefined;
    if (!action || (action.needs ?? []).some((k) => !args[k])) {
      notes.push(`(That reply was not a valid action. Use one of: ${[...Object.keys(tools.actions), 'final'].join(', ')}, with every field shown.)`);
      continue;
    }
    const key = `${name}|${JSON.stringify(Object.entries(args).sort())}`;
    if (done.has(key)) {
      notes.push(`(${name} was already run with the same input. Use the results above and answer.)`);
      continue;
    }
    done.add(key);

    const label = action.label(args, nameOf);
    onStep(label);
    steps.push(label);
    const result = await action.run(args, onStep);
    remember(result);
    proposals.push(...(result.proposals ?? []));
    notes.push(`[${label}]\n${clip(result.text, MAX_RESULT)}`);
  }

  return { text: 'I ran out of steps before finishing. Ask a narrower question, or name the project.', steps, sources: [], proposals };
}
