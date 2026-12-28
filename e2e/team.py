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
    for part in [start, joining, together, roles, gateway, sessions]:
        part(b)
    b.close()
    finish()
