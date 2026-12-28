/** Runs the gateway against stand-ins that check the documented request shape of each tool and answer in its documented response shape. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import worker, { adfToText, htmlToText, markdownToStorage, textToAdf } from '../worker.js';

const calls = [];
let handler = () => [404, {}];
let up;
let env;
const ORIGIN = 'https://me.github.io';
const TOKEN = 'a-long-enough-gateway-token-1234';
const ORG = '11111111-1111-4111-8111-111111111111';

before(async () => {
  up = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const type = req.headers['content-type'] ?? '';
      const call = { method: req.method, url: decodeURIComponent(req.url), headers: req.headers, body: type.includes('json') && raw ? JSON.parse(raw) : raw };
      calls.push(call);
      const [status, body, contentType] = handler(call);
      res.writeHead(status, { 'content-type': contentType ?? 'application/json' });
      res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    });
  });
  await new Promise((r) => up.listen(0, '127.0.0.1', r));
  const root = `http://127.0.0.1:${up.address().port}`;
  env = {
    ALLOW_HTTP: 'yes', ALLOWED_ORIGINS: ORIGIN, GATEWAY_TOKEN: TOKEN,
    JIRA_URL: root, JIRA_EMAIL: 'me@x.com', JIRA_TOKEN: 'jt', AZURE_URL: root, AZURE_ORG: 'org', AZURE_PROJECT: 'My Project', AZURE_TOKEN: 'pat',
    SERVICENOW_URL: root, SERVICENOW_USER: 'u', SERVICENOW_PASSWORD: 'p', CONFLUENCE_URL: root, CONFLUENCE_EMAIL: 'me@x.com', CONFLUENCE_TOKEN: 'ct', CONFLUENCE_SPACE: 'ENG',
    GRAPH_URL: root, MS_LOGIN_URL: root, MS_TENANT_ID: 't', MS_CLIENT_ID: 'c', MS_CLIENT_SECRET: 's', SHAREPOINT_SITE_ID: 'site,1,2',
    TEAMS_WEBHOOK_URL: `${root}/hook`, GEMINI_URL: root, GEMINI_API_KEY: 'gk',
  };
});
after(() => up.close());

async function hit(path, body = {}, { token = TOKEN, origin = ORIGIN, method = 'POST', e = env, headers = {} } = {}) {
  calls.length = 0;
  const res = await worker.fetch(new Request(`https://gw${path}`, { method, headers: { Origin: origin, ...(token ? { Authorization: `Bearer ${token}` } : {}), 'Content-Type': 'application/json', ...headers }, body: method === 'POST' ? JSON.stringify(body) : undefined }), e);
  const text = await res.text();
  return { status: res.status, data: text.startsWith('{') ? JSON.parse(text) : text, headers: res.headers };
}

test('access: origin, token, unknown routes, unset connectors', async () => {
  assert.equal((await hit('/health', {}, { origin: 'https://evil.example', method: 'GET' })).status, 403);
  assert.equal((await hit('/health', {}, { token: 'wrong', method: 'GET' })).status, 401);
  assert.equal((await hit('/health', {}, { token: '', method: 'GET' })).status, 401);
  assert.equal((await hit('/health', {}, { method: 'GET', e: { ...env, GATEWAY_TOKEN: 'short' } })).status, 500);
  assert.equal((await hit('/health', {}, { method: 'GET', e: { ...env, ALLOWED_ORIGINS: '*' } })).status, 403);
  for (const p of ['/jira/delete', '/constructor/test', '/jira/constructor', '/jira/search/x', '/']) assert.equal((await hit(p)).status, 404, p);
  assert.equal(calls.length, 0);
  const h = await hit('/health', {}, { method: 'GET', e: { ...env, JIRA_TOKEN: '' } });
  assert.deepEqual(h.data.connectors, { jira: false, azure: true, servicenow: true, confluence: true, sharepoint: true, teams: true, ai: true });
  const off = await hit('/jira/search', {}, { e: { ...env, JIRA_TOKEN: '' } });
  assert.equal(off.status, 409);
  assert.match(off.data.error, /JIRA_TOKEN/);
  assert.equal((await hit('/jira/test', {}, { e: { ...env, ALLOW_HTTP: '' } })).status, 500);
});

const issue = (key, extra = {}) => ({ key, fields: { summary: `Issue ${key}`, description: textToAdf('First line\n- one\n- two'), issuetype: { name: 'Story' }, status: { name: 'Done', statusCategory: { key: 'done' } }, priority: { name: 'High' }, updated: '2026-01-01T00:00:00.000+0000', ...extra } });

test('Jira: search, create, status', async () => {
  handler = () => [200, { issues: [issue('DEMO-1')], isLast: true }];
  const s = await hit('/jira/search', { project: 'DEMO', text: 'supplier "x"' });
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, '/rest/api/3/search/jql');
  assert.equal(calls[0].headers.authorization, `Basic ${Buffer.from('me@x.com:jt').toString('base64')}`);
  assert.equal(calls[0].body.jql, 'project = "DEMO" AND text ~ "supplier  x" ORDER BY updated DESC');
  assert.ok(!('startAt' in calls[0].body), 'the new search rejects startAt');
  assert.deepEqual(s.data.items[0], { key: 'DEMO-1', title: 'Issue DEMO-1', description: 'First line\n- one\n- two', type: 'Story', status: 'Done', done: true, priority: 'High', updatedAt: '2026-01-01T00:00:00.000+0000', url: `${env.JIRA_URL}/browse/DEMO-1` });
  await hit('/jira/search', {});
  assert.match(calls[0].body.jql, /^updated >= -30d/);

  handler = () => [201, { id: '1', key: 'DEMO-9', self: '' }];
  const c = await hit('/jira/create', { project: 'DEMO', type: 'Story', title: 'New\nstory', description: 'As a clerk\n- criterion' });
  assert.equal(c.data.key, 'DEMO-9');
  assert.equal(calls[0].url, '/rest/api/3/issue');
  assert.equal(calls[0].body.fields.summary, 'New story');
  assert.deepEqual(calls[0].body.fields.description.content.map((x) => x.type), ['paragraph', 'bulletList']);
  assert.equal((await hit('/jira/create', { project: 'DEMO' })).status, 400);

  handler = (r) => (r.body.jql.startsWith('key in') ? [400, { errorMessages: ["An issue with key 'DEMO-2' does not exist"] }] : r.body.jql.includes('DEMO-1') ? [200, { issues: [issue('DEMO-1')] }] : [400, {}]);
  const st = await hit('/jira/status', { keys: ['DEMO-1', 'DEMO-2', 'x) OR (1=1'] });
  assert.deepEqual(st.data.items.map((i) => i.key), ['DEMO-1']);
  assert.ok(calls.every((x) => !x.body.jql.includes('1=1')));
});

test('errors are explained without leaking credentials', async () => {
  handler = () => [401, { message: 'bad jt' }];
  const a = await hit('/jira/test');
  assert.equal(a.status, 502);
  assert.match(a.data.error, /rejected the saved credentials/);
  handler = () => [400, { errorMessages: [], errors: { issuetype: 'Specify a valid issue type' } }];
  assert.match((await hit('/jira/create', { project: 'D', title: 't' })).data.error, /issuetype: Specify a valid issue type/);
  const dead = await hit('/jira/test', {}, { e: { ...env, JIRA_URL: 'http://127.0.0.1:1' } });
  assert.match(dead.data.error, /could not be reached/);
});

test('Azure DevOps: search, create', async () => {
  const item = { id: 7, fields: { 'System.Title': 'T', 'System.Description': '<div>Body &amp; more</div>', 'System.WorkItemType': 'Bug', 'System.State': 'Closed', 'Microsoft.VSTS.Common.Priority': 2 } };
  handler = (r) => (r.url.includes('/wiql') ? [200, { workItems: [{ id: 7 }, { id: 8 }] }] : r.method === 'GET' ? [200, { count: 1, value: [item, null] }] : [200, { id: 12 }]);
  const s = await hit('/azure/search', { text: "o'brien" });
  assert.ok(calls[0].url.startsWith('/org/My Project/_apis/wit/wiql?$top=50&api-version=7.1'));
  assert.match(calls[0].body.query, /CONTAINS 'o''brien'/);
  assert.match(calls[1].url, /ids=7,8&/);
  assert.equal(calls[0].headers.authorization, `Basic ${Buffer.from(':pat').toString('base64')}`);
  assert.deepEqual([s.data.items[0].description, s.data.items[0].done, s.data.items[0].priority], ['Body & more', true, '2']);
  const c = await hit('/azure/create', { type: 'User Story', title: 'A', description: '<b>x</b>\n\ny' });
  assert.equal(calls[0].url, '/org/My Project/_apis/wit/workitems/$User Story?api-version=7.1');
  assert.equal(calls[0].headers['content-type'], 'application/json-patch+json');
  assert.deepEqual(calls[0].body[1], { op: 'add', path: '/fields/System.Description', value: '<p>&lt;b&gt;x&lt;/b&gt;</p><p>y</p>' });
  assert.equal(c.data.key, '12');
});

test('ServiceNow: search strips its query separator', async () => {
  handler = () => [200, { result: [{ sys_id: 'abc', number: 'INC001', short_description: 'Down', description: 'd', state: 'Resolved', priority: '1 - Critical', sys_updated_on: '2026-01-01 00:00:00' }] }];
  const s = await hit('/servicenow/search', { text: 'mail^active=true' });
  assert.match(calls[0].url, /sysparm_query=short_descriptionLIKEmail\+active=true\^ORDERBYDESCsys_updated_on/);
  assert.deepEqual([s.data.items[0].key, s.data.items[0].done], ['INC001', true]);
});

test('Confluence: search, open, publish new and update', async () => {
  handler = (r) => {
    if (r.url.startsWith('/wiki/rest/api/search')) return [200, { results: [{ content: { id: '55', title: 'Rules' }, excerpt: 'some @@@hl@@@text@@@endhl@@@', url: '/spaces/ENG/pages/55', lastModified: '2026-01-01' }, { space: {} }] }];
    if (r.url.startsWith('/wiki/api/v2/spaces')) return [200, { results: r.url.includes('keys=ENG') ? [{ id: '900' }] : [] }];
    if (r.method === 'GET') return [200, { id: '55', title: 'Rules', version: { number: 4 }, body: { storage: { value: '<h1>H</h1><ul><li>a</li></ul>' } } }];
    return [200, { id: '55', _links: { webui: '/spaces/ENG/pages/55' } }];
  };
  const s = await hit('/confluence/search', { text: 'rules' });
  assert.deepEqual([s.data.items.length, s.data.items[0].description], [1, 'some text']);
  assert.equal((await hit('/confluence/open', { key: '55' })).data.text, '# Rules\n\nH\n- a');
  assert.equal((await hit('/confluence/open', { key: '../x' })).status, 400);
  const p = await hit('/confluence/publish', { title: 'FRD', markdown: '# A\n\ntext' });
  assert.deepEqual(calls[1].body, { spaceId: '900', status: 'current', title: 'FRD', body: { representation: 'storage', value: '<h1>A</h1><p>text</p>' } });
  assert.equal(p.data.key, '55');
  assert.equal((await hit('/confluence/publish', { title: 'FRD', project: 'NOPE', markdown: 'x' })).status, 404);
  await hit('/confluence/publish', { title: 'FRD', key: '55', markdown: 'x' });
  assert.equal(calls[1].method, 'PUT');
  assert.equal(calls[1].body.version.number, 5);
});

test('SharePoint: signs in once, searches, downloads', async () => {
  let logins = 0;
  handler = (r) => {
    if (r.url === '/t/oauth2/v2.0/token') { logins++; return [200, { access_token: 'gt', expires_in: 3600 }]; }
    if (r.url.endsWith('/content')) return [200, Buffer.from([1, 2, 255]), 'application/octet-stream'];
    if (r.url.includes('/items/')) return [200, { name: 'a.docx', size: 3, file: { mimeType: 'x/y' } }];
    return [200, { value: [{ id: 'F1', name: 'a.docx', file: {}, webUrl: 'https://sp/a' }, { id: 'D', name: 'folder', folder: {} }] }];
  };
  const s = await hit('/sharepoint/search', { text: "it's" });
  assert.deepEqual(s.data.items.map((i) => i.key), ['F1']);
  assert.match(calls.at(-1).url, /\/v1\.0\/sites\/site,1,2\/drive\/root\/search\(q='it''s'\)/);
  const f = await hit('/sharepoint/open', { key: 'F1' });
  assert.deepEqual([...Buffer.from(f.data.base64, 'base64')], [1, 2, 255]);
  assert.equal(logins, 1);
});

test('Teams: sends an adaptive card', async () => {
  handler = () => [202, ''];
  const r = await hit('/teams/notify', { title: 'Alerts', text: 'one\n\ntwo', url: 'javascript:alert(1)' });
  assert.equal(r.data.sent, true);
  const card = calls[0].body.attachments[0];
  assert.equal(calls[0].body.type, 'message');
  assert.equal(card.contentType, 'application/vnd.microsoft.card.adaptive');
  assert.equal(card.content.body.length, 3);
  assert.ok(!('actions' in card.content), 'unsafe links are dropped');
});

test('AI: forwards only allowed calls with the server key', async () => {
  handler = () => [200, { candidates: [] }];
  assert.equal((await hit('/ai/v1beta/models/gemini-flash:generateContent?key=steal', { contents: [] })).status, 200);
  assert.equal(calls[0].url, '/v1beta/models/gemini-flash:generateContent');
  assert.equal(calls[0].headers['x-goog-api-key'], 'gk');
  assert.equal((await hit('/ai/v1beta/files', {})).status, 404);
});

test('team sessions: role, workspace and AI limit decide', async () => {
  const e = { ...env, TEAM_URL: env.JIRA_URL, TEAM_ANON_KEY: 'anon', TEAM_WORKSPACE_ID: ORG };
  let role = 'viewer';
  let aiOk = true;
  handler = (r) => {
    if (r.url.endsWith('/rpc/my_role')) { assert.equal(r.headers.authorization, 'Bearer session'); return role ? [200, JSON.stringify(role)] : [200, 'null']; }
    if (r.url.endsWith('/rpc/ai_reserve')) return aiOk ? [200, '1'] : [400, { code: 'P0429', message: 'The monthly AI limit is used up.' }];
    if (r.url.includes('search/jql')) return [200, { issues: [] }];
    return [200, { key: 'D-1' }];
  };
  const opt = { e, token: 'session', headers: { 'X-Workspace': ORG } };
  assert.equal((await hit('/jira/search', {}, opt)).status, 200);
  assert.equal((await hit('/jira/create', { project: 'D', title: 't' }, opt)).status, 403);
  role = 'editor';
  assert.equal((await hit('/jira/create', { project: 'D', title: 't' }, opt)).status, 200);
  role = null;
  assert.equal((await hit('/jira/search', {}, opt)).status, 403);
  role = 'editor';
  assert.equal((await hit('/jira/search', {}, { ...opt, headers: { 'X-Workspace': ORG.replace('1', '2') } })).status, 403);
  assert.equal((await hit('/jira/search', {}, { ...opt, token: '' })).status, 401);
  assert.equal((await hit('/jira/search', {}, { ...opt, e: { ...e, TEAM_WORKSPACE_ID: '' } })).status, 403);
  aiOk = false;
  assert.equal((await hit('/ai/v1beta/models/g:generateContent', {}, opt)).status, 429);
});

test('formats', () => {
  assert.equal(adfToText(null), '');
  assert.equal(htmlToText('<p>a&amp;lt;b</p><script>x</script><p>c</p>'), 'a&lt;b\nc');
  const s = markdownToStorage('## T\n\n1. a\n2. **b**\n\n| x | y |\n| --- | --- |\n| 1 | <i> |\n\n```\n]]>\n```\n[l](https://a.b/c) [bad](javascript:x)');
  assert.match(s, /<h2>T<\/h2><ol><li>a<\/li><li><strong>b<\/strong><\/li><\/ol><table>/);
  assert.match(s, /<td>&lt;i&gt;<\/td>/);
  assert.match(s, /<a href="https:\/\/a.b\/c">l<\/a> \[bad\]/);
  assert.equal(markdownToStorage('a | b'), '<p>a | b</p>');
});

test('one server for the app and the gateway', async () => {
  const { createGateway } = await import('../server.mjs');
  const { mkdtempSync, writeFileSync, mkdirSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const dir = mkdtempSync(join(tmpdir(), 'dna-app-'));
  mkdirSync(join(dir, 'dist'));
  writeFileSync(join(dir, 'dist/index.html'), '<h1>app</h1>');
  writeFileSync(join(dir, 'secret.txt'), 'no');
  const server = createGateway({ ...env, ALLOWED_ORIGINS: 'https://dna.example' }, join(dir, 'dist'));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const at = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(at);
    assert.equal(await home.text(), '<h1>app</h1>');
    // Without this the browser hides where a request came from, and the gateway would refuse its own app.
    assert.equal(home.headers.get('referrer-policy'), 'same-origin');
    assert.equal((await fetch(`${at}/..%2fsecret.txt`)).status, 404);
    const own = (referer) => fetch(`${at}/gateway/health`, { headers: { Authorization: `Bearer ${TOKEN}`, 'Sec-Fetch-Site': 'same-origin', Referer: referer } });
    assert.equal((await own('https://dna.example/')).status, 200);
    assert.equal((await own('https://evil.example/')).status, 403);
  } finally {
    server.close();
  }
});
