#!/usr/bin/env python3
"""The helper on a website's own server, so LEMRO can update the website with a button.

It asks LEMRO, with the website's key, whether there's anything to do. Nothing listens for visitors, and LEMRO can't send it a command:
the only things it knows how to do are look at GitHub and run this server's own update. Python's standard library only.

On a server set up with setup.sh it runs by itself: python3 lemro_agent.py /etc/lemro-site.conf
A website with an updater of its own imports listen() instead and hands it the same three functions."""
import json, os, re, subprocess, sys, threading, time, urllib.error, urllib.request
from pathlib import Path

LEMRO = 'https://lemro.us'
ENDS = ('done', 'nothing', 'failed', 'rolled_back')

def listen(key, target, state, look, start, status, lemro=LEMRO, once=False):
    """look() says what's waiting on GitHub, start() begins the update and answers its id, status(id) says how it's going. `state` is a
    folder only root can read: an update can restart this very program, and then it picks up reporting where it was."""
    note = Path(state) / 'lemro-job.json'
    def call(body=None):
        r = urllib.request.Request(lemro + '/api/v1/update', method='POST' if body else 'GET', data=json.dumps(body).encode() if body else None, headers={'Authorization': 'Bearer ' + key, 'X-Lemro-Target': target, 'Content-Type': 'application/json', 'User-Agent': 'lemro-agent'})
        with urllib.request.urlopen(r, timeout=45) as x: return json.loads(x.read())
    def tell(job, d, tries=30):
        for i in range(tries):
            try: return call({'job': job, **d})
            except (OSError, ValueError) as e:
                if isinstance(e, urllib.error.HTTPError) and e.code < 500 and e.code != 429: return None
                time.sleep(min(2 + i, 10))          # LEMRO itself may be restarting
    def follow(job, run):
        was = None
        while True:
            d = status(run); d = {k: d.get(k) or ([] if k in ('steps', 'changes') else '') for k in ('state', 'message', 'steps', 'changes')}
            if d != was: tell(job, d, 30 if d['state'] in ENDS else 1); was = d
            if d['state'] in ENDS: note.unlink(missing_ok=True); tell(None, {'current': look(False)['current']}, 1); return
            time.sleep(1)
    def work(j):
        # LEMRO has to say this press still counts. One that was closed in the meantime, or can't be confirmed, never runs.
        if not (tell(j['id'], {'state': 'running'}, 3) or {}).get('ok'): return
        if j['kind'] == 'check':
            try: d = look(True); tell(j['id'], {'state': 'done', **d})
            except Exception as e: tell(j['id'], {'state': 'failed', 'message': str(e)[:200]})
        elif j['kind'] == 'run':
            try: run = start()
            except Exception as e: tell(j['id'], {'state': 'failed', 'message': str(e)[:200]}); return
            note.write_text(json.dumps({'job': j['id'], 'run': run})); follow(j['id'], run)
    try: d = json.loads(note.read_text())
    except (OSError, ValueError): d = None
    if d:
        try: follow(d['job'], d['run'])
        except Exception as e: print('lemro:', repr(e), flush=True); note.unlink(missing_ok=True)
    try: tell(None, {'current': look(False)['current']}, 1)
    except Exception as e: print('lemro:', repr(e), flush=True)
    rest = 5
    while True:
        try:
            at = time.time(); j = call()['job']; rest = 5
            if j: work(j)
            elif once: return
            elif time.time() - at < 2: time.sleep(3)            # another copy of this is asking too
        except Exception as e:
            # Never the key, only what went wrong.
            print('lemro:', f'HTTP {e.code}' if isinstance(e, urllib.error.HTTPError) else type(e).__name__, flush=True)
            if isinstance(e, urllib.error.HTTPError) and e.code in (401, 403): return          # the key was changed or turned off: the caller reads it again in a while
            time.sleep(rest); rest = min(rest * 2, 120)
            if once: return

def key_from(f):
    """LEMRO_WEBSITE_KEY and LEMRO_WEBSITE_TARGET out of a settings file, the way the website's own server reads them."""
    out = {}
    try: lines = Path(f).read_text().splitlines()
    except OSError: return None
    for l in lines:
        m = re.fullmatch(r'\s*(?:export\s+)?(LEMRO_WEBSITE_KEY|LEMRO_WEBSITE_TARGET)\s*=\s*(.*?)\s*', l)
        if m: out[m[1]] = m[2].strip('"\'')
    k, t = out.get('LEMRO_WEBSITE_KEY', ''), out.get('LEMRO_WEBSITE_TARGET', '')
    return (k, t) if re.fullmatch(r'lemro_[A-Za-z0-9_-]+', k) and re.fullmatch(r'site-[0-9a-f]{12}', t) else None

# ---- a website that has no updater of its own
STEPS = [('pull', 'Bring in the changes from GitHub'), ('build', 'Get the website ready'), ('restart', 'Restart the website'), ('health', 'Check the website answers'), ('rollback', 'Put the version before back')]
def main(conf):
    c = dict(l.split('=', 1) for l in Path(conf).read_text().splitlines() if '=' in l); repo, state = Path(c['REPO']), Path(c.get('STATE') or '/var/lib/lemro-site'); state.mkdir(parents=True, exist_ok=True, mode=0o700)
    def git(*a, wait=60):
        owner = repo.owner(); cmd = ['git', '-C', str(repo), *a]
        if os.geteuid() == 0 and owner != 'root': cmd = ['runuser', '-u', owner, '--', 'env', 'HOME=' + os.path.expanduser('~' + owner), 'GIT_TERMINAL_PROMPT=0', *cmd]
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=wait, env={**os.environ, 'GIT_TERMINAL_PROMPT': '0'}); return r.stdout.strip() if r.returncode == 0 else None
    def commits(span, n): return [dict(zip(('short', 'subject', 'date'), l.split('\t'))) for l in (git('log', '--no-merges', '--format=%h%x09%s%x09%cI', f'--max-count={n}', span) or '').splitlines() if l.count('\t') == 2]
    def look(fetch):
        if fetch and git('fetch', '--quiet') is None: raise RuntimeError('GitHub couldn’t be reached from the website’s server.')
        p = commits('HEAD..@{u}', 60); return {'current': next(iter(commits('HEAD', 1)), None), 'pending': p, 'other': 0, 'behind': bool(p)}
    def start():
        run = time.strftime('r%Y%m%d%H%M%S')
        with open(state / f'{run}.log', 'ab') as log: p = subprocess.Popen(['bash', str(Path(__file__).resolve().parent / 'update.sh')], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, env={**os.environ, **{k: c.get(k, '') for k in ('REPO', 'PM2_APP', 'HEALTH')}, 'STATE': str(state), 'RUN': run})
        threading.Thread(target=p.wait, daemon=True).start(); return run
    def status(run):
        try: text = (state / f'{run}.events').read_text()
        except OSError: text = ''
        steps, out = {}, {'state': 'running', 'message': '', 'changes': []}
        for at, k, s, n in re.findall(r'^E (\d+) (\w+) (\w+) ?(.*)$', text, re.M):
            if k == 'run': out.update(state=s, **({'changes': [x['subject'] for x in commits(n, 60)]} if s == 'done' else {'message': n})) if s in ENDS else None
            else: steps[k] = {'key': k, 'label': dict(STEPS).get(k, k), 'state': s, 'note': n}
        began = time.mktime(time.strptime(run, 'r%Y%m%d%H%M%S')); last = max([int(x) for x in re.findall(r'^E (\d+)', text, re.M)], default=int(began))
        if out['state'] == 'running' and time.time() - last > 900: out.update(state='failed', message='The update stopped without saying why. Its log is on the website’s server.')
        return {**out, 'steps': list(steps.values())}
    print('Listening to LEMRO for', repo, flush=True)
    while True:
        pair = key_from(conf)
        if pair: listen(*pair, state, look, start, status, c.get('LEMRO') or LEMRO)
        else: print('The key or the target in', conf, 'isn’t right. Run setup.sh again.', flush=True)
        time.sleep(60)
if __name__ == '__main__': main(sys.argv[1])
