'use strict';
const test = require('node:test'), assert = require('node:assert'), http = require('node:http'), express = require('express'), demo = require('../demo');
const KEY = 'lemro_' + 'k'.repeat(43), TARGET = 'site-0123456789ab', listen = app => new Promise(r => { const s = http.createServer(app).listen(0, '127.0.0.1', () => r(s)); });
const id = 'a'.repeat(40), token = 'b'.repeat(40);

async function rig(t, { test: isTest = true, config = { target: TARGET, key: KEY }, old = false } = {}) {
  const asked = [], lemro = express(); lemro.use(express.json());
  lemro.use((q, r) => {
    asked.push({ m: q.method, u: q.path, b: q.body, h: q.headers }); if (q.get('Authorization') !== 'Bearer ' + KEY || q.get('X-Lemro-Target') !== TARGET) return r.status(403).json({ message: 'That key belongs to another website.' });
    if (q.path === '/api/v1/course') return r.json({ site: 'S', course: 'Any Course', test: isTest, linked: true, prices: [{ name: '18 holes', cents: 4200 }], notices: [], tag: 'x' });
    if (q.path === '/api/v1/times') return r.json(q.body.op === 'open' ? { out: { ok: true, result: { date: '2027-05-01', times: [{ t: 480, left: 4 }] } }, course: { online: true } } : q.body.payload.first === 500 ? { out: { ok: false, message: 'That time is taken.' } } : { out: { ok: true, result: { id: 'B1' } }, ...(q.body.type === 'booking.move' ? { mine: [{ id: 'B1', date: '2027-05-01', first: 480, ret: 600, holes: 18 }] } : {}) });
    if (q.path === '/api/v1/test' && !old) return r.json(q.body.op === 'menu' ? { menu: { bar: [] } } : q.body.payload.kind === 'storage' ? { out: { ok: false, code: 'setup', message: 'Set up the barn.' } } : q.body.payload.kind === 'sim' ? { out: { ok: false, code: 'conflict', message: 'Taken.' } } : { out: { ok: true, result: { kind: 'bar', page: '/sales', notes: [], sold: [{ no: '7001' }] } } });
    r.status(404).json({ message: 'no' });
  });
  const up = await listen(lemro), app = express(), web = await listen(app), origin = 'http://127.0.0.1:' + web.address().port; app.use('/demo', demo({ upstream: 'http://127.0.0.1:' + up.address().port, origin, config })); t.after(() => { up.close(); web.close(); up.closeAllConnections(); web.closeAllConnections(); });
  const post = (u, b, h = {}) => fetch(origin + '/demo/api/' + u, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Backco': '1', ...h }, body: JSON.stringify(b) });
  return { origin, post, asked };
}
test('the page and its files open, and the key is never in them', async t => {
  const { origin } = await rig(t); let all = '';
  for (const u of ['/demo', '/demo/assets/site.js', '/demo/assets/site.css', '/demo/api/course']) { const r = await fetch(origin + u); assert.equal(r.status, 200, u); all += await r.text() + JSON.stringify([...r.headers]); }
  assert.ok(!all.includes(KEY) && !all.includes(TARGET)); assert.ok(all.includes('Any Course'));
});
test('a booking and a cancel go to LEMRO with the key', async t => {
  const { post, asked } = await rig(t);
  assert.deepEqual((await (await post('open', { holes: 18, players: 2 })).json()).times, [{ t: 480, left: 4 }]);
  assert.equal((await (await post('book', { id, token, date: '2027-05-01', time: 480, holes: 18, players: 2, name: 'Sam' })).json()).id, 'B1');
  const b = asked.at(-1).b; assert.equal(b.type, 'booking.create'); assert.deepEqual(b.payload.players.map(p => p.name), ['Sam', 'Sam guest 1']);
  assert.equal((await post('cancel', { id, token, booking: 'B1' })).status, 200);
  const no = await post('book', { id, token, date: '2027-05-01', time: 500 }); assert.equal(no.status, 409); assert.equal((await no.json()).message, 'That time is taken.');
});
test('each test goes to LEMRO with only what it should carry', async t => {
  const { post, asked } = await rig(t), run = async b => (await post('test', { id, ...b })).json(); assert.deepEqual(await (await post('menu', {})).json(), { bar: [] });
  assert.deepEqual(await run({ kind: 'bar', tip: 300, pay: 'card', items: [{ sku: 'ALE', qty: 2, price: 1 }], actor: 'Boss' }), { state: 'worked', page: '/sales', notes: [], sold: [{ no: '7001' }] });
  assert.deepEqual(asked.at(-1).b, { op: 'run', id, payload: { kind: 'bar', items: [{ sku: 'ALE', qty: 2 }], pay: 'card', tip: 300 } });
  assert.deepEqual(await run({ kind: 'storage' }), { state: 'needs', message: 'Set up the barn.' }); assert.deepEqual(await run({ kind: 'sim' }), { state: 'failed', message: 'Taken.' });
  const before = await rig(t, { old: true }), r = await before.post('menu', {}); assert.equal(r.status, 409); assert.match((await r.json()).message, /Update the site/);
});
test('nothing is booked or sold on a real website', async t => {
  const { post, asked } = await rig(t, { test: false });
  assert.equal((await post('book', { id, token, date: '2027-05-01', time: 480 })).status, 409); assert.equal((await post('test', { id, kind: 'bar' })).status, 409); assert.equal((await post('menu', {})).status, 409); assert.ok(asked.every(x => x.m === 'GET'));
});
test('another website, a bad amount and a missing key are turned away', async t => {
  const a = await rig(t); assert.equal((await a.post('test', { id, kind: 'bar' }, { Origin: 'https://elsewhere.example' })).status, 403); assert.equal((await a.post('test', { id, kind: 'bar' }, { 'X-Backco': '' })).status, 403);
  for (const x of [{ kind: 'owner.wipe' }, { kind: 'gift', cents: 1.5 }, { kind: 'bar', items: [{ sku: 'A', qty: 99 }] }, { kind: 'bar', items: [null] }, { kind: 'bar', pay: 'free' }, { kind: 'sim', date: 'soon' }, { kind: 'bar', id: 'short' }]) assert.equal((await a.post('test', { id, ...x })).status, 400, JSON.stringify(x)); assert.equal(a.asked.length, 0);
  const none = await rig(t, { config: { target: '', key: '' } }); assert.equal((await fetch(none.origin + '/demo/api/course')).status, 503);
  const wrong = await rig(t, { config: { target: 'site-ffffffffffff', key: KEY } }), r = await fetch(wrong.origin + '/demo/api/course'); assert.equal(r.status, 403); assert.match((await r.json()).message, /another website/);
});
test('a booked tee time can change between 9 and 18 holes', async t => {
  const { post, asked } = await rig(t), b = { id, token, booking: 'B1', date: '2027-05-01', time: 480 };
  const r = await (await post('holes', { ...b, holes: 18, players: 4 })).json(); assert.deepEqual(r, { id: 'B1', date: '2027-05-01', time: 480, back: 600, holes: 18 });
  assert.equal(asked.at(-1).b.type, 'booking.move'); assert.deepEqual(asked.at(-1).b.payload, { id: 'B1', date: '2027-05-01', first: 480, holes: 18 });
  for (const bad of [{ holes: 12 }, { holes: 18, time: -1 }, { holes: 18, date: 'x' }, { holes: 18, booking: 7 }]) assert.equal((await post('holes', { ...b, ...bad })).status, 400);
  assert.equal((await post('holes', { ...b, holes: 18, time: 500 })).status, 409);
});
