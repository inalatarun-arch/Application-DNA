/**
 * Stand-ins for everything outside the app, so the browser test can run without real accounts:
 *   8899  AI provider (OpenAI format)      8901  Jira, Azure DevOps, Confluence, SharePoint, Teams, ServiceNow, Gemini
 *   8900  the real gateway, token mode     8903  the real gateway, team mode
 *   8902  Supabase: a small sign-in service in front of the real schema.sql on Postgres
 */
import { appendFileSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { createGateway } from '../gateway/server.mjs';
import { startPostgres } from '../backend/test/postgres.mjs';

const LOG = process.env.E2E_LOG ?? '/tmp/e2e-requests.jsonl';
const APP = process.env.E2E_APP ?? 'http://localhost:4600';
writeFileSync(LOG, '');
const log = (o) => appendFileSync(LOG, `${JSON.stringify(o)}\n`);

const serve = (port, handle) => createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const raw = Buffer.concat(chunks).toString();
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': '*' };
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    let body = raw;
    try { body = JSON.parse(raw); } catch { /* form data */ }
    try {
      const [status, data, headers = {}] = await handle({ method: req.method, url: new URL(decodeURI(req.url), 'http://x'), headers: req.headers, body });
      res.writeHead(status, { ...cors, 'Content-Type': 'application/json', ...headers }).end(Buffer.isBuffer(data) || typeof data === 'string' ? data : JSON.stringify(data));
    } catch (e) {
      console.error('stand-in', port, req.url, e);
      res.writeHead(500, cors).end(JSON.stringify({ message: String(e.message) }));
    }
  });
}).listen(port, '127.0.0.1');

/* ------------------------------------------------------------------ AI */
const idOf = (text, type) => new RegExp(`\\[${type}\\] id=(\\S+)`).exec(text)?.[1] ?? '';
function aiReply(system, text) {
  if (/assessing how a project changes/.test(system)) return { summary: 'Adds an approval step to supplier creation.', functional: [{ area: 'Supplier', description: 'New approval step', severity: 'high' }], technical: [{ component: 'SUPPLIERS', description: 'New status column', severity: 'medium' }], risks: [{ risk: 'Approvals may be slow', mitigation: 'Send reminders', severity: 'low' }], gaps: ['Who approves on holidays?'] };
  const own = [...(/EXTRA FIELDS[^\n]*\n([\s\S]*)$/.exec(text)?.[1].matchAll(/^- (.+)$/gm) ?? [])].map((m) => ({ name: m[1], value: `${m[1]} from the AI` }));
  if (/QA lead writing/.test(system)) return { testCases: [{ scenario: 'Payment above the limit goes to a manager', steps: ['Create a payment of 6,000', 'Submit it'], expectedResult: 'The payment waits for approval', priority: 'high', type: 'positive', coversCriteria: [1], extra: own }, { scenario: 'Payment below the limit is not held', steps: ['Create a payment of 100', 'Submit it'], expectedResult: 'The payment is sent', priority: 'medium', type: 'negative', coversCriteria: [1] }] };
  const rule = (word) => Number(new RegExp(`^(\\d+)\\. .*${word}`, 'm').exec(text)?.[1]);
  if (/compare business rules/.test(system)) return { conflicts: [{ a: rule('5000'), b: rule('shows who approved'), reason: 'They name different approvers for the same payment' }, { a: 1, b: 99, reason: 'invented' }] };
  if (/defect analyst/.test(system)) return { rootCauses: [`Limit check runs after saving (confidence: medium; evidence: ${/EARLIER DEFECTS LIKE THIS\n- /.test(text) ? 'an earlier defect like this' : 'the description'})`], impactedModules: ['Payments'], recommendations: ['Move the check before the save'] };
  if (/turning a meeting or workshop transcript/.test(system)) return { summary: 'The team agreed how large payments are approved.', keyPoints: ['Payments above 5,000 need a manager.'], decisions: [{ decision: 'Managers approve payments above 5,000', owner: 'Asha' }], actionItems: [{ task: 'Confirm the limit', assignee: 'Ravi', due: '2026-01-05' }], openQuestions: ['What about holidays?'], requirements: [{ kind: 'functional', title: 'The system shall hold payments above 5,000 for approval', description: 'Stops large mistakes.', acceptanceCriteria: ['A payment of 6,000 is held'], priority: 'high', sourceQuote: 'above five thousand', relatedFunctionalities: [] }] };
  if (/agile analyst/.test(system)) return { stories: [{ requirementCode: 'REQ-001', title: 'Hold large payments', asA: 'accounts payable clerk', iWant: 'large payments to wait for a manager', soThat: 'mistakes are caught before money leaves', acceptanceCriteria: ['A payment of 6,000 is held'], businessRules: ['Limit is 5,000'], priority: 'high' }] };
  if (/revise an existing Markdown/.test(system)) return { patches: [], note: 'Nothing to change.' };
  if (/Application DNA assistant/.test(system)) return assistant(text);
  if (/enterprise process modeller|business process architect/.test(system)) return { title: 'Payment approval', mermaid: 'flowchart TD\n  a([Start]) --> b[Enter payment]\n  b --> c{Above 5,000?}\n  c -->|Yes| d[Manager approves]\n  c -->|No| e[Send payment]\n  d --> e\n  e --> f([End])', rationale: 'From the documented steps.', assumptions: [], changeSummary: [] };
  return null;
}
function assistant(text) {
  const q = text.split('QUESTION\n').at(-1).toLowerCase();
  const project = idOf(text, 'project');
  const requirement = idOf(text, 'requirement');
  if (q.includes('delivery pack')) return text.includes('LOOKUPS SO FAR') ? { action: 'final', answer: 'The delivery pack is ready below.', sources: [project], proposals: [] } : { action: 'delivery_pack', projectId: project, change: '' };
  if (q.includes('contradict')) return text.includes('LOOKUPS SO FAR') ? { action: 'final', answer: 'Two rules name different limits.', sources: [], proposals: [] } : { action: 'conflicts' };
  if (q.includes('status')) return text.includes('LOOKUPS SO FAR') ? { action: 'final', answer: 'Here is the status.', sources: [project], proposals: [] } : { action: 'status_report', projectId: project };
  if (!text.includes('LOOKUPS SO FAR')) return { action: 'search', query: 'payment' };
  if (q.includes('ticket')) return { action: 'final', answer: 'I drafted the ticket.', sources: [requirement], proposals: [{ type: 'create_ticket', system: 'jira', requirementId: / for (r\d)/.exec(q)?.[1] ?? requirement }] };
  return { action: 'final', answer: `**Large payments** need approval [[${requirement}]]. Nothing is known about refunds [[made-up-id]]. <img src=x onerror=alert(1)>`, sources: [requirement, 'made-up-id'], proposals: [
    { type: 'add_test_cases', requirementId: requirement, level: 'sit', cases: [{ scenario: 'Large payment is held', steps: ['Create it', 'Submit it'], expectedResult: 'Held', priority: 'high' }] },
    { type: 'log_defect', projectId: project, title: 'Limit not enforced', description: 'Payments above the limit are saved directly.', severity: 'high' },
    { type: 'remember', note: 'Write test steps in plain English' },
    { type: 'log_defect', projectId: 'made-up', title: 'x', description: 'y' }] };
}
serve(8899, ({ body }) => {
  let system = '';
  let text = '';
  let images = 0;
  for (const m of body.messages) for (const p of Array.isArray(m.content) ? m.content : [{ type: 'text', text: m.content }]) {
    if (p.type !== 'text') images++;
    else if (m.role === 'system') system += p.text;
    else text += p.text;
  }
  log({ ai: system.slice(0, 50), images, chars: text.length, text: text.slice(0, 6000), system: system.slice(0, 6000) });
  const r = aiReply(system, text);
  const content = r ? JSON.stringify(r) : documentPart(text);
  return [200, { choices: [{ message: { content }, finish_reason: 'stop' }], usage: { prompt_tokens: 1200, completion_tokens: 300 } }];
});
/** Writes each requested section back with a line of text, the way a model fills the template. */
const documentPart = (text) => /\[\[S\d+\]\]/.test(text) ? text.match(/^\[\[S\d+\]\] .+$/gm).map((l) => { const [, mark, title] = /^(\[\[S\d+\]\]) (.+)$/.exec(l); return `${mark}\nWritten by AI for ${title} (REQ-001).`; }).join('\n\n') : (text.match(/^#{1,4} .+$/gm) ?? ['# Document']).map((h) => `${h}\n\nThe system shall hold payments above 5,000 (REQ-001).`).join('\n\n') + '\n\n```mermaid\nflowchart TD\n  a[Enter payment] --> b{Above 5,000?}\n  b -->|Yes| c[Manager approves]\n```\n';

/* ------------------------------------------------------------------ company tools */
const adf = (t) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: t }] }] });
const issues = new Map([
  ['PAY-1', { summary: 'Show the approval limit on the payment page', description: adf('The clerk should see the limit.'), issuetype: { name: 'Story' }, status: { name: 'To Do', statusCategory: { key: 'new' } }, priority: { name: 'High' }, updated: '2026-12-01T00:00:00.000+0000' }],
  ['PAY-2', { summary: 'Payment saved twice when clicking quickly', description: adf('Two rows appear.'), issuetype: { name: 'Bug' }, status: { name: 'Open', statusCategory: { key: 'new' } }, priority: { name: 'Highest' }, updated: '2026-12-02T00:00:00.000+0000' }],
]);
const page = { id: '55', title: 'Payment policy', version: 1, body: '<h1>Policy</h1><p>Payments above 5,000 need a manager.</p>' };
serve(8901, ({ method, url, body, headers }) => {
  const p = url.pathname;
  log({ tool: `${method} ${p}`, body: typeof body === 'string' ? body.slice(0, 300) : body, auth: !!headers.authorization });
  if (p === '/rest/api/3/myself') return [200, { displayName: 'Inala', emailAddress: 'me@x.com' }];
  if (p === '/rest/api/3/search/jql') {
    const keys = /key in \(([^)]*)\)/.exec(body.jql)?.[1].match(/[A-Z]+-\d+/g);
    return [200, { isLast: true, issues: [...issues].filter(([k]) => !keys || keys.includes(k)).map(([key, fields]) => ({ key, fields })) }];
  }
  if (p === '/rest/api/3/issue') {
    const key = `PAY-${issues.size + 1}`;
    issues.set(key, { ...body.fields, issuetype: { name: body.fields.issuetype.name }, status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } }, priority: { name: 'Medium' }, updated: '2026-12-03T00:00:00.000+0000' });
    return [201, { id: '1', key }];
  }
  if (p.startsWith('/api/now/')) return p.includes('sys_user') ? [200, { result: [{ name: 'Service Desk' }] }] : [200, { result: [{ sys_id: 'a', number: 'INC0010', short_description: 'Payment page is down', description: 'Error 500', state: 'New', priority: '1 - Critical', sys_updated_on: '2026-12-01 00:00:00' }] }];
  if (p.startsWith('/wiki/rest/api/search')) return [200, { results: [{ content: { id: page.id, title: page.title }, excerpt: 'Payments', url: '/spaces/ENG/pages/55', lastModified: '2026-12-01' }] }];
  if (p.startsWith('/wiki/api/v2/spaces')) return [200, { results: [{ id: '900', key: 'ENG' }] }];
  if (p.startsWith('/wiki/api/v2/pages') && method === 'GET') return [200, { id: page.id, title: page.title, version: { number: page.version }, body: { storage: { value: page.body } } }];
  if (p.startsWith('/wiki/api/v2/pages')) { page.version++; return [200, { id: '77', title: body.title, _links: { webui: '/spaces/ENG/pages/77' } }]; }
  if (p.startsWith('/wiki/rest/api/user')) return [200, { displayName: 'Inala' }];
  if (p === '/hook') return [202, ''];
  if (p.endsWith(':generateContent')) return [200, { candidates: [{ content: { parts: [{ text: JSON.stringify(aiReply(body.systemInstruction?.parts?.[0]?.text ?? body.system_instruction?.parts?.[0]?.text ?? '', body.contents.flatMap((c) => c.parts.map((x) => x.text ?? '')).join('\n'))) }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 500, candidatesTokenCount: 100 } }];
  if (p.includes('/models')) return [200, { models: [{ name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] }] }];
  return [404, { message: `No stand-in for ${method} ${p}` }];
});

const T = 'http://127.0.0.1:8901';
const tools = {
  ALLOW_HTTP: 'yes', ALLOWED_ORIGINS: APP, JIRA_URL: T, JIRA_EMAIL: 'me@x.com', JIRA_TOKEN: 'secret-jira', JIRA_PROJECT: 'PAY', SERVICENOW_URL: T, SERVICENOW_USER: 'u', SERVICENOW_PASSWORD: 'secret-snow',
  CONFLUENCE_URL: T, CONFLUENCE_EMAIL: 'me@x.com', CONFLUENCE_TOKEN: 'secret-conf', CONFLUENCE_SPACE: 'ENG', TEAMS_WEBHOOK_URL: `${T}/hook`, GEMINI_URL: T, GEMINI_API_KEY: 'secret-gemini',
};
createGateway({ ...tools, GATEWAY_TOKEN: 'a-long-enough-gateway-token-1234' }).listen(8900, '127.0.0.1');
const teamEnv = { ...tools, TEAM_URL: 'http://127.0.0.1:8902', TEAM_ANON_KEY: 'anon-key', TEAM_WORKSPACE_ID: '' };
createGateway(teamEnv).listen(8903, '127.0.0.1');

/* ------------------------------------------------------------------ Supabase */
const pg = await startPostgres();
if (!pg) throw new Error('Postgres is needed for the team tests.');
const q = (v) => (v === null ? 'null' : typeof v === 'number' ? String(v) : `'${(typeof v === 'string' ? v : JSON.stringify(v)).replace(/'/g, "''")}'`);
const refresh = new Map();
const access = new Map();
const codes = new Map();
const LIFE = Number(process.env.E2E_SESSION_SECONDS ?? 3600);
const session = (user) => {
  const a = `at-${randomUUID()}`;
  const r = `rt-${randomUUID()}`;
  access.set(a, { id: user.id, until: Date.now() + LIFE * 1000 });
  refresh.set(r, user);
  return [200, { access_token: a, refresh_token: r, expires_in: LIFE, token_type: 'bearer', user: { id: user.id, email: user.email } }];
};
const find = async (email) => {
  const row = await pg.admin(`select id || '|' || coalesce(password,'') from auth.users where email = ${q(email.toLowerCase())}`);
  return row ? { id: row.split('|')[0], password: row.split('|')[1], email: email.toLowerCase() } : null;
};
serve(8902, async ({ url, headers, body }) => {
  const p = url.pathname;
  if (headers.apikey !== 'anon-key' && !p.endsWith('/authorize')) return [401, { message: 'No API key found in request' }];
  if (p === '/auth/v1/signup') {
    if (await find(body.email)) return [422, { msg: 'User already registered' }];
    await pg.admin(`insert into auth.users(email, password) values (${q(body.email.toLowerCase())}, ${q(body.password)})`);
    return session(await find(body.email));
  }
  if (p === '/auth/v1/token') {
    const kind = url.searchParams.get('grant_type');
    if (kind === 'password') {
      const u = await find(body.email);
      return u && u.password === body.password ? session(u) : [400, { error_code: 'invalid_credentials', msg: 'Invalid login credentials' }];
    }
    if (kind === 'refresh_token') {
      const u = refresh.get(body.refresh_token);
      refresh.delete(body.refresh_token); // single use, as in Supabase
      return u ? session(u) : [400, { error_code: 'refresh_token_not_found', msg: 'Invalid Refresh Token: Refresh Token Not Found' }];
    }
    const c = codes.get(body.auth_code);
    const ok = c && createHash('sha256').update(body.code_verifier).digest('base64url') === c.challenge;
    return ok ? session(c.user) : [400, { msg: 'invalid flow state' }];
  }
  if (p === '/auth/v1/authorize') {
    let user = await find('entra@x.com');
    if (!user) { await pg.admin("insert into auth.users(email) values ('entra@x.com')"); user = await find('entra@x.com'); }
    const code = randomUUID();
    codes.set(code, { user, challenge: url.searchParams.get('code_challenge') });
    return [302, '', { Location: `${url.searchParams.get('redirect_to')}?code=${code}` }];
  }
  if (p === '/auth/v1/logout') return [204, ''];
  const fn = /^\/rest\/v1\/rpc\/([a-z_]+)$/.exec(p)?.[1];
  if (!fn) return [404, { message: 'not found' }];
  const a = access.get((headers.authorization ?? '').replace('Bearer ', ''));
  if (!a || a.until < Date.now()) return [401, { code: 'PGRST301', message: 'JWT expired' }];
  try {
    const out = await pg.query(`select to_jsonb(public.${fn}(${Object.entries(body || {}).map(([k, v]) => `${k} => ${q(v)}`).join(', ')}))`, { sub: a.id });
    if (fn === 'create_workspace') teamEnv.TEAM_WORKSPACE_ID = JSON.parse(out).id;
    return [200, out || 'null'];
  } catch (e) {
    const message = /ERROR:\s+(.*)/.exec(e.message)?.[1] ?? e.message;
    return [/permission denied/.test(message) ? 403 : 400, { code: 'P0001', message }];
  }
});
const stop = async () => { await pg.stop(); process.exit(0); };
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
console.log('ready');
