import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { Link } from 'react-router-dom';
import { CheckCircle2, Circle, Loader2, Sparkles, type LucideIcon, BookText, FolderOpen, KanbanSquare, LifeBuoy, MessagesSquare, SquareKanban } from 'lucide-react';
import { useTeam } from '@/hooks/useTeam';
import { cn } from '@/lib/cn';
import { useReveal } from '@/lib/motion';
import { toast } from '@/lib/toast';
import { forgetGateway, getGatewayUrl, health, notifyTeams, setGateway, setGatewayAi, subscribeGateway, testConnector, usesGatewayAi, type ConnectorId, type Health } from '@/services/gateway';

const TOOLS: Array<{ id: ConnectorId; name: string; icon: LucideIcon; does: string; where: string; needs: string[] }> = [
  { id: 'jira', name: 'Jira', icon: KanbanSquare, does: 'Bring tickets in as requirements or defects. Create tickets from approved requirements. Follow their status.', where: 'Project, Extracted requirements', needs: ['JIRA_URL', 'JIRA_EMAIL', 'JIRA_TOKEN', 'JIRA_PROJECT'] },
  { id: 'azure', name: 'Azure DevOps', icon: SquareKanban, does: 'The same as Jira, for Azure Boards work items.', where: 'Project, Extracted requirements', needs: ['AZURE_ORG', 'AZURE_PROJECT', 'AZURE_TOKEN'] },
  { id: 'servicenow', name: 'ServiceNow', icon: LifeBuoy, does: 'Bring incidents in as defects and follow their status.', where: 'Project, Extracted requirements', needs: ['SERVICENOW_URL', 'SERVICENOW_USER', 'SERVICENOW_PASSWORD'] },
  { id: 'confluence', name: 'Confluence', icon: BookText, does: 'Turn pages into meeting notes. Publish an FRD or TDD as a page and update it later.', where: 'Project, Meeting notes and the FRD/TDD Studio', needs: ['CONFLUENCE_URL', 'CONFLUENCE_EMAIL', 'CONFLUENCE_TOKEN', 'CONFLUENCE_SPACE'] },
  { id: 'sharepoint', name: 'SharePoint', icon: FolderOpen, does: 'Turn documents from one site into meeting notes.', where: 'Project, Meeting notes', needs: ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'SHAREPOINT_SITE_ID'] },
  { id: 'teams', name: 'Microsoft Teams', icon: MessagesSquare, does: 'Post alerts and status reports to a channel.', where: 'Alerts, and Testing under Release', needs: ['TEAMS_WEBHOOK_URL'] },
];
const GUIDE = 'https://github.com/inalatarun-arch/Application-DNA/blob/main/gateway/README.md';

export default function ToolsPanel() {
  const { config } = useTeam();
  const url = useSyncExternalStore(subscribeGateway, getGatewayUrl);
  const viaAi = useSyncExternalStore(subscribeGateway, usesGatewayAi);
  const [address, setAddress] = useState(url);
  const [token, setToken] = useState('');
  const [state, setState] = useState<Health | null>(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [results, setResults] = useState<Partial<Record<ConnectorId, { ok: boolean; text: string }>>>({});
  const ref = useRef<HTMLDivElement>(null);
  useReveal(ref, '[data-tool]', { deps: [!!url], y: 14, stagger: 0.05 });

  const check = useCallback(async () => {
    setBusy('health');
    setError('');
    try {
      setState(await health());
    } catch (e) {
      setState(null);
      setError(e instanceof Error ? e.message : 'The gateway did not answer.');
    } finally {
      setBusy('');
    }
  }, []);
  useEffect(() => { if (url) void check(); }, [url, check]);

  const connect = async () => {
    setError('');
    try {
      await setGateway(address, token);
      setToken('');
      await check();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'That did not work.');
    }
  };

  const test = async (id: ConnectorId) => {
    setBusy(id);
    try {
      const text = id === 'teams' ? (await notifyTeams({ title: 'Application DNA is connected', text: 'This is a test message. Alerts and status reports can now be posted here.' }), 'A test message was posted.') : `Working, as ${await testConnector(id)}.`;
      setResults((r) => ({ ...r, [id]: { ok: true, text } }));
    } catch (e) {
      setResults((r) => ({ ...r, [id]: { ok: false, text: e instanceof Error ? e.message : 'The test failed.' } }));
    } finally {
      setBusy('');
    }
  };

  return (
    <div ref={ref} className="space-y-4">
      <section className="card">
        <h2 className="text-headline-md">Gateway</h2>
        <p className="mt-1 max-w-2xl text-body-md text-on-surface-variant">These tools do not accept requests straight from a web page, and their passwords should never sit in a browser. A small server called the gateway holds them instead. Set it up once, then add each tool&apos;s keys there. <a href={GUIDE} target="_blank" rel="noreferrer" className="underline">Setup steps</a></p>
        <form className="mt-4 grid items-end gap-4 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto]" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
          <div><label htmlFor="gw-url" className="field-label">Gateway address</label><input id="gw-url" className="input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://dna-gateway.example.workers.dev" /></div>
          {config.workspace ? <p className="text-body-md text-on-surface-variant">Uses your sign-in to {config.workspace.name}.</p> : (
            <div><label htmlFor="gw-token" className="field-label">Gateway token</label><input id="gw-token" type="password" autoComplete="off" className="input" value={token} onChange={(e) => setToken(e.target.value)} placeholder={url ? 'Saved. Enter a new one to replace it' : ''} /></div>
          )}
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary" disabled={!address.trim() || busy === 'health'}>{busy === 'health' && <Loader2 size={15} aria-hidden className="animate-spin" />}{url ? 'Check again' : 'Connect'}</button>
            {url && <button type="button" className="btn btn-secondary" onClick={() => { void forgetGateway(); setState(null); setAddress(''); setResults({}); }}>Disconnect</button>}
          </div>
        </form>
        {error && <p role="alert" className="mt-3 rounded bg-error-container px-3 py-2 text-error">{error}</p>}
        {state?.ai && (
          <label className="mt-4 flex items-start gap-2 text-body-md">
            <input type="checkbox" className="mt-1" checked={viaAi} onChange={(e) => { setGatewayAi(e.target.checked); toast(e.target.checked ? 'AI requests now go through the gateway.' : 'AI requests use your own key again.'); }} />
            <span><span className="inline-flex items-center gap-1 font-medium"><Sparkles size={14} aria-hidden />Send Gemini requests through the gateway</span><span className="block text-on-surface-variant">The AI key stays on the server, and in a team workspace each member&apos;s monthly limit applies.</span></span>
          </label>
        )}
      </section>

      <div className="grid gap-4 md:grid-cols-2">
        {TOOLS.map((t) => {
          const on = !!state?.[t.id];
          const r = results[t.id];
          return (
            <section key={t.id} data-tool aria-label={t.name} className={cn('card flex flex-col transition-colors duration-300', on && 'border-success/40')}>
              <div className="flex items-center gap-3">
                <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded', on ? 'bg-success-container text-success' : 'bg-surface-container text-on-surface-variant')}><t.icon size={18} aria-hidden /></span>
                <h3 className="flex-1 text-body-lg font-semibold">{t.name}</h3>
                <span className={cn('inline-flex items-center gap-1.5 text-label-md', on ? 'text-success' : 'text-on-surface-variant')}>{on ? <CheckCircle2 size={14} aria-hidden /> : <Circle size={14} aria-hidden />}{on ? 'Keys added' : 'Waiting for keys'}</span>
              </div>
              <p className="mt-3 text-body-md">{t.does}</p>
              <p className="mt-1 flex-1 text-body-md text-on-surface-variant">Used in: {t.where}.</p>
              {on ? (
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  <button type="button" className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => void test(t.id)}>{busy === t.id && <Loader2 size={14} aria-hidden className="animate-spin" />}{t.id === 'teams' ? 'Post a test message' : 'Test'}</button>
                  {r && <p role="status" className={cn('min-w-0 flex-1 text-body-md', r.ok ? 'text-success' : 'text-error')}>{r.text}</p>}
                </div>
              ) : (
                <p className="mt-3 break-words text-label-md font-normal text-on-surface-variant">Add on the gateway: <span className="font-mono">{t.needs.join(', ')}</span></p>
              )}
            </section>
          );
        })}
      </div>
      {!config.workspace && <p className="text-body-md text-on-surface-variant">With a <Link to="/team" className="underline">team workspace</Link>, each person uses their own sign-in here and nobody needs the gateway token.</p>}
    </div>
  );
}
