"""Drives the built app in a real Chrome against stand-ins. Usage: python3 e2e/run.py [folder of the previous build]"""
import shutil, sys, zipfile
from lib import *
from playwright.sync_api import sync_playwright

OLD = sys.argv[1] if len(sys.argv) > 1 else ''
AT = '2026-12-01T00:00:00.000Z'
base = lambda id, **k: {'id': id, 'createdAt': AT, 'updatedAt': AT, **k}
req = lambda id, title, desc, status, fns, **k: base(id, projectId='p1', kind='functional', title=title, description=desc, acceptanceCriteria=[desc], status=status, functionalityIds=fns, priority='high', **k)


@section('Upgrade from the version that is live now')
def upgrade(page):
    old = serve(OLD) if OLD else serve('dist')
    go(page, '/applications')
    page.get_by_role('button', name='Load sample data').click()
    page.wait_for_timeout(2500)
    fn = rows(page, 'functionalities')[0]
    put(page, 'projects', [base('p1', name='Payment controls', description='Hold large payments', status='active', priority='high', owner='', sponsor='', targetDate='', applicationIds=[fn['applicationId']], moduleIds=[], functionalityIds=[fn['id']], notes=[{'id': 'n1', 'kind': 'risk', 'text': 'Year-end freeze', 'createdAt': AT}])])
    put(page, 'requirements', [
        req('r1', 'Hold large payments', 'Payments above 5000 must be approved by a manager', 'approved', [fn['id']]),
        req('r2', 'Approve large payments', 'Payments above 10000 must be approved by a manager', 'draft', [fn['id']]),
        req('r3', 'Show the approver', 'The payment page shows who approved it', 'approved', []),
    ])
    put(page, 'defects', [base('d1', projectId='p1', title='Approval limit ignored on payment', description='The payment limit check is skipped when saving', severity='critical', priority='high', status='open', technicalComponentIds=[], screenshots=[]),
                          base('d2', projectId='p1', title='Payment approval limit skipped', description='The limit check is skipped for payments in bulk', severity='high', priority='high', status='closed', technicalComponentIds=[], screenshots=[])])
    stores = ['applications', 'modules', 'screens', 'functionalities', 'technicalComponents', 'projects', 'requirements', 'defects']
    before = {s: len(rows(page, s)) for s in stores}
    if OLD:
        old.terminate(); old.wait(); errors.clear(); serve('dist')
    page.goto(URL + '#/alerts'); page.reload()
    page.get_by_role('heading', name='Alerts', exact=True).wait_for()
    page.wait_for_timeout(1500)
    check('data survives the upgrade', before == {s: len(rows(page, s)) for s in stores}, before)
    check('the new tables exist', page.evaluate("()=>new Promise(r=>{const o=indexedDB.open('eih');o.onsuccess=()=>{const n=[...o.result.objectStoreNames];o.result.close();r(n)}})").count('outbox') == 1)


@section('Every page opens')
def pages(page):
    a = rows(page, 'applications')[0]['id']; m = rows(page, 'modules')[0]['id']; s = rows(page, 'screens')[0]; c = rows(page, 'technicalComponents')[0]
    for route, heading in [('/', None), ('/applications', 'Applications'), ('/applications/catalog', None), (f'/applications/{a}', None), (f'/applications/{a}/modules/{m}', None), (f"/applications/{s['applicationId']}/screens/{s['id']}", None),
                           (f'/applications/{a}/technical', None), (f"/applications/{c['applicationId']}/technical/{c['id']}", None), ('/knowledge-graph', None), ('/knowledge-graph/flows', None), ('/projects', None), ('/projects/p1', None), ('/studio', 'Document Studio'), ('/templates', 'Templates'), ('/templates?tab=teams', 'Templates'), ('/templates?tab=rules', 'Templates'), ('/templates/none', None),
                           ('/testing', None), ('/assistant', 'Assistant'), ('/alerts', 'Alerts'), ('/time', 'Time saved'), ('/history', 'Change history'), ('/connections', 'Connections'), ('/connections?tab=tools', 'Connections'), ('/team', 'Team'), ('/settings', 'Settings'), ('/nowhere', None)]:
        go(page, route, 900)
        h = page.locator('main h1')
        ok = (h.count() > 0 or page.locator('main input[id$="-name"]').count() > 0) and page.get_by_text('Something went wrong').count() == 0 and (heading is None or heading in h.first.inner_text())
        check(f'page {re.sub("[0-9a-f-]{36}", "…", route)}', ok, page.locator('main').inner_text()[:200])


@section('Alerts')
def alerts(page):
    go(page, '/alerts', 1500)
    titles = page.locator('main section h2').all_inner_texts()
    check('rules with different limits are flagged', any('contradict' in t.lower() or 'conflict' in t.lower() for t in titles), titles)
    check('open severe defect is flagged', any('defect' in t.lower() for t in titles), titles)
    shot(page, 'alerts')
    page.get_by_role('button', name='Compare with AI').click()
    toast(page, 'possible conflict')
    page.wait_for_timeout(500)
    check('AI conflict appears in the list', page.get_by_text('They name different approvers').count() > 0)
    page.get_by_role('link', name='Ask the Assistant').first.click()
    page.wait_for_timeout(600)
    check('the alert is handed to the Assistant but not sent', 'Look into this alert' in page.get_by_label('Your question').input_value() and len(rows(page, 'assistantTasks')) == 0)


@section('Assistant')
def assistant(page):
    go(page, '/assistant'); page.reload(); page.wait_for_timeout(600)
    box = page.get_by_label('Your question')
    box.fill('Which payment requirement has no tests? Write test cases and log the defect.'); box.press('Enter')
    page.get_by_text('Not offered for approval').wait_for(timeout=15000)
    page.wait_for_timeout(700)
    turn = page.locator('article.card').last
    check('it picked the tester', 'QA tester' in turn.inner_text(), turn.inner_text()[:100])
    check('a source is cited in the text', turn.locator('.md-body a').count() >= 1)
    check('an invented source is dropped', 'made-up-id' not in turn.inner_text() and turn.locator('ol[aria-label=Sources] li').count() == 1, turn.locator('ol[aria-label=Sources]').inner_text())
    check('markup in an answer is not run', page.locator('main img[src="x"]').count() == 0)
    check('nothing is saved before approval', len(rows(page, 'testCases')) == 0 and len(rows(page, 'defects')) == 2)
    shot(page, 'assistant')
    turn.get_by_role('button', name='Approve').first.click(); page.get_by_text('Approved and saved').first.wait_for()
    turn.get_by_role('button', name='Reject').first.click(); page.get_by_text('Rejected', exact=True).first.wait_for()
    turn.get_by_role('button', name='Approve').first.click(); page.wait_for_timeout(700)
    check('approved tests are saved, rejected defect is not', len(rows(page, 'testCases')) == 1 and len(rows(page, 'defects')) == 2)
    check('it remembers what was approved', page.get_by_role('button', name='Forget:', exact=False).count() == 1)
    with page.expect_download() as d:
        turn.get_by_role('button', name='Download this answer').click()
    check('the answer downloads', d.value.suggested_filename.endswith('.md'))
    href = turn.locator('ol[aria-label=Sources] a').get_attribute('href')
    turn.locator('ol[aria-label=Sources] a').click(); page.wait_for_timeout(600)
    check('a source opens its record', '/projects/p1' in page.url, href)


@section('Assistant: delivery pack, status, own specialist')
def assistant_more(page):
    go(page, '/assistant'); page.reload(); page.wait_for_timeout(500)
    box = page.get_by_label('Your question')
    box.fill('Prepare a delivery pack for my project'); page.get_by_role('button', name='Send').click()
    page.get_by_text('The delivery pack is ready below').wait_for(timeout=30000); page.wait_for_timeout(600)
    turn = page.locator('article.card').last
    text = turn.inner_text()
    check('the pack covers impact, tests, conflicts and sign-off', all(w in text.lower() for w in ['approval step', 'test', '5000', 'approv']), text[:1500])
    shot(page, 'pack')
    turn.get_by_role('button', name='Approve').first.click(); page.get_by_text('Approved and saved').first.wait_for()
    page.wait_for_timeout(500)
    check('the pack is stored on the project', any(a['kind'] == 'delivery-pack' for a in rows(page, 'artifacts')))
    page.get_by_role('button', name='New task').click()
    box.fill('Do any of my business rules contradict each other?'); box.press('Enter')
    page.get_by_text('Two rules name different limits').wait_for(timeout=15000)
    found = [r for r in requests() if 'Application DNA assistant' in r.get('ai', '') and 'LOOKUPS' in r.get('text', '')][-1]['text']
    check('the conflict lookup gives the AI both rules', '5000' in found and '10000' in found)
    box.fill('Give me the status report'); box.press('Enter'); page.get_by_text('Here is the status').wait_for(timeout=15000)
    found = [r for r in requests() if 'Application DNA assistant' in r.get('ai', '')][-1]['text']
    check('the status numbers come from the records', '2 of 3 approved' in found, found[-1500:])
    page.get_by_role('button', name='New specialist').click()
    page.get_by_label('Name').fill('Tax checker'); page.get_by_label('What should it pay attention to?').fill('Check every answer against Indian GST rules.')
    shot(page, 'specialist', False)
    page.get_by_role('button', name=re.compile('Save|Create')).last.click(); page.wait_for_timeout(700)
    check('a specialist is saved', len(rows(page, 'agents')) == 1)
    page.get_by_role('button', name='New task').click()
    page.get_by_label('Answer as').select_option(label='Tax checker')
    box.fill('payment rules?'); box.press('Enter'); page.get_by_text('Large payments').last.wait_for(timeout=15000)
    check('the specialist instructions reach the AI', any('GST rules' in r.get('text', '') + r.get('system', '') for r in requests()))


@section('Assistant: pictures and screen sharing')
def assistant_vision(page):
    go(page, '/assistant'); page.reload(); page.wait_for_timeout(500)
    png = page.screenshot()
    page.locator('input[type=file][accept="image/*"]').set_input_files({'name': 's.png', 'mimeType': 'image/png', 'buffer': png})
    page.get_by_alt_text('Attached').wait_for()
    box = page.get_by_label('Your question'); box.fill('payment screen?'); box.press('Enter')
    page.get_by_text('With a picture').wait_for(timeout=15000); page.get_by_text('Not offered').first.wait_for(timeout=15000)
    check('the picture is sent', requests()[-1]['images'] == 1)
    page.evaluate("""() => { const c = document.createElement('canvas'); c.width = 640; c.height = 360; const x = c.getContext('2d'); setInterval(() => { x.fillStyle = '#167a6b'; x.fillRect(0,0,640,360); }, 100);
        navigator.mediaDevices.getDisplayMedia = async () => { window.__stream = c.captureStream(5); return window.__stream; }; }""")
    page.get_by_role('button', name='Share your screen').click()
    page.get_by_text('Sharing your screen. One picture').wait_for(); page.wait_for_timeout(900)
    n = len(requests())
    page.wait_for_timeout(1500)
    check('sharing sends nothing by itself', len(requests()) == n)
    box.fill('payment again?'); box.press('Enter'); page.wait_for_timeout(2500)
    check('a question carries what is on screen', len(requests()) > n and requests()[-1]['images'] == 1)
    page.get_by_role('button', name='Stop sharing', exact=True).click(); page.wait_for_timeout(300)
    check('stopping ends the capture', page.evaluate("()=>window.__stream.getTracks().every(t=>t.readyState==='ended')"))


@section('Testing, defects and release')
def testing(page):
    go(page, '/testing?tab=defects', 1200)
    check('a link can open the Defects tab', page.get_by_role('tab', name='Defects').get_attribute('aria-selected') == 'true')
    row = page.locator('article').filter(has=page.get_by_role('heading', name='Approval limit ignored on payment'))
    check('an earlier defect like it is shown', 'Payment approval limit skipped' in row.inner_text(), row.inner_text())
    row.get_by_role('button', name='Find the cause').click(); row.get_by_text('an earlier defect like this').wait_for(timeout=10000)
    check('the cause analysis uses the earlier defect', True)
    row.get_by_label('Status of Approval limit ignored on payment').select_option('resolved'); page.wait_for_timeout(300)
    check('a defect can be resolved', next(d for d in rows(page, 'defects') if d['id'] == 'd1')['status'] == 'resolved')
    shot(page, 'defects')
    page.get_by_role('button', name='Log defect').click()
    page.get_by_label('Title').fill('Typo on label'); page.get_by_label('Description').fill('Paymnt'); page.get_by_role('button', name='Save defect').click(); page.wait_for_timeout(500)
    check('a defect can be logged by hand', len(rows(page, 'defects')) == 3)
    page.get_by_role('tab', name='Test cases').click(); page.wait_for_timeout(400)
    page.get_by_label('Requirement').select_option('r3'); page.get_by_role('button', name='Generate').click()
    page.get_by_text('test cases saved').wait_for(timeout=10000)
    check('AI test cases are saved', len(rows(page, 'testCases')) == 3)
    page.get_by_role('tab', name='Release').click(); page.get_by_text('Not ready yet').wait_for()
    page.locator('input[type=file]').set_input_files({'name': 'run-12.xml', 'mimeType': 'text/xml', 'buffer': b'<testsuite><testcase name="Large payment is held"/><testcase name="Payment above the limit goes to a manager"><failure/></testcase><testcase name="Unknown"/></testsuite>'})
    page.get_by_role('status').filter(has_text='updated').wait_for()
    check('a test report updates matching cases', '2 test cases updated (1 failed)' in page.get_by_role('status').filter(has_text='updated').inner_text())
    check('the run is kept', page.get_by_role('region', name='Automated runs').get_by_text('run-12.xml').count() == 1 and rows(page, 'testRuns')[0]['outcome'] == 'failed')
    page.get_by_text('Status report', exact=True).click(); page.wait_for_timeout(300)
    check('the status report reflects the failed run', 'Last automated run: failed' in page.locator('main').inner_text())
    shot(page, 'release')
    page.get_by_role('tab', name='RTM').click(); page.wait_for_timeout(500)
    check('traceability shows the automated result', page.get_by_text('Last automated run: passed').count() == 1 and page.get_by_text('Last automated run: failed').count() == 1, page.locator('main').inner_text()[:600])
    shot(page, 'rtm')


@section('Projects: transcript, impact, deliverables')
def project(page):
    go(page, '/projects/p1?tab=notes', 900)
    page.get_by_role('button', name='New meeting').first.click(); page.get_by_label('Meeting title').fill('Limits workshop'); page.get_by_role('button', name='Create meeting').click(); page.wait_for_timeout(600)
    page.get_by_label('Transcript text').fill('Asha: payments above five thousand need a manager. Ravi will confirm the limit by 5 January. ' * 4)
    page.wait_for_timeout(1200)
    page.get_by_role('button', name=re.compile('Process|Extract|Generate')).first.click()
    wait(page, lambda: len(rows(page, 'candidates')) > 0, 20000)
    check('a transcript gives notes and suggestions', len(rows(page, 'candidates')) == 1 and rows(page, 'meetings')[0]['status'] == 'processed')
    go(page, '/projects/p1?tab=requirements', 900)
    page.get_by_role('button', name=re.compile('^Accept')).first.click(); page.wait_for_timeout(400)
    page.get_by_role('button', name=re.compile('accepted to backlog')).click(); page.get_by_text('to the backlog as drafts').wait_for()
    check('an accepted suggestion reaches the backlog', len(rows(page, 'requirements')) == 4)
    shot(page, 'backlog')
    go(page, '/projects/p1?tab=deliverables', 900)
    with page.expect_download() as d:
        page.get_by_role('listitem').filter(has_text='Version 1').get_by_role('button', name='Word').click()
    head = open(d.value.path(), 'rb').read(2)
    check('the delivery pack downloads as Word', head == b'PK' and d.value.suggested_filename.endswith('.docx'))
    shot(page, 'deliverables')


@section('FRD/TDD Studio and diagrams')
def studio(page):
    go(page, '/studio', 900)
    page.locator('main').get_by_label('Project').first.select_option('p1'); page.wait_for_timeout(600)
    page.get_by_role('button', name='Generate', exact=True).click()
    wait(page, lambda: any(d.get('content') for d in rows(page, 'deliveryDocuments')), 60000); page.wait_for_timeout(2500)
    check('a document is generated and saved', any(len(d['content']) > 500 for d in rows(page, 'deliveryDocuments')))
    check('diagrams are drawn', page.locator('main svg[id*="mermaid"], main .mermaid svg, main svg[aria-roledescription]').count() > 0)
    shot(page, 'studio', False)
    with page.expect_download(timeout=30000) as d:
        page.get_by_role('button', name='Word', exact=True).click()
    check('it downloads as Word', open(d.value.path(), 'rb').read(2) == b'PK')
    page.get_by_role('button', name='Submit for approval').click(); page.wait_for_timeout(500)
    needed = page.get_by_label('Approver role').locator('option').evaluate_all('o=>o.map(x=>x.value)')
    roles = [r for r in needed if page.get_by_text(re.compile('Waiting for')).count()]
    for role in roles:
        if page.get_by_label('Approver role').count() == 0: break
        page.get_by_label('Approver role').select_option(role); page.get_by_label('Reviewer name').fill('Asha'); page.get_by_role('button', name='Approve').click(); page.wait_for_timeout(400)
    doc = rows(page, 'deliveryDocuments')[0]
    check('it is approved only after every role signs', doc['status'] == 'approved' and len(rows(page, 'deliveryApprovals')) >= 2, [doc['status'], len(rows(page, 'deliveryApprovals'))])
    go(page, '/knowledge-graph/flows', 1500); shot(page, 'flows', False)
    go(page, '/knowledge-graph', 1500); shot(page, 'graph', False)


FIX = os.path.join(REPO, 'e2e/fixtures/')
def xml(path, part='word/document.xml'):
    return zipfile.ZipFile(path).read(part).decode()
def plain(path):
    return re.sub('<[^>]+>', ' ', xml(path))
def download(page, button):
    with page.expect_download(timeout=30000) as d: button.click()
    out = f'{OUT}/{d.value.suggested_filename}'; d.value.save_as(out); return out
def upload(page, kind, name, file, scope='organisation', place=''):
    go(page, '/templates', 800); page.get_by_role('button', name='Upload a template').click(); dlg = page.get_by_role('dialog')
    dlg.get_by_label('What is it for?').select_option(kind); dlg.locator('input[type=file]').set_input_files(FIX + file); dlg.get_by_text(re.compile('^Found')).wait_for()
    dlg.get_by_label('Name', exact=True).fill(name); dlg.get_by_label('Used by').select_option(scope)
    if place: dlg.get_by_label('Team' if scope == 'team' else 'Application').select_option(label=place)
    dlg.get_by_role('button', name='Continue').click(); page.get_by_role('heading', name=name).wait_for(); page.wait_for_timeout(700)


@section('Templates: teams, upload, matching, publishing')
def templates(page):
    go(page, '/templates', 900); shot(page, 'templates-empty')
    check('without templates everything uses our format', page.get_by_label('Which template is used').inner_text().count('Application DNA format') == 5)
    go(page, '/templates?tab=teams', 700)
    for t in ['Payments', 'payments']:
        page.get_by_label('New team').fill(t); page.get_by_role('button', name='Add team').click(); page.wait_for_timeout(400)
    check('two teams cannot share a name', len(rows(page, 'teams')) == 1 and page.get_by_role('alert').count() == 1)
    page.get_by_label('Payment controls').select_option(label='Payments'); page.wait_for_timeout(400); shot(page, 'templates-teams')
    check('a project belongs to a team', next(p for p in rows(page, 'projects') if p['id'] == 'p1').get('teamId') == rows(page, 'teams')[0]['id'])

    # A file it cannot use is explained, and nothing is saved.
    go(page, '/templates', 700); page.get_by_role('button', name='Upload a template').click(); dlg = page.get_by_role('dialog'); page.wait_for_timeout(500)
    dlg.locator('input[type=file]').set_input_files({'name': 'old.docx', 'mimeType': 'application/msword', 'buffer': b'\xd0\xcf\x11\xe0rest'}); dlg.get_by_role('alert').wait_for()
    check('an old .doc file is explained', 'older .doc' in dlg.get_by_role('alert').inner_text() and dlg.get_by_role('button', name='Continue').is_disabled())
    page.keyboard.press('Escape'); page.wait_for_timeout(500)

    upload(page, 'brd', 'Harbour BRD', 'harbour-brd.docx')
    check('the first guess fits the headings', page.get_by_label('What fills 4. Business requirements').input_value() == 'requirements' and page.get_by_label('What fills 6. Sign-off').input_value() == 'approvals' and page.get_by_label('What fills 3. Regulatory statement').input_value() == 'text')
    page.get_by_role('button', name='Open 4. Business requirements').click(); page.wait_for_timeout(300)
    page.get_by_label('What fills Regulatory reference').select_option('kind'); page.get_by_text('Must not be empty').click(); shot(page, 'template-editor')
    page.get_by_text('All changes saved').wait_for()
    sample = download(page, page.get_by_role('button', name='Download sample'))
    check('a sample can be downloaded before publishing', 'Hold large payments' in plain(sample) and 'To be completed' in plain(sample))
    check('nothing is used before it is published', not any(t.get('published') for t in rows(page, 'organizationTemplates')))
    page.get_by_role('button', name='Publish', exact=True).click(); toast(page, 'Published'); page.wait_for_timeout(400)
    check('publishing puts version 1 in use', page.get_by_text('In use, v1').count() == 1 and page.get_by_role('button', name='Publish changes').is_disabled())

    upload(page, 'brd', 'Payments BRD', 'no-heading-styles.docx', 'team', 'Payments')
    check('guessed headings carry a warning', page.get_by_text('guessed from bold').count() == 1)
    page.get_by_role('button', name='Move 2. Design up').count(); page.get_by_role('button', name='Open 2. Design').click(); page.wait_for_timeout(300)
    page.get_by_role('button', name='Move 2. Design up').click(); page.wait_for_timeout(900)
    check('a section moves with what is under it', [s['title'] for s in next(t for t in rows(page, 'organizationTemplates') if t['name'] == 'Payments BRD')['sections']] == ['2. Design', '2.1 Data', '1. Overview'])
    page.get_by_role('button', name='Publish', exact=True).click(); toast(page, 'Published')
    upload(page, 'signoff', 'Harbour sign-off', 'harbour-signoff.docx'); page.get_by_role('button', name='Publish', exact=True).click(); toast(page, 'Published')
    upload(page, 'testcases', 'Harbour tests', 'harbour-tests.xlsx')
    check('sheet columns are matched', page.get_by_label('What fills Test Steps').input_value() == 'steps' and page.get_by_label('What fills Preconditions').input_value() == 'custom'); shot(page, 'template-sheet')
    page.get_by_role('button', name='Publish', exact=True).click(); toast(page, 'Published')
    go(page, '/templates', 900); which = page.get_by_label('Which template is used').inner_text(); shot(page, 'templates')
    check('the page shows what a project gets', 'Payments BRD' in which and 'Harbour tests' in which and 'Harbour sign-off' in which and which.count('Application DNA format') == 2, which)


@section('Templates: writing and downloading documents')
def template_docs(page):
    main = page.locator('main'); text = lambda: main.inner_text()
    go(page, '/studio', 900); main.get_by_label('Project').first.select_option('p1'); main.get_by_label(re.compile('^Document(?! Markdown)')).select_option('brd'); page.wait_for_timeout(900)
    pick = main.get_by_label(re.compile('^Template'))
    check('the team template is chosen by itself', 'Payments BRD (Payments)' in pick.locator('option:checked').inner_text())
    pick.select_option(label='Harbour BRD (Whole organisation)'); page.get_by_role('button', name='Generate', exact=True).click()
    brd = lambda: next((d for d in rows(page, 'deliveryDocuments') if d['type'] == 'brd' and d['content']), None)
    wait(page, brd, 30000); page.wait_for_timeout(1200); d = brd()
    check('it follows the company headings', re.findall('^#+ (.*)$', d['content'], re.M) == ['1. Purpose of this document', '2. Business need', '2.1 Problem', '2.2 Goals', '3. Regulatory statement', '4. Business requirements', '5. Applications affected', '6. Sign-off'], d['content'][:400])
    check('requirements come from the records, company text is kept', 'Hold large payments' in d['content'] and 'seven years' in d['content'] and 'Written by AI for 2.1 Problem' in d['content'])
    check('it says what AI wrote', page.get_by_label('Check before you send it').get_by_text('3 sections were written by AI').count() == 1, page.get_by_label('Check before you send it').inner_text())
    shot(page, 'studio-template')
    word = download(page, page.get_by_role('button', name='Word', exact=True)); body = plain(word)
    check('Word keeps the cover, colours, logo and landscape page', 'Business Requirements: Payment controls' in re.sub(' +', ' ', body) and '7A1F3D' in xml(word) and 'landscape' in xml(word) and any('image' in n for n in zipfile.ZipFile(word).namelist()))
    check('the instructions are gone', 'Describe in two sentences' not in body and 'REG 12' not in body)
    page.get_by_role('button', name='Submit for approval').click(); page.wait_for_timeout(500)
    page.get_by_label('Approver role').select_option('business-owner'); page.get_by_label('Reviewer name').fill('Meera Nair'); page.get_by_role('button', name='Approve').click(); page.wait_for_timeout(900)
    check('the preview shows the approval at once', page.locator('.md-body, main table').filter(has_text='Meera Nair').count() > 0)
    check('the next download carries it', 'Meera Nair' in plain(download(page, page.get_by_role('button', name='Word', exact=True))))
    sign = plain(download(page, page.get_by_role('button', name='Sign-off page')))
    check('the sign-off page uses its own file', 'Sign-off sheet for Payment controls' in re.sub(' +', ' ', sign) and 'Meera Nair' in sign and 'Approved' in sign and 'Waiting' in sign, sign[:500])

    # The template changes; the document does not.
    go(page, '/templates', 700); page.get_by_role('link', name=re.compile('Harbour BRD')).first.click(); page.wait_for_timeout(700)
    page.get_by_role('button', name='Open 3. Regulatory statement').click(); page.get_by_label('Text to put in every document').fill('Kept for ten years for {{project}}.'); page.get_by_text('All changes saved').wait_for(); page.wait_for_timeout(300)
    check('an edit stays a draft beside the version in use', page.get_by_text('Unpublished changes').count() == 1)
    page.get_by_role('button', name='Publish changes').click(); toast(page, 'Published'); page.wait_for_timeout(400)
    go(page, '/studio', 1200)
    check('the document is left alone and says the template changed', 'The template has changed since' in text() and 'seven years' in brd()['content'])
    main.get_by_label(re.compile('^Template')).select_option(label='Harbour BRD (Whole organisation)'); page.get_by_role('button', name='Regenerate').click(); wait(page, lambda: brd()['template']['version'] == 2, 30000); page.wait_for_timeout(800)
    check('regenerating uses the new version and keeps the old text in the history', 'ten years for Payment controls' in text() and any('seven years' in v['content'] for v in rows(page, 'deliveryDocumentVersions')))

    # Two applications with their own templates: the app asks.
    apps = rows(page, 'applications'); p = next(x for x in rows(page, 'projects') if x['id'] == 'p1')
    if len(apps) < 2: put(page, 'applications', [base('app2', name='Ledger', vendor='Custom', domain='Finance', technicalStack=[], criticalTier=apps[0]['criticalTier'], description='', businessOwner='', technicalOwner='', tags=[])]); apps = rows(page, 'applications')
    old = p['applicationIds']; p['applicationIds'] = [a['id'] for a in apps[:2]]; put(page, 'projects', [p])
    for a in apps[:2]:
        go(page, '/templates', 600); page.reload(); page.wait_for_timeout(800); page.get_by_role('button', name='Start from our format').click(); dlg = page.get_by_role('dialog')
        dlg.get_by_label('What is it for?').select_option('tdd'); dlg.get_by_label('Name', exact=True).fill(f"{a['name']} TDD"); dlg.get_by_label('Used by').select_option('application'); dlg.get_by_label('Application').select_option(a['id']); dlg.get_by_role('button', name='Continue').click()
        page.get_by_role('button', name='Publish', exact=True).click(); toast(page, 'Published'); page.wait_for_timeout(300)
    go(page, '/studio', 900); main.get_by_label(re.compile('^Document(?! Markdown)')).select_option('tdd'); page.wait_for_timeout(900)
    check('two applications with different templates: it asks', 'have their own templates' in text() and page.get_by_role('button', name=re.compile('^(Reg|G)enerate$')).is_disabled())
    main.get_by_label(re.compile('^Template')).select_option(label=f"{apps[0]['name']} TDD ({apps[0]['name']})"); page.wait_for_timeout(300)
    check('choosing one unlocks it', page.get_by_role('button', name=re.compile('^(Reg|G)enerate$')).is_enabled())
    p['applicationIds'] = old; put(page, 'projects', [p]); drop(page, 'applications', 'app2')
    main.get_by_label(re.compile('^Document(?! Markdown)')).select_option('frd')


@section('Templates: test cases in Excel')
def template_tests(page):
    go(page, '/testing', 900); page.reload(); page.wait_for_timeout(900)
    box = page.get_by_label('Test case spreadsheet'); box.get_by_label('Project').select_option('p1'); page.wait_for_timeout(500)
    check('the organisation format is chosen', 'Harbour tests' in box.get_by_label('Format').locator('option:checked').inner_text())
    before = len(rows(page, 'testCases'))
    box.locator('input[type=file]').set_input_files(FIX + 'harbour-tests.xlsx'); dlg = page.get_by_role('dialog'); dlg.get_by_role('button', name='Add 2 test cases').wait_for(); shot(page, 'bring-in-tests', False)
    dlg.get_by_role('button', name='Add 2 test cases').click(); toast(page, '2 test cases added'); page.wait_for_timeout(500)
    got = [t for t in rows(page, 'testCases') if t.get('code') == 'HB-7'][0]
    check('test cases come in with steps, own fields and the linked requirement', len(rows(page, 'testCases')) == before + 2 and got['steps'] == ['Open Payments', 'Enter 6,000', 'Save'] and got['custom']['Test Data'] == 'Supplier 1001' and got['requirementIds'] == ['r1'] and got['status'] == 'passed', got)
    box.locator('input[type=file]').set_input_files(FIX + 'harbour-tests.xlsx'); dlg.get_by_text('2 already in this project').wait_for()
    check('the same file is not added twice', dlg.get_by_role('button', name='Nothing to add').is_disabled()); page.keyboard.press('Escape'); page.wait_for_timeout(500)
    field = page.get_by_label('Preconditions for Clerk enters a payment above the limit'); field.fill('Clerk and manager are signed in'); field.blur(); page.wait_for_timeout(500)
    page.get_by_label('Requirement', exact=True).select_option('r3'); page.get_by_label('Test level', exact=True).select_option('uat'); page.get_by_role('button', name='Generate', exact=True).click(); page.get_by_text('test cases saved').wait_for(timeout=15000)
    check('AI fills the team\'s own fields', any((t.get('custom') or {}).get('Preconditions') == 'Preconditions from the AI' for t in rows(page, 'testCases')))
    out = download(page, box.get_by_role('button', name='Download Excel')); import openpyxl
    s = openpyxl.load_workbook(out)['Test Cases & Results']; data = [[c.value for c in r] for r in s.iter_rows(min_row=5)]; n = len([t for t in rows(page, 'testCases') if t['projectId'] == 'p1'])
    row = next(r for r in data if r[0] == 'HB-7')
    check('Excel keeps the title, colours, sheets and every test case', s['A1'].value == 'Harbour Bank test cases: Payment controls' and s['A4'].fill.fgColor.rgb.endswith('7A1F3D') and s['A5'].fill.fgColor.rgb.endswith('FBF3F5') and len(data) == n, [len(data), n])
    check('own fields and edits come back out', row[2] == 'Clerk and manager are signed in' and row[7] == 'Pass' and row[8] == 'Hold large payments', row)
    shot(page, 'testing-sheets')


@section('Templates: without AI, copy, stop, delete')
def template_care(page):
    go(page, '/templates', 700); page.get_by_role('link', name=re.compile('Harbour BRD')).first.click(); page.wait_for_timeout(700)
    page.get_by_role('button', name='Make a copy').click(); page.get_by_role('heading', name='Harbour BRD (copy)').wait_for(); page.wait_for_timeout(400)
    copy = next(t for t in rows(page, 'organizationTemplates') if t['name'] == 'Harbour BRD (copy)')
    check('a copy has its own file and is a draft', copy['state'] == 'draft' and not copy.get('published') and copy['fileId'] != next(t for t in rows(page, 'organizationTemplates') if t['name'] == 'Harbour BRD')['fileId'])
    original = download(page, page.get_by_role('button', name='Original'))
    check('the original file comes back unchanged', open(original, 'rb').read() == open(FIX + 'harbour-brd.docx', 'rb').read())
    page.locator('label', has_text='Replace file').locator('input').set_input_files(FIX + 'harbour-brd-resaved.docx'); toast(page, 'The new file is in place'); page.wait_for_timeout(700)
    check('choices survive a new file', page.get_by_label('What fills 4. Business requirements').input_value() == 'requirements' and 'ten years' in next(t for t in rows(page, 'organizationTemplates') if t['id'] == copy['id'])['sections'][4]['guidance'])
    page.get_by_role('button', name='Publish', exact=True).click(); page.wait_for_timeout(600)
    here = page.url; go(page, '/templates', 700); page.get_by_role('link', name=re.compile('Harbour BRD Business')).first.click(); page.wait_for_timeout(700)
    page.get_by_role('button', name='Use by default').click(); toast(page, 'used by default'); page.wait_for_timeout(300)
    check('the default can be switched between two at the same level', page.get_by_role('button', name='Use by default').count() == 0)
    page.goto(here); page.wait_for_timeout(900)
    page.get_by_role('button', name='Stop using it').click(); page.get_by_role('dialog').get_by_role('button', name='Stop using it').click(); page.wait_for_timeout(700)
    check('it can be taken out of use', page.get_by_text('In use').count() == 0)
    page.get_by_role('button', name='Delete', exact=True).click(); page.get_by_role('dialog').get_by_role('button', name='Delete').click(); toast(page, 'Template deleted'); page.wait_for_timeout(500)
    files = {f['templateId'] for f in rows(page, 'templateFiles')}
    check('deleting removes its files too', copy['id'] not in files)
    go(page, '/templates?tab=teams', 700); page.get_by_role('button', name='Delete Payments').click(); page.get_by_role('dialog').get_by_role('button', name='Delete').click(); page.get_by_role('alert').wait_for()
    check('a team with templates is not deleted', 'still has a template' in page.get_by_role('alert').inner_text() and len(rows(page, 'teams')) == 1)


@section('Time saved')
def time_saved(page):
    go(page, '/time')
    for method, mins in [('By hand', '120'), ('By hand', '100'), ('By hand', '110'), ('With the app', '30'), ('With the app', '28')]:
        page.get_by_text(method, exact=True).first.click(); page.get_by_label('Minutes').fill(mins); page.get_by_role('button', name=re.compile('^(Save|Add)')).first.click(); page.wait_for_timeout(250)
    text = page.locator('main').inner_text()
    check('the comparison uses the median', '74% less time' in text, text[:600])
    check('too few timings carry a caution', 'before you rely on this' in text)
    page.get_by_role('button', name=re.compile('Start')).click(); page.wait_for_timeout(1300); page.reload(); page.wait_for_timeout(900)
    check('the timer survives a reload', page.get_by_text(re.compile(r'0:00:0[1-9]')).count() > 0, page.locator('main').inner_text()[:300])
    shot(page, 'time')
    page.get_by_role('button', name=re.compile('Stop')).click()


@section('AI usage and limit')
def usage(page):
    go(page, '/settings', 900)
    card = page.get_by_role('region', name='AI usage and limit')
    check('usage is counted', re.search(r'[1-9][\d,]* tokens in [1-9]\d* requests', card.inner_text()), card.inner_text()[:300])
    card.get_by_label('Monthly limit (tokens)').fill('100'); card.get_by_label('Input price per million').fill('0.3'); card.get_by_label('Output price per million').fill('2.5'); card.get_by_role('button', name='Save limit').click()
    page.wait_for_timeout(700)
    check('the card says the limit is reached', 'Limit reached' in card.inner_text())
    card.scroll_into_view_if_needed(); page.wait_for_timeout(900); shot(page, 'usage', False)
    n = len(requests())
    go(page, '/assistant'); page.get_by_label('Your question').fill('payment?'); page.get_by_label('Your question').press('Enter')
    page.get_by_role('alert').wait_for()
    check('AI calls stop at the limit', len(requests()) == n and 'limit' in page.get_by_role('alert').inner_text().lower(), page.get_by_role('alert').inner_text())
    go(page, '/settings', 700); card.get_by_label('Monthly limit (tokens)').fill(''); card.get_by_role('button', name='Save limit').click(); page.wait_for_timeout(400)


GH = {'sha': 'a' * 40}
def github_route(route):
    u = route.request.url
    ok = lambda b: route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(b))
    if route.request.method == 'OPTIONS': return route.fulfill(status=204, headers={'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*'})
    if '/git/trees/' in u: return ok({'tree': [{'path': p, 'type': 'blob'} for p in GH['files']], 'truncated': False})
    if '/commits?' in u: return ok([{'sha': GH['sha'], 'commit': {'message': 'Change the limit check\n\nbody', 'committer': {'date': '2026-12-20T00:00:00Z'}}}])
    if '/actions/runs' in u: return ok({'workflow_runs': [{'id': 9, 'name': 'CI', 'display_title': 'Fix', 'head_sha': 'b' * 40, 'head_branch': 'main', 'status': 'completed', 'conclusion': 'failure', 'html_url': 'https://github.com/o/r/actions/runs/9', 'created_at': '2026-12-21T00:00:00Z'}]})
    if '/repos/o/missing' in u: return route.fulfill(status=404, headers={'Access-Control-Allow-Origin': '*'}, body='{}')
    return ok({'full_name': 'o/r', 'default_branch': 'main', 'private': False})


@section('GitHub')
def github(page):
    comp = rows(page, 'technicalComponents')[0]
    GH['files'] = [f"db/{comp['name'].lower()}.sql", 'README.md']
    page.route('https://api.github.com/**', github_route)
    go(page, '/connections', 700)
    page.get_by_label('Repository').fill('https://github.com/o/missing'); page.get_by_role('button', name='Find matching files').click(); page.get_by_role('alert').wait_for()
    check('a missing repository is explained', 'private repository needs a token' in page.get_by_role('alert').inner_text())
    page.get_by_label('Repository').fill('https://github.com/o/r/tree/main'); page.get_by_role('button', name='Find matching files').click()
    page.get_by_role('region', name='Suggested matches').wait_for(); page.wait_for_timeout(300); shot(page, 'github-match')
    page.get_by_role('button', name=re.compile(r'^Link \d')).click(); page.wait_for_timeout(1000)
    check('the component is linked to its file', len(rows(page, 'codeLinks')) == 1 and rows(page, 'codeLinks')[0]['componentId'] == comp['id'], rows(page, 'codeLinks'))
    GH['sha'] = 'c' * 40
    page.get_by_role('button', name='Check for changes').click(); toast(page, '1 file changed since the last check')
    go(page, '/alerts', 1200)
    check('a code change raises an alert', page.get_by_text('Change the limit check').count() > 0 or any('code' in t.lower() for t in page.locator('main section h2').all_inner_texts()), page.locator('main section h2').all_inner_texts())
    go(page, f"/applications/{comp['applicationId']}/technical/{comp['id']}", 900)
    page.get_by_role('button', name='Documentation is right').click(); page.wait_for_timeout(500)
    check('marking it reviewed clears the flag', page.get_by_text('Up to date').count() == 1)
    page.get_by_role('heading', name='Code', exact=True).scroll_into_view_if_needed(); shot(page, 'component-code', False)
    go(page, '/connections', 700); page.get_by_role('button', name=re.compile('^Show b')).click(); page.get_by_label('Record against').select_option('p1'); page.get_by_role('button', name='Record', exact=True).click(); page.wait_for_timeout(500)
    check('a build is recorded against the project', any(r['source'] == 'github' and r['outcome'] == 'failed' for r in rows(page, 'testRuns')))
    shot(page, 'github')


@section('Company tools through the gateway')
def tools(page):
    go(page, '/connections?tab=tools', 700); shot(page, 'tools-empty')
    page.get_by_label('Gateway address').fill('http://localhost:8900/gateway'); page.get_by_label('Gateway token').fill('wrong-token-wrong-token-1234'); page.get_by_role('button', name='Connect').click()
    page.get_by_role('alert').wait_for(); check('a wrong token is refused', 'token' in page.get_by_role('alert').inner_text().lower(), page.get_by_role('alert').inner_text())
    page.get_by_label('Gateway token').fill('a-long-enough-gateway-token-1234'); page.get_by_role('button', name='Check again').click()
    page.get_by_role('region', name='Jira').get_by_text('Keys added').wait_for()
    sp = page.get_by_role('region', name='SharePoint').inner_text()
    check('tools without keys say so', 'Waiting for keys' in sp and 'SHAREPOINT_SITE_ID' in sp, sp)
    for t in ['Jira', 'Confluence', 'ServiceNow']:
        r = page.get_by_role('region', name=t); r.get_by_role('button', name='Test').click(); r.get_by_role('status').wait_for()
        check(f'{t} test passes', 'Working' in r.get_by_role('status').inner_text(), r.get_by_role('status').inner_text())
    page.get_by_role('button', name='Post a test message').click(); page.get_by_text('A test message was posted').wait_for(); shot(page, 'tools')
    check('no tool password reaches the browser', page.evaluate("()=>JSON.stringify(localStorage)").count('secret-') == 0)

    go(page, '/projects/p1?tab=requirements', 900)
    page.get_by_role('button', name='Bring in tickets').click(); dlg = page.get_by_role('dialog'); dlg.get_by_role('button', name='Search').click(); dlg.get_by_label(re.compile('Select all')).check(); page.wait_for_timeout(200); shot(page, 'tickets-in', False)
    dlg.get_by_role('button', name='Add 2 tickets').click(); toast(page, '1 requirement added as drafts, 1 defect added')
    check('a story becomes a requirement and a bug a defect', any(r['title'].startswith('Show the approval limit') and r['status'] == 'draft' for r in rows(page, 'requirements')) and any(d['title'].startswith('Payment saved twice') for d in rows(page, 'defects')))
    page.wait_for_timeout(600)
    page.get_by_role('button', name='Bring in tickets').click(); dlg.get_by_role('button', name='Search').click(); dlg.get_by_label(re.compile('Select all')).check(); dlg.get_by_role('button', name='Add 2 tickets').click(); toast(page, '2 already here')
    check('bringing them in twice adds nothing', len(rows(page, 'externalLinks')) == 2)
    page.wait_for_timeout(600)
    page.get_by_role('button', name='Bring in tickets').click(); dlg.get_by_label('From').select_option('servicenow'); dlg.get_by_role('button', name='Search').click(); dlg.get_by_label(re.compile('Select all')).check(); dlg.get_by_role('button', name='Add 1 ticket').click(); page.wait_for_timeout(800)
    check('an incident becomes a defect', any(d['title'] == 'Payment page is down' for d in rows(page, 'defects')))
    page.get_by_role('button', name='Create tickets').click(); page.wait_for_timeout(500); dlg.locator('summary').first.click(); page.wait_for_timeout(200); shot(page, 'tickets-out', False)
    check('the exact text is shown before sending', 'Acceptance criteria' in dlg.inner_text())
    dlg.get_by_role('button', name=re.compile(r'^Create \d')).click(); toast(page, re.compile('created in Jira'))
    made = [r for r in requests() if r.get('tool') == 'POST /rest/api/3/issue']
    check('only approved requirements are sent', len(made) == 2 and {m['body']['fields']['summary'] for m in made} == {'Hold large payments', 'Show the approver'}, made)
    page.wait_for_timeout(600)
    page.get_by_role('button', name='Create tickets').click(); page.wait_for_timeout(500)
    check('a requirement cannot be sent twice', dlg.get_by_role('button', name='Create 0 tickets').is_disabled())
    page.keyboard.press('Escape'); page.wait_for_timeout(500)
    page.get_by_role('button', name='Refresh tickets').click(); toast(page, re.compile('changed since the last check'))
    check('ticket status is followed', any(l['status'] == 'In Progress' for l in rows(page, 'externalLinks')))

    go(page, '/projects/p1?tab=notes', 900)
    page.get_by_role('button', name='Bring in documents').click(); dlg.get_by_role('button', name='Search').click(); dlg.get_by_label('Select all 1').check(); dlg.get_by_role('button', name='Add 1 document').click(); toast(page, '1 document added')
    check('a Confluence page becomes a meeting note', any(m['title'] == 'Payment policy' and 'above 5,000' in m['transcript'] for m in rows(page, 'meetings')))
    go(page, '/studio', 800); page.locator('main').get_by_label('Project').first.select_option('p1'); page.wait_for_timeout(800)
    page.get_by_role('button', name='Confluence').click(); page.wait_for_timeout(400); dlg.get_by_role('button', name='Publish').click(); toast(page, 'Published to Confluence')
    page.wait_for_timeout(500); page.get_by_role('button', name='Confluence').click(); page.wait_for_timeout(400); dlg.get_by_role('button', name='Update page').click(); toast(page, 'up to date')
    sent = [r['tool'].split()[0] for r in requests() if '/wiki/api/v2/pages' in r.get('tool', '') and r['tool'][:3] != 'GET']
    check('the second publish updates the same page', sent == ['POST', 'PUT'], sent)
    go(page, '/alerts', 900); page.get_by_role('button', name='Post to Teams').click(); toast(page, 'Posted to Teams')
    check('alerts are posted to Teams', sum(r.get('tool') == 'POST /hook' for r in requests()) == 2)
    go(page, '/assistant'); box = page.get_by_label('Your question')
    tickets = lambda: sum(r.get('tool') == 'POST /rest/api/3/issue' for r in requests())
    box.fill('Create a ticket for r1'); box.press('Enter'); page.get_by_text('already has ticket').wait_for(timeout=15000)
    check('the Assistant will not draft a second ticket for the same requirement', tickets() == 2)
    box.fill('Create a ticket for r2'); box.press('Enter'); page.get_by_text('I drafted the ticket').nth(1).wait_for(timeout=15000)
    check('the Assistant sends no ticket by itself', tickets() == 2)
    page.locator('article.card').last.get_by_role('button', name='Approve', exact=True).click(); page.get_by_text('Approved and saved').last.wait_for(); page.wait_for_timeout(400)
    check('the ticket is created once approved', tickets() == 3 and sum(l['entityId'] == 'r2' for l in rows(page, 'externalLinks')) == 1)

    page.evaluate("()=>{localStorage.setItem('eih.ai.provider','gemini')}"); go(page, '/connections?tab=tools'); page.reload(); page.get_by_label(re.compile('Send Gemini requests')).check(); page.wait_for_timeout(500)
    go(page, '/assistant'); page.reload(); page.wait_for_timeout(700); page.get_by_label('Your question').fill('payment?'); page.get_by_label('Your question').press('Enter'); page.get_by_text('Not offered').last.wait_for(timeout=20000)
    check('AI works with the key only on the server', any('generateContent' in r.get('tool', '') for r in requests()))
    go(page, '/connections?tab=tools'); page.wait_for_timeout(600); page.get_by_label(re.compile('Send Gemini requests')).uncheck(); page.evaluate("()=>localStorage.setItem('eih.ai.provider','openai')")


@section('Blueprints, history, backup')
def data(page):
    app = rows(page, 'applications')[0]
    go(page, f"/applications/{app['id']}", 800)
    with page.expect_download() as d:
        page.get_by_role('button', name='Save as blueprint').click()
    raw = open(d.value.path()).read()
    check('a blueprint leaves out people', not app['businessOwner'] or app['businessOwner'] not in raw)
    n = {s: len(rows(page, s)) for s in ['applications', 'screens', 'functionalities']}
    go(page, '/applications', 700); page.locator('label', has_text='Add blueprint').locator('input').set_input_files({'name': 'b.json', 'mimeType': 'application/json', 'buffer': raw.encode()}); page.get_by_text('was added from the blueprint').wait_for()
    apps = rows(page, 'applications')
    check('a blueprint adds a separate copy', len(apps) == n['applications'] + 1 and any(a['name'] == f"{app['name']} (2)" for a in apps) and len(rows(page, 'screens')) > n['screens'])
    page.locator('label', has_text='Add blueprint').locator('input').set_input_files({'name': 'b.json', 'mimeType': 'application/json', 'buffer': b'{"a":1}'}); page.get_by_text('not an application blueprint').wait_for(); check('a wrong file is refused', True)
    go(page, '/history', 900); page.get_by_label('Only changes made by the Assistant').check(); page.wait_for_timeout(500)
    check('history separates the Assistant from the person', 'Assistant' in page.locator('main').inner_text()); shot(page, 'history')
    go(page, '/settings', 900)
    with page.expect_download() as d:
        page.get_by_role('button', name=re.compile('Export|Download backup')).first.click()
    path = d.value.path(); backup = open(path).read()
    check('a backup holds the new records', all(k in backup for k in ['codeLinks', 'testRuns', 'externalLinks', 'agents']))
    check('a backup holds no keys', 'gateway-token' not in backup and 'secret-' not in backup)
    before = {s: len(rows(page, s)) for s in ['applications', 'requirements', 'defects', 'codeLinks', 'testRuns', 'externalLinks', 'agents', 'timings']}
    put(page, 'requirements', [req('extra', 'Extra', 'x', 'draft', [])])
    page.locator('input[type=file]').last.set_input_files(path); page.wait_for_timeout(1000)
    b = page.get_by_role('dialog').get_by_role('button', name=re.compile('Restore|Import|Replace')); (b.last if b.count() else page.get_by_role('button', name=re.compile('Restore|Replace')).last).click(); page.wait_for_timeout(2500)
    after = {s: len(rows(page, s)) for s in before}
    check('restoring a backup brings back exactly what it held', before == after, [before, after])


@section('Look: dark, phone, reduced motion, keyboard')
def look(page, browser_ctx):
    routes = {'dash': '/', 'alerts': '/alerts', 'assistant': '/assistant', 'defects': '/testing?tab=defects', 'release': '/testing?tab=release', 'time': '/time', 'github': '/connections', 'tools': '/connections?tab=tools', 'team': '/team', 'settings': '/settings', 'backlog': '/projects/p1?tab=requirements', 'templates': '/templates', 'rules': '/templates?tab=rules', 'studio': '/studio', 'tests': '/testing'}
    for t in rows(page, 'organizationTemplates')[:3]: routes[f"template-{t['kind']}"] = f"/templates/{t['id']}"
    page.get_by_role('button', name='Switch to dark theme').click()
    for n, r in routes.items(): go(page, r, 1100); shot(page, f'dark-{n}')
    page.set_viewport_size({'width': 390, 'height': 844})
    for n, r in routes.items():
        go(page, r, 1000)
        wide = page.evaluate("()=>{const m=document.getElementById('main');return Math.max(m.scrollWidth-m.clientWidth, document.documentElement.scrollWidth-innerWidth)}")
        check(f'phone: {n} fits the width', wide <= 1, f'{wide}px too wide'); shot(page, f'phone-{n}')
    page.set_viewport_size({'width': 1280, 'height': 900}); page.get_by_role('button', name='Switch to light theme').click()
    page.emulate_media(reduced_motion='reduce'); go(page, '/alerts', 50); page.get_by_role('heading', name='Alerts', exact=True).wait_for(); page.wait_for_timeout(300)
    check('reduced motion: content is there at once', page.evaluate("()=>[...document.querySelectorAll('[data-flip-id]')].every(e=>getComputedStyle(e).opacity==='1')"))
    page.emulate_media(reduced_motion='no-preference')
    go(page, '/', 600); page.keyboard.press('Control+j'); page.wait_for_timeout(700); check('Ctrl+J opens the Assistant', page.url.endswith('/assistant'))
    page.keyboard.press('Control+k'); page.wait_for_timeout(500); check('Ctrl+K opens search', page.get_by_role('dialog').count() == 1); page.keyboard.press('Escape')


with sync_playwright() as pw:
    shutil.rmtree(OUT + '/profile', ignore_errors=True)
    stand_ins()
    ctx = pw.chromium.launch_persistent_context(OUT + '/profile', executable_path='/usr/bin/google-chrome', headless=True, viewport={'width': 1280, 'height': 900}, accept_downloads=True, args=['--no-proxy-server'])
    page = watch(ctx.pages[0])
    page.set_default_timeout(12000)
    upgrade(page)
    page.evaluate("()=>{localStorage.setItem('eih.ai.provider','openai');localStorage.setItem('eih.ai.baseUrl.openai','http://localhost:8899/v1')}"); page.reload()
    parts = [pages, alerts, assistant, assistant_more, assistant_vision, testing, project, studio, templates, template_docs, template_tests, template_care, time_saved, usage, github, tools, data]
    # E2E_ONLY=templates,template_docs runs just those, after the sample data is loaded.
    only = os.environ.get('E2E_ONLY', '').split(',')
    for part in [p for p in parts if only == [''] or p.key in only]:
        part(page)
    look(page, ctx)
    ctx.close()
    finish()
