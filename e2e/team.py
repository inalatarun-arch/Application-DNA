"""Several people in separate browsers sharing one workspace. Usage: python3 e2e/team.py"""
from lib import *
from playwright.sync_api import sync_playwright

os.environ['E2E_SESSION_SECONDS'] = '66'  # access ends after about 6 seconds, so renewal is exercised all the way through
people = {}


def person(pw_browser, who):
    ctx = pw_browser.new_context(viewport={'width': 1280, 'height': 900})
    page = watch(ctx.new_page(), who + ': ')
    page.set_default_timeout(12000)
    people[who] = page
    page.goto(URL + '#/team')
    return page


def connect(page, email, new=True):
    page.get_by_label('Project address').fill('http://localhost:8902'); page.get_by_label('Publishable (anon) key').fill('anon-key'); page.get_by_role('button', name='Continue', exact=True).click()
    if new: page.get_by_role('button', name='Create an account').click()
    page.get_by_label('Email').fill(email); page.get_by_label('Password').fill('correct horse'); page.get_by_role('button', name='Create account' if new else 'Sign in', exact=True).click()
    page.get_by_role('heading', name='Your workspaces').wait_for()


def join(page, choice):
    page.get_by_role('button', name=re.compile('^Winfo demo')).click(); page.get_by_role('button', name=re.compile(choice)).click()
    page.get_by_text('Everything is shared').wait_for(timeout=60000)


def sync(page):
    here = page.url
    go(page, '/team', 200); page.wait_for_timeout(1400); page.get_by_role('button', name='Sync now').click(); page.get_by_text('Everything is shared').wait_for(timeout=20000); page.wait_for_timeout(500)
    page.goto(here); page.wait_for_timeout(200)


def get(page, store, id):
    return next((r for r in rows(page, store) if r['id'] == id), None)


def edit_app(page, id, text):
    go(page, f'/applications/{id}', 700); page.get_by_role('button', name='Edit', exact=True).click(); page.get_by_label('Description').fill(text); page.get_by_role('button', name=re.compile('^Save')).last.click(); page.wait_for_timeout(500)


@section('An admin creates the workspace')
def start(b):
    a = person(b, 'admin')
    go(a, '/applications'); a.get_by_role('button', name='Load sample data').click(); a.wait_for_timeout(2500)
    put(a, 'projects', [{'id': 'p1', 'createdAt': 'x', 'updatedAt': 'x', 'name': 'Controls', 'description': '', 'status': 'active', 'priority': 'high', 'owner': '', 'sponsor': '', 'targetDate': '', 'applicationIds': [], 'moduleIds': [], 'functionalityIds': [], 'notes': []}])
    put(a, 'requirements', [{'id': f'r{i}', 'createdAt': 'x', 'updatedAt': 'x', 'projectId': 'p1', 'kind': 'functional', 'title': f'Rule {i}', 'description': 'd', 'acceptanceCriteria': [], 'status': 'draft', 'functionalityIds': [], 'priority': 'high'} for i in range(3)])
    go(a, '/team')
    key = 'x.' + __import__('base64').b64encode(b'{"role":"service_role"}').decode() + '.y'
    a.get_by_label('Project address').fill('http://localhost:8902'); a.get_by_label('Publishable (anon) key').fill(key); a.get_by_role('button', name='Continue', exact=True).click()
    check('the secret server key is refused', 'secret service key' in a.get_by_role('alert').inner_text()); shot(a, 'team-server')
    connect(a, 'admin@x.com'); shot(a, 'team-choose')
    a.get_by_label('Name').fill('Winfo demo'); a.get_by_role('button', name='Create workspace').click(); a.get_by_text('What should happen to them?').wait_for(); shot(a, 'team-join')
    a.get_by_role('button', name=re.compile('^Share them')).first.click(); a.get_by_text('Everything is shared').wait_for(timeout=60000)
    m = a.get_by_role('region', name='Members')
    for who, role in [('ed', 'editor'), ('app', 'approver'), ('view', 'viewer')]:
        m.get_by_label('Invite by email').fill(f'{who}@x.com'); m.get_by_label('Role', exact=True).select_option(role); m.get_by_role('button', name='Invite').click(); m.get_by_text(f'{who}@x.com', exact=True).wait_for()
    a.wait_for_timeout(600); shot(a, 'team-admin')
    check('three people are invited', m.get_by_text('has not signed in yet').count() == 3)


@section('Others join and see the same data')
def joining(b):
    a = people['admin']
    for who in ['ed', 'app', 'view']:
        p = person(b, who); connect(p, f'{who}@x.com'); join(p, '^(Remove|Replace|Use|Clear|Swap)')
    for s in ['applications', 'screens', 'functionalities', 'technicalComponents', 'requirements']:
        want = sorted(json.dumps(r, sort_keys=True) for r in rows(a, s))
        check(f'{s} are identical for everyone', all(sorted(json.dumps(r, sort_keys=True) for r in rows(people[w], s)) == want for w in ['ed', 'app', 'view']), len(want))


@section('Editing together')
def together(b):
    a, e, v = people['admin'], people['ed'], people['view']
    app = rows(a, 'applications')[0]['id']
    edit_app(e, app, 'Written by the editor'); sync(e); sync(a)
    check('an edit reaches the others', get(a, 'applications', app)['description'] == 'Written by the editor')
    a.wait_for_timeout(300); go(a, f'/applications/{app}', 600)
    check('it shows on their screen', a.get_by_text('Written by the editor').count() == 1)
    go(e, '/', 300); e.wait_for_timeout(500)
    edit_app(a, app, 'Arrives without a click'); a.wait_for_timeout(2500)
    ok = wait(e, lambda: get(e, 'applications', app)['description'] == 'Arrives without a click', 20000)
    check('changes arrive by themselves within 20 seconds', ok)

    e.context.set_offline(True); edit_app(e, app, 'Editor offline'); e.wait_for_timeout(2500)
    check('work continues offline', get(e, 'applications', app)['description'] == 'Editor offline' and len(rows(e, 'outbox')) == 1, rows(e, 'outbox'))
    check('the header says so', e.get_by_role('link', name='Offline').count() == 1); shot(e, 'team-offline', False)
    edit_app(a, app, 'Admin got there first'); sync(a)
    e.context.set_offline(False); sync(e)
    check('the first save wins', get(e, 'applications', app)['description'] == 'Admin got there first')
    go(e, '/team', 700); issue = e.get_by_role('region', name='Changes that were not saved'); check('the other version is kept and explained', issue.get_by_text('saved this before you').count() == 1); shot(e, 'team-conflict')
    issue.get_by_role('button', name=re.compile('mine|Put back|Restore|Use')).first.click(); e.wait_for_timeout(500); sync(e); sync(a)
    check('it can be put back', get(a, 'applications', app)['description'] == 'Editor offline')

    go(e, '/projects/p1?tab=requirements', 700); e.get_by_role('button', name=re.compile('Rule 2')).click(); e.get_by_role('button', name='Delete requirement').first.click(); e.get_by_role('dialog').get_by_role('button', name='Delete requirement').click(); e.wait_for_timeout(500); sync(e); sync(v)
    check('a deletion reaches the others', get(v, 'requirements', 'r2') is None)


@section('Roles')
def roles(b):
    a, e, p, v = people['admin'], people['ed'], people['app'], people['view']
    app = rows(v, 'applications')[0]
    go(v, f"/applications/{app['id']}", 700); v.get_by_role('button', name='Edit', exact=True).click(); v.get_by_label('Description').fill('viewer was here'); v.get_by_role('button', name=re.compile('^Save')).last.click(); v.wait_for_timeout(700)
    check('a viewer cannot change anything, and is told why', get(v, 'applications', app['id'])['description'] == app['description'] and v.get_by_text('You have view access').count() >= 1); shot(v, 'team-viewer', False)
    v.keyboard.press('Escape')
    check('the header shows view only', v.get_by_role('link', name='View only').count() == 1)

    def approve(page):
        go(page, '/projects/p1?tab=requirements', 700); page.get_by_role('button', name=re.compile('Rule 1')).click(); page.get_by_label('Status').last.select_option('approved'); page.wait_for_timeout(1500)
    approve(e); sync(e); sync(a)
    check('an editor cannot approve: the server refuses', get(a, 'requirements', 'r1')['status'] == 'draft' and get(e, 'requirements', 'r1')['status'] == 'draft', [get(a, 'requirements', 'r1')['status'], get(e, 'requirements', 'r1')['status']])
    go(e, '/team', 600); check('the editor is told', e.get_by_text(re.compile('approver|approve', re.I)).count() >= 1)
    approve(p); sync(p); sync(a)
    check('an approver can', get(a, 'requirements', 'r1')['status'] == 'approved')

    go(a, '/team', 900); a.get_by_label('Role of ed@x.com').select_option('viewer'); toast(a, 'Role changed'); sync(e)
    check('a role change applies to the person at once', e.get_by_role('link', name='View only').count() == 1)
    a.get_by_label('Role of ed@x.com').select_option('editor'); a.wait_for_timeout(500); sync(e)
    a.get_by_role('button', name='Remove app@x.com').click(); toast(a, 'was removed')
    go(p, '/team', 300); p.get_by_role('button', name='Sync now').click(); p.get_by_text('not a member').first.wait_for(timeout=10000)
    check('a removed person is cut off', True)
    h = a.get_by_role('region', name='Team changes'); h.get_by_role('button', name='Refresh').click(); a.wait_for_timeout(700)
    text = h.inner_text(); check('the history names who changed what', 'ed@x.com' in text and 'app@x.com' in text, text[:300]); shot(a, 'team-history')
    check('a person cannot remove or demote the last admin', a.get_by_role('button', name='Remove admin@x.com').is_disabled())
    a.get_by_label('Role of admin@x.com').select_option('viewer'); a.wait_for_timeout(700)
    check('the server keeps one admin', a.get_by_role('alert').count() >= 1 and a.get_by_label('Role of admin@x.com').input_value() == 'admin', a.locator('main').inner_text()[:300])


@section('Templates: who may publish, and files that reach the team')
def templates(b):
    a, e, v = people['admin'], people['ed'], people['view']
    go(a, '/templates?tab=teams', 700); a.get_by_label('New team').fill('Payments'); a.get_by_role('button', name='Add team').click(); a.wait_for_timeout(500); sync(a); sync(e)
    go(e, '/templates?tab=teams', 700); check('only an admin manages teams', e.get_by_label('New team').count() == 0 and e.get_by_text('Only an admin can add').count() == 1 and len(rows(e, 'teams')) == 1)
    go(e, '/templates?tab=rules', 600); check('only an admin changes the rules', e.get_by_label('Templates for one team').is_disabled())

    def add(page, name, scope, place=''):
        go(page, '/templates', 700); page.get_by_role('button', name='Upload a template').click(); dlg = page.get_by_role('dialog'); dlg.locator('input[type=file]').set_input_files(os.path.join(REPO, 'e2e/fixtures/harbour-brd.docx')); dlg.get_by_text(re.compile('^Found')).wait_for()
        dlg.get_by_label('Name', exact=True).fill(name); dlg.get_by_label('Used by').select_option(scope)
        if place: dlg.get_by_label('Application').select_option(label=place)
        dlg.get_by_role('button', name='Continue').click(); page.get_by_role('heading', name=name).wait_for(); page.wait_for_timeout(500)
    tpl = lambda page, name: next((t for t in rows(page, 'organizationTemplates') if t['name'] == name), None)

    add(e, 'Bank BRD', 'organisation'); e.get_by_role('button', name='Send for approval').click(); toast(e, 'Sent for approval'); sync(e); sync(a)
    check('an editor sends an organisation template for approval', tpl(a, 'Bank BRD')['state'] == 'pending' and not tpl(a, 'Bank BRD').get('published'))
    go(a, '/', 1200); check('the admin sees it on the dashboard', a.get_by_text('template is waiting for approval').count() == 1); go(e, '/', 1000); check('the editor is not asked to decide', e.get_by_text('waiting for approval').filter(has_text='template').count() == 0)
    a.get_by_text('template is waiting for approval').click(); a.get_by_role('link', name=re.compile('Bank BRD')).first.click(); a.wait_for_timeout(600); shot(a, 'team-template')
    a.get_by_role('button', name='Send back').click(); a.get_by_label('What needs to change?').fill('Add a glossary'); a.get_by_role('dialog').get_by_role('button', name='Send back').click(); a.wait_for_timeout(500); sync(a); sync(e)
    id = tpl(e, 'Bank BRD')['id']; go(e, f'/templates/{id}', 800); check('the editor reads why it came back', e.get_by_text('Sent back: Add a glossary').count() == 1)
    e.get_by_role('button', name='Add section').click(); e.get_by_label('Heading', exact=True).fill('Glossary'); e.get_by_text('All changes saved').wait_for(); e.get_by_role('button', name='Send for approval').click(); toast(e, 'Sent for approval'); sync(e); sync(a)
    go(a, f'/templates/{id}', 800); a.get_by_role('button', name='Approve and publish').click(); toast(a, 'Published'); sync(a); sync(v)
    p = tpl(v, 'Bank BRD'); check('everyone gets the published template and its file', p['published']['version'] == 1 and p['published']['by'] == 'admin@x.com' and any(f['id'] == p['fileId'] for f in rows(v, 'templateFiles')))
    go(v, f'/templates/{id}', 800); check('a viewer can look but not change', v.get_by_label('Name', exact=True).is_disabled() and v.get_by_role('button', name='Add section').count() == 0 and v.get_by_role('button', name=re.compile('Publish|approval')).count() == 0)

    # Someone who skips the screens and edits their own browser's data is still stopped by the server.
    sync(e); t = tpl(e, 'Bank BRD'); t['published']['version'] = 9; put(e, 'organizationTemplates', [t]); put(e, 'outbox', [{'key': f'organizationTemplates|{id}', 'table': 'organizationTemplates', 'recordId': id, 'at': '2026-12-28T00:00:00Z'}]); sync(e); sync(a)
    check('the server refuses a publish the rules do not allow', tpl(a, 'Bank BRD')['published']['version'] == 1 and tpl(e, 'Bank BRD')['published']['version'] == 1, tpl(e, 'Bank BRD')['published']['version'])
    app = rows(e, 'applications')[0]['name']; add(e, 'App BRD', 'application', app); e.get_by_role('button', name='Publish', exact=True).click(); toast(e, 'Published'); sync(e); sync(a)
    check('an editor publishes for one application straight away', tpl(a, 'App BRD')['published']['by'] == 'ed@x.com')
    go(a, '/templates?tab=rules', 600); a.get_by_label('Templates for one application').select_option('admin'); a.wait_for_timeout(500); sync(a); sync(e)
    go(e, f"/templates/{tpl(e, 'App BRD')['id']}", 800); e.get_by_label('Name', exact=True).fill('App BRD 2'); e.wait_for_timeout(900)
    check('a stricter rule applies to editors at once', e.get_by_role('button', name='Send for approval').count() == 1 and e.get_by_role('button', name='Stop using it').count() == 0)


@section('Shared AI and tools with each person\'s own sign-in')
def gateway(b):
    a, e, v = people['admin'], people['ed'], people['view']
    go(a, '/team', 900); f = a.get_by_role('form', name='Workspace settings'); f.get_by_label('AI requests per member per month').fill('2'); f.get_by_role('button', name='Save settings').click(); toast(a, 'Workspace settings saved')
    for p in [e, v]:
        go(p, '/connections?tab=tools', 600); check('no gateway token is asked for', p.get_by_label('Gateway token').count() == 0)
        p.get_by_label('Gateway address').fill('http://localhost:8903/gateway'); p.get_by_role('button', name='Connect').click(); p.get_by_role('region', name='Jira').get_by_text('Keys added').wait_for()
    e.get_by_label(re.compile('Send Gemini requests')).check(); e.wait_for_timeout(500)
    go(e, '/assistant', 600); box = e.get_by_label('Your question')
    box.fill('payment?'); box.press('Enter'); e.get_by_text('Not offered').first.wait_for(timeout=20000)
    box.fill('payment again?'); box.press('Enter'); e.get_by_role('alert').wait_for(timeout=20000)
    check('the monthly limit set by the admin stops AI', 'limit' in e.get_by_role('alert').inner_text().lower(), e.get_by_role('alert').inner_text())
    go(v, '/alerts', 900)
    n = sum(r.get('tool') == 'POST /hook' for r in requests()); v.get_by_role('button', name='Post to Teams').click(); v.wait_for_timeout(1500)
    check('a viewer cannot post to Teams', sum(r.get('tool') == 'POST /hook' for r in requests()) == n)


@section('Signing in: Microsoft, wrong password, ended session, leaving')
def sessions(b):
    a = people['admin']
    m = person(b, 'entra'); m.get_by_label('Project address').fill('http://localhost:8902'); m.get_by_label('Publishable (anon) key').fill('anon-key'); m.get_by_role('button', name='Continue', exact=True).click()
    m.get_by_label('Email').fill('admin@x.com'); m.get_by_label('Password').fill('wrong'); m.get_by_role('button', name='Sign in', exact=True).click(); m.get_by_role('alert').wait_for(); check('a wrong password is refused', 'Invalid login' in m.get_by_role('alert').inner_text())
    m.get_by_role('button', name='Continue with Microsoft').click(); m.get_by_role('heading', name='Your workspaces').wait_for(timeout=20000)
    check('Microsoft sign-in completes and cleans the address', 'code=' not in m.url and m.get_by_text('entra@x.com').count() >= 1, m.url); shot(m, 'team-entra')
    e = people['ed']; app = rows(e, 'applications')[0]['id']
    e.reload(); e.wait_for_timeout(1500); check('a reload keeps the session', e.get_by_role('link', name=re.compile('Shared|Sending')).count() == 1)
    # the server forgets the session: unsent work must survive signing in again
    e.route('**/auth/v1/token?grant_type=refresh_token', lambda r: r.fulfill(status=400, headers={'Access-Control-Allow-Origin': '*'}, content_type='application/json', body='{"msg":"Invalid Refresh Token"}'))
    e.wait_for_timeout(7000); edit_app(e, app, 'Typed while signed out'); go(e, '/team', 2500)
    e.get_by_role('heading', name='Sign in').wait_for(timeout=15000); shot(e, 'team-signedout')
    e.unroute('**/auth/v1/token?grant_type=refresh_token')
    e.get_by_label('Email').fill('ed@x.com'); e.get_by_label('Password').fill('correct horse'); e.get_by_role('button', name='Sign in', exact=True).click(); e.get_by_text('Everything is shared').wait_for(timeout=20000); e.wait_for_timeout(800); sync(a)
    check('unsent work survives signing in again', get(a, 'applications', app)['description'] == 'Typed while signed out')
    go(e, '/team', 500); e.get_by_role('button', name='Leave', exact=True).click(); e.get_by_role('button', name='Leave and remove the data here').click(); e.wait_for_timeout(1500)
    check('leaving can remove the data from this browser', len(rows(e, 'applications')) == 0 and len(rows(e, 'outbox')) == 0); sync(a)
    check('and does not touch the team', len(rows(a, 'applications')) >= 4)


with sync_playwright() as pw:
    stand_ins(); serve('dist')
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-proxy-server'])
    for part in [start, joining, together, templates, roles, gateway, sessions]:
        part(b)
    b.close()
    finish()
