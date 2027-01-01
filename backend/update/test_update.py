"""Test the operator API against a disposable local Git origin. No server credentials."""
from pathlib import Path
from tempfile import TemporaryDirectory
import json, os, shutil, subprocess, threading, time, unittest, socket
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE = Path(__file__).resolve().parents[2]

def run(*args, cwd=None):
    return subprocess.check_output(args, cwd=cwd, stderr=subprocess.STDOUT, text=True).strip()

class Update(unittest.TestCase):
    ENV, LEMRO = 'FIXTURE=only', 'http://127.0.0.1:9'
    def setUp(self):
        work = TemporaryDirectory()
        self.addCleanup(work.cleanup)
        root = self.root = Path(work.name)
        self.bin = root/'bin'
        self.bin.mkdir()
        self.remote, self.repo, self.web = root/'origin', root/'repo', root/'live'
        self.state = root/'state'
        self.socket = root/'service.sock'
        self.remote.mkdir()
        for folder in ('backend/update','deploy','frontend/update','frontend/home','frontend/admin'):
            (self.remote/folder).mkdir(parents=True)
        for name in ('backend/update/server.py','backend/update/lemro_agent.py','backend/update/index.html','deploy/update-site.sh','frontend/update/index.html'):
            shutil.copyfile(BASE/name, self.remote/name)
        (self.remote/'backend/server.js').write_text('console.log("hello")')
        (self.remote/'frontend/admin/index.html').write_text('admin')
        (self.remote/'frontend/home/index.html').write_text('first')
        run('git','init','-q','-b','main',cwd=self.remote)
        self.commit('initial release')
        run('git','clone','-q',str(self.remote),str(self.repo))
        shutil.copytree(self.repo/'frontend', self.web)
        (self.web/'local-image.jpg').write_text('owner photo')
        (self.repo/'backend/.env').write_text(self.ENV)
        self.tool('pm2','echo "$@" >> "$BACKCO_UPDATE_DIR/pm.log"')
        self.tool('curl','''if grep -q 'broken' "$BACKCO_WEB_DIR/home/index.html"; then exit 1; fi
printf '200' ''')
        self.tool('sleep','exit 0')
        if not shutil.which('rsync'):
            self.tool('rsync','cp -a "${@: -2:1}." "${@: -1}"')
        env = {**os.environ, 'PATH': str(self.bin)+':'+os.environ['PATH'],
               'BACKCO_REPO_DIR':str(self.repo),'BACKCO_WEB_DIR':str(self.web),
               'BACKCO_LEMRO_URL':self.LEMRO,'no_proxy':'127.0.0.1','BACKCO_UPDATE_DIR':str(self.state),'BACKCO_UPDATE_SOCKET':str(self.socket)}
        try:
            with socket.socket(socket.AF_UNIX): pass
            self.client=['curl','--noproxy','*','--unix-socket',str(self.socket)]
            self.base='http://localhost'
            server=subprocess.Popen(['python3','-B',self.repo/'backend/update/server.py'],env=env)
        except PermissionError:
            # Some CI environments only allow loopback TCP. Use the same request
            # handler in this test process's child, without changing the deployed listener.
            command = ('from server import Handler, STATE, os, Path; from http.server import ThreadingHTTPServer; '
                       'STATE.mkdir(); s=ThreadingHTTPServer(("127.0.0.1",0), Handler); '
                       'Path(os.environ["BACKCO_UPDATE_SOCKET"]).write_text(str(s.server_port)); s.serve_forever()')
            server=subprocess.Popen(['python3','-B','-c',command],env=env,cwd=self.repo/'backend/update')
            self.client=['curl','--noproxy','*']
            self.base=''
        self.addCleanup(server.wait,5)
        self.addCleanup(server.terminate)
        for _ in range(100):
            if self.socket.exists():break
            time.sleep(.03)
        self.assertTrue(self.socket.exists())
        if not self.base:self.base='http://127.0.0.1:'+self.socket.read_text()
    def tool(self,name,body):
        file = self.bin/name
        file.write_text('#!/usr/bin/env bash\nset -eu\n'+body+'\n')
        file.chmod(0o700)
    def commit(self,message):
        run('git','add','.',cwd=self.remote)
        run('git','-c','user.name=Fixture','-c','user.email=dev@example.invalid','commit','-qm',message,cwd=self.remote)
    def api(self,path='',post=False,origin='https://backco.us',status=200):
        args=self.client+['-sS','--max-time','10','-w','%{http_code}']
        if post:args += ['-X','POST','-H','X-Backco-Update: 1','-H','Origin: '+origin]
        result=run(*args,self.base+'/api/update'+path)
        self.assertEqual(int(result[-3:]),status,result[:180])
        return json.loads(result[:-3])
    def deploy(self,state):
        tag=self.api('/run',True)['run']
        for _ in range(240):
            done=self.api('/run/'+tag)
            if done['state']!='running':break
            time.sleep(.05)
        self.assertEqual(done['state'],state,(done,(self.state/(tag+'.log')).read_text()[-300:]))
        return done
    def test_rollout_and_recovery(self):
        self.assertTrue(self.api()['available'])
        self.api('/run',True,'https://unrelated.example',403)
        self.api('/run',False,status=404)
        for path in ('/update', '/update/'):
            self.assertIn('Update Backco',run(*self.client,'-fsS',self.base+path))
        public = (self.web/'update/index.html').read_text()
        self.assertIn('Updater unavailable', public)
        self.assertNotIn('/api/update', public)
        self.assertNotIn('<button', public)
        (self.remote/'frontend/home/index.html').write_text('release two')
        self.commit('site update')
        self.assertEqual(self.api('/check',True)['pending'][0]['subject'],'site update')
        result=self.deploy('done')
        self.assertEqual((self.web/'home/index.html').read_text(),'release two')
        self.assertIn('restart backco-backend --update-env',(self.state/'pm.log').read_text())
        ok = run('git','rev-parse','HEAD',cwd=self.repo)
        (self.remote/'frontend/home/index.html').write_text('broken release')
        (self.remote/'frontend/new.js').write_text('new')
        self.commit('bad deployment')
        self.deploy('rolled_back')
        self.assertEqual((self.web/'home/index.html').read_text(),'release two')
        self.assertFalse((self.web/'new.js').exists())
        self.assertEqual((self.web/'local-image.jpg').read_text(),'owner photo')
        self.assertEqual((self.repo/'backend/.env').read_text(),'FIXTURE=only')
        self.assertEqual(run('git','rev-parse','HEAD',cwd=self.repo),ok)
        (self.remote/'backend/server.js').write_text('bad syntax !!!')
        self.commit('bad JavaScript')
        self.deploy('failed')
        self.assertEqual(run('git','rev-parse','HEAD',cwd=self.repo),ok)
        (self.repo/'backend/server.js').write_text('local edit')
        blocked=self.deploy('failed')
        self.assertIn('backend/server.js', blocked['message'])
        self.assertNotIn('local edit', blocked['message'])
        self.assertEqual((self.repo/'backend/server.js').read_text(),'local edit')
    def test_staged_package_edit_is_preserved(self):
        manifest = self.repo/'backend/package.json'
        manifest.write_text('{"dependencies":{"pdfkit":"^0.18.0"}}')
        run('git','add','backend/package.json',cwd=self.repo)
        stopped=self.deploy('failed')
        self.assertIn('backend/package.json',stopped['message'])
        self.assertNotIn('pdfkit',stopped['message'])
        self.assertEqual(run('git','show',':backend/package.json',cwd=self.repo),manifest.read_text())
        self.assertFalse((self.state/'pm.log').exists())
    def test_missing_invoice_dependency_stops_before_publish(self):
        (self.remote/'backend/routes').mkdir()
        (self.remote/'backend/routes/invoices.js').write_text("require('./missing-invoice-module')")
        self.commit('incomplete release')
        stopped=self.deploy('failed')
        self.assertIn('invoice route',stopped['message'])
        self.assertFalse((self.repo/'backend/routes').exists())
        self.assertNotIn('restart', (self.state/'pm.log').read_text())
    def test_nginx_matching(self):
        d=self.root/'sites-enabled'
        d.mkdir()
        f=d/'two'
        source='server { server_name backco.us; root /var/www/backco; location /demo { proxy_pass http://localhost:3000; } }\nserver { server_name unrelated.example; root /var/www/other; }'
        f.write_text(source)
        prefix=['python3',str(BASE/'deploy/nginx_site.py'),str(self.root),'backco.us','/etc/nginx/snippets/backco-update.conf']
        for _ in range(2): self.assertTrue(run(*prefix,'add').endswith('/var/www/backco'))
        self.assertEqual(f.read_text().count('include '),1)
        run(*prefix,'off')
        self.assertEqual(f.read_text(),source)

class FromLemro(Update):
    """The same button, pressed in LEMRO's admin: this server asks a stand-in LEMRO for work and says how it went."""
    ENV = 'FIXTURE=only\nLEMRO_WEBSITE_TARGET=site-0123456789ab\nLEMRO_WEBSITE_KEY="lemro_fixture_key"'
    test_rollout_and_recovery = test_staged_package_edit_is_preserved = test_missing_invoice_dependency_stops_before_publish = test_nginx_matching = None
    def setUp(self):
        self.jobs, self.told, test = [], [], self
        class Lemro(BaseHTTPRequestHandler):
            def reply(self, d): b = json.dumps(d).encode(); self.send_response(200); self.send_header('Content-Length', str(len(b))); self.end_headers(); self.wfile.write(b)
            def do_GET(self): test.asked = (self.path, self.headers['Authorization'], self.headers['X-Lemro-Target']); time.sleep(.1); self.reply({'job': test.jobs.pop(0) if test.jobs else None})
            def do_POST(self): test.told.append(json.loads(self.rfile.read(int(self.headers['Content-Length'])))); self.reply({'ok': True})
            def log_message(self, *a): pass
        s = ThreadingHTTPServer(('127.0.0.1', 0), Lemro); threading.Thread(target=s.serve_forever, daemon=True).start()
        self.addCleanup(s.server_close); self.addCleanup(s.shutdown); self.LEMRO = f'http://127.0.0.1:{s.server_port}'; super().setUp()
    def until(self, job, states):
        for _ in range(300):
            d = next((x for x in self.told if x.get('job') == job and x['state'] in states), None)
            if d: return d
            time.sleep(.05)
        self.fail(str(self.told)[-600:])
    def test_pressed_in_the_lemro_admin(self):
        (self.remote/'frontend/home/index.html').write_text('release two'); self.commit('New photo')
        self.jobs.append({'id': 'a', 'kind': 'check'}); self.assertEqual([x['subject'] for x in self.until('a', ['done'])['pending']], ['New photo'])
        self.assertEqual(self.asked, ('/api/v1/update', 'Bearer lemro_fixture_key', 'site-0123456789ab')); self.assertEqual((self.web/'home/index.html').read_text(), 'first')
        self.jobs.append({'id': 'b', 'kind': 'run'}); done = self.until('b', ['done', 'failed', 'rolled_back']); self.assertEqual((done['state'], done['changes']), ('done', ['New photo']), done)
        self.assertEqual((self.web/'home/index.html').read_text(), 'release two'); self.assertTrue(all(s['label'] for s in done['steps']))
        (self.remote/'frontend/home/index.html').write_text('broken release'); self.commit('bad'); self.jobs.append({'id': 'c', 'kind': 'run'})
        self.assertEqual(self.until('c', ['done', 'failed', 'rolled_back'])['state'], 'rolled_back'); self.assertEqual((self.web/'home/index.html').read_text(), 'release two'); self.assertNotIn('lemro_fixture_key', json.dumps(self.told))

if __name__ == '__main__': unittest.main()
