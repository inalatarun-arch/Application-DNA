// Connector gateway. One small server that holds the keys for Jira, Azure DevOps, Confluence, ServiceNow, SharePoint,
// Teams and (optionally) Gemini, so no key ever reaches the browser. Runs unchanged as a Cloudflare Worker or, through
// server.mjs, on any computer or container with Node 20+.
//
// A connector is off until its settings exist. See README.md for what each one needs.
//
// Who may call it:
//   GATEWAY_TOKEN              one shared secret (24+ characters), for a single user or a pilot; or
//   TEAM_URL + TEAM_ANON_KEY   the team workspace: every request must carry a signed-in member's session, viewers
//                              cannot write, and AI requests count against the workspace's monthly limit.
//
// The app sends simple requests such as POST /jira/search and gets the same shape back for every tool. It cannot make the
// gateway call any other address: hosts come only from the settings below, never from the request.

const MAX_BODY = 25 * 1024 * 1024;
const MAX_FILE = 15 * 1024 * 1024;
const MIN_TOKEN = 24;
const LIMIT = 100;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const str = (v, max = 30000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const clampLimit = (n) => Math.min(LIMIT, Math.max(1, Math.floor(Number(n)) || 50));
const b64 = (s) => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function base(env, name) {
  const url = str(env[name]).replace(/\/+$/, '');
  if (/^https:\/\/[^/@?#]+/i.test(url)) return url;
  // Only the automated tests and a private network without certificates should ever need this.
  if (env.ALLOW_HTTP === 'yes' && /^http:\/\/[^/@?#]+/i.test(url)) return url;
  throw new HttpError(500, `${name} must be an https:// address.`);
}

async function call(tool, url, init) {
  let res;
  try {
    res = await fetch(url, { ...init, signal: AbortSignal.timeout(30000) });
  } catch {
    throw new HttpError(502, `${tool} could not be reached. Check its address in the gateway settings.`);
  }
  if (res.ok) return res;
  const detail = await explain(res);
  if (res.status === 401) throw new HttpError(502, `${tool} rejected the saved credentials. They may have expired.`);
  if (res.status === 403) throw new HttpError(502, `The ${tool} account is not allowed to do that.${detail}`);
  if (res.status === 404) throw new HttpError(404, `${tool} could not find that.${detail}`);
  if (res.status === 429) throw new HttpError(429, `${tool} is limiting requests. Wait a minute and try again.`);
  throw new HttpError(502, `${tool} answered with an error (${res.status}).${detail}`);
}

async function explain(res) {
  try {
    const d = JSON.parse((await res.text()).slice(0, 20000));
    const parts = [...(d.errorMessages ?? []), ...Object.entries(d.errors ?? {}).map(([k, v]) => `${k}: ${typeof v === 'string' ? v : v?.message ?? 'invalid'}`), d.message, d.error?.message, d.title].filter((x) => typeof x === 'string' && x);
    return parts.length ? ` ${parts.join(' ').slice(0, 400)}` : '';
  } catch {
    return '';
  }
}

const jsonInit = (headers, body, type = 'application/json') => ({ method: 'POST', headers: { ...headers, Accept: 'application/json', 'Content-Type': type }, body: JSON.stringify(body) });

/* ------------------------------------------------------------------ text formats */

/** Plain text (blank lines between paragraphs, "- " bullets) to Jira's document format. */
export function textToAdf(text) {
  const content = [];
  let list = null;
  for (const line of String(text ?? '').replace(/\r/g, '').split('\n')) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    if (bullet) {
      if (!list) content.push((list = { type: 'bulletList', content: [] }));
      list.content.push({ type: 'listItem', content: [{ type: 'paragraph', content: bullet[1] ? [{ type: 'text', text: bullet[1] }] : [] }] });
      continue;
    }
    list = null;
    if (line.trim()) content.push({ type: 'paragraph', content: [{ type: 'text', text: line.trim() }] });
  }
  return { type: 'doc', version: 1, content: content.length ? content : [{ type: 'paragraph', content: [] }] };
}

export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  if (node.type === 'text') return node.text ?? '';
  if (node.type === 'hardBreak') return '\n';
  const inner = (node.content ?? []).map(adfToText);
  if (node.type === 'listItem') return `- ${inner.join('').trim()}\n`;
  if (node.type === 'paragraph' || node.type === 'heading') return `${inner.join('')}\n`;
  if (node.type === 'mention' || node.type === 'emoji') return node.attrs?.text ?? '';
  return inner.join('');
}

const ENTITIES = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", amp: '&' };
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|tr)>/gi, '\n')
    .replace(/<\/t[dh]>/gi, ' | ')
    .replace(/<[^>]+>/g, '')
    .replace(/&(nbsp|lt|gt|quot|apos|#39|amp);/g, (_m, e) => ENTITIES[e])
    .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

const textToHtml = (text) => String(text ?? '').split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, '<br/>')}</p>`).join('');

/** The Markdown this app writes (headings, lists, tables, bold, code) to Confluence storage format. */
export function markdownToStorage(md) {
  const inline = (s) => escapeHtml(s).replace(/`([^`]+)`/g, '<code>$1</code>').replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  const row = (l) => l.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
  const out = [];
  const lines = String(md ?? '').replace(/\r/g, '').split('\n');
  for (let i = 0; i < lines.length; ) {
    const line = lines[i];
    const fence = /^\s*```/.test(line);
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    const item = /^\s*(?:[-*]|(\d+)[.)])\s+/.exec(line);
    if (fence) {
      const code = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      i++;
      out.push(`<ac:structured-macro ac:name="code"><ac:plain-text-body><![CDATA[${code.join('\n').replace(/]]>/g, ']]]]><![CDATA[>')}]]></ac:plain-text-body></ac:structured-macro>`);
    } else if (heading) {
      out.push(`<h${heading[1].length}>${inline(heading[2])}</h${heading[1].length}>`);
      i++;
    } else if (line.includes('|') && /^\s*\|?\s*:?-{2,}/.test(lines[i + 1] ?? '')) {
      const head = row(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].includes('|') && lines[i].trim(); i++) rows.push(row(lines[i]));
      out.push(`<table><tbody><tr>${head.map((c) => `<th>${inline(c)}</th>`).join('')}</tr>${rows.map((r) => `<tr>${head.map((_c, n) => `<td>${inline(r[n] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
    } else if (item) {
      const tag = item[1] ? 'ol' : 'ul';
      const items = [];
      for (; i < lines.length && /^\s*([-*]|\d+[.)])\s+/.test(lines[i]); i++) items.push(`<li>${inline(lines[i].replace(/^\s*([-*]|\d+[.)])\s+/, ''))}</li>`);
      out.push(`<${tag}>${items.join('')}</${tag}>`);
    } else if (line.trim()) {
      const para = [];
      for (; i < lines.length && lines[i].trim() && !/^(#{1,6}\s|\s*```|\s*([-*]|\d+[.)])\s+)/.test(lines[i]) && !(lines[i].includes('|') && para.length); i++) para.push(lines[i].trim());
      if (!para.length) para.push(lines[i++].trim());
      out.push(`<p>${inline(para.join(' '))}</p>`);
    } else i++;
  }
  return out.join('');
}

/* ------------------------------------------------------------------ connectors */

const jira = {
  needs: ['JIRA_URL', 'JIRA_EMAIL', 'JIRA_TOKEN'],
  headers: (env) => ({ Authorization: `Basic ${b64(`${str(env.JIRA_EMAIL)}:${str(env.JIRA_TOKEN)}`)}` }),
  item(env, i) {
    const f = i.fields ?? {};
    return {
      key: i.key, title: f.summary ?? i.key, description: adfToText(f.description).trim(), type: f.issuetype?.name ?? '', status: f.status?.name ?? '',
      done: f.status?.statusCategory?.key === 'done', priority: f.priority?.name ?? '', updatedAt: f.updated ?? '', url: `${base(env, 'JIRA_URL')}/browse/${i.key}`,
    };
  },
  async query(env, jql, limit) {
    const res = await call('Jira', `${base(env, 'JIRA_URL')}/rest/api/3/search/jql`, jsonInit(jira.headers(env), { jql, maxResults: limit, fields: ['summary', 'description', 'issuetype', 'status', 'priority', 'updated'] }));
    return ((await res.json()).issues ?? []).map((i) => jira.item(env, i));
  },
  read: {
    async test(env) {
      const res = await call('Jira', `${base(env, 'JIRA_URL')}/rest/api/3/myself`, { headers: { ...jira.headers(env), Accept: 'application/json' } });
      return { account: (await res.json()).displayName ?? 'connected' };
    },
    async search(env, b) {
      const project = str(b.project, 50).replace(/[^A-Za-z0-9_-]/g, '');
      const words = str(b.text, 200).replace(/["\\]/g, ' ').trim();
      // Jira refuses searches with no restriction at all.
      const jql = str(b.query, 2000) || [project ? `project = "${project}"` : '', words ? `text ~ "${words}"` : ''].filter(Boolean).join(' AND ') || 'updated >= -30d';
      return { items: await jira.query(env, /order by/i.test(jql) ? jql : `${jql} ORDER BY updated DESC`, clampLimit(b.limit)) };
    },
    async status(env, b) {
      const keys = (Array.isArray(b.keys) ? b.keys : []).filter((k) => /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(k)).slice(0, LIMIT);
      if (!keys.length) return { items: [] };
      try {
        return { items: await jira.query(env, `key in (${keys.join(',')})`, LIMIT) };
      } catch (e) {
        // Jira fails the whole search when one issue was deleted, so ask for each on its own.
        if (e.status !== 502 && e.status !== 404) throw e;
        const found = await Promise.all(keys.map((k) => jira.query(env, `key = ${k}`, 1).catch(() => [])));
        return { items: found.flat() };
      }
    },
  },
  write: {
    async create(env, b) {
      const key = str(b.project, 50) || str(env.JIRA_PROJECT);
      if (!key) throw new HttpError(400, 'Enter the Jira project key.');
      const res = await call('Jira', `${base(env, 'JIRA_URL')}/rest/api/3/issue`, jsonInit(jira.headers(env), {
        fields: { project: { key }, issuetype: { name: str(b.type, 60) || 'Story' }, summary: str(b.title, 250).replace(/\s+/g, ' '), description: textToAdf(str(b.description)) },
      }));
      const made = await res.json();
      return { key: made.key, url: `${base(env, 'JIRA_URL')}/browse/${made.key}` };
    },
  },
};

const azure = {
  needs: ['AZURE_ORG', 'AZURE_PROJECT', 'AZURE_TOKEN'],
  headers: (env) => ({ Authorization: `Basic ${b64(`:${str(env.AZURE_TOKEN)}`)}` }),
  root: (env) => `${env.AZURE_URL ? base(env, 'AZURE_URL') : 'https://dev.azure.com'}/${encodeURIComponent(str(env.AZURE_ORG))}/${encodeURIComponent(str(env.AZURE_PROJECT))}`,
  item(env, w) {
    const f = w.fields ?? {};
    const state = f['System.State'] ?? '';
    return {
      key: String(w.id), title: f['System.Title'] ?? String(w.id), type: f['System.WorkItemType'] ?? '', status: state, done: /^(closed|done|completed|removed)$/i.test(state),
      description: [htmlToText(f['System.Description']), htmlToText(f['Microsoft.VSTS.Common.AcceptanceCriteria'])].filter(Boolean).join('\n\n'),
      priority: String(f['Microsoft.VSTS.Common.Priority'] ?? ''), updatedAt: f['System.ChangedDate'] ?? '', url: `${azure.root(env)}/_workitems/edit/${w.id}`,
    };
  },
  async byId(env, ids) {
    if (!ids.length) return [];
    const fields = ['System.Title', 'System.Description', 'System.WorkItemType', 'System.State', 'System.ChangedDate', 'Microsoft.VSTS.Common.Priority', 'Microsoft.VSTS.Common.AcceptanceCriteria'];
    // errorPolicy Omit: a deleted item is skipped instead of failing the request.
    const res = await call('Azure DevOps', `${azure.root(env)}/_apis/wit/workitems?ids=${ids.join(',')}&fields=${fields.join(',')}&errorPolicy=Omit&api-version=7.1`, { headers: { ...azure.headers(env), Accept: 'application/json' } });
    return ((await res.json()).value ?? []).filter(Boolean).map((w) => azure.item(env, w));
  },
  read: {
    async test(env) {
      await call('Azure DevOps', `${azure.root(env)}/_apis/wit/workitemtypes?api-version=7.1`, { headers: { ...azure.headers(env), Accept: 'application/json' } });
      return { account: `${str(env.AZURE_ORG)}/${str(env.AZURE_PROJECT)}` };
    },
    async search(env, b) {
      const words = str(b.text, 200).replace(/'/g, "''");
      const where = ['[System.TeamProject] = @project', words ? `[System.Title] CONTAINS '${words}'` : ''].filter(Boolean).join(' AND ');
      const query = str(b.query, 4000) || `SELECT [System.Id] FROM WorkItems WHERE ${where} ORDER BY [System.ChangedDate] DESC`;
      const res = await call('Azure DevOps', `${azure.root(env)}/_apis/wit/wiql?$top=${clampLimit(b.limit)}&api-version=7.1`, jsonInit(azure.headers(env), { query }));
      return { items: await azure.byId(env, ((await res.json()).workItems ?? []).map((w) => w.id)) };
    },
    status: async (env, b) => ({ items: await azure.byId(env, (Array.isArray(b.keys) ? b.keys : []).filter((k) => /^\d+$/.test(k)).slice(0, LIMIT)) }),
  },
  write: {
    async create(env, b) {
      const type = str(b.type, 60) || 'User Story';
      const set = (field, value) => ({ op: 'add', path: `/fields/${field}`, value });
      const res = await call('Azure DevOps', `${azure.root(env)}/_apis/wit/workitems/$${encodeURIComponent(type)}?api-version=7.1`,
        jsonInit(azure.headers(env), [set('System.Title', str(b.title, 250)), set('System.Description', textToHtml(str(b.description)))], 'application/json-patch+json'));
      const made = await res.json();
      return { key: String(made.id), url: `${azure.root(env)}/_workitems/edit/${made.id}` };
    },
  },
};

const servicenow = {
  needs: ['SERVICENOW_URL', 'SERVICENOW_USER', 'SERVICENOW_PASSWORD'],
  headers: (env) => ({ Authorization: `Basic ${b64(`${str(env.SERVICENOW_USER)}:${str(env.SERVICENOW_PASSWORD)}`)}`, Accept: 'application/json' }),
  async query(env, q, limit) {
    const params = new URLSearchParams({ sysparm_query: q, sysparm_limit: String(limit), sysparm_display_value: 'true', sysparm_fields: 'sys_id,number,short_description,description,state,priority,sys_updated_on' });
    const root = base(env, 'SERVICENOW_URL');
    const res = await call('ServiceNow', `${root}/api/now/table/incident?${params}`, { headers: servicenow.headers(env) });
    return ((await res.json()).result ?? []).map((r) => ({
      key: r.number, title: r.short_description || r.number, description: r.description ?? '', type: 'Incident', status: r.state ?? '', done: /^(resolved|closed|cancell?ed)$/i.test(r.state ?? ''),
      priority: r.priority ?? '', updatedAt: r.sys_updated_on ?? '', url: `${root}/nav_to.do?uri=${encodeURIComponent(`incident.do?sys_id=${r.sys_id}`)}`,
    }));
  },
  read: {
    async test(env) {
      await servicenow.query(env, 'ORDERBYDESCsys_updated_on', 1);
      return { account: str(env.SERVICENOW_USER) };
    },
    async search(env, b) {
      const words = str(b.text, 200).replace(/\^/g, ' ');
      return { items: await servicenow.query(env, str(b.query, 2000) || `${words ? `short_descriptionLIKE${words}^` : ''}ORDERBYDESCsys_updated_on`, clampLimit(b.limit)) };
    },
    async status(env, b) {
      const keys = (Array.isArray(b.keys) ? b.keys : []).filter((k) => /^[A-Z]+\d+$/i.test(k)).slice(0, LIMIT);
      return { items: keys.length ? await servicenow.query(env, `numberIN${keys.join(',')}`, LIMIT) : [] };
    },
  },
  write: {},
};

const confluence = {
  needs: ['CONFLUENCE_URL', 'CONFLUENCE_EMAIL', 'CONFLUENCE_TOKEN'],
  headers: (env) => ({ Authorization: `Basic ${b64(`${str(env.CONFLUENCE_EMAIL)}:${str(env.CONFLUENCE_TOKEN)}`)}`, Accept: 'application/json' }),
  read: {
    async test(env) {
      await call('Confluence', `${base(env, 'CONFLUENCE_URL')}/wiki/api/v2/spaces?limit=1`, { headers: confluence.headers(env) });
      return { account: str(env.CONFLUENCE_EMAIL) };
    },
    async search(env, b) {
      const words = str(b.text, 200).replace(/["\\]/g, ' ').trim();
      const cql = `type = page${words ? ` AND (title ~ "${words}" OR text ~ "${words}")` : ''} ORDER BY lastmodified DESC`;
      const res = await call('Confluence', `${base(env, 'CONFLUENCE_URL')}/wiki/rest/api/search?cql=${encodeURIComponent(cql)}&limit=${clampLimit(b.limit)}`, { headers: confluence.headers(env) });
      const d = await res.json();
      return {
        items: (d.results ?? []).filter((r) => r.content?.id).map((r) => ({
          key: String(r.content.id), title: r.content.title ?? r.title ?? '', description: htmlToText(r.excerpt ?? '').replace(/@@@(end)?hl@@@/g, ''), type: 'Page', status: '', done: false, priority: '',
          updatedAt: r.lastModified ?? '', url: `${base(env, 'CONFLUENCE_URL')}/wiki${r.url ?? r.content._links?.webui ?? ''}`,
        })),
      };
    },
    async open(env, b) {
      const id = str(b.key, 40);
      if (!/^\d+$/.test(id)) throw new HttpError(400, 'That is not a Confluence page id.');
      const res = await call('Confluence', `${base(env, 'CONFLUENCE_URL')}/wiki/api/v2/pages/${id}?body-format=storage`, { headers: confluence.headers(env) });
      const p = await res.json();
      return { name: `${p.title}.md`, text: `# ${p.title}\n\n${htmlToText(p.body?.storage?.value)}` };
    },
  },
  write: {
    async publish(env, b) {
      const space = str(b.project, 50) || str(env.CONFLUENCE_SPACE);
      if (!space) throw new HttpError(400, 'Enter the Confluence space key.');
      const root = base(env, 'CONFLUENCE_URL');
      const value = markdownToStorage(str(b.markdown, 2_000_000));
      const title = str(b.title, 250);
      const known = str(b.key, 40);
      if (/^\d+$/.test(known)) {
        const now = await (await call('Confluence', `${root}/wiki/api/v2/pages/${known}`, { headers: confluence.headers(env) })).json();
        const init = jsonInit(confluence.headers(env), { id: known, status: 'current', title, body: { representation: 'storage', value }, version: { number: (now.version?.number ?? 0) + 1, message: 'Updated from Application DNA' } });
        const p = await (await call('Confluence', `${root}/wiki/api/v2/pages/${known}`, { ...init, method: 'PUT' })).json();
        return { key: String(p.id), url: `${root}/wiki${p._links?.webui ?? ''}` };
      }
      const spaces = await (await call('Confluence', `${root}/wiki/api/v2/spaces?keys=${encodeURIComponent(space)}`, { headers: confluence.headers(env) })).json();
      const spaceId = spaces.results?.[0]?.id;
      if (!spaceId) throw new HttpError(404, `Confluence has no space with the key ${space}.`);
      const p = await (await call('Confluence', `${root}/wiki/api/v2/pages`, jsonInit(confluence.headers(env), { spaceId, status: 'current', title, body: { representation: 'storage', value } }))).json();
      return { key: String(p.id), url: `${root}/wiki${p._links?.webui ?? ''}` };
    },
  },
};

let graphToken = { value: '', until: 0, key: '' };
const sharepoint = {
  needs: ['MS_TENANT_ID', 'MS_CLIENT_ID', 'MS_CLIENT_SECRET', 'SHAREPOINT_SITE_ID'],
  root: (env) => (env.GRAPH_URL ? base(env, 'GRAPH_URL') : 'https://graph.microsoft.com'),
  async headers(env) {
    const key = `${env.MS_TENANT_ID}|${env.MS_CLIENT_ID}|${env.MS_CLIENT_SECRET}`;
    if (graphToken.key !== key || Date.now() > graphToken.until) {
      const login = env.MS_LOGIN_URL ? base(env, 'MS_LOGIN_URL') : 'https://login.microsoftonline.com';
      const res = await call('Microsoft sign-in', `${login}/${encodeURIComponent(str(env.MS_TENANT_ID))}/oauth2/v2.0/token`, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'client_credentials', client_id: str(env.MS_CLIENT_ID), client_secret: str(env.MS_CLIENT_SECRET), scope: 'https://graph.microsoft.com/.default' }),
      });
      const t = await res.json();
      graphToken = { value: t.access_token, until: Date.now() + (Number(t.expires_in) - 120) * 1000, key };
    }
    return { Authorization: `Bearer ${graphToken.value}`, Accept: 'application/json' };
  },
  drive: (env) => `${sharepoint.root(env)}/v1.0/sites/${str(env.SHAREPOINT_SITE_ID)}/drive`,
  read: {
    async test(env) {
      const res = await call('SharePoint', `${sharepoint.root(env)}/v1.0/sites/${str(env.SHAREPOINT_SITE_ID)}`, { headers: await sharepoint.headers(env) });
      return { account: (await res.json()).displayName ?? 'connected' };
    },
    async search(env, b) {
      const words = str(b.text, 200).replace(/'/g, "''");
      const path = words ? `/root/search(q='${encodeURIComponent(words)}')` : '/root/children';
      const res = await call('SharePoint', `${sharepoint.drive(env)}${path}?$top=${clampLimit(b.limit)}`, { headers: await sharepoint.headers(env) });
      return {
        items: ((await res.json()).value ?? []).filter((f) => f.file).map((f) => ({
          key: f.id, title: f.name, description: '', type: 'File', status: '', done: false, priority: '', updatedAt: f.lastModifiedDateTime ?? '', url: f.webUrl ?? '',
        })),
      };
    },
    async open(env, b) {
      const id = str(b.key, 200);
      if (!/^[A-Za-z0-9!_-]+$/.test(id)) throw new HttpError(400, 'That is not a SharePoint file id.');
      const headers = await sharepoint.headers(env);
      const meta = await (await call('SharePoint', `${sharepoint.drive(env)}/items/${id}`, { headers })).json();
      if (meta.size > MAX_FILE) throw new HttpError(413, 'That file is larger than 15 MB.');
      const bytes = new Uint8Array(await (await call('SharePoint', `${sharepoint.drive(env)}/items/${id}/content`, { headers })).arrayBuffer());
      let bin = '';
      for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return { name: meta.name, mimeType: meta.file?.mimeType ?? '', base64: btoa(bin) };
    },
  },
  write: {},
};

const teams = {
  needs: ['TEAMS_WEBHOOK_URL'],
  read: {},
  write: {
    async notify(env, b) {
      const text = (t, extra = {}) => ({ type: 'TextBlock', text: t, wrap: true, ...extra });
      const url = str(b.url, 500);
      const card = {
        $schema: 'http://adaptivecards.io/schemas/adaptive-card.json', type: 'AdaptiveCard', version: '1.4',
        body: [text(str(b.title, 200) || 'Application DNA', { size: 'Medium', weight: 'Bolder' }), ...str(b.text, 8000).split(/\n{2,}/).filter(Boolean).slice(0, 30).map((t) => text(t))],
        ...(/^https:\/\//.test(url) ? { actions: [{ type: 'Action.OpenUrl', title: 'Open in Application DNA', url }] } : {}),
      };
      await call('Teams', base(env, 'TEAMS_WEBHOOK_URL'), jsonInit({}, { type: 'message', attachments: [{ contentType: 'application/vnd.microsoft.card.adaptive', contentUrl: null, content: card }] }));
      return { sent: true };
    },
  },
};

const CONNECTORS = { jira, azure, servicenow, confluence, sharepoint, teams };
const configured = (env, c) => c.needs.every((k) => str(env[k]));

/* ------------------------------------------------------------------ access */

async function sameSecret(a, b) {
  const enc = new TextEncoder();
  const [x, y] = (await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))))).map((d) => new Uint8Array(d));
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Calls a function in the team workspace as the signed-in member. */
async function teamCall(env, session, fn, args) {
  const res = await fetch(`${base(env, 'TEAM_URL')}/rest/v1/rpc/${fn}`, {
    method: 'POST', headers: { apikey: str(env.TEAM_ANON_KEY), Authorization: `Bearer ${session}`, 'Content-Type': 'application/json' }, body: JSON.stringify(args), signal: AbortSignal.timeout(15000),
  }).catch(() => { throw new HttpError(502, 'The team workspace could not be reached.'); });
  if (res.ok) return res.json();
  if (res.status === 401) throw new HttpError(401, 'Your session has ended. Sign in again.');
  const d = await res.json().catch(() => ({}));
  throw new HttpError(d.code === 'P0429' ? 429 : 403, d.message || 'You do not have access to this workspace.');
}

async function authorise(request, env) {
  const given = (request.headers.get('Authorization') || '').replace(/^Bearer /, '');
  if (env.TEAM_URL) {
    if (!given) throw new HttpError(401, 'Sign in first.');
    const org = request.headers.get('X-Workspace') || '';
    if (!/^[0-9a-f-]{36}$/i.test(org)) throw new HttpError(400, 'Choose a workspace first.');
    // The gateway serves one workspace: its keys must not be usable by members of another one on the same backend.
    if (str(env.TEAM_WORKSPACE_ID).toLowerCase() !== org.toLowerCase()) throw new HttpError(403, 'This gateway belongs to another workspace.');
    const role = await teamCall(env, given, 'my_role', { p_org: org });
    if (!role) throw new HttpError(403, 'You are not a member of this workspace.');
    return { canWrite: role !== 'viewer', reserveAi: () => teamCall(env, given, 'ai_reserve', { p_org: org }) };
  }
  const expected = str(env.GATEWAY_TOKEN);
  if (expected.length < MIN_TOKEN) throw new HttpError(500, 'The gateway is not set up: add a GATEWAY_TOKEN of at least 24 characters.');
  if (!(await sameSecret(given, expected))) throw new HttpError(401, 'The gateway did not accept that token.');
  return { canWrite: true, reserveAi: async () => undefined };
}

/* ------------------------------------------------------------------ AI through the server */

const AI_PATH = /^\/ai\/v1beta\/models(?:\/[A-Za-z0-9._-]+(?::(?:generateContent|streamGenerateContent|countTokens))?)?$/;

async function forwardAi(request, env, url, who, cors) {
  if (!str(env.GEMINI_API_KEY)) throw new HttpError(404, 'The gateway has no GEMINI_API_KEY.');
  if (!AI_PATH.test(url.pathname)) throw new HttpError(404, 'Not found.');
  if (/generateContent$/i.test(url.pathname)) await who.reserveAi();
  const query = new URLSearchParams();
  for (const k of ['alt', 'pageSize', 'pageToken']) if (url.searchParams.has(k)) query.set(k, url.searchParams.get(k));
  const root = env.GEMINI_URL ? base(env, 'GEMINI_URL') : 'https://generativelanguage.googleapis.com';
  const upstream = await fetch(`${root}${url.pathname.slice(3)}${query.size ? `?${query}` : ''}`, {
    method: request.method, headers: { 'Content-Type': 'application/json', 'x-goog-api-key': str(env.GEMINI_API_KEY) },
    body: request.method === 'POST' ? await readBody(request) : undefined,
  });
  return new Response(upstream.body, { status: upstream.status, headers: { ...cors, 'Content-Type': upstream.headers.get('Content-Type') || 'application/json' } });
}

async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) throw new HttpError(413, 'That request is too large.');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new HttpError(413, 'That request is too large.');
  return text;
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const allowed = str(env.ALLOWED_ORIGINS).split(',').map((s) => s.trim()).filter((s) => s && s !== '*');
    if (!allowed.includes(origin)) return new Response('Origin not allowed.', { status: 403 });
    const cors = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Workspace', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    try {
      const url = new URL(request.url);
      const who = await authorise(request, env);
      if (url.pathname.startsWith('/ai/')) return await forwardAi(request, env, url, who, cors);
      if (url.pathname === '/health') {
        return reply({ ok: true, connectors: { ...Object.fromEntries(Object.entries(CONNECTORS).map(([k, c]) => [k, configured(env, c)])), ai: !!str(env.GEMINI_API_KEY) } });
      }
      const [, name, action, ...rest] = url.pathname.split('/');
      const connector = Object.hasOwn(CONNECTORS, name) ? CONNECTORS[name] : undefined;
      const read = connector && Object.hasOwn(connector.read, action) ? connector.read[action] : undefined;
      const write = connector && Object.hasOwn(connector.write, action) ? connector.write[action] : undefined;
      if (!connector || rest.length || !(read || write)) throw new HttpError(404, 'Not found.');
      if (request.method !== 'POST') throw new HttpError(405, 'Use POST.');
      if (!configured(env, connector)) throw new HttpError(409, `This connection is not set up yet. It needs ${connector.needs.filter((k) => !str(env[k])).join(', ')}.`);
      if (write && !who.canWrite) throw new HttpError(403, 'You have view access, so you cannot send anything to other tools.');
      let body;
      try {
        body = JSON.parse((await readBody(request)) || '{}');
      } catch (e) {
        throw e instanceof HttpError ? e : new HttpError(400, 'The request is not valid JSON.');
      }
      if (write && name !== 'teams' && !str(body.title)) throw new HttpError(400, 'A title is required.');
      return reply(await (read ?? write)(env, body ?? {}));
    } catch (e) {
      if (e instanceof HttpError) return reply({ error: e.message }, e.status);
      return reply({ error: 'The gateway failed to process that request.' }, 500);
    }
  },
};
