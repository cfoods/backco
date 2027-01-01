'use strict';
// The test course's website. The browser talks to this, and only this talks to LEMRO, so the key never leaves the server.
// Any course works here: what it shows and where it books is whatever the key belongs to.
const express = require('express');
const path = require('node:path');

const HOST = 'https://backco.us', LEMRO = 'https://lemro.us', DAY = /^\d{4}-\d{2}-\d{2}$/, OWNER = /^[A-Za-z0-9_-]{32,64}$/;

/** The key and the website it belongs to, from the server's .env. Read each time, and never sent to the browser. */
function settings(given) {
  const target = (given ? given.target : process.env.LEMRO_WEBSITE_TARGET || '').trim(), key = (given ? given.key : process.env.LEMRO_WEBSITE_KEY || '').trim();
  return /^site-[0-9a-f]{12}$/.test(target) && /^lemro_[A-Za-z0-9_-]+$/.test(key) ? { target, key } : null;
}
class No extends Error { constructor(status, message) { super(message); this.status = status; } }
/** A made-up number each time. One number can only hold six tee times at once, which is right for golfers and wrong for testing. */
const phone = t => '55555501' + String([...t].reduce((a, c) => (a * 31 + c.charCodeAt(0)) % 100, 0)).padStart(2, '0');
const whole = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;

function router({ upstream = LEMRO, origin = HOST, config } = {}) {
  const r = express.Router(); let last = null;
  async function lemro(method, route, body) {
    const c = settings(config); if (!c) throw new No(503, 'Put LEMRO_WEBSITE_TARGET and LEMRO_WEBSITE_KEY in the backend .env file, then restart it.');
    let res, data;
    try {
      res = await fetch(upstream + route, { method, redirect: 'error', signal: AbortSignal.timeout(10000), headers: { Authorization: 'Bearer ' + c.key, 'X-Lemro-Target': c.target, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
      data = await res.json();
    } catch { throw new No(502, 'LEMRO isn’t answering. Try again in a minute.'); }
    if (!res.ok) throw new No(res.status < 500 ? res.status : 502, res.status < 500 && typeof data.message === 'string' ? data.message : 'LEMRO had a problem with that.');
    return data;
  }
  /** Everybody looking at once shares one question to LEMRO. */
  const course = () => { if (!last || last.until < Date.now()) { const ask = lemro('GET', '/api/v1/course?page=/demo'); last = { until: Date.now() + 2000, ask }; ask.catch(() => { last = null; }); } return last.ask; };
  /** Nothing here books or sells on a real course. LEMRO says which website is the test one. */
  const testing = async () => { const c = await course(); if (!c.test) throw new No(409, 'This website isn’t the test one in LEMRO, so nothing was sent. Pick it on the Project X page.'); return c; };

  r.use((_req, res, next) => { res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': "default-src 'none'; style-src 'self'; img-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'" }); next(); });
  r.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'public/index.html')));
  r.use('/assets', express.static(path.join(__dirname, 'public'), { index: false, redirect: false }));

  const from = f => async (req, res) => { try { res.json(await f(req.body || {})); } catch (e) { res.status(e.status || 500).json({ message: e.status ? e.message : 'Something broke on this website.' }); } };
  // A page on another website can't send this header, so it can't book or sell through here.
  const ours = [(req, res, next) => req.get('Origin') === origin && req.get('X-Backco') === '1' && req.is('application/json') ? next() : res.status(403).json({ message: 'Use the page.' }), express.json({ limit: '2kb' })];
  r.get('/api/course', from(course));
  r.post('/api/open', ours, from(async b => {
    if (b.date != null && !DAY.test(b.date)) throw new No(400, 'Pick a day.');
    const d = await lemro('POST', '/api/v1/times', { op: 'open', payload: { ...(b.date ? { date: b.date } : {}), next: !b.date, holes: b.holes === 18 ? 18 : 9, players: whole(b.players, 1, 4) ? b.players : 1 } });
    return { ...d.out.result, online: d.course?.online !== false };
  }));
  const act = async (id, token, type, payload) => { const d = await lemro('POST', '/api/v1/times', { op: 'act', id, token, type, payload }); if (!d.out.ok) throw new No(409, d.out.message || 'That didn’t go through.'); return d.out.result; };
  const owned = b => { if (!OWNER.test(b.id || '') || !OWNER.test(b.token || '')) throw new No(400, 'Load the page again.'); };
  r.post('/api/book', ours, from(async b => {
    owned(b); await testing(); const n = whole(b.players, 1, 4) ? b.players : 1, name = typeof b.name === 'string' && b.name.trim().slice(0, 40) || 'Website Test';
    if (!DAY.test(b.date || '') || !whole(b.time, 0, 1439)) throw new No(400, 'Pick a day and a time.');
    return act(b.id, b.token, 'booking.create', { date: b.date, first: b.time, holes: b.holes === 18 ? 18 : 9, phone: phone(b.token), players: Array.from({ length: n }, (_, i) => ({ name: i ? `${name} guest ${i}`.slice(0, 40) : name, ride: 'walk' })) });
  }));
  r.post('/api/cancel', ours, from(async b => { owned(b); await testing(); if (typeof b.booking !== 'string' || b.booking.length > 40) throw new No(400, 'Pick a booking.'); return act(b.id, b.token, 'booking.cancel', { id: b.booking }); }));
  r.post('/api/sale', ours, from(async b => {
    if (!OWNER.test(b.id || '') || !whole(b.cents, 100, 100000)) throw new No(400, 'Put in an amount from $1 to $1,000.');
    await testing(); await lemro('POST', '/api/v1/sales', { id: b.id, amount_cents: b.cents, channel: 'online', test: true }); return { ok: true, cents: b.cents };
  }));
  r.use((_req, res) => res.status(404).json({ message: 'Not found.' }));
  r.use((err, _req, res, _next) => res.status(err.status === 413 ? 413 : 400).json({ message: 'That didn’t come through right.' }));
  return r;
}
module.exports = router;
