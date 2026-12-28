import { describe, expect, it, vi } from 'vitest';
import { linkCitations, MAX_STEPS, runAssistant, type AssistantTools } from '@/lib/assistant';
import { assistantSystem } from '@/prompts';

const ref = { id: 'r1', label: 'Supplier approval', to: '/projects/p' };
const tools = () => {
  const search = vi.fn(async () => ({ text: 'requirement r1', refs: [ref] }));
  const t: AssistantTools = {
    overview: async () => ({ text: 'Project p: Vendor portal', refs: [{ id: 'p', label: 'Vendor portal', to: '/projects/p' }] }),
    actions: {
      search: { needs: ['query'], label: (a) => `Searched for "${a.query}"`, run: search },
      read: { needs: ['id'], label: (a, nameOf) => `Read ${nameOf(a.id)}`, run: async () => ({ text: 'details' }) },
      assess_impact: { needs: ['projectId'], label: () => 'Ran an impact assessment', run: async () => ({ text: 'impact', proposals: [{ id: 'i', type: 'save_impact', summary: 'Save it', data: {}, status: 'pending' }] }) },
    },
    checkProposal: async (raw) => (raw.projectId === 'p' ? { id: 'x', type: 'add_requirement', summary: 'Add', data: raw, status: 'pending' } : 'the project was not found'),
  };
  return { t, search };
};
const script = (...replies: unknown[]) => {
  const prompts: string[] = [];
  return { prompts, ask: async (p: string) => { prompts.push(p); return replies[Math.min(prompts.length - 1, replies.length - 1)]; } };
};
const req = { question: 'What about suppliers?', brief: 'Answer.', memory: ['Keep it short'], history: [] };

describe('runAssistant', () => {
  it('looks things up, then answers citing only records it saw', async () => {
    const s = script({ action: 'search', query: 'supplier' }, { action: 'final', answer: 'Needs approval [[r1]]. Also this [[made-up]].', sources: ['r1', 'made-up'] });
    const out = await runAssistant(req, tools().t, s.ask);
    expect(out.text).toBe('Needs approval [1](#/projects/p). Also this.');
    expect(out.sources).toEqual([ref]);
    expect(out.steps).toEqual(['Searched for "supplier"']);
    expect(s.prompts[1]).toContain('requirement r1');
    expect(s.prompts[0]).toContain('Keep it short');
  });

  it('keeps valid proposals pending and explains rejected ones', async () => {
    const out = await runAssistant(req, tools().t, script({ action: 'final', answer: 'Done.', proposals: [{ type: 'add_requirement', projectId: 'p' }, { type: 'add_requirement', projectId: 'zz' }] }).ask);
    expect(out.proposals.map((p) => p.status)).toEqual(['pending']);
    expect(out.text).toContain('the project was not found');
  });

  it('does not repeat an identical lookup', async () => {
    const { t, search } = tools();
    await runAssistant(req, t, script({ action: 'search', query: 'a' }, { action: 'search', query: 'a' }, { action: 'final', answer: 'ok' }).ask);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it('stops after the step limit', async () => {
    let n = 0;
    const out = await runAssistant(req, tools().t, async () => ({ action: 'search', query: `q${n++}` }));
    expect(n).toBe(MAX_STEPS);
    expect(out.text).toMatch(/ran out of steps/);
  });

  it('refuses actions this specialist does not have, including inherited names', async () => {
    const s = script({ action: 'delete_everything' }, { action: 'constructor' }, { action: 'read' }, { action: 'final', answer: 'ok' });
    const out = await runAssistant(req, tools().t, s.ask);
    expect(out.steps).toEqual([]);
    expect(s.prompts[3]).toContain('not a valid action');
  });

  it('carries proposals from a tool into the reply', async () => {
    const out = await runAssistant(req, tools().t, script({ action: 'assess_impact', projectId: 'p' }, { action: 'final', answer: 'See below.' }).ask);
    expect(out.proposals.map((p) => p.type)).toEqual(['save_impact']);
  });
});

describe('linkCitations', () => {
  const seen = new Map([['a', { id: 'a', label: 'A', to: '/a' }], ['b', { id: 'b', label: 'B', to: '/b' }]]);
  it('numbers in order of first use and reuses numbers', () => {
    const out = linkCitations('One [[b]]. Two [[a, b]].', seen, ['a']);
    expect(out.text).toBe('One [1](#/b). Two [2](#/a) [1](#/b).');
    expect(out.sources.map((s) => s.id)).toEqual(['b', 'a']);
  });
});

describe('assistantSystem', () => {
  it('lists only what the specialist may do', () => {
    const s = assistantSystem(['search'], []);
    expect(s).toContain('"action":"search"');
    expect(s).not.toContain('assess_impact');
    expect(s).toContain('You cannot create or change records.');
  });
});
