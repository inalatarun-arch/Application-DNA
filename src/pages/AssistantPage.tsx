import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useLiveQuery } from 'dexie-react-hooks';
import { Check, Download, ImagePlus, Loader2, Mic, MonitorUp, Plus, Send, Square, Trash2, X } from 'lucide-react';
import { db, newId, nowIso } from '@/db/db';
import type { AssistantProposal, AssistantTask, AssistantTurn } from '@/db/types';
import PageHeader from '@/components/ui/PageHeader';
import { MarkdownPreview } from '@/components/MarkdownPreview';
import { useApiKey } from '@/hooks/useApiKey';
import { useSpeechInput } from '@/hooks/useSpeechInput';
import { canCaptureScreen, captureScreen, imageFromFile } from '@/lib/capture';
import { runAssistant } from '@/lib/assistant';
import { saveText } from '@/lib/exporters';
import { cn } from '@/lib/cn';
import { formatDateTime } from '@/lib/format';
import { plural } from '@/lib/plural';
import { ASSISTANT_MODES, ASSISTANT_SYSTEM, type AssistantMode } from '@/prompts';
import { applyProposal, createAssistantTools, forgetNote, getMemory } from '@/services/assistantTools';
import { describeError, generateJson, isGeminiError, type Prompt } from '@/services/geminiService';

const EXAMPLES = [
  'What should I fix first?',
  'Which requirements have no tests?',
  'Write test cases for an approved requirement that has none',
  'Prepare an impact assessment and missing test cases for my project',
];

const toPrompt = (text: string, image: string): Prompt => {
  if (!image) return text;
  const [head, data] = image.split(',');
  return [{ role: 'user', parts: [{ text }, { inlineData: { mimeType: head.slice(5, head.indexOf(';')), data } }] }];
};

function ProposalDetail({ p }: { p: AssistantProposal }) {
  const d = p.data as Record<string, never>;
  const list = (items: string[] | undefined) => !!items?.length && <ul className="mt-1 list-disc pl-5">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>;
  if (p.type === 'add_requirement') return <><p>{d.description}</p>{list(d.acceptanceCriteria)}<p className="mt-1">Priority: {d.priority}. Added as a draft.</p></>;
  if (p.type === 'log_defect') return <><p>{d.description}</p><p className="mt-1">Severity: {d.severity}</p></>;
  if (p.type === 'add_test_cases') {
    const cases = d.cases as unknown as Array<{ scenario: string; steps: string[]; expectedResult: string }>;
    return <ol className="list-decimal pl-5">{cases.map((c, i) => <li key={i} className="mt-1"><span className="font-medium">{c.scenario}</span>{list(c.steps)}<span className="block">Expected: {c.expectedResult}</span></li>)}</ol>;
  }
  if (p.type === 'save_impact') {
    const a = d.assessment as unknown as { summary: string; functional: unknown[]; technical: unknown[]; risks: unknown[]; gaps: unknown[] };
    return <><p>{a.summary}</p><p className="mt-1">{plural(a.functional.length, 'functional impact')}, {plural(a.technical.length, 'technical impact')}, {plural(a.risks.length, 'risk')}, {plural(a.gaps.length, 'gap')}.</p></>;
  }
  return <p>{d.note}</p>;
}

export default function AssistantPage() {
  const apiKey = useApiKey();
  const tasks = useLiveQuery(() => db.assistantTasks.orderBy('updatedAt').reverse().toArray(), []);
  const memory = useLiveQuery(getMemory, [], [] as string[]);
  const [taskId, setTaskId] = useState('');
  const [mode, setMode] = useState<AssistantMode>('general');
  const [question, setQuestion] = useState('');
  const [image, setImage] = useState('');
  const [working, setWorking] = useState('');
  const [error, setError] = useState('');
  const [applying, setApplying] = useState('');
  const abort = useRef<AbortController | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const speech = useSpeechInput((text) => setQuestion((q) => (q ? `${q} ${text}` : text)));
  const task = tasks?.find((t) => t.id === taskId);
  const turnCount = task?.turns.length ?? 0;

  useEffect(() => () => abort.current?.abort(), []);
  // Braces matter: newer browsers return a promise from scrollIntoView, which React would treat as a cleanup.
  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [turnCount, working]);

  const openTask = (t?: AssistantTask) => {
    setTaskId(t?.id ?? '');
    if (t && t.mode in ASSISTANT_MODES) setMode(t.mode as AssistantMode);
    setError('');
  };

  const attach = async (get: () => Promise<string>) => {
    setError('');
    try {
      setImage(await get());
    } catch (e) {
      // Closing the share picker is a choice, not an error.
      if (!(e instanceof DOMException && e.name === 'NotAllowedError')) setError(e instanceof Error ? e.message : 'Could not read the image.');
    }
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    const text = question.trim();
    if (!text || working) return;
    const at = nowIso();
    const asked: AssistantTurn = { id: newId(), at, role: 'user', text, hadImage: !!image };
    const current: AssistantTask = task ?? { id: newId(), createdAt: at, updatedAt: at, title: text.slice(0, 80), mode, turns: [] };
    const controller = new AbortController();
    abort.current = controller;
    const sent = image;
    setTaskId(current.id);
    setQuestion('');
    setImage('');
    setError('');
    setWorking('Thinking');
    try {
      await db.assistantTasks.put({ ...current, mode, updatedAt: at, turns: [...current.turns, asked] });
      const reply = await runAssistant(
        { question: sent ? `${text}\n(An image is attached.)` : text, brief: ASSISTANT_MODES[mode].brief, memory: await getMemory(), history: current.turns },
        createAssistantTools(controller.signal),
        async (prompt) => {
          const r = await generateJson(toPrompt(prompt, sent), { feature: 'assistant', system: ASSISTANT_SYSTEM, temperature: 0.2, maxOutputTokens: 8192, signal: controller.signal });
          setWorking('Thinking');
          return r.data;
        },
        setWorking,
      );
      const answered: AssistantTurn = { id: newId(), at: nowIso(), role: 'assistant', ...reply };
      await db.assistantTasks.update(current.id, { turns: [...current.turns, asked, answered], updatedAt: answered.at });
    } catch (err) {
      if (!(isGeminiError(err) && err.code === 'ABORTED') && !controller.signal.aborted) setError(describeError(err));
      setQuestion((q) => q || text);
      setImage((i) => i || sent);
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
        description="Ask about your systems and projects, or ask it to draft work. Nothing changes until you approve it."
        actions={<button type="button" className="btn btn-secondary" disabled={!!working} onClick={() => openTask()}><Plus size={15} aria-hidden />New task</button>}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1fr)_260px]">
        <div className="min-w-0 space-y-4">
          {!task && (
            <div className="card">
              <p className="text-body-md text-on-surface-variant">Try one of these:</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {EXAMPLES.map((x) => <button key={x} type="button" className="btn btn-secondary btn-sm h-auto whitespace-normal py-1.5 text-left" onClick={() => setQuestion(x)}>{x}</button>)}
              </div>
            </div>
          )}

          {task?.turns.map((turn) => turn.role === 'user' ? (
            <div key={turn.id} className="ml-auto w-fit max-w-[85%] rounded-lg bg-primary-container px-4 py-2">
              <p className="whitespace-pre-wrap break-words">{turn.text}</p>
              {turn.hadImage && <p className="text-label-md font-normal text-on-surface-variant">With an image</p>}
            </div>
          ) : (
            <article key={turn.id} className="card">
              {!!turn.steps?.length && <p className="mb-2 text-label-md font-normal text-on-surface-variant">{turn.steps.join(' · ')}</p>}
              <MarkdownPreview markdown={turn.text} />
              {!!turn.sources?.length && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-label-md">
                  <span className="font-normal text-on-surface-variant">Sources:</span>
                  {turn.sources.map((s) => <Link key={s.id} to={s.to} className="rounded-full border border-outline-variant px-2 py-0.5 hover:bg-surface-low">{s.label}</Link>)}
                </div>
              )}
              {turn.proposals?.map((p) => (
                <section key={p.id} className="mt-3 rounded-lg border border-outline-variant p-3" aria-label={p.summary}>
                  <h3 className="font-semibold">{p.summary}</h3>
                  <div className="mt-1 max-h-64 overflow-y-auto break-words text-body-md text-on-surface-variant"><ProposalDetail p={p} /></div>
                  {p.status === 'pending' ? (
                    <div className="mt-3 flex gap-2">
                      <button type="button" className="btn btn-primary btn-sm" disabled={!!applying} onClick={() => void decide(turn.id, p, true)}><Check size={14} aria-hidden />Approve</button>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={!!applying} onClick={() => void decide(turn.id, p, false)}><X size={14} aria-hidden />Reject</button>
                    </div>
                  ) : (
                    <p className={cn('mt-2 text-label-md', p.status === 'approved' ? 'text-success' : 'text-on-surface-variant')}>{p.status === 'approved' ? 'Approved and saved' : 'Rejected'}</p>
                  )}
                </section>
              ))}
              <button type="button" className="icon-btn mt-2" aria-label="Download this answer" title="Download" onClick={() => saveText('assistant-answer.md', turn.text)}><Download size={15} aria-hidden /></button>
            </article>
          ))}

          {working && <p role="status" className="flex items-center gap-2 text-body-md text-on-surface-variant"><Loader2 size={16} className="animate-spin" aria-hidden />{working}</p>}
          {(error || speech.error) && <p role="alert" className="rounded bg-error-container px-3 py-2 text-error">{error || speech.error}</p>}
          <div ref={end} />

          <form onSubmit={(e) => void send(e)} className="card">
            <label htmlFor="assistant-question" className="sr-only">Your question</label>
            <textarea
              id="assistant-question"
              className="input min-h-[80px] w-full"
              maxLength={4000}
              placeholder="Ask a question or describe the work"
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
              <select aria-label="Answer as" className="input w-auto" value={mode} onChange={(e) => setMode(e.target.value as AssistantMode)}>
                {Object.entries(ASSISTANT_MODES).map(([id, m]) => <option key={id} value={id}>{m.label}</option>)}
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
                <button type="button" className="icon-btn" aria-label="Capture your screen" title="Capture your screen" onClick={() => void attach(captureScreen)}><MonitorUp size={17} aria-hidden /></button>
              )}
              <span className="flex-1" />
              {working ? (
                <button type="button" className="btn btn-secondary" onClick={() => abort.current?.abort()}><Square size={14} aria-hidden />Stop</button>
              ) : (
                <button type="submit" className="btn btn-primary" disabled={!question.trim()}><Send size={14} aria-hidden />Send</button>
              )}
            </div>
            <p className="mt-2 text-label-md font-normal text-on-surface-variant">
              {apiKey ? 'Your question, any image and the records it looks up are sent to your AI provider.' : <>Add an AI key in <Link to="/settings" className="underline">Settings</Link> to use the Assistant.</>}
            </p>
          </form>
        </div>

        <aside className="space-y-4">
          <section className="card">
            <h2 className="eyebrow">Task history</h2>
            {!tasks?.length && <p className="mt-2 text-body-md text-on-surface-variant">No tasks yet.</p>}
            <ul className="mt-2 max-h-80 space-y-1 overflow-y-auto">
              {tasks?.map((t) => {
                const pending = t.turns.flatMap((x) => x.proposals ?? []).filter((p) => p.status === 'pending').length;
                return (
                  <li key={t.id} className={cn('flex items-center gap-1 rounded', t.id === taskId && 'bg-surface-container')}>
                    <button type="button" className="min-w-0 flex-1 px-2 py-1.5 text-left" disabled={!!working} onClick={() => openTask(t)}>
                      <span className="block truncate">{t.title}</span>
                      <span className="block text-label-md font-normal text-on-surface-variant">{pending ? `${pending} awaiting approval` : formatDateTime(t.updatedAt)}</span>
                    </button>
                    <button type="button" className="icon-btn" disabled={!!working} aria-label={`Delete task ${t.title}`} onClick={() => { if (t.id === taskId) openTask(); void db.assistantTasks.delete(t.id); }}><Trash2 size={14} aria-hidden /></button>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="card">
            <h2 className="eyebrow">Memory</h2>
            {memory.length === 0 && <p className="mt-2 text-body-md text-on-surface-variant">Say "remember that..." to save how you like to work.</p>}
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
    </div>
  );
}
