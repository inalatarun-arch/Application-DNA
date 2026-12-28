import { useState, useSyncExternalStore } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { BookUp, Loader2 } from 'lucide-react';
import { db } from '@/db/db';
import type { DeliveryDocument } from '@/db/types';
import Modal from '@/components/ui/Modal';
import { toast } from '@/lib/toast';
import { getGatewayUrl, publishPage, saveLink, subscribeGateway } from '@/services/gateway';

/** Sends the saved document to Confluence, or updates the page it was sent to before. Shown once a gateway is connected. */
export default function PublishButton({ doc, text, unsaved }: { doc: DeliveryDocument | undefined; /** The document as people read it, with approvals filled in. */ text: string; unsaved: boolean }) {
  const url = useSyncExternalStore(subscribeGateway, getGatewayUrl);
  const page = useLiveQuery(() => (doc ? db.externalLinks.where('entityId').equals(doc.id).filter((l) => l.system === 'confluence').first() : undefined), [doc?.id]);
  const [open, setOpen] = useState(false);
  const [space, setSpace] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (!url || !doc?.content.trim()) return null;
  const publish = async () => {
    setBusy(true);
    setError('');
    try {
      const made = await publishPage({ project: space, key: page?.key, title: doc.title, markdown: text });
      await saveLink({ entity: 'document', entityId: doc.id, projectId: doc.projectId, system: 'confluence', key: made.key, url: made.url, title: doc.title, status: `v${doc.version}` });
      toast(page ? 'The Confluence page is up to date.' : 'Published to Confluence.');
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'It could not be published.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className="btn btn-secondary" disabled={unsaved} title={unsaved ? 'Save a version first' : undefined} onClick={() => setOpen(true)}><BookUp size={15} aria-hidden />Confluence</button>
      <Modal open={open} onClose={() => setOpen(false)} size="sm" title={page ? 'Update the Confluence page' : 'Publish to Confluence'} footer={<><button type="button" className="btn btn-secondary" onClick={() => setOpen(false)}>Cancel</button><button type="button" className="btn btn-primary" disabled={busy} onClick={() => void publish()}>{busy && <Loader2 size={15} aria-hidden className="animate-spin" />}{page ? 'Update page' : 'Publish'}</button></>}>
        <p className="text-body-md">{page ? <>This replaces the text of <a href={page.url} target="_blank" rel="noreferrer" className="underline">{page.title}</a> with version {doc.version}. Confluence keeps the earlier version.</> : <>&quot;{doc.title}&quot;, version {doc.version}, becomes a new page that everyone in the space can read.</>}</p>
        {!page && <div className="mt-4"><label htmlFor="pub-space" className="field-label">Space key</label><input id="pub-space" className="input" value={space} onChange={(e) => setSpace(e.target.value)} placeholder="Default space" /></div>}
        <p className="mt-3 text-label-md font-normal text-on-surface-variant">Diagrams are published as their source text.</p>
        {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
      </Modal>
    </>
  );
}
