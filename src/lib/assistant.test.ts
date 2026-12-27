import { describe, expect, it, vi } from 'vitest';
import { MAX_STEPS, runAssistant, type AssistantTools } from '@/lib/assistant';

const ref = { id: 'r1', label: 'Supplier approval', to: '/projects/p' };
const tools = (): AssistantTools => ({
  overview: async () => ({ text: 'Project p: Vendor portal', refs: [{ id: 'p', label: 'Vendor portal', to: '/projects/p' }] }),
  search: vi.fn(async () => ({ text: 'requirement r1', refs: [ref] })),
  read: vi.fn(async () => ({ text: 'details' })),
  list: vi.fn(async () => ({ text: 'list' })),
  alerts: vi.fn(async () => ({ text: 'alerts' })),
  assessImpact: vi.fn(async () => ({ text: 'impact', proposal: { id: 'i', type: 'save_impact' as const, summary: 'Save it', data: {}, status: 'pending' as const } })),
  checkProposal: async (raw) => (raw.projectId === 'p' ? { id: 'x', type: 'add_requirement', summary: 'Add', data: raw, status: 'pending' } : 'the project was not found'),
});
const script = (...replies: unknown[]) => {
  const prompts: string[] = [];
  return { prompts, ask: async (p: string) => { prompts.push(p); return replies[Math.min(prompts.length - 1, replies.length - 1)]; } };
};
const req = { question: 'What about suppliers?', brief: 'Answer.', memory: ['Keep it short'], history: [] };

describe('runAssistant', () => {
  it('looks things up, then answers citing only records it saw', async () => {
    const t = tools();
    const s = script({ action: 'search', query: 'supplier' }, { action: 'final', answer: 'Needs approval.', sources: ['r1', 'made-up'] });
    const out = await runAssistant(req, t, s.ask);
    expect(out.text).toBe('Needs approval.');
    expect(out.sources).toEqual([ref]);
    expect(out.steps).toEqual(['Searched for "supplier"']);
    expect(s.prompts[1]).toContain('requirement r1');
    expect(s.prompts[0]).toContain('Keep it short');
  });

  it('keeps valid proposals pending and explains rejected ones', async () => {
    const out = await runAssistant(req, tools(), script({ action: 'final', answer: 'Done.', proposals: [{ type: 'add_requirement', projectId: 'p' }, { type: 'add_requirement', projectId: 'zz' }] }).ask);
    expect(out.proposals.map((p) => p.status)).toEqual(['pending']);
    expect(out.text).toContain('the project was not found');
  });

  it('does not repeat an identical lookup', async () => {
    const t = tools();
    await runAssistant(req, t, script({ action: 'search', query: 'a' }, { action: 'search', query: 'a' }, { action: 'final', answer: 'ok' }).ask);
    expect(t.search).toHaveBeenCalledTimes(1);
  });

  it('stops after the step limit', async () => {
    let n = 0;
    const out = await runAssistant(req, tools(), async () => ({ action: 'search', query: `q${n++}` }));
    expect(n).toBe(MAX_STEPS);
    expect(out.text).toMatch(/ran out of steps/);
  });

  it('carries the impact proposal from the tool into the reply', async () => {
    const out = await runAssistant(req, tools(), script({ action: 'assess_impact', projectId: 'p' }, { action: 'final', answer: 'See below.' }).ask);
    expect(out.proposals.map((p) => p.type)).toEqual(['save_impact']);
  });
});
