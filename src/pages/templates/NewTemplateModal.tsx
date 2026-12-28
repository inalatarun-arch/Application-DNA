import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FileUp, Loader2 } from 'lucide-react';
import Modal from '@/components/ui/Modal';
import { createTemplate } from '@/db/templates';
import type { TemplateKind, TemplateScope } from '@/db/types';
import { KINDS, KIND_LABEL, KIND_LONG, builtIn } from '@/lib/templates/model';
import ScopeFields from './ScopeFields';
import { readUpload, type Upload } from './readUpload';
import type { TemplateData } from './useTemplateData';

/** Adds a template from the person's own file, or from the app's format when they have none. */
export default function NewTemplateModal({ open, mode, data, onClose }: { open: boolean; mode: 'upload' | 'ours'; data: TemplateData; onClose: () => void }) {
  const id = useId();
  const go = useNavigate();
  const [kind, setKind] = useState<TemplateKind>('brd');
  const [scope, setScope] = useState<TemplateScope>('organisation');
  const [scopeId, setScopeId] = useState('');
  const [name, setName] = useState('');
  const [upload, setUpload] = useState<Upload | null>(null);
  const [raw, setRaw] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [over, setOver] = useState(false);

  useEffect(() => {
    if (!open) return;
    setKind('brd'); setScope('organisation'); setScopeId(''); setName(''); setUpload(null); setRaw(null); setError(''); setBusy(false);
  }, [open]);

  const read = async (file: File | null, as: TemplateKind) => {
    setRaw(file);
    setUpload(null);
    setError('');
    if (!file) return;
    setBusy(true);
    try {
      setUpload(await readUpload(file, as));
      setName((n) => n || file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The file could not be read.');
    } finally {
      setBusy(false);
    }
  };
  const pickKind = (k: TemplateKind) => {
    const sameType = (k === 'testcases') === (kind === 'testcases');
    setKind(k);
    if (raw && mode === 'upload') void read(sameType ? raw : null, k);
  };

  const ready = !!name.trim() && (scope === 'organisation' || !!scopeId) && (mode === 'ours' || !!upload) && !busy;
  const save = async () => {
    setBusy(true);
    try {
      const made = await createTemplate({ name, kind, scope, scopeId, content: mode === 'ours' ? builtIn(kind) : upload!.content, file: mode === 'ours' ? undefined : upload!.file });
      onClose();
      go(`/templates/${made}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The template could not be saved.');
      setBusy(false);
    }
  };
  const found = upload && (kind === 'testcases'
    ? `Found ${upload.content.columns.length} columns in the sheet "${upload.content.sheet?.sheet}".`
    : `Found ${upload.content.sections.length} ${upload.content.sections.length === 1 ? 'section' : 'sections'}.`);

  return (
    <Modal open={open} onClose={onClose} title={mode === 'ours' ? 'Start from our format' : 'Upload a template'} footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!ready} onClick={() => void save()}>{busy && <Loader2 size={15} className="animate-spin" aria-hidden />}Continue</button></>}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="md:col-span-2">
          <label htmlFor={`${id}-kind`} className="field-label">What is it for?</label>
          <select id={`${id}-kind`} className="input" value={kind} onChange={(e) => pickKind(e.target.value as TemplateKind)}>{KINDS.map((k) => <option key={k} value={k}>{KIND_LONG[k]}{['brd', 'frd', 'tdd'].includes(k) ? ` (${KIND_LABEL[k]})` : ''}</option>)}</select>
        </div>
        {mode === 'upload' && (
          <div className="md:col-span-2">
            <label
              htmlFor={`${id}-file`}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0] ?? null, kind); }}
              className={`flex cursor-pointer items-center gap-3 rounded border border-dashed px-4 py-5 transition-colors focus-within:border-primary hover:border-primary ${over ? 'border-primary bg-primary-container' : 'border-outline'}`}
            >
              {busy ? <Loader2 size={20} className="shrink-0 animate-spin" aria-hidden /> : <FileUp size={20} className="shrink-0 text-primary" aria-hidden />}
              <span className="min-w-0"><span className="block truncate font-medium">{raw?.name ?? `Choose your ${kind === 'testcases' ? 'Excel file (.xlsx)' : 'Word file (.docx or .dotx)'}`}</span><span className="block text-label-md font-normal text-on-surface-variant">{found ?? 'Up to 5 MB. An empty template works best.'}</span></span>
              <input id={`${id}-file`} type="file" className="sr-only" accept={kind === 'testcases' ? '.xlsx,.xls' : '.docx,.dotx,.doc'} onChange={(e) => { void read(e.target.files?.[0] ?? null, kind); e.target.value = ''; }} />
            </label>
          </div>
        )}
        <div className={scope === 'organisation' ? '' : 'md:col-span-2'}>
          <label htmlFor={`${id}-name`} className="field-label">Name</label>
          <input id={`${id}-name`} className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Finance BRD" />
        </div>
        <ScopeFields id={id} scope={scope} scopeId={scopeId} data={data} onChange={(s, p) => { setScope(s); setScopeId(p); }} />
      </div>
      {error && <p role="alert" className="mt-4 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
      <p className="mt-4 text-body-md text-on-surface-variant">Next you choose what fills each {kind === 'testcases' ? 'column' : 'section'}. Nothing is used until you publish it.</p>
    </Modal>
  );
}
