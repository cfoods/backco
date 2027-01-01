'use strict';
const $ = id => document.getElementById(id), usd = c => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const clock = m => `${(Math.floor(m / 60) + 11) % 12 + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;
const nice = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const fresh = () => [...crypto.getRandomValues(new Uint8Array(20))].map(x => x.toString(16).padStart(2, '0')).join('');
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
async function ask(what, body) {
  let r, d; try { r = await fetch('/demo/api/' + what, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Backco': '1' }, body: JSON.stringify(body) } : {}); d = await r.json(); } catch { throw Error('This website isn’t answering.'); }
  if (!r.ok) throw Object.assign(Error(d.message), { sure: r.status < 500 }); return d;
}
// Whoever booked it can cancel it, from this browser only.
const KEY = 'demo:times', mine = () => { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } }, keep = l => localStorage.setItem(KEY, JSON.stringify(l.slice(0, 20)));
let tag = '', turn = 0;

function show(c) {
  $('live').textContent = c.linked ? 'Live from LEMRO' : 'Connected, no course yet'; $('live').className = c.linked ? 'good' : ''; document.querySelector('main').hidden = !c.linked;
  if (c.tag === tag) return; tag = c.tag;
  $('name').textContent = document.title = c.course || c.site; $('where').textContent = [c.address, c.phone].filter(Boolean).join(' · ');
  $('notices').replaceChildren(...(c.notices || []).map(n => { const e = make('p', null, 'notice'); e.append(make('b', n.title), ' ' + n.body); return e; }));
  if (!c.linked) return;
  $('hours').textContent = c.hours ? 'Hours today: ' + c.hours : '';
  $('prices').replaceChildren(...(c.prices.length ? c.prices.map(p => { const e = make('li'); e.append(make('span', p.name), make('b', usd(p.cents))); return e; }) : [make('li', 'The course hasn’t set its prices yet.')]));
}
async function look() {
  try { const c = await ask('course'), first = !tag; show(c); $('bad').hidden = true; if (c.linked && first) { times(); menu(); } }
  catch (e) { $('bad').textContent = e.message; $('bad').hidden = false; $('live').textContent = 'Not connected'; $('live').className = ''; if (!tag) $('name').textContent = 'Test website'; }
}
async function times() {
  const n = ++turn; try {
    const d = await ask('open', { date: $('date').value || undefined, holes: +$('holes').value, players: +$('players').value }); if (n !== turn) return;
    $('date').value = d.date;
    $('times').replaceChildren(...(d.times.length ? d.times.map(x => { const b = make('button', clock(x.t)); b.type = 'button'; b.append(make('small', `${x.left} open`)); b.onclick = () => book(d.date, x.t, b); return b; }) : [make('p', d.online ? 'No open times that day.' : 'Online booking is off in the golf program.', 'quiet')]));
  } catch (e) { if (n === turn) $('times').replaceChildren(make('p', e.message, 'quiet')); }
}
/** "Tue, Jun 15, 7:30 AM and 9:30 AM, 18 holes". A nine-hole course plays 18 by going off again, so it has two times. */
const spot = x => `${nice(x.date)}, ${clock(x.time)}${x.back != null ? ` and ${clock(x.back)}` : ''}${x.holes ? `, ${x.holes} holes` : ''}`;
async function book(date, time, b) {
  b.disabled = true; $('said').textContent = 'Booking…'; const token = fresh();
  try { const r = await ask('book', { id: fresh(), token, date, time, holes: +$('holes').value, players: +$('players').value, name: $('who').value }); const x = { booking: r.id, token, date, time, holes: r.holes ?? +$('holes').value, back: r.back ?? null }; keep([x, ...mine()]); $('said').textContent = `Booked ${spot(x)}. It’s on the course’s tee sheet now.`; list(); }
  catch (e) { $('said').textContent = e.message; } times();
}
function list() {
  $('mine').replaceChildren(...mine().map(x => {
    const e = make('li'), b = make('button', 'Cancel'), pay = make('button', x.paid ? 'Paid' : 'Pay'), two = make('span', null, 'two'), to = x.holes === 18 ? 9 : 18, swap = make('button', `Make it ${to} holes`); swap.type = pay.type = b.type = 'button'; swap.hidden = !!x.paid; pay.disabled = !!x.paid;
    pay.onclick = async () => { pay.disabled = true; const r = await test({ kind: 'tee', booking: x.booking }, x.booking); $('said').textContent = told(r); if (r.state === 'worked' || /already paid/.test(r.message)) keep(mine().map(y => y.booking === x.booking ? { ...y, paid: true } : y)); list(); menu(); };
    swap.onclick = async () => { swap.disabled = true; try { const r = await ask('holes', { id: fresh(), token: x.token, booking: x.booking, date: x.date, time: x.time, holes: to }), now = { ...x, holes: r.holes ?? to, back: r.back ?? null }; keep(mine().map(y => y.booking === x.booking ? now : y)); $('said').textContent = `Changed to ${spot(now)}. The tee sheet has it now.`; list(); times(); } catch (err) { $('said').textContent = err.message; swap.disabled = false; } };
    b.onclick = async () => { b.disabled = true; try { await ask('cancel', { id: fresh(), token: x.token, booking: x.booking }); $('said').textContent = x.paid ? 'Cancelled, and the money was given back.' : 'Cancelled.'; keep(mine().filter(y => y.booking !== x.booking)); list(); times(); menu(); } catch (err) { $('said').textContent = err.message; b.disabled = false; } };
    two.append(pay, swap, b); e.append(make('span', spot(x)), two); return e;
  }));
}

// ---- everything else it sells
const PAGE = { '/sales': 'Receipts', '/bar': 'Bar', '/tee-sheet': 'Tee times', '/simulator': 'Simulator', '/lessons': 'Lessons', '/members': 'Customers', '/events': 'Tournaments', '/leagues': 'Leagues', '/rentals': 'Rentals', '/storage': 'Cart storage', '/orders': 'Orders' };
const METHOD = { card: 'Card', online: 'Card, online', cash: 'Cash', gift: 'Gift card', member: 'Account' }, ids = {};
/** One test. If the answer gets lost, asking again sends the same number, so it's never sold twice. */
async function test(body, slot) { slot += JSON.stringify(body); const id = ids[slot] ||= fresh(); try { const r = await ask('test', { id, ...body }); delete ids[slot]; return r; } catch (e) { if (e.sure) delete ids[slot]; return { state: 'failed', message: e.message }; } }
function told(r) {
  if (r.state !== 'worked') return r.message; const paid = r.sold.map(x => `${usd(x.cents + x.tips)}, receipt ${x.no}`).join('; '), at = PAGE[r.page] || 'Receipts';
  return [paid && paid + '.', ...r.notes, r.page && `Look under ${at}${at === 'Receipts' || !r.sold.length ? '' : ' and Receipts'}.`].filter(Boolean).join(' ');
}
const TESTS = [
  ['tee', 'Tee time, booked and paid', { kind: 'tee' }], ['sim', 'Simulator hour', { kind: 'sim' }], ['lesson', 'Lesson', { kind: 'lesson' }, 'teacher'], ['fitting', 'Club fitting', { kind: 'fitting' }, 'teacher'],
  ['bar', 'Bar sale on a card, with a tip', { kind: 'bar', tip: 300 }], ['barcash', 'Bar sale in cash', { kind: 'bar', pay: 'cash' }], ['split', 'Bar tab split two ways', { kind: 'bar', pay: 'split' }], ['decline', 'Card that gets turned down', { kind: 'bar', pay: 'decline' }],
  ['shop', 'Pro shop sale on a card', { kind: 'shop' }], ['shopcash', 'Pro shop sale in cash', { kind: 'shop', pay: 'cash' }], ['gift', 'Gift card sold', { kind: 'gift', cents: 20000 }], ['spend', 'Gift card used in the shop', { kind: 'shop', pay: 'gift' }],
  ['pass', 'Membership or punch card', { kind: 'pass' }, 'pass'], ['account', 'Charged to an account, then paid', { kind: 'account' }], ['event', 'Tournament entry', { kind: 'event' }, 'event'], ['league', 'League entry', { kind: 'league' }, 'league'],
  ['rental', 'Rental', { kind: 'rental' }, 'rental'], ['storage', 'Cart storage spot', { kind: 'storage' }], ['order', 'Online order', { kind: 'order' }], ['refund', 'Refund of the last sale', { kind: 'refund' }],
  ['open', 'Tab left open at the bar', { kind: 'bar', pay: 'open' }, null, 'Not part of Test everything, because somebody has to close the tab.'],
], rows = {};
const WORD = { worked: 'Worked', needs: 'Needs setup', failed: 'Didn’t work' }; let m = null, busy = false;
for (const [key, name, body, pick, why] of TESTS) {
  const e = make('li'), left = make('div'), note = make('small', why || ''), chip = make('b', '', 'chip'), b = make('button', 'Test'), sel = pick ? make('select') : null; b.type = 'button'; chip.hidden = true; if (sel) { sel.setAttribute('aria-label', name); sel.hidden = true; }
  left.append(make('span', name), note); e.append(left, ...(sel ? [sel] : []), chip, b); $('tests').append(e); b.setAttribute('aria-label', 'Test: ' + name);
  const go = async () => { chip.hidden = false; chip.className = 'chip'; chip.textContent = 'Testing…'; const r = await test({ ...body, ...(sel && sel.value ? { [pick === 'league' ? 'event' : pick]: sel.value } : {}) }, key); chip.textContent = WORD[r.state]; chip.className = 'chip ' + r.state; note.textContent = told(r); return r.state; };
  rows[key] = { go, sel, pick, alone: !!why }; b.onclick = () => alone(go);
}
/** One at a time, so what a test finds is what the one before it left. */
async function alone(f) { if (busy) return; busy = true; const l = [...document.querySelectorAll('#tests button,#all,#ring,#simbook,#sold button')]; l.forEach(b => { b.disabled = true; }); try { await f(); } finally { busy = false; l.forEach(b => { b.disabled = false; }); await menu(); } }
$('all').onclick = () => alone(async () => {
  const n = { worked: 0, needs: 0, failed: 0 }, l = Object.values(rows).filter(r => !r.alone); let i = 0; for (const r of l) { $('allsaid').textContent = `Testing ${++i} of ${l.length}…`; n[await r.go()]++; }
  $('allsaid').textContent = [`${n.worked} of ${l.length} worked.`, n.needs && `${n.needs} ${n.needs === 1 ? 'needs' : 'need'} something set up first.`, n.failed && `${n.failed} didn’t work.`].filter(Boolean).join(' ');
});
const fill = (sel, l, none) => { const was = sel.value; sel.replaceChildren(...(l.length ? l : [new Option(none, '')])); if ([...sel.options].some(o => o.value === was)) sel.value = was; };
async function menu() { try { m = await ask('menu', {}); } catch (e) { $('allsaid').textContent = e.message; return; } paint(); }
function paint() {
  const L = { teacher: m.teachers.filter(t => t.cents).map(t => [t.name, t.name, t.cents]), pass: m.passes.map(p => [p.id, p.name, p.cents]), event: m.events.filter(e => !e.league).map(e => [e.id, `${e.name}, ${nice(e.date)}`, e.cents]), league: m.events.filter(e => e.league).map(e => [e.id, `${e.name}, ${nice(e.date)}`, e.cents]), rental: m.rentals.map(r => [r.id, r.name, r.cents]) };
  for (const { sel, pick } of Object.values(rows)) if (sel) { const l = L[pick]; sel.hidden = !l.length; fill(sel, l.map(([v, n, c]) => new Option(`${n}, ${usd(c)}`, v)), ''); }
  goods(); bays(); const t = m.today; $('today').replaceChildren(...[['Sales today', t.sales], ['Tips', t.tips], ['On cards', t.card], ['In cash', t.cash]].map(([n, c]) => { const e = make('div'); e.append(make('dt', n), make('dd', usd(c))); return e; }));
  $('sold').hidden = !m.sold.length; $('sold').tBodies[0].replaceChildren(...m.sold.map(x => {
    const e = make('tr'), last = make('td', null, 'r'), b = make('button', 'Refund'); b.type = 'button'; b.setAttribute('aria-label', 'Refund receipt ' + x.no); b.onclick = () => alone(async () => { $('soldsaid').textContent = told(await test({ kind: 'refund', no: x.no }, 'r' + x.no)); });
    if (!x.back && !x.done && !x.stuck) last.append(b); else if (!x.back && x.done) last.textContent = 'Given back'; e.append(make('td', x.no), make('td', (x.back ? 'Refund: ' : '') + x.what), make('td', [...new Set(x.pays.map(p => METHOD[p.method] || p.method))].join(', ')), make('td', usd(x.cents + x.tips), 'r'), last); return e;
  }));
}
function goods() {
  const bar = $('station').value === 'bar', l = bar ? m.bar : m.shop; $('tiprow').hidden = !bar; fill($('pay'), [['card', 'Card'], ['cash', 'Cash'], ['gift', 'Test gift card'], ...(bar ? [['split', 'Split two ways'], ['open', 'Leave the tab open']] : []), ['decline', 'Card turned down']].map(([v, n]) => new Option(n, v)));
  const key = JSON.stringify([bar, l]); if ($('goods').dataset.key === key) return; $('goods').dataset.key = key;
  $('goods').replaceChildren(...(l.length ? l.map(p => { const e = make('label'), q = make('input'); q.type = 'number'; q.min = 0; q.max = 24; q.value = 0; q.dataset.sku = p.sku; e.append(make('span', `${p.name}, ${usd(p.cents)}`), q); return e; }) : [make('p', `Nothing is on the ${bar ? 'Bar' : 'Shop'} page yet, so a test item is rung up.`, 'quiet')]));
}
$('station').onchange = () => m && goods();
$('ring').onclick = () => alone(async () => {
  const bar = $('station').value === 'bar', items = [...$('goods').querySelectorAll('input')].map(q => ({ sku: q.dataset.sku, qty: Math.round(+q.value) })).filter(i => i.qty > 0); if (!items.length && $('goods').querySelector('input')) { $('ringsaid').textContent = 'Put a number next to what they buy.'; return; }
  $('ringsaid').textContent = 'Ringing it up…'; const r = await test({ kind: bar ? 'bar' : 'shop', pay: $('pay').value, ...(bar ? { tip: +$('tip').value } : {}), ...(items.length ? { items } : {}) }, 'ring'); $('ringsaid').textContent = told(r); if (r.state === 'worked') $('goods').querySelectorAll('input').forEach(q => { q.value = 0; });
});
const who = () => $('bay').value === 'sim' ? null : m.teachers.find(t => 't:' + t.name === $('bay').value.replace(/^f:/, 't:'));
function bays() { fill($('bay'), [...(m.off.includes('sim') ? [] : [new Option('Simulator, ' + usd(m.sim.cents) + ' an hour', 'sim')]), ...(m.off.includes('lesson') ? [] : m.teachers.flatMap(t => [new Option(`Lesson with ${t.name}, ${usd(t.cents)}`, 't:' + t.name), new Option(`Fitting with ${t.name}, ${usd(t.cents)}`, 'f:' + t.name)]))], 'Turned off in the golf program'); days(); }
const open = () => $('bay').value === 'sim' ? m.sim.open : who()?.open || [];
function days() { $('hoursrow').hidden = $('bay').value !== 'sim'; fill($('simday'), open().map(([d]) => new Option(nice(d), d)), 'No open days'); hoursOf(); }
function hoursOf() { const l = open().find(([d]) => d === $('simday').value)?.[1] || []; fill($('simtime'), l.map(t => new Option(clock(t), t)), 'No open times'); $('simbook').disabled = busy || !l.length; }
$('bay').onchange = days; $('simday').onchange = hoursOf;
$('simbook').onclick = () => alone(async () => {
  const sim = $('bay').value === 'sim', f = $('bay').value.startsWith('f:'); $('simsaid').textContent = 'Booking…';
  $('simsaid').textContent = told(await test({ kind: sim ? 'sim' : f ? 'fitting' : 'lesson', date: $('simday').value, from: +$('simtime').value, ...(sim ? { hours: +$('simhours').value } : { teacher: who().name }) }, 'bay'));
});
for (const i of ['date', 'holes', 'players']) $(i).onchange = times;
list(); look(); setInterval(() => { if (!document.hidden) look(); }, 4000); document.addEventListener('visibilitychange', () => { if (!document.hidden && m && !busy) menu(); });
