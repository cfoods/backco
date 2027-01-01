'use strict';

// Preserve outstanding private diagnostics handoffs from the previous launcher.
if (new URLSearchParams(location.hash.slice(1)).has('launch')) location.replace('/demo/tools' + location.hash);
else start();

function start() {
  const el = id => document.getElementById(id);
  const usd = n => (n / 100).toLocaleString('en-US',{style:'currency',currency:'USD'});
  const presets = Array.from(document.querySelectorAll('[data-amount]'));
  let current, busy=false, reading=false, version=0, last;
  const record = 'backco:demo:receipt';
  try { last = JSON.parse(sessionStorage.getItem(record)); } catch {}
  function remember(value) {
    last = value;
    try {
      if (value) sessionStorage.setItem(record, JSON.stringify(value));
      else sessionStorage.removeItem(record);
    } catch {}
  }
  function feedback(msg) {
    el('feedback').textContent = msg;
    el('feedback').hidden = !msg;
  }
  function amount() {
    const v = el('amount').value.trim();
    return /^\d{1,4}(?:\.\d{0,2})?$/.test(v) ? Math.round(Number(v)*100) : 0;
  }
  function select() {
    for (const p of presets) p.setAttribute('aria-pressed', Number(p.dataset.amount)*100 === amount());
    feedback('');
  }
  for (const p of presets) p.onclick = () => {
    el('amount').value = Number(p.dataset.amount).toFixed(2);
    select();
  };
  el('amount').oninput = select;
  function ticket() {
    const view = el('result');
    if (!current || !last) {
      view.textContent = 'Your receipt will appear here.';
    } else if (last.pending) {
      view.textContent = 'Unconfirmed ' + usd(last.amount) + ' sale. Retry the same amount to check it.';
    } else {
      const summary = document.createElement('strong');
      summary.textContent = usd(Math.abs(last.amount)) + (last.amount < 0 ? ' refunded' : ' sale sent');
      view.replaceChildren(summary, document.createTextNode('Receipt ' + last.ref + ' · ' +
        new Date(last.at).toLocaleTimeString('en-US',{hour:'numeric', minute:'2-digit',second:'2-digit'})));
    }
    el('refund').hidden = !current?.ready || !last || last.pending || last.amount <= 0;
    el('refund').disabled = busy;
    el('inputs').disabled = !current?.ready || busy;
    el('send').firstChild.textContent = busy ? 'Sending… ' : 'Send test sale ';
  }
  function show(d,error) {
    current = d;
    if (d && last && last.batch !== d.batch) { remember(null); feedback(''); }
    el('status').className = d ? 'ok' : 'bad';
    el('status').textContent = d ? 'Website key verified' : 'Key unverified';
    el('site').textContent = d?.name || 'Website demo';
    const message = d?.message || 'Waiting for LEMRO';
    if (message !== el('message').textContent) el('message').textContent = message;
    el('message').className = message.length>75 ? 'long' : message.length>30 ? 'medium' : '';
    const issue = error || (!d?.ready ? 'Link this website to its course in LEMRO Admin → Money to enable test sales.' : '');
    el('issue').hidden = !issue;
    el('issue').textContent = issue;
    const count = d ? d.count + (d.count===1?' test sale':' test sales') : '';
    if (el('count').textContent !== count) el('count').textContent = count;
    const total = d ? usd(d.total) : '—';
    if (el('total').textContent !== total) el('total').textContent = total;
    ticket();
  }
  async function request(body) {
    const r = await fetch('/demo/preview', {
      cache:'no-store', signal:AbortSignal.timeout(14000),
      ...(body ? {method:'POST', headers:{'Content-Type':'application/json','X-Backco-Demo':'1'},body:JSON.stringify(body)} : {})
    });
    const data = await r.json();
    if (!r.ok || data?.mode !== 'test') throw {status:r.status, notice:data?.message};
    return data;
  }
  async function refresh() {
    if (busy || reading || document.hidden) return;
    const check = ++version;
    reading = true;
    try {
      const d = await request();
      if (version === check) show(d);
    } catch (e) {
      if (version === check) show(null,e.notice || 'Unable to reach LEMRO. Reconnecting…');
    } finally { reading = false; }
  }
  async function send(refund) {
    if (!current?.ready || busy) return;
    const cents = amount();
    if (!refund && (cents<100 || cents>100000)) return feedback('Enter $1 to $1,000 with up to two decimal places.');
    if (refund && (!last || last.pending || last.amount<=0)) return;
    // Retry an interrupted submission with its original ID, even across a reload.
    const batch = current.batch;
    const id = refund || (last?.pending && last.amount===cents) ? last.id : crypto.randomUUID().replaceAll('-','');
    const body = refund ? {action:'refund',batch,id} : {action:'sale',batch,id,amount:cents};
    const before = last;
    if (!refund) remember({batch,id,amount:cents,pending:true});
    version++; busy=true; ticket(); feedback('');
    try {
      const d = await request(body);
      remember({batch,id,...d.receipt});
      show(d);
    } catch (e) {
      if (e.status && e.status < 500) remember(before);
      if ([403,409,503].includes(e.status)) show(null,e.notice);
      else feedback(e.notice || 'Couldn’t confirm this request. Try it again.');
    } finally { busy=false; ticket(); }
  }
  el('form').onsubmit = e => { e.preventDefault(); send(false); };
  el('refund').onclick = () => send(true);
  refresh();
  setInterval(refresh,4000);
  document.addEventListener('visibilitychange', refresh);
}
