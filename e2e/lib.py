"""Shared helpers for the browser test."""
import json, os, re, shutil, subprocess, sys, time, traceback, urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.environ.get('E2E_OUT', '/tmp/e2e-out')
URL = 'http://localhost:4600/'
LOG = '/tmp/e2e-requests.jsonl'
os.environ['NO_PROXY'] = os.environ['no_proxy'] = 'localhost,127.0.0.1'
os.makedirs(OUT, exist_ok=True)
results = []
errors = []
procs = []


def serve(folder):
    p = subprocess.Popen(['node_modules/.bin/vite', 'preview', '--outDir', folder, '--port', '4600', '--strictPort', '--host', 'localhost'], stdout=subprocess.DEVNULL, stderr=subprocess.STDOUT, cwd=REPO)
    procs.append(p)
    for _ in range(100):
        try:
            urllib.request.urlopen(URL)
            return p
        except Exception:
            time.sleep(0.2)
    raise SystemExit('The app did not start.')


def stand_ins():
    p = subprocess.Popen(['node', 'e2e/stand-ins.mjs'], stdout=subprocess.PIPE, stderr=open(OUT + '/stand-ins.log', 'w'), cwd=REPO, text=True)
    procs.append(p)
    if p.stdout.readline().strip() != 'ready':
        raise SystemExit('The stand-ins did not start: see ' + OUT + '/stand-ins.log')


def check(name, ok, detail=''):
    results.append((name, bool(ok), str(detail)))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{detail}]' if detail and not ok else ''), flush=True)


def section(title):
    """Runs a block of checks; a crash fails that block and the rest carries on."""
    def wrap(fn):
        def run(*a, **k):
            print(f'\n== {title}', flush=True)
            try:
                return fn(*a, **k)
            except Exception as e:
                line = [f for f in traceback.extract_tb(e.__traceback__) if f.filename.startswith(REPO)][-1]
                check(f'{title}: finished without stopping', False, f'line {line.lineno} `{line.line[:110]}`: {str(e)[:400]}')
        run.key = fn.__name__
        return run
    return wrap


IGNORE = re.compile(r'Failed to load resource|net::ERR_|ERR_INTERNET')
def watch(page, who=''):
    page.on('console', lambda m: errors.append(f'{who}{m.text[:300]}') if m.type == 'error' and not IGNORE.search(m.text) else None)
    page.on('pageerror', lambda e: errors.append(f'{who}PAGEERROR {str(e)[:300]}'))
    page.on('dialog', lambda d: (errors.append(f'{who}DIALOG {d.message}'), d.dismiss()))
    return page


OPEN = "new Promise((res,rej)=>{const o=indexedDB.open('eih');o.onerror=()=>rej(o.error);o.onsuccess=()=>{const d=o.result;"
def rows(page, store):
    return page.evaluate(f"(s)=>{OPEN}const q=d.transaction(s).objectStore(s).getAll();q.onsuccess=()=>{{d.close();res(q.result)}}}}}})", store)
def put(page, store, items):
    page.evaluate(f"([s,xs])=>{OPEN}const t=d.transaction(s,'readwrite');xs.forEach(x=>t.objectStore(s).put(x));t.oncomplete=()=>{{d.close();res()}};t.onerror=()=>rej(t.error)}}}})", [store, items])
def drop(page, store, id):
    page.evaluate(f"([s,i])=>{OPEN}const t=d.transaction(s,'readwrite');t.objectStore(s).delete(i);t.oncomplete=()=>{{d.close();res()}}}}}})", [store, id])
def requests():
    return [json.loads(l) for l in open(LOG)]
def go(page, route, ms=700):
    page.goto(URL + '#' + route)
    page.wait_for_timeout(ms)
def shot(page, name, full=True):
    page.screenshot(path=f'{OUT}/{name}.png', full_page=full)
def wait(page, fn, ms=8000):
    end = time.time() + ms / 1000
    while time.time() < end:
        v = fn()
        if v:
            return v
        page.wait_for_timeout(150)
    return fn()
def toast(page, text):
    page.get_by_text(text).first.wait_for(timeout=8000)


def finish():
    for p in procs:
        p.terminate()
    check('no errors in the browser console', not errors, ' | '.join(dict.fromkeys(errors))[:1500])
    bad = [r for r in results if not r[1]]
    json.dump(results, open(OUT + '/results.json', 'w'), indent=1)
    print(f'\n{len(results) - len(bad)} of {len(results)} checks passed')
    for n, _, d in bad:
        print('  FAILED:', n, d)
    sys.exit(1 if bad else 0)
