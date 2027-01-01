#!/usr/bin/env python3
"""Backco operator dashboard. Nginx authenticates all requests before proxying
to the private Unix socket. Browser input never selects a repository, command,
PM2 process or branch."""
from socketserver import ThreadingMixIn, UnixStreamServer
import json, os, random, re, shutil, string, subprocess, threading, time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler
from pathlib import Path

REPO = Path(os.environ.get('BACKCO_REPO_DIR') or Path(__file__).resolve().parents[2])
STATE = Path(os.environ.get('BACKCO_UPDATE_DIR') or '/var/lib/backco-update')
WEB = os.environ.get('BACKCO_WEB_DIR') or ''
SITE = ['frontend', 'backend', 'deploy']   # what the page may list changes to
STEPS = [('pull','Pull main from GitHub'), ('check','Check server code'), ('backup','Back up the live pages'),
         ('copy','Sync frontend with rsync'), ('restart','Restart backco-backend with PM2'),
         ('health','Verify the homepage and /demo'), ('rollback','Restore the previous version')]
ENDS = ('done', 'nothing', 'failed', 'rolled_back')
lock, last_check = threading.RLock(), {'at': 0, 'data': None}

class Stop(Exception):
    def __init__(self, status, message):
        super().__init__(message); self.status = status

def git(*args, wait=20):
    cmd, env, owner = ['git', '-C', str(REPO), *args], {**os.environ, 'GIT_TERMINAL_PROMPT': '0'}, REPO.owner()
    if os.geteuid() == 0 and owner != 'root':
        cmd = ['runuser', '-u', owner, '--', 'env', 'HOME=' + os.path.expanduser('~' + owner), *cmd]
    try: r = subprocess.run(cmd, capture_output=True, text=True, timeout=wait, env=env)
    except (subprocess.TimeoutExpired, OSError): return None
    return r.stdout.strip() if r.returncode == 0 else None

def available():
    if not (REPO / '.git').exists(): return 'This server does not run from a copy of the GitHub repository.'
    if not (REPO / 'deploy/update-site.sh').exists(): return 'The update script is not on this server yet.'
    if not WEB or not Path(WEB).is_dir(): return 'The live folder is not set up on this server.'
    return ''

def runs():
    try: return json.loads((STATE / 'runs.json').read_text())
    except (OSError, ValueError): return []

def save(rows):
    tmp = STATE / 'runs.json.tmp'; tmp.write_text(json.dumps(rows[:30])); tmp.replace(STATE / 'runs.json')

def commits(span, n=60):
    out = git('log', '--no-merges', '--format=%H%x09%s%x09%cI', f'--max-count={n}', span, '--', *SITE)
    if out is None: return None
    rows = [l.split('\t') for l in out.splitlines() if l.count('\t') == 2]
    return [{'short': c[:7], 'subject': s, 'date': d} for c, s, d in rows]

def read_run(run):
    try: text = (STATE / f'{run}.events').read_text()
    except OSError: return None
    steps = {k: {'key': k, 'label': l, 'state': 'waiting', 'note': ''} for k, l in STEPS}
    out, seen = {'run': run, 'state': 'running', 'from': '', 'to': '', 'message': ''}, 0
    for m in re.finditer(r'^E (\d+) (\w+) (\w+) ?(.*)$', text, re.M):
        seen, key, state, note = int(m[1]), m[2], m[3], m[4].strip()[:300]
        if key == 'run':
            if state == 'from': out['from'] = note
            elif state in ENDS: out.update({'state': state, 'finishedAt': seen, 'to' if state == 'done' else 'message': note})
        elif key in steps: steps[key].update(state=state, note='' if re.fullmatch('[0-9a-f]{40}', note) else note)
    if out['state'] == 'running' and seen and time.time() * 1000 - seen > 20 * 60000:
        out.update(state='failed', message='No word from the update for 20 minutes. Look at the log on the server.')
    out['steps'] = [s for s in steps.values() if s['state'] != 'waiting' or s['key'] != 'rollback']
    return out

def run_status(run):
    with lock:
        rows = runs(); row = next((r for r in rows if r['run'] == run), None)
        if not row: raise Stop(404, 'No such update.')
        live = read_run(run)
        if not live:
            if row['state'] == 'running' and time.time() * 1000 - row['startedAt'] >= 60000:
                row.update(state='failed', message='The update did not start. Check the private service log.')
                save(rows)
            return {**row, 'steps': []}
        if live['state'] != 'running' and row['state'] == 'running':
            row.update({k: live.get(k, '') for k in ('state', 'finishedAt', 'from', 'to', 'message')})
            if live['state'] == 'done' and live['from']: row['changes'] = [c['subject'] for c in commits(f"{live['from']}..{live['to']}") or []]
            save(rows)
        return {**row, **live}

def running():
    r = next(iter(runs()), None)
    if not r or r['state'] != 'running': return None
    live = read_run(r['run'])
    if not live:
        return r['run'] if run_status(r['run'])['state']=='running' else None
    if live['state'] == 'running': return r['run']
    run_status(r['run'])
    return None

def status():
    with lock:
        why, busy, cur = available(), running(), commits('HEAD', 1)
    return {'available': not why, 'reason': why, 'current': cur[0] if cur else None, 'running': busy,
            'steps': [{'key': k, 'label': l} for k, l in STEPS if k != 'rollback'],
            'runs': [{**r, 'from': r.get('from', '')[:7], 'to': r.get('to', '')[:7]} for r in runs()[:15]]}

def check():
    why = available()
    if why: raise Stop(409, why)
    with lock:
        if last_check['data'] and time.time() - last_check['at'] < 10: return last_check['data']
        if git('fetch', '--quiet', wait=45) is None: raise Stop(502, "GitHub couldn't be reached from the server.")
        waiting, total, ahead = commits('HEAD..@{u}'), git('rev-list', '--count', '--no-merges', 'HEAD..@{u}'), git('rev-list', '--count', '@{u}..HEAD')
        if waiting is None: raise Stop(502, "The changes waiting couldn't be listed.")
        try: live = (STATE / 'live-commit').read_text().strip()
        except OSError: live = ''
        data = {'pending': waiting, 'other': max(0, int(total or 0) - len(waiting)), 'serverAhead': int(ahead or 0), 'notLive': bool(live) and live != git('rev-parse', 'HEAD'), 'liveKnown': bool(live)}
        last_check.update(at=time.time(), data=data)
        return data

def lemro():
    """LEMRO's admin can press the same button. The key is the one the website already has in backend/.env, read here and never printed."""
    import lemro_agent
    def look(fetch):
        d = check() if fetch else {'pending': [], 'other': 0, 'notLive': False, 'liveKnown': True}
        return {'current': next(iter(commits('HEAD', 1) or []), None), 'pending': d['pending'], 'other': d['other'], 'behind': bool(d['pending'] or d['other'] or d['notLive'] or not d['liveKnown'])}
    while True:
        pair = lemro_agent.key_from(REPO / 'backend/.env')
        if pair: lemro_agent.listen(*pair, STATE, look, lambda: start()['run'], run_status, os.environ.get('BACKCO_LEMRO_URL') or lemro_agent.LEMRO)
        time.sleep(60)

def start():
    why = available()
    if why: raise Stop(409, why)
    with lock:
        if running(): raise Stop(409, 'An update is already running.')
        run = datetime.now(timezone.utc).strftime('u%Y%m%d%H%M%S-') + ''.join(random.choices(string.ascii_lowercase, k=6))
        # A copy, so a pull that changes the script can't change it while it runs.
        copy = STATE / 'running-update.sh'; fresh = STATE / f'{run}.new'
        shutil.copyfile(REPO / 'deploy/update-site.sh', fresh); fresh.chmod(0o700); fresh.replace(copy)
        rows = runs(); rows.insert(0, {'run': run, 'startedAt': int(time.time() * 1000), 'state': 'running', 'from': '', 'to': '', 'message': '', 'changes': []}); save(rows)
        last_check['data'] = None
        env = {**os.environ, 'BACKCO_REPO_DIR': str(REPO), 'BACKCO_WEB_DIR': WEB, 'BACKCO_UPDATE_DIR': str(STATE), 'BACKCO_UPDATE_RUN': run}
        with open(STATE / f'{run}.log', 'ab') as log:
            p = subprocess.Popen(['bash', str(copy)], stdin=subprocess.DEVNULL, stdout=log, stderr=log, start_new_session=True, env=env)
        threading.Thread(target=p.wait, daemon=True).start()
    return {'run': run}

class Handler(BaseHTTPRequestHandler):
    server_version, sys_version = 'backco', ''
    def log_message(self, *a): pass
    def out(self, code, body, kind='application/json'):
        b = body if isinstance(body, bytes) else json.dumps(body).encode()
        self.send_response(code)
        for k, v in (('Content-Type', kind), ('Content-Length', str(len(b))), ('Cache-Control', 'no-store'), ('X-Robots-Tag', 'noindex, nofollow'), ('X-Frame-Options', 'DENY'), ('X-Content-Type-Options', 'nosniff')): self.send_header(k, v)
        self.end_headers()
        if self.command != 'HEAD': self.wfile.write(b)
    def answer(self, routes):
        try:
            path, get = self.path.split('?')[0].rstrip('/'), self.command in ('GET', 'HEAD')
            if get and path == '/update': return self.out(200, (REPO / 'backend/update/index.html').read_bytes(), 'text/html; charset=utf-8')
            m = re.fullmatch(r'/api/update/run/([A-Za-z0-9-]{6,60})', path)
            if get and m: return self.out(200, run_status(m[1]))
            if path not in routes: raise Stop(404, 'Not found.')
            # Another website can't press the button for a visitor: browsers won't let it add this header.
            if not get and (self.headers.get('X-Backco-Update') != '1' or
                            self.headers.get('Origin') != 'https://backco.us'): raise Stop(403, 'Use the page at /update.')
            self.out(200, routes[path]())
        except Stop as e: self.out(e.status, {'message': str(e)})
        except Exception as e:
            print('error:', repr(e), flush=True); self.out(500, {'message': 'The updater hit a problem. Its log is on the server.'})
    def do_GET(self): self.answer({'/api/update': status})
    do_HEAD = do_GET
    def do_POST(self): self.answer({'/api/update/check': check, '/api/update/run': start})

if __name__ == '__main__':
    STATE.mkdir(parents=True, exist_ok=True, mode=0o700)
    class Server(ThreadingMixIn, UnixStreamServer):
        daemon_threads = True
    sock = Path(os.environ.get('BACKCO_UPDATE_SOCKET','/run/backco-update/service.sock'))
    sock.unlink(missing_ok=True)
    with Server(str(sock), Handler) as service:
        sock.chmod(0o660)
        threading.Thread(target=lemro, daemon=True).start()
        service.serve_forever()
