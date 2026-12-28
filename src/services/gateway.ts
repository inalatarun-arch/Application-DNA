/** Client for the connector gateway (gateway/worker.js), which holds the keys for company tools. */
import { db, newId, nowIso } from '@/db/db';
import type { Defect, ExternalLink, ExternalSystem, Requirement } from '@/db/types';
import { deleteVault, getKey, getVaultSnapshot, saveKey } from '@/lib/vault';
import { onBeforeAiCall } from './aiMeter';
import { setManagedProxy } from './apiKeyStore';
import { accessToken, getTeamConfig, isTeamConnected } from './teamSession';

const URL_KEY = 'dna.gateway.url';
const AI_KEY = 'dna.gateway.ai';
const EVENT = 'dna:gateway';

export type ConnectorId = 'jira' | 'azure' | 'servicenow' | 'confluence' | 'sharepoint' | 'teams';
export type Health = Record<ConnectorId | 'ai', boolean>;

export interface ExternalItem {
  key: string;
  title: string;
  description: string;
  type: string;
  status: string;
  done: boolean;
  priority: string;
  updatedAt: string;
  url: string;
}

export class GatewayError extends Error {
  constructor(message: string, readonly status = 0) {
    super(message);
  }
}

const read = (k: string) => {
  try {
    return localStorage.getItem(k) ?? '';
  } catch {
    return '';
  }
};
export const getGatewayUrl = () => read(URL_KEY);
export const usesGatewayAi = () => !!getGatewayUrl() && read(AI_KEY) === 'on';
export const subscribeGateway = (fn: () => void) => {
  window.addEventListener(EVENT, fn);
  return () => window.removeEventListener(EVENT, fn);
};
const changed = () => window.dispatchEvent(new Event(EVENT));

export async function setGateway(url: string, token: string): Promise<void> {
  const clean = url.trim().replace(/\/+$/, '');
  if (!/^https:\/\/[^/?#]+(\/[^?#]*)?$/i.test(clean) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[^?#]*)?$/i.test(clean)) throw new GatewayError('Enter the gateway address. It must start with https://');
  if (token.trim()) await saveKey(token.trim(), 'device', undefined, 'gateway', 24).catch(() => { throw new GatewayError('The gateway token must be at least 24 characters.'); });
  else if (!isTeamConnected() && !getVaultSnapshot('gateway').hasVault) throw new GatewayError('Enter the gateway token.');
  localStorage.setItem(URL_KEY, clean);
  changed();
}

export async function forgetGateway(): Promise<void> {
  localStorage.removeItem(URL_KEY);
  localStorage.removeItem(AI_KEY);
  await deleteVault('gateway');
  setManagedProxy(null);
  changed();
}

/** In a team workspace the person's own session is the pass; otherwise the shared gateway token is. */
async function credentials(): Promise<{ token: string; workspace?: string }> {
  const ws = getTeamConfig().workspace;
  if (ws) return { token: await accessToken(), workspace: ws.id };
  try {
    return { token: getKey('gateway') };
  } catch {
    throw new GatewayError('Enter the gateway token on the Connections page.');
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  const url = getGatewayUrl();
  if (!url) throw new GatewayError('Connect the gateway first, on the Connections page.');
  const { token, workspace } = await credentials();
  let res: Response;
  try {
    res = await fetch(`${url}${path}`, {
      method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60_000),
      headers: { Authorization: `Bearer ${token}`, ...(workspace ? { 'X-Workspace': workspace } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    });
  } catch {
    throw new GatewayError('The gateway could not be reached. Check that it is running and that it allows this site.');
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) throw new GatewayError(data?.error ?? (res.status === 403 ? 'The gateway does not allow this site. Add its address to ALLOWED_ORIGINS.' : `The gateway answered with an error (${res.status}).`), res.status);
  return data;
}

export const health = async () => (await call<{ connectors: Health }>('/health')).connectors;
export const testConnector = async (c: ConnectorId) => (await call<{ account: string }>(`/${c}/test`, {})).account;
export const searchItems = async (c: ConnectorId, q: { text?: string; project?: string; limit?: number }) => (await call<{ items: ExternalItem[] }>(`/${c}/search`, q)).items;
export const createItem = (c: ConnectorId, item: { project?: string; type?: string; title: string; description: string }) => call<{ key: string; url: string }>(`/${c}/create`, item);
export const publishPage = (p: { project?: string; key?: string; title: string; markdown: string }) => call<{ key: string; url: string }>('/confluence/publish', p);
export const notifyTeams = (m: { title: string; text: string; url?: string }) => call<{ sent: boolean }>('/teams/notify', m);

export async function openFile(c: ConnectorId, key: string): Promise<File> {
  const f = await call<{ name: string; text?: string; base64?: string; mimeType?: string }>(`/${c}/open`, { key });
  if (f.text !== undefined) return new File([f.text], f.name, { type: 'text/markdown' });
  const bytes = Uint8Array.from(atob(f.base64 ?? ''), (ch) => ch.charCodeAt(0));
  return new File([bytes], f.name, { type: f.mimeType });
}

/* -------------------------------------------------------------- AI through the gateway */

async function renewAi(): Promise<void> {
  if (!usesGatewayAi()) return;
  const { token, workspace } = await credentials();
  setManagedProxy({ url: `${getGatewayUrl()}/ai`, token, workspace });
}
export function setGatewayAi(on: boolean): void {
  localStorage.setItem(AI_KEY, on ? 'on' : 'off');
  if (on) void renewAi().catch(() => undefined);
  else setManagedProxy(null);
  changed();
}
/** Call once at start-up, after the key vault has opened. */
export function initGateway(): void {
  onBeforeAiCall(renewAi);
  void renewAi().catch(() => undefined);
}

/* -------------------------------------------------------------- records on both sides */

export const linksFor = (entityId: string) => db.externalLinks.where('entityId').equals(entityId).toArray();

export async function saveLink(link: Pick<ExternalLink, 'entity' | 'entityId' | 'projectId' | 'system' | 'key' | 'url' | 'title' | 'status'>): Promise<void> {
  const old = await db.externalLinks.where('entityId').equals(link.entityId).filter((l) => l.system === link.system && l.key === link.key).first();
  const at = nowIso();
  await db.externalLinks.put({ ...link, id: old?.id ?? newId(), createdAt: old?.createdAt ?? at, updatedAt: at, syncedAt: at });
}

export const SYSTEM_LABEL: Record<ExternalSystem, string> = { jira: 'Jira', azure: 'Azure DevOps', servicenow: 'ServiceNow', confluence: 'Confluence', sharepoint: 'SharePoint', github: 'GitHub' };

const level = (p: string): 'low' | 'medium' | 'high' => (/^(1|2|highest|high|critical|1 - |2 - )/i.test(p) ? 'high' : /^(4|5|low|lowest)/i.test(p) ? 'low' : 'medium');
const isBug = (i: ExternalItem) => /bug|defect|incident/i.test(i.type);

/** Pulls acceptance criteria out of a ticket: bullets under an "Acceptance criteria" heading, or Given/When/Then lines. */
export function splitCriteria(text: string): { description: string; criteria: string[] } {
  const lines = text.split('\n');
  const at = lines.findIndex((l) => /^\W*acceptance criteria\W*$/i.test(l.trim()));
  if (at >= 0) {
    const criteria: string[] = [];
    let end = at + 1;
    for (; end < lines.length; end++) {
      const l = lines[end].trim();
      if (!l) continue;
      const item = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(l)?.[1] ?? (/^(given|when|then)\b/i.test(l) ? l : '');
      if (!item) break;
      criteria.push(item);
    }
    return { description: [...lines.slice(0, at), ...lines.slice(end)].join('\n').trim(), criteria };
  }
  const gwt = lines.map((l) => l.replace(/^\s*[-*•]\s*/, '').trim()).filter((l) => /^given\b.*\bthen\b/i.test(l));
  return { description: text.trim(), criteria: gwt };
}

/** Brings tickets in: bugs and incidents become defects, everything else a draft requirement. Already linked ones are skipped. */
export async function importItems(system: ExternalSystem, projectId: string, items: ExternalItem[]): Promise<{ requirements: number; defects: number; skipped: number }> {
  const out = { requirements: 0, defects: 0, skipped: 0 };
  await db.transaction('rw', [db.requirements, db.defects, db.externalLinks], async () => {
    for (const i of items) {
      if (await db.externalLinks.where('[system+key]').equals([system, i.key]).filter((l) => l.projectId === projectId).count()) {
        out.skipped++;
        continue;
      }
      const at = nowIso();
      const id = newId();
      const { description, criteria } = splitCriteria(i.description);
      if (isBug(i)) {
        const priority = level(i.priority);
        const defect: Defect = { id, createdAt: at, updatedAt: at, projectId, title: i.title, description: description || i.title, severity: priority, priority, status: i.done ? 'closed' : 'open', technicalComponentIds: [], screenshots: [] };
        await db.defects.add(defect);
        out.defects++;
      } else {
        const requirement: Requirement = { id, createdAt: at, updatedAt: at, projectId, kind: /story/i.test(i.type) ? 'user-story' : /epic/i.test(i.type) ? 'epic' : 'functional', title: i.title, description, acceptanceCriteria: criteria, status: 'draft', functionalityIds: [], source: `${SYSTEM_LABEL[system]} ${i.key}`, priority: level(i.priority) };
        await db.requirements.add(requirement);
        out.requirements++;
      }
      await db.externalLinks.add({ id: newId(), createdAt: at, updatedAt: at, entity: isBug(i) ? 'defect' : 'requirement', entityId: id, projectId, system, key: i.key, url: i.url, title: i.title, status: i.status, syncedAt: at });
    }
  });
  return out;
}

export function ticketText(r: Requirement): string {
  return [r.description.trim(), r.acceptanceCriteria.length ? `Acceptance criteria\n${r.acceptanceCriteria.map((c) => `- ${c}`).join('\n')}` : ''].filter(Boolean).join('\n\n');
}

/** Creates a ticket for a requirement and remembers the link, so the same requirement is not sent twice. */
export async function sendRequirement(system: 'jira' | 'azure', r: Requirement, project: string, type: string): Promise<{ key: string; url: string }> {
  const already = (await linksFor(r.id)).find((l) => l.system === system);
  if (already) return { key: already.key, url: already.url };
  const made = await createItem(system, { project, type, title: r.title, description: ticketText(r) });
  await saveLink({ entity: 'requirement', entityId: r.id, projectId: r.projectId, system, key: made.key, url: made.url, title: r.title, status: 'Created' });
  return made;
}

/** Refreshes the status shown for every linked ticket. */
export async function refreshStatuses(links: ExternalLink[]): Promise<{ updated: number; missing: number }> {
  let updated = 0;
  let missing = 0;
  for (const system of ['jira', 'azure', 'servicenow'] as const) {
    const mine = links.filter((l) => l.system === system);
    for (let i = 0; i < mine.length; i += 100) {
      const part = mine.slice(i, i + 100);
      const found = new Map((await call<{ items: ExternalItem[] }>(`/${system}/status`, { keys: part.map((l) => l.key) })).items.map((x) => [x.key, x]));
      const at = nowIso();
      for (const l of part) {
        const now = found.get(l.key);
        if (!now) missing++;
        else {
          if (now.status !== l.status) updated++;
          await db.externalLinks.update(l.id, { status: now.status, title: now.title, syncedAt: at, ...(now.status !== l.status ? { updatedAt: at } : {}) });
        }
      }
    }
  }
  return { updated, missing };
}
