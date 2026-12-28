import { useEffect, useState } from 'react';
import { db, newId, nowIso } from '@/db/db';
import type { AssistantProposal, CustomAgent } from '@/db/types';
import Modal from '@/components/ui/Modal';
import { ALL_ACTIONS, ALL_PROPOSALS } from '@/services/assistantTools';

const ACTION_LABEL: Record<string, string> = {
  search: 'Search records', read: 'Open a record', list: 'List records', alerts: 'Check alerts', conflicts: 'Find contradicting rules',
  similar_defects: 'Compare defects', status_report: 'Work out project status', assess_impact: 'Run an impact assessment', delivery_pack: 'Prepare a delivery pack',
};
const PROPOSAL_LABEL: Record<string, string> = { add_requirement: 'Add requirements', add_test_cases: 'Add test cases', log_defect: 'Log defects', create_ticket: 'Create Jira or Azure DevOps tickets', remember: 'Remember preferences' };

export default function SpecialistModal({ open, agent, onClose, onSaved }: { open: boolean; agent: CustomAgent | null; onClose: () => void; onSaved: (id: string) => void }) {
  const [name, setName] = useState('');
  const [instructions, setInstructions] = useState('');
  const [tools, setTools] = useState<string[]>([]);
  const [proposals, setProposals] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setName(agent?.name ?? '');
    setInstructions(agent?.instructions ?? '');
    setTools(agent?.tools ?? ['search', 'read', 'list']);
    setProposals(agent?.proposals ?? []);
  }, [open, agent]);

  const flip = (list: string[], set: (x: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const save = async () => {
    const at = nowIso();
    const id = agent?.id ?? newId();
    await db.agents.put({ id, createdAt: agent?.createdAt ?? at, updatedAt: at, name: name.trim(), instructions: instructions.trim(), tools, proposals: proposals as AssistantProposal['type'][] });
    onSaved(id);
  };
  const group = (title: string, all: string[], labels: Record<string, string>, on: string[], set: (x: string[]) => void) => (
    <fieldset>
      <legend className="field-label">{title}</legend>
      {all.map((x) => (
        <label key={x} className="mt-1.5 flex items-center gap-2 text-body-md">
          <input type="checkbox" checked={on.includes(x)} onChange={() => flip(on, set, x)} />{labels[x]}
        </label>
      ))}
    </fieldset>
  );

  return (
    <Modal
      open={open} onClose={onClose} size="lg" title={agent ? 'Edit specialist' : 'New specialist'}
      footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!name.trim() || !instructions.trim() || !tools.length} onClick={() => void save()}>Save specialist</button></>}
    >
      <div className="space-y-4">
        <div>
          <label htmlFor="sp-name" className="field-label">Name</label>
          <input id="sp-name" className="input" maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Payments reviewer" />
        </div>
        <div>
          <label htmlFor="sp-brief" className="field-label">What should it pay attention to?</label>
          <textarea id="sp-brief" className="input min-h-[110px]" maxLength={2000} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder="Review every change for its effect on site payments. Always ask which currency and which contract amendment apply." />
        </div>
        <div className="grid gap-6 sm:grid-cols-2">
          {group('It can look things up by', ALL_ACTIONS, ACTION_LABEL, tools, setTools)}
          {group('It can propose changes to', ALL_PROPOSALS, PROPOSAL_LABEL, proposals, setProposals)}
        </div>
        <p className="text-body-md text-on-surface-variant">Proposed changes still wait for your approval.</p>
      </div>
    </Modal>
  );
}
