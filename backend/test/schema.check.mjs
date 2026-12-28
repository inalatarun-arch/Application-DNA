/** Runs schema.sql on a throwaway Postgres and checks what each role can and cannot do. Skipped when Postgres is not installed. */
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { startPostgres } from './postgres.mjs';

const pg = await startPostgres();
const skip = pg ? false : 'Postgres is not installed';
const U = {};
let org;
after(() => pg?.stop());

const as = (who, sql) => pg.query(sql, { sub: U[who] });
const lit = (v) => (v === null ? 'null' : `'${(typeof v === 'string' ? v : JSON.stringify(v)).replace(/'/g, "''")}'`);
const call = async (who, fn, ...args) => JSON.parse(((await as(who, `select to_jsonb(public.${fn}(${args.map((a) => (typeof a === 'number' ? a : lit(a))).join(',')}))`)) || 'null'));
const push = (who, ...changes) => call(who, 'sync_push', org, changes);
const denied = (p, re) => assert.rejects(p, (e) => { assert.match(String(e.message), re); return true; });
const req = (id, status, extra = {}) => ({ id, title: `Req ${id}`, status, ...extra });

before(async () => {
  if (!pg) return;
  for (const n of ['admin', 'ed', 'app', 'view', 'out', 'unconfirmed']) U[n] = (await pg.admin(`insert into auth.users(email, email_confirmed_at) values ('${n}@x.com', ${n === 'unconfirmed' ? 'null' : 'now()'}) returning id`)).split('\n')[0];
  org = (await call('admin', 'create_workspace', 'Team')).id;
  await call('admin', 'invite_member', org, 'ED@x.com', 'editor');
  await call('admin', 'invite_member', org, 'app@x.com', 'approver');
  await call('admin', 'invite_member', org, 'view@x.com', 'viewer');
  await call('admin', 'invite_member', org, 'unconfirmed@x.com', 'admin');
  for (const n of ['ed', 'app', 'view']) await call(n, 'my_workspaces');
}, { timeout: 60000 });

test('running the script twice is safe', { skip }, async () => { await pg.schema(); });

test('invitations go only to the confirmed address', { skip }, async () => {
  assert.deepEqual((await call('ed', 'my_workspaces')).map((w) => w.role), ['editor']);
  assert.deepEqual(await call('unconfirmed', 'my_workspaces'), []);
  assert.deepEqual(await call('out', 'my_workspaces'), []);
});

test('tables cannot be read or written directly, and anonymous callers get nothing', { skip }, async () => {
  for (const t of ['records', 'members', 'orgs', 'history', 'invites', 'ai_requests']) await denied(as('admin', `select * from dna.${t}`), /permission denied/);
  await denied(as('admin', 'select dna.need(null, null)'), /permission denied/);
  await denied(pg.query(`select public.sync_pull('${org}', 0)`, { role: 'anon' }), /permission denied/);
  await denied(pg.query('select public.my_workspaces()', {}), /Sign in first/);
});

test('outsiders and viewers', { skip }, async () => {
  await denied(call('out', 'sync_pull', org, 0), /not a member/);
  await denied(call('out', 'workspace_history', org), /not a member/);
  await denied(call('view', 'sync_push', org, []), /viewer/);
  assert.equal((await call('view', 'sync_pull', org, 0)).role, 'viewer');
  for (const who of ['ed', 'app', 'view']) {
    await denied(call(who, 'workspace_admin', org), /does not allow/);
    await denied(call(who, 'invite_member', org, 'z@x.com', 'admin'), /does not allow/);
    await denied(call(who, 'set_member', org, U[who], 'admin'), /does not allow/);
  }
});

test('saving, conflicts, retries and deletes', { skip }, async () => {
  const [a] = await push('ed', { tbl: 'requirements', id: 'r1', base: 0, data: req('r1', 'draft') });
  assert.equal(a.ok, true);
  const [again] = await push('ed', { tbl: 'requirements', id: 'r1', base: 0, data: req('r1', 'draft') });
  assert.deepEqual([again.ok, again.rev], [true, a.rev]);
  const [b] = await push('app', { tbl: 'requirements', id: 'r1', base: a.rev, data: req('r1', 'draft', { title: 'Theirs' }) });
  const [c] = await push('ed', { tbl: 'requirements', id: 'r1', base: a.rev, data: req('r1', 'draft', { title: 'Mine' }) });
  assert.deepEqual([c.conflict, c.rev, c.data.title], [true, b.rev, 'Theirs']);
  const pulled = await call('view', 'sync_pull', org, a.rev);
  assert.deepEqual(pulled.rows.map((r) => r.data.title), ['Theirs']);
  assert.equal(pulled.next, b.rev);
  const [d] = await push('ed', { tbl: 'requirements', id: 'r1', base: b.rev, deleted: true });
  const gone = (await call('view', 'sync_pull', org, b.rev)).rows[0];
  assert.deepEqual([d.ok, gone.deleted, gone.data], [true, true, null]);
});

test('bad input is refused per record', { skip }, async () => {
  const out = await push('ed', { tbl: 'settings', id: 's', data: { id: 's' } }, { tbl: 'defects', id: 'd', data: { id: 'other' } }, { tbl: 'defects', id: 'd', data: [1] }, { tbl: 'defects', id: 'ok', data: { id: 'ok', title: "it's" } });
  assert.deepEqual(out.map((x) => !!x.ok), [false, false, false, true]);
});

test('only approvers and admins decide', { skip }, async () => {
  const [a] = await push('ed', { tbl: 'requirements', id: 'r2', base: 0, data: req('r2', 'in-review') });
  const [no] = await push('ed', { tbl: 'requirements', id: 'r2', base: a.rev, data: req('r2', 'approved') });
  assert.deepEqual([no.denied, no.data.status], [true, 'in-review']);
  assert.equal((await push('ed', { tbl: 'requirements', id: 'r3', base: 0, data: req('r3', 'approved') }))[0].denied, true);
  const [yes] = await push('app', { tbl: 'requirements', id: 'r2', base: a.rev, data: req('r2', 'approved') });
  assert.equal(yes.ok, true);
  for (const data of [req('r2', 'draft'), req('r2', 'approved', { title: 'Sneaky' })]) assert.equal((await push('ed', { tbl: 'requirements', id: 'r2', base: yes.rev, data }))[0].denied, true);
  assert.equal((await push('ed', { tbl: 'requirements', id: 'r2', base: yes.rev, deleted: true }))[0].denied, true);
  assert.equal((await push('ed', { tbl: 'deliveryApprovals', id: 'a1', base: 0, data: { id: 'a1', decision: 'approved' } }))[0].denied, true);
  assert.equal((await push('ed', { tbl: 'deliveryApprovals', id: 'a2', base: 0, data: { id: 'a2', decision: 'pending' } }))[0].ok, true);
  await push('app', { tbl: 'deliveryApprovals', id: 'a3', base: 0, data: { id: 'a3', decision: 'approved', approverName: 'The CEO', signedInAs: 'ceo@x.com' } });
  const row = (await call('view', 'sync_pull', org, 0)).rows.find((r) => r.id === 'a3');
  assert.equal(row.data.signedInAs, 'app@x.com');
});

test('templates: anyone drafts, and publishing follows the rule for each level', { skip }, async () => {
  const t = (id, scope, published, extra = {}) => ({ id, name: `T ${id}`, kind: 'brd', scope, scopeId: scope === 'organisation' ? '' : 'x', ...(published ? { published: { version: published, fileId: 'f1' } } : {}), ...extra });
  const send = async (who, id, base, data) => (await push(who, { tbl: 'organizationTemplates', id, base, ...(data ? { data } : { deleted: true }) }))[0];
  const draft = await send('ed', 't1', 0, t('t1', 'organisation'));
  assert.equal(draft.ok, true);
  for (const who of ['ed', 'app']) assert.match((await send(who, 't1', draft.rev, t('t1', 'organisation', 1))).reason, /cannot publish/);
  const live = await send('admin', 't1', draft.rev, t('t1', 'organisation', 1));
  assert.equal(live.ok, true);
  // The draft beside a published version stays open to editors; the published part, its level and its deletion do not.
  const edited = await send('ed', 't1', live.rev, t('t1', 'organisation', 1, { name: 'Better' }));
  assert.equal(edited.ok, true);
  for (const data of [t('t1', 'organisation', 2), t('t1', 'organisation'), t('t1', 'application', 1), t('t1', 'organisation', 1, { kind: 'frd' }), null]) assert.equal((await send('ed', 't1', edited.rev, data)).denied, true);
  assert.equal((await send('ed', 't2', 0, t('t2', 'application', 1))).ok, true);
  assert.equal((await send('ed', 't3', 0, t('t3', 'team', 1))).denied, true);
  assert.equal((await send('app', 't3', 0, t('t3', 'team', 1))).ok, true);
  // Moving a published application template up needs the higher level's role.
  const own = (await call('ed', 'sync_pull', org, 0)).rows.find((r) => r.id === 't2');
  assert.equal((await send('ed', 't2', own.rev, t('t2', 'organisation', 1))).denied, true);

  const rules = (application) => ({ tbl: 'workspaceRules', id: 'templates', base: 0, data: { id: 'templates', organisation: 'editor', team: 'editor', application } });
  assert.match((await push('app', rules('admin')))[0].reason, /Only an admin/);
  assert.equal((await push('admin', rules('admin')))[0].ok, true);
  assert.equal((await send('ed', 't4', 0, t('t4', 'application', 1))).denied, true);
  assert.equal((await send('ed', 't5', 0, t('t5', 'organisation', 1))).ok, true);
});

test('teams belong to admins and template files never change', { skip }, async () => {
  assert.match((await push('app', { tbl: 'teams', id: 'tm', data: { id: 'tm', name: 'Payments' } }))[0].reason, /Only an admin/);
  assert.equal((await push('admin', { tbl: 'teams', id: 'tm', data: { id: 'tm', name: 'Payments' } }))[0].ok, true);
  const [f] = await push('ed', { tbl: 'templateFiles', id: 'f1', data: { id: 'f1', data: 'AAAA' } });
  assert.equal(f.ok, true);
  assert.equal((await push('admin', { tbl: 'templateFiles', id: 'f1', base: f.rev, data: { id: 'f1', data: 'BBBB' } }))[0].denied, true);
  assert.match((await push('ed', { tbl: 'templateFiles', id: 'f1', base: f.rev, deleted: true }))[0].reason, /published template uses/);
  const [g] = await push('ed', { tbl: 'templateFiles', id: 'f2', data: { id: 'f2', data: 'AAAA' } });
  assert.equal((await push('ed', { tbl: 'templateFiles', id: 'f2', base: g.rev, deleted: true }))[0].ok, true);
});

test('history names the person, the record and the fields', { skip }, async () => {
  const h = await call('view', 'workspace_history', org, null, 200);
  const edit = h.find((x) => x.recordId === 'r2' && x.action === 'updated');
  assert.deepEqual([edit.email, edit.label, edit.fields], ['app@x.com', 'Req r2', ['status']]);
  assert.ok(!h.some((x) => x.label === 'Sneaky'));
});

test('the last admin stays, and members can leave', { skip }, async () => {
  await denied(call('admin', 'set_member', org, U.admin, 'viewer'), /at least one admin/);
  await denied(call('admin', 'set_member', org, U.admin, null), /at least one admin/);
  await call('view', 'set_member', org, U.view, null);
  await denied(call('view', 'sync_pull', org, 0), /not a member/);
});

test('AI limit per member', { skip }, async () => {
  await call('admin', 'update_workspace', org, 'Team', 365, 2);
  assert.equal(await call('ed', 'ai_reserve', org), 1);
  await call('ed', 'ai_reserve', org);
  await denied(call('ed', 'ai_reserve', org), /this month's 2 AI requests/);
  assert.equal(await call('app', 'ai_reserve', org), 1);
  assert.equal((await call('admin', 'workspace_admin', org)).members.find((m) => m.email === 'ed@x.com').aiRequests, 2);
});

test('workspaces are separate', { skip }, async () => {
  const other = (await call('out', 'create_workspace', 'Other')).id;
  assert.equal((await call('out', 'sync_pull', other, 0)).rows.length, 0);
  await denied(call('admin', 'sync_pull', other, 0), /not a member/);
  await denied(call('out', 'sync_push', org, [{ tbl: 'defects', id: 'x', data: { id: 'x' } }]), /not a member/);
});

test('many writers at once lose nothing', { skip }, async () => {
  const start = (await call('admin', 'sync_pull', org, 0, 500)).next;
  await Promise.all(Array.from({ length: 12 }, (_x, i) => push(i % 2 ? 'ed' : 'app', { tbl: 'defects', id: `c${i}`, base: 0, data: { id: `c${i}` } })));
  let since = start; const seen = [];
  for (;;) { const p = await call('admin', 'sync_pull', org, since, 5); seen.push(...p.rows.map((r) => r.id)); since = p.next; if (!p.more) break; }
  assert.equal(new Set(seen).size, 12);
});
