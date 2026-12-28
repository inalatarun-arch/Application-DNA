import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Download, ImagePlus, Mic, MonitorUp, Pencil, Plus, Send, Square, Trash2, X } from 'lucide-react';
import { db, newId, nowIso } from '@/db/db';
import type { AssistantProposal, AssistantTask, AssistantTurn, CustomAgent } from '@/db/types';
import PageHeader from '@/components/ui/PageHeader';
import HelixLoader from '@/components/ui/HelixLoader';
import { MarkdownPreview } from '@/components/MarkdownPreview';
import { useApiKey } from '@/hooks/useApiKey';
import { useScreenShare } from '@/hooks/useScreenShare';
import { useSpeechInput } from '@/hooks/useSpeechInput';
import { canCaptureScreen, imageFromFile } from '@/lib/capture';
import { runAssistant } from '@/lib/assistant';
import { pickSpecialist } from '@/lib/specialists';
import { saveText } from '@/lib/exporters';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { gsap, useGSAP, useListMotion } from '@/lib/motion';
import { ASSISTANT_MODES, assistantSystem, type AssistantMode } from '@/prompts';
import { ALL_ACTIONS, ALL_PROPOSALS, applyProposal, createAssistantTools, forgetNote, getMemory } from '@/services/assistantTools';
import { describeError, generateJson, isGeminiError, type Prompt } from '@/services/geminiService';
import Proposal from './assistant/Proposal';
import SpecialistModal from './assistant/SpecialistModal';

const EXAMPLES = [
  'What should I fix first?',
  'Do any of my business rules contradict each other?',
  'Write test cases for an approved requirement that has none',
  'Prepare a delivery pack for my project',
];
const OWN = 'own:';

const toPrompt = (text: string, image: string): Prompt => {
  if (!image) return text;
  const [head, data] = image.split(',');
  return [{ role: 'user', parts: [{ text }, { inlineData: { mimeType: head.slice(5, head.indexOf(';')), data } }] }];
};

/** Resolves the chosen specialist to a brief and what it may do. */
function specialistFor(mode: string, question: string, agents: CustomAgent[]) {
  const own = agents.find((a) => `${OWN}${a.id}` === mode) ?? (mode === 'auto' ? agents.find((a) => question.toLowerCase().includes(a.name.toLowerCase())) : undefined);
  if (own) return { label: own.name, brief: `You are "${own.name}". ${own.instructions}`, actions: own.tools, proposals: own.proposals as string[] };
  const id = mode in ASSISTANT_MODES && mode !== 'auto' ? (mode as AssistantMode) : pickSpecialist(question);
  return { label: ASSISTANT_MODES[id].label, brief: ASSISTANT_MODES[id].brief, actions: ALL_ACTIONS, proposals: ALL_PROPOSALS as string[] };
}

export default function AssistantPage() {
  const apiKey = useApiKey();
  const [params, setParams] = useSearchParams();
  const tasks = useLiveQuery(() => db.assistantTasks.orderBy('updatedAt').reverse().toArray(), []);
  const agents = useLiveQuery(() => db.agents.orderBy('name').toArray(), [], [] as CustomAgent[]);
  const memory = useLiveQuery(getMemory, [], [] as string[]);
  const [taskId, setTaskId] = useState('');
  const [mode, setMode] = useState<string>('auto');
  const [question, setQuestion] = useState('');
  const [image, setImage] = useState('');
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [applying, setApplying] = useState('');
  const [editing, setEditing] = useState<{ open: boolean; agent: CustomAgent | null }>({ open: false, agent: null });
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const thread = useRef<HTMLDivElement>(null);
  const history = useRef<HTMLUListElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const share = useScreenShare();
  const speech = useSpeechInput((text) => setQuestion((q) => (q ? `${q} ${text}` : text)));
  const task = tasks?.find((t) => t.id === taskId);
  const turnCount = task?.turns.length ?? 0;
  const own = agents.find((a) => `${OWN}${a.id}` === mode);

  useEffect(() => () => abort.current?.abort(), []);

  // Other pages can hand over a question: it is filled in, never sent, so nothing runs without the person.
  const handed = params.get('q');
  useEffect(() => {
    if (!handed) return;
    setTaskId('');
    setQuestion(handed.slice(0, 4000));
    setParams({}, { replace: true });
    box.current?.focus();
  }, [handed, setParams]);

  // Braces matter: newer browsers return a promise from scrollIntoView, which React would treat as a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turnCount, working]);

  // The newest message arrives; earlier ones stay put.
  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const last = thread.current?.querySelector('[data-turn]:last-of-type');
        if (!last) return;
        gsap.from(last, { autoAlpha: 0, y: 18, duration: 0.45, ease: 'expo.out', clearProps: 'transform,opacity,visibility' });
        gsap.from(last.querySelectorAll('.md-body > *, [data-proposal]'), { autoAlpha: 0, y: 10, duration: 0.4, ease: 'power3.out', delay: 0.08, stagger: { each: 0.04, amount: 0.4 }, clearProps: 'transform,opacity,visibility' });
      });
      return () => mm.revert();
    },
    { dependencies: [taskId, turnCount], revertOnUpdate: true },
  );
  useListMotion(history, (tasks ?? []).map((t) => t.id).join());

  const openTask = (t?: AssistantTask) => {
    setTaskId(t?.id ?? '');
    if (t && (t.mode in ASSISTANT_MODES || t.mode.startsWith(OWN))) setMode(t.mode);
    setError('');
  };

  const attach = useCallback(async (get: () => Promise<string>) => {
    setError('');
    try {
      setImage(await get());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not read the image.');
    }
  }, []);

  const toggleShare = async () => {
    setError('');
    if (share.sharing) return share.stop();
    try {
      await share.start();
    } catch (e) {
      // Closing the share picker is a choice, not an error.
      if (!(e instanceof DOMException && e.name === 'NotAllowedError')) setError('Your screen could not be shared. Check the browser and system permissions.');
    }
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = question.trim();
    if (!text || working) return;
    setWorking('Thinking');
    setError('');
    const at = nowIso();
    // While a screen is shared, each question carries what is on it right now, unless a picture was attached.
    const sent = image || (share.sharing ? await share.grab().catch(() => '') : '');
    const asked: AssistantTurn = { id: newId(), at, role: 'user', text, hadImage: !!sent };
    const current: AssistantTask = task ?? { id: newId(), createdAt: at, updatedAt: at, title: text.slice(0, 80), mode, turns: [] };
    const controller = new AbortController();
    abort.current = controller;
    const who = specialistFor(mode, text, agents);
    setTaskId(current.id);
    setQuestion('');
    setImage('');
    try {
      await db.assistantTasks.put({ ...current, mode, updatedAt: at, turns: [...current.turns, asked] });
      const system = assistantSystem(who.actions, who.proposals);
      const reply = await runAssistant(
        { question: sent ? `${text}\n(A picture of the user's screen or a screenshot is attached.)` : text, brief: who.brief, memory: await getMemory(), history: current.turns },
        createAssistantTools(who, controller.signal),
        async (prompt) => {
          const r = await generateJson(toPrompt(prompt, sent), { feature: 'assistant', system, temperature: 0.2, maxOutputTokens: 8192, signal: controller.signal });
          setWorking('Thinking');
          return r.data;
        },
        setWorking,
      );
      const answered: AssistantTurn = { id: newId(), at: nowIso(), role: 'assistant', mode: who.label, ...reply };
      await db.assistantTasks.update(current.id, { turns: [...current.turns, asked, answered], updatedAt: answered.at });
    } catch (err) {
      if (!(isGeminiError(err) && err.code === 'ABORTED') && !controller.signal.aborted) setError(describeError(err));
      setQuestion((q) => q || text);
      if (image) setImage((i) => i || sent);
      // Drop the unanswered turn so retrying does not repeat it.
      if (current.turns.length) await db.assistantTasks.update(current.id, { turns: current.turns });
      else {
        await db.assistantTasks.delete(current.id);
        setTaskId('');
      }
    } finally {
      setWorking('');
      abort.current = null;
    }
  };

  const decide = async (turnId: string, proposal: AssistantProposal, approve: boolean) => {
    if (!task || applying) return;
    setApplying(proposal.id);
    setError('');
    try {
      // Re-read so a proposal already decided in another tab is not applied twice.
      const fresh = await db.assistantTasks.get(task.id);
      const still = fresh?.turns.find((t) => t.id === turnId)?.proposals?.find((p) => p.id === proposal.id);
      if (!fresh || still?.status !== 'pending') return;
      if (approve) await applyProposal(proposal);
      await db.assistantTasks.update(task.id, {
        updatedAt: nowIso(),
        turns: fresh.turns.map((t) => (t.id === turnId ? { ...t, proposals: t.proposals?.map((p) => (p.id === proposal.id ? { ...p, status: approve ? ('approved' as const) : ('rejected' as const) } : p)) } : t)),
      });
    } catch (err) {
      setError(describeError(err));
    } finally {
      setApplying('');
    }
  };

  return (
    <div>
      <PageHeader
        title="Assistant"
        description="Ask about your systems and projects, or have it draft work. Nothing changes until you approve it."
        actions={<button type="button" className="btn btn-secondary" disabled={!!working} onClick={() => openTask()}><Plus size={15} aria-hidden />New task</button>}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0 space-y-4">
          {!task && (
            <div className="card">
              <p className="text-body-md text-on-surface-variant">Try one of these:</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {EXAMPLES.map((x) => <button key={x} type="button" className="btn btn-secondary btn-sm h-auto whitespace-normal py-1.5 text-left" onClick={() => { setQuestion(x); box.current?.focus(); }}>{x}</button>)}
              </div>
            </div>
          )}

          <div ref={thread} className="space-y-4 empty:hidden">
            {task?.turns.map((turn) => turn.role === 'user' ? (
              <article key={turn.id} data-turn className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary-container px-4 py-2">
                <p className="whitespace-pre-wrap break-words">{turn.text}</p>
                {turn.hadImage && <p className="text-label-md font-normal text-on-surface-variant">With a picture</p>}
              </article>
            ) : (
              <article key={turn.id} data-turn className="card">
                <p className="mb-2 text-label-md font-normal text-on-surface-variant">{turn.mode && <span className="font-semibold text-on-surface">{turn.mode}. </span>}{turn.steps?.join(', then ')}</p>
                <MarkdownPreview markdown={turn.text} />
                {!!turn.sources?.length && (
                  <ol className="mt-3 flex flex-wrap items-center gap-2 text-label-md" aria-label="Sources">
                    {turn.sources.map((s, i) => <li key={s.id}><Link to={s.to} className="inline-block rounded border border-outline-variant px-2 py-0.5 transition-colors hover:border-primary/50 hover:bg-surface-low"><span className="text-on-surface-variant">{i + 1}</span> {s.label}</Link></li>)}
                  </ol>
                )}
                {turn.proposals?.map((p) => <div key={p.id} data-proposal><Proposal p={p} busy={!!applying} onDecide={(ok) => void decide(turn.id, p, ok)} /></div>)}
                <button type="button" className="icon-btn mt-2" aria-label="Download this answer" title="Download" onClick={() => saveText('assistant-answer.md', turn.text)}><Download size={15} aria-hidden /></button>
              </article>
            ))}
          </div>

          {working && <p role="status" className="flex items-center gap-3 text-body-md text-on-surface-variant"><HelixLoader />{working}</p>}
          {(error || speech.error) && <p role="alert" className="rounded bg-error-container px-3 py-2 text-error">{error || speech.error}</p>}
          <div ref={end} />

          <form onSubmit={(e) => void send(e)} className="card">
            {share.sharing && (
              <div className="mb-3 flex items-start gap-3 rounded border border-primary/40 bg-primary-container/50 p-2">
                <video ref={share.preview} muted playsInline className="h-20 rounded border border-outline-variant bg-surface-container" aria-label="Preview of the shared screen" />
                <p className="flex-1 text-body-md">Sharing your screen. One picture goes with each question you send, and nothing in between.</p>
                <button type="button" className="btn btn-secondary btn-sm" onClick={share.stop}>Stop sharing</button>
              </div>
            )}
            <label htmlFor="assistant-question" className="sr-only">Your question</label>
            <textarea
              id="assistant-question"
              ref={box}
              className="input min-h-[80px] w-full"
              maxLength={4000}
              placeholder={share.sharing ? 'Ask about what is on your screen' : 'Ask a question or describe the work'}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              onPaste={(e) => {
                const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
                if (file) {
                  e.preventDefault();
                  void attach(() => imageFromFile(file));
                }
              }}
            />
            {image && (
              <div className="mt-2 flex items-start gap-2">
                <img src={image} alt="Attached" className="max-h-32 rounded border border-outline-variant" />
                <button type="button" className="icon-btn" aria-label="Remove image" onClick={() => setImage('')}><X size={15} aria-hidden /></button>
              </div>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <select aria-label="Answer as" className="input w-auto max-w-[12rem]" value={own || mode in ASSISTANT_MODES ? mode : 'auto'} onChange={(e) => setMode(e.target.value)}>
                {Object.entries(ASSISTANT_MODES).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
                {agents.length > 0 && <optgroup label="Your specialists">{agents.map((a) => <option key={a.id} value={`${OWN}${a.id}`}>{a.name}</option>)}</optgroup>}
              </select>
              {speech.supported && (
                <button type="button" className={cn('icon-btn', speech.listening && 'bg-error-container text-error')} aria-pressed={speech.listening} aria-label={speech.listening ? 'Stop dictation' : 'Dictate'} title="Dictate (your browser may send the audio to its speech service)" onClick={speech.toggle}>
                  <Mic size={17} aria-hidden />
                </button>
              )}
              <label className="icon-btn cursor-pointer focus-within:outline focus-within:outline-2" title="Attach a screenshot">
                <ImagePlus size={17} aria-hidden />
                <span className="sr-only">Attach a screenshot</span>
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void attach(() => imageFromFile(f)); }} />
              </label>
              {canCaptureScreen() && (
                <button type="button" className={cn('icon-btn', share.sharing && 'bg-primary-container text-primary')} aria-pressed={share.sharing} aria-label={share.sharing ? 'Stop sharing your screen' : 'Share your screen'} title={share.sharing ? 'Stop sharing' : 'Share your screen'} onClick={() => void toggleShare()}><MonitorUp size={17} aria-hidden /></button>
              )}
              <span className="flex-1" />
              {working ? (
                <button type="button" className="btn btn-secondary" onClick={() => abort.current?.abort()}><Square size={14} aria-hidden />Stop</button>
              ) : (
                <button type="submit" className="btn btn-primary" disabled={!question.trim()}><Send size={14} aria-hidden />Send</button>
              )}
            </div>
            <p className="mt-2 text-label-md font-normal text-on-surface-variant">
              {apiKey ? 'Your question, any picture and the records it looks up are sent to your AI provider.' : <>Add an AI key in <Link to="/settings" className="underline">Settings</Link> to use the Assistant.</>}
            </p>
          </form>
        </div>

        <aside className="space-y-4">
          <section className="card p-4">
            <h2 className="text-body-lg font-semibold">Tasks</h2>
            {!tasks?.length && <p className="mt-2 text-body-md text-on-surface-variant">Your questions are kept here.</p>}
            <ul ref={history} className="mt-2 max-h-80 space-y-1 overflow-y-auto">
              {tasks?.map((t) => {
                const pending = t.turns.flatMap((x) => x.proposals ?? []).filter((p) => p.status === 'pending').length;
                return (
                  <li key={t.id} data-flip-id={t.id} className={cn('flex items-center gap-1 rounded transition-colors', t.id === taskId && 'bg-surface-container')}>
                    <button type="button" className="min-w-0 flex-1 px-2 py-1.5 text-left" disabled={!!working} onClick={() => openTask(t)}>
                      <span className="block truncate">{t.title}</span>
                      <span className={cn('block text-label-md font-normal', pending ? 'text-warning' : 'text-on-surface-variant')}>{pending ? `${pending} awaiting approval` : formatDateTime(t.updatedAt)}</span>
                    </button>
                    <button type="button" className="icon-btn" disabled={!!working} aria-label={`Delete task ${t.title}`} onClick={() => { if (t.id === taskId) openTask(); void db.assistantTasks.delete(t.id); }}><Trash2 size={14} aria-hidden /></button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="card p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-body-lg font-semibold">Your specialists</h2>
              <button type="button" className="icon-btn -mr-2" aria-label="New specialist" title="New specialist" onClick={() => setEditing({ open: true, agent: null })}><Plus size={16} aria-hidden /></button>
            </div>
            {agents.length === 0 && <p className="mt-1 text-body-md text-on-surface-variant">Write your own reviewer: say what it should watch for and what it may do.</p>}
            <ul className="mt-1">
              {agents.map((a) => (
                <li key={a.id} className="flex items-center gap-1">
                  <button type="button" className="min-w-0 flex-1 truncate rounded px-2 py-1.5 text-left hover:bg-surface-low" onClick={() => setMode(`${OWN}${a.id}`)}>{a.name}</button>
                  <button type="button" className="icon-btn" aria-label={`Edit ${a.name}`} onClick={() => setEditing({ open: true, agent: a })}><Pencil size={14} aria-hidden /></button>
                  <button type="button" className="icon-btn" aria-label={`Delete ${a.name}`} onClick={() => void db.agents.delete(a.id)}><Trash2 size={14} aria-hidden /></button>
                </li>
              ))}
            </ul>
          </section>
          <section className="card p-4">
            <h2 className="text-body-lg font-semibold">What it remembers</h2>
            {memory.length === 0 && <p className="mt-1 text-body-md text-on-surface-variant">Say "remember that..." and it will keep how you like to work.</p>}
            <ul className="mt-2 space-y-2">
              {memory.map((m) => (
                <li key={m} className="flex items-start gap-1">
                  <span className="min-w-0 flex-1 break-words text-body-md">{m}</span>
                  <button type="button" className="icon-btn" aria-label={`Forget: ${m}`} onClick={() => void forgetNote(m)}><Trash2 size={14} aria-hidden /></button>
                </li>
              ))}
            </ul>
          </section>
        </aside>
      </div>
      <SpecialistModal open={editing.open} agent={editing.agent} onClose={() => setEditing((x) => ({ ...x, open: false }))} onSaved={(id) => { setMode(`${OWN}${id}`); setEditing((x) => ({ ...x, open: false })); }} />
    </div>
  );
}
