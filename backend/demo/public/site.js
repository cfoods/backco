'use strict';
const $ = id => document.getElementById(id), usd = c => (c / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD' });
const clock = m => `${(Math.floor(m / 60) + 11) % 12 + 1}:${String(m % 60).padStart(2, '0')} ${m < 720 ? 'AM' : 'PM'}`;
const nice = d => new Date(d + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
const fresh = () => [...crypto.getRandomValues(new Uint8Array(20))].map(x => x.toString(16).padStart(2, '0')).join('');
const make = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
async function ask(what, body) {
  let r, d; try { r = await fetch('/demo/api/' + what, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Backco': '1' }, body: JSON.stringify(body) } : {}); d = await r.json(); } catch { throw Error('This website isn’t answering.'); }
  if (!r.ok) throw Error(d.message); return d;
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
  const was = $('what').value; $('what').replaceChildren(...[...c.prices.map(p => new Option(p.name, p.cents)), new Option('Another amount', '')]); $('what').value = [...$('what').options].some(o => o.value === was) ? was : $('what').options[0].value; priced();
}
const priced = () => { const v = $('what').value; if (v) $('amount').value = (v / 100).toFixed(2); };
async function look() {
  try { const c = await ask('course'), first = !tag; show(c); $('bad').hidden = true; if (c.linked && first) times(); }
  catch (e) { $('bad').textContent = e.message; $('bad').hidden = false; $('live').textContent = 'Not connected'; $('live').className = ''; if (!tag) $('name').textContent = 'Test website'; }
}
async function times() {
  const n = ++turn; try {
    const d = await ask('open', { date: $('date').value || undefined, holes: +$('holes').value, players: +$('players').value }); if (n !== turn) return;
    $('date').value = d.date;
    $('times').replaceChildren(...(d.times.length ? d.times.map(x => { const b = make('button', clock(x.t)); b.type = 'button'; b.append(make('small', `${x.left} open`)); b.onclick = () => book(d.date, x.t, b); return b; }) : [make('p', d.online ? 'No open times that day.' : 'Online booking is off in the golf program.', 'quiet')]));
  } catch (e) { if (n === turn) $('times').replaceChildren(make('p', e.message, 'quiet')); }
}
async function book(date, time, b) {
  b.disabled = true; $('said').textContent = 'Booking…'; const token = fresh();
  try { const r = await ask('book', { id: fresh(), token, date, time, holes: +$('holes').value, players: +$('players').value, name: $('who').value }); keep([{ booking: r.id, token, date, time }, ...mine()]); $('said').textContent = `Booked ${nice(date)} at ${clock(time)}. It’s on the course’s tee sheet now.`; list(); }
  catch (e) { $('said').textContent = e.message; } times();
}
function list() {
  $('mine').replaceChildren(...mine().map(x => { const e = make('li'), b = make('button', 'Cancel'); b.type = 'button'; b.onclick = async () => { b.disabled = true; try { await ask('cancel', { id: fresh(), token: x.token, booking: x.booking }); $('said').textContent = 'Cancelled.'; keep(mine().filter(y => y.booking !== x.booking)); list(); times(); } catch (err) { $('said').textContent = err.message; b.disabled = false; } }; e.append(make('span', `${nice(x.date)}, ${clock(x.time)}`), b); return e; }));
}
let sale = fresh();
$('sell').onclick = async () => {
  const t = $('amount').value.replace(/[$,\s]/g, ''), cents = /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(t * 100) : 0; $('sell').disabled = true; $('sold').textContent = 'Sending…';
  // The same id goes out again if the answer gets lost, so one sale never counts twice.
  try { await ask('sale', { id: sale, cents }); sale = fresh(); $('sold').textContent = `${usd(cents)} sent to LEMRO.`; } catch (e) { $('sold').textContent = e.message; } $('sell').disabled = false;
};
$('what').onchange = () => { if ($('what').value) priced(); else { $('amount').value = ''; $('amount').focus(); } };
$('amount').oninput = () => { $('what').value = ''; };
for (const i of ['date', 'holes', 'players']) $(i).onchange = times;
list(); look(); setInterval(() => { if (!document.hidden) look(); }, 4000);
