import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { db, nowIso } from '@/db/db';
import { createMeeting } from '@/db/projects';
import Modal from '@/components/ui/Modal';
import { docxToMarkdown } from '@/lib/filePayload';
import { plural } from '@/lib/plural';
import { toast } from '@/lib/toast';
import { getGatewayUrl, openFile, type ExternalItem } from '@/services/gateway';
import ToolSearch from '../connections/ToolSearch';

async function readable(file: File): Promise<string> {
  if (/\.docx$/i.test(file.name)) return docxToMarkdown(file);
  if (/\.(md|txt|csv|vtt|srt|html?|json|xml)$/i.test(file.name)) return file.text();
  throw new Error(`"${file.name}" cannot be read as text here. Word and text files work. For a PDF, download it and use Import with AI.`);
}

/** Copies pages or documents from Confluence or SharePoint into meeting notes, ready for the AI to extract from. */
export default function ImportDocModal({ open, projectId, onClose, onAdded }: { open: boolean; projectId: string; onClose: () => void; onAdded: (id: string) => void }) {
  const [system, setSystem] = useState<'confluence' | 'sharepoint'>('confluence');
  const [picked, setPicked] = useState<ExternalItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const add = async () => {
    setBusy(true);
    setError('');
    let last = '';
    let done = 0;
    try {
      for (const i of picked) {
        const text = await readable(await openFile(system, i.key));
        const m = await createMeeting(projectId, i.title.replace(/\.[a-z0-9]+$/i, ''));
        await db.meetings.update(m.id, { transcript: text.slice(0, 400_000), source: 'upload', fileName: i.title, updatedAt: nowIso() });
        last = m.id;
        done++;
      }
      toast(`${plural(done, 'document')} added. Open one and process it to extract requirements.`);
      setPicked([]);
      onClose();
      onAdded(last);
    } catch (e) {
      setError(`${done ? `${plural(done, 'document')} added, then it stopped. ` : ''}${e instanceof Error ? e.message : 'The document could not be read.'}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal open={open} onClose={onClose} size="lg" title="Bring in documents" footer={<><button type="button" className="btn btn-secondary" onClick={onClose}>Cancel</button><button type="button" className="btn btn-primary" disabled={!picked.length || busy} onClick={() => void add()}>{busy && <Loader2 size={15} aria-hidden className="animate-spin" />}Add {plural(picked.length, 'document')}</button></>}>
      {!getGatewayUrl() ? <p className="text-body-md">No tools are connected yet. <Link to="/connections?tab=tools" className="underline">Set up the gateway</Link> first.</p> : (
        <>
          <ToolSearch systems={['confluence', 'sharepoint']} picked={picked} onPick={setPicked} onSystem={(s) => setSystem(s as 'confluence')} />
          {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
        </>
      )}
    </Modal>
  );
}
