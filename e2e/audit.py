"""Accessibility (axe) and smoothness on every page. Usage: python3 e2e/audit.py path/to/axe.min.js"""
from lib import *
from playwright.sync_api import sync_playwright
AXE = open(sys.argv[1]).read()

with sync_playwright() as pw:
    serve('dist')
    b = pw.chromium.launch(executable_path='/usr/bin/google-chrome', headless=True, args=['--no-proxy-server'])
    # The page's own security policy blocks injected scripts, so the checker needs it lifted here.
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, bypass_csp=True)
    page = watch(ctx.new_page())
    go(page, '/applications'); page.get_by_role('button', name='Load sample data').click(); page.wait_for_timeout(2500)
    a = rows(page, 'applications')[0]['id']; s = rows(page, 'screens')[0]; c = rows(page, 'technicalComponents')[0]
    t = '2026-12-01T00:00:00Z'; k = {'createdAt': t, 'updatedAt': t}
    put(page, 'projects', [{'id': 'p1', **k, 'name': 'Controls', 'description': '', 'status': 'active', 'priority': 'high', 'owner': '', 'sponsor': '', 'targetDate': '', 'applicationIds': [a], 'moduleIds': [], 'functionalityIds': [], 'notes': []}])
    put(page, 'requirements', [{'id': 'r1', **k, 'projectId': 'p1', 'kind': 'functional', 'title': 'Hold payments', 'description': 'd', 'acceptanceCriteria': ['x'], 'status': 'approved', 'functionalityIds': [], 'priority': 'high'}])
    put(page, 'testCases', [{'id': 't1', **k, 'projectId': 'p1', 'requirementIds': ['r1'], 'level': 'sit', 'scenario': 'S', 'steps': ['a'], 'expectedResult': 'e', 'status': 'failed', 'priority': 'high'}])
    put(page, 'defects', [{'id': 'd1', **k, 'projectId': 'p1', 'title': 'D', 'description': 'd', 'severity': 'critical', 'priority': 'high', 'status': 'open', 'technicalComponentIds': [], 'screenshots': []}])
    put(page, 'timings', [{'id': 'x1', **k, 'activity': 'Impact analysis', 'method': 'manual', 'minutes': 60, 'note': ''}])
    sec = lambda i, title, src, **x: {'id': f's{i}', 'level': 1, 'title': title, 'guidance': 'Say why', 'source': src, 'required': False, 'columns': [], **x}
    tpl = lambda i, kind, state, **x: {'id': i, **k, 'name': f'Our {kind}', 'kind': kind, 'scope': 'organisation', 'scopeId': '', 'state': state, 'sections': [], 'columns': [], 'notes': ['A note'], **x}
    put(page, 'teams', [{'id': 'tm', **k, 'name': 'Payments', 'description': ''}])
    put(page, 'organizationTemplates', [tpl('tpl', 'brd', 'pending', submittedBy='ed@x.com', sections=[sec(1, 'Purpose', 'ai'), sec(2, 'Needs', 'requirements', columns=[{'title': 'ID', 'field': 'code'}])]), tpl('tests', 'testcases', 'draft', reviewNote='Add a status column', columns=[{'title': 'Scenario', 'field': 'scenario'}, {'title': 'Data', 'field': 'custom'}])])
    routes = ['/', '/applications', '/applications/catalog', f'/applications/{a}', f"/applications/{s['applicationId']}/screens/{s['id']}", f"/applications/{c['applicationId']}/technical/{c['id']}", '/knowledge-graph', '/knowledge-graph/flows', '/projects', '/projects/p1', '/projects/p1?tab=notes', '/projects/p1?tab=requirements', '/projects/p1?tab=deliverables', '/studio',
              '/templates', '/templates?tab=teams', '/templates?tab=rules', '/templates/tpl', '/templates/tests',
              '/testing', '/testing?tab=rtm', '/testing?tab=defects', '/testing?tab=release', '/assistant', '/alerts', '/time', '/history', '/connections', '/connections?tab=tools', '/team', '/settings']
    page.reload(); page.wait_for_timeout(500); page.evaluate(AXE)
    for theme in ['light', 'dark']:
        if theme == 'dark': page.get_by_role('button', name='Switch to dark theme').click()
        for r in routes:
            go(page, r, 1300)
            if r == '/templates/tpl': page.get_by_role('button', name='Open Needs').click(); page.wait_for_timeout(300)
            v = page.evaluate("()=>axe.run(document,{runOnly:['wcag2a','wcag2aa','wcag21aa']}).then(r=>r.violations.map(v=>[v.id,v.impact,v.nodes.length,v.nodes.slice(0,2).map(n=>n.target.join(' ')+' :: '+(n.any[0]?.message||'').slice(0,140))]))")
            check(f'{theme} {re.sub("[0-9a-f-]{36}", "…", r)}: no accessibility problems', not v, v)
    page.get_by_role('button', name='Switch to light theme').click()
    page.get_by_role('link', name='Alerts', exact=True).first.click()
    seen = page.evaluate("()=>new Promise(r=>{const o=[];const t0=performance.now();const s=()=>{const e=document.querySelector('main h1');let p=1;for(let n=e;n;n=n.parentElement)p*=+getComputedStyle(n).opacity;o.push(e?p:0);performance.now()-t0<900?requestAnimationFrame(s):r(o)};s()})")
    check('a page fades in and settles', any(0 < x < 1 for x in seen) and seen[-1] == 1, seen[::6])
    # Frame times while moving between pages.
    page.evaluate("()=>{window.__f=[];let l=performance.now();const t=n=>{window.__f.push(n-l);l=n;requestAnimationFrame(t)};requestAnimationFrame(t)}")
    for _ in range(2):
        for r in ['Dashboard', 'Alerts', 'Assistant', 'Time saved', 'Connections', 'Team', 'Applications']:
            page.get_by_role('link', name=r, exact=True).first.click(); page.wait_for_timeout(700)
    f = sorted(page.evaluate('()=>window.__f')); slow = sum(x > 50 for x in f)
    check('page changes stay smooth (under 3% of frames over 50 ms)', slow / len(f) < 0.03, f'{slow} of {len(f)}, worst {f[-1]:.0f} ms')
    print(f'frames {len(f)}, median {f[len(f)//2]:.1f} ms, 95th {f[int(len(f)*.95)]:.1f} ms, worst {f[-1]:.0f} ms')
    b.close(); finish()
