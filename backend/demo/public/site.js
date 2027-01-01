'use strict';
const by = id => document.getElementById(id);
const labels = {ok:'Connected',test:'Test only',setup:'Needs setup',empty:'No data',error:'Failed'};
const titles = {api_sale:'API sale',tee:'Book a tee time',simulator:'Reserve a simulator',lesson:'Schedule a lesson',
  event:'Register for an event',sale:'Place a practice order',stripe:'Test Stripe Connect',credit:'Pay with store credit',
  email:'Preview a confirmation',cancel:'Cancel reservation',reset:'Reset practice desk',member:'Look up a test member'};
const buttons = {ledger:'Test a sale',tee:'Book time',simulator:'Reserve',lesson:'Schedule',event:'Register',sale:'Order item',
  stripe:'Test payment',credit:'Use credit',email:'Preview email',cancel:'Cancel booking',reset:'Reset desk',member:'Look up'};
const links = {ledger:'ledger',tee:'tee',simulator:'simulator',rates:'lesson',events:'event',shop:'sale',credit:'credit',
  stripe:'stripe',email:'email',member:'member',practice:'practice'};
const paths = {
  key:'M14 13a5.5 5.5 0 1 0-3-3L3 18v3h4v-3h3v-3h2z M17 7h.1',
  course:'M7 20V3l12 4-12 4 M4 17Q-2 22 11 22T11 17',
  hours:'M12 3a9 9 0 1 0 .1 0M12 7v5l4 2',
  rates:'M12 3v18m5-14H9a3 3 0 0 0 0 6h6a2.5 2.5 0 0 1 0 5H6',
  tee:'M4 5h16v16H4z M4 10h16M8 3v4m8-4v4M8 14h2m4 0h2m-8 3h2',
  simulator:'M3 4h18v13H3z M8 21h8m-4-4v4M6 13l4-4 3 2 2-2 3 4',
  shop:'M5 8h14l1 13H4z M9 10V6a3 3 0 0 1 6 0v4',
  stripe:'M3 5h18v14H3z M3 10h18M7 15h3',member:'M12 3a4 4 0 1 0 .1 0M4 21a8 7 0 0 1 16 0',
  credit:'M20 10V7H4v13h16v-4M4 7l13-4v4M21 11h-6v4h6z',
  leagues:'M7 4h10v5a5 5 0 0 1-10 0z M7 6H3q0 6 5 6m9-6h4q0 6-5 6m-4 2v6m-4 0h8',
  events:'M12 3l3 6 6 1-5 5 1 6-5-3-5 3 1-6-5-5 6-1z',
  content:'M4 4h16v16H4z M4 9h16m-12 4h8m-8 3h5',email:'M3 5h18v14H3z M3 6l9 7 9-7',
  ledger:'M5 3h14v18l-4-2-3 2-3-2-4 2z M9 7h6M9 11h6M9 15h3',
  practice:'M7 4h10v3h3v14H4V7h3z M7 4v4h10V4 M8 14l3 3 5-5'
};
let target='',report, busy=false, baseline=new Map(), pending, view='connections';
const esc = x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = n=>(n/100).toLocaleString('en-US',{style:'currency',currency:'USD'});
const clock = t=>(Math.floor(t/60)%12||12)+':'+String(t%60).padStart(2,'0')+(t<720?' AM':' PM');
const stamp = t=>new Date(t).toLocaleString('en-US',{month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
const today = w=>new Date(w.day+'T12:00:00').toLocaleDateString('en-US',{weekday:'short',month:'long',day:'numeric',year:'numeric'});
const check = id=>report.checks.find(r=>r.id===id);
const changed = r=>baseline.has(r.id)&&baseline.get(r.id).version!==r.version;
const pair = (label,value)=>'<div class="receipt"><span>'+esc(label)+'</span><b>'+esc(value)+'</b></div>';
const badge = r=>'<span class="badge '+esc(r.status)+'">'+esc(labels[r.status]||'Unknown')+'</span>';
const code = data=>'<pre>'+esc(JSON.stringify(data,null,2))+'</pre>';
const act = (op,label=buttons[op],style='soft')=>'<button class="'+style+'" data-act="'+op+'">'+esc(label)+'</button>';
const metric = (label,value,suffix,desc)=>'<div class="metric"><b>'+label+'</b><div class="value">'+esc(value)+' <span>'+esc(suffix)+'</span></div><small>'+esc(desc)+'</small></div>';
const note = msg=>'<div class="note">'+esc(msg)+'</div>';
const row = (name,sub,end='')=>'<div class="record"><div><strong>'+esc(name)+'</strong><small>'+esc(sub)+'</small></div>'+end+'</div>';
function message(text='',warn=false){
  by('flash').hidden=!text;
  by('flash').textContent=text;
  by('flash').classList.toggle('warn',warn);
}
function tab(id){
  view=id;
  document.querySelectorAll('[data-tab]').forEach(b=>{
    const selected=id===b.dataset.tab;
    b.setAttribute('aria-pressed',String(selected));
    by(b.dataset.tab).hidden=!selected;
  });
}
function table(){
  if(!report)return;
  const search=by('filter').value.toLowerCase().trim(),status=by('status').value;
  const rows=report.checks.filter(r=>(r.name+' '+r.detail).toLowerCase().includes(search)&&
    (!status||(status==='changed'?changed(r):r.status===status)));
  by('matches').textContent=rows.length+' of '+report.checks.length;
  by('list').innerHTML=rows.map(r=>{
    const op=report.workspace&&Object.hasOwn(links,r.id)&&links[r.id], label=op==='practice'?'Open desk':buttons[op];
    return '<div class="line"><button class="name" data-info="'+esc(r.id)+'"><span class="symbol"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+(paths[r.id]||paths.content)+'"/></svg></span>'+esc(r.name)+'</button>'+
      badge(r)+'<div class="detailcopy">'+esc(r.detail)+(changed(r)?'<span class="diff">Changed</span>':'')+'</div>'+
      '<span class="timing">'+esc(r.ms)+' ms</span>'+(op?act(op,label,'link'):'<button class="link" data-info="'+esc(r.id)+'">Details</button>')+'</div>';
  }).join('')||'<p class="empty">No matching checks.</p>';
}
function activity(e){
  const memo=[e.source, stamp(e.at),e.receipt?'Receipt '+e.receipt:'',e.stripe?'Stripe test …'+e.stripe:'',e.preview||e.ref].filter(Boolean);
  return row((titles[e.action]||'Practice')+' · '+e.text,memo.join(' · '),e.amount?'<b>'+money(e.amount)+'</b>':'');
}
function render(){
  const r=report, w=r.workspace;
  if(r.target!==target)throw new Error('Unexpected website. Start a fresh test.');
  by('site-title').textContent=r.site;
  document.title=r.site+' · LEMRO API demo';
  by('course').textContent=(r.sample?'Sample · ':'')+(r.demo?'Saved demo':'Connected website')+' · API tests';
  by('buttons').hidden=false;
  renderApi();
  by('dashboard').hidden=by('run').hidden=by('leave').hidden=false;
  by('gate').hidden=true;
  const count=status=>r.checks.filter(x=>x.status===status).length;
  by('stats').innerHTML=metric('Connected',count('ok'),'/ '+r.checks.length,r.via==='installed'?'Backco key verified':'Using the key in LEMRO')+
    metric('Test only',count('test'),'','Separate practice data')+
    metric('Needs attention',count('error')+count('empty')+count('setup'),'',count('error')+' failed · '+count('empty')+' empty · '+count('setup')+' to set up')+
    metric('Round trip',r.roundtrip,'ms','Backco to LEMRO and back');
  by('synced').textContent='Checked '+stamp(r.at)+' · '+r.checks.filter(changed).length+' changed since opening';
  table();
  const golf=r.kind==='golf';
  by('practice').innerHTML=w?note('Shared test day · '+today(w)+'. All players, stock quantities and reservations are for practice. Records expire after 24 hours of inactivity.')+
    '<div class="deskgrid">'+(golf?'<section class="panel"><h3>Reservations</h3><p class="sub">Use the Golf booking rules for one test golfer.</p><div class="actionrow">'+
    act('tee','Tee time','primary')+act('simulator','Simulator')+act('lesson','Lesson')+act('event','Event')+'</div>'+
    (w.active.map((x,i)=>row(x.name+' · '+clock(x.time),x.id,'<button class="danger" data-cancel="'+i+'">Cancel</button>')).join('')||'<p class="empty">No active test bookings.</p>')+
    '</section>':'<section class="panel"><h3>Sales API</h3><p class="sub">Send sales and refunds to the separate test ledger for this website.</p>'+act('ledger','Test a sale','primary')+'</section>')+
    '<section class="panel"><h3>'+(golf?'Pro shop':'Practice shop')+'</h3><p class="sub">'+(r.demo&&w.mirror?'Items and prices from this demo.':w.mirror?'Published product prices, with test quantities.':'Using the training catalog until Golf shares stock.')+
    '</p>'+pair('Practice orders',w.sales)+pair('Practice sales',money(w.total))+pair('Test member credit',money(w.member.credit))+
    '<div class="actionrow">'+act('sale','Place order','primary')+act('credit')+(check('stripe')?.data?act('stripe','Stripe test'):'')+'</div></section>'+
    '<section class="panel"><h3>Test member</h3><p class="sub">Check a fictional member’s status and credit balance.</p><div class="actionrow">'+
    act('member','Find member')+(golf?act('email'):'')+'</div></section><section class="panel"><h3>Start over</h3><p class="sub">Clear this website’s practice records, test ledger and activity.</p>'+
    act('reset','Reset practice desk','outline danger')+'</section></div>':note('Practice is unavailable. Check the test records connection.');
  by('history').innerHTML='<section class="panel"><h3>Practice activity</h3><p class="sub">Last 50 changes from Backco and the admins. Times are local to this device.</p>'+
    (r.history.map(activity).join('')||'<p class="empty">No practice actions yet.</p>')+'</section>';
  tab(view);
}
function modal(title,html){
  by('detail-title').textContent=title;
  by('content').innerHTML=html;
  if(!by('detail').open)by('detail').showModal();
  by('detail').scrollTop=0;
}
const days=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
function compare(label,value,old){
  if(old===undefined||value===old)return pair(label,value);
  return '<div class="receipt changed"><span>'+esc(label)+'</span><b>'+esc(value)+'<small>Was '+esc(old)+'</small></b></div>';
}
function summary(r){
  const d=r.data,b=baseline.get(r.id)?.data;
  if(!d)return '';
  switch(r.id){
    case 'hours': {
      const hours=x=>x===undefined?undefined:x?clock(x.from)+' – '+clock(x.to):'Closed';
      if(!d.summer||!d.winter)return '';
      let out=d.season?pair('Winter season',d.season.from+' to '+d.season.to):pair('Season','Year-round');
      for(const season of (d.season?['summer','winter']:['summer'])){
        out+='<h3>'+(!d.season?'Weekly hours':season==='summer'?'Summer':'Winter')+'</h3>';
        out+=d[season].map((h,i)=>compare(days[i],hours(h),hours(b?.[season]?.[i]))).join('');
      }
      if(Object.keys(d.dates||{}).length)out+='<h3>Exceptions</h3>'+Object.entries(d.dates).map(([day,h])=>pair(day,hours(h))).join('');
      return out;
    }
    case 'course':return pair('Website',d.site)+pair('Domain',d.domain||'No domain')+pair('Name',d.name)+pair('Address',d.public?.address||d.location||'No address')+pair('Phone',d.public?.phone||'No number');
    case 'rates':{
      const amount=x=>Number.isFinite(x)?money(x):undefined;
      const names={nine:'9 holes',eighteen:'18 holes',cart9:'Cart · 9 holes',cart18:'Cart · 18 holes',range:'Range token',member:'Simulator · member',visitor:'Simulator · visitor'};
      return ['golf','sim','passes'].map(key=>Object.entries(d[key]||{}).filter(([,x])=>Number.isFinite(x))
        .map(([k,x])=>compare(names[k]||k,amount(x),amount(b?.[key]?.[k]))).join('')).join('');
    }
    case 'tee':if(d.available)return pair('Test day',d.day)+pair('Available times',d.available.length)+pair('Practice bookings',d.active.length);
      return note('Next 7 days · 9 holes, 1 golfer · read only. The practice desk uses a separate date.')+
      (d.starts?.map(x=>pair(x.date+' · '+clock(x.time),x.left+' spots')).join('')||'<p>No open starts in this window.</p>');
    case 'shop':return (Array.isArray(d)?d:d.sample||[]).slice(0,12).map(p=>row(p.name,p.out?'Out of stock':'Available',money(p.price??p.amount))).join('');
    case 'leagues':
    case 'events':return (Array.isArray(d)?d:d.sample||[]).slice(0,12).map(x=>row(x.title||x.name,[x.date||days[x.day],x.times,x.price,x.text||x.about].filter(Boolean).join(' · '))).join('');
    case 'content':return (d.notices||[]).map(x=>row(x.title,x.body)).join('');
    default:return '';
  }
}
function info(id){
  const r=check(id);
  let html=badge(r)+'<p class="sub">'+esc(r.detail)+'</p>'+pair('Last checked',stamp(report.at))+pair('Read time',r.ms+' ms');
  if(id==='key')html+=note(report.via==='installed'?'LEMRO matched the key sent by the Backco server to this site.':
    'LEMRO verified its saved key. To verify installation, add the assigned key under this target in Backco’s LEMRO_DEMO_KEYS setting and reopen the demo.');
  if(id==='key')html+=pair('Target',target);
  html+='<div class="actionrow"><button class="outline" data-api="'+esc(r.id)+'">View in API tests</button></div>';
  if(id==='practice'&&report.workspace)html+=act('practice','Open practice desk');
  const formatted=summary(r);
  if(r.data!=null)html+=formatted+'<details'+(formatted?'':' open')+'><summary>Current response</summary>'+code(r.data)+'</details>';
  if(changed(r))html+='<details><summary>When you opened this page</summary>'+code(baseline.get(id).data)+'</details>';
  modal(r.name,html);
}
function options(label,items){
  return '<label class="field">'+esc(label)+'<select id="choice">'+items.map(([value,text])=>'<option value="'+esc(value)+'">'+esc(text)+'</option>').join('')+'</select></label>';
}
function promptAction(op,reservation){
  const w=report.workspace;
  if(!w)return;
  if(op==='ledger'){chooseApi('sales');return;}
  if(op==='practice'){by('detail').close();tab(op);return;}
  let html='',field='',list=[];
  if(['tee','lesson','simulator'].includes(op)){
    field='time';
    list=w[op].map(x=>op==='tee'?[x.time,clock(x.time)+' · '+x.left+' open']:[x,clock(x)]);
    html=pair('Practice date',today(w))+pair('Reservation',op==='tee'?'9 holes · walking':op==='lesson'?w.teacher+' · 1 hour':'1 bay · 1 hour');
  }else if(op==='event'){
    field='event';list=w.events.map(x=>[x.id,x.name+' · '+x.left+' open']);
    html=note('Sample events only. Completed registrations appear in Activity.');
  }else if(['sale','credit','stripe'].includes(op)){
    if(op==='stripe'&&(report.demo||report.sample))return modal('Practice checkout',note('This demo has no payment processor. A practice order checks the receipt and inventory without charging a card.')+act('sale','Place a practice order','primary'));
    if(op==='stripe'&&(!check('stripe').data||!w.mirror))
      return modal(titles[op],note('Connect a Stripe test account and publish merchandise in Golf before testing a payment.')+esc(check('stripe').detail));
    field='sku';list=w.products.filter(p=>p.left>0&&(op!=='credit'||p.creditAmount>0&&p.creditAmount<=w.member.credit)&&(op!=='stripe'||p.amount>=50))
      .map(p=>[p.sku,p.name+' · '+money(op==='credit'?p.creditAmount:p.amount)+' · '+p.left+' left']);
    html=note(report.demo&&w.mirror?'Demo merchandise · practice quantities':w.mirror?'Published merchandise · simulated quantities':'Training catalog · simulated quantities');
    if(op==='credit')html+=pair('Available credit',money(w.member.credit));
    if(op==='stripe')html+='<p>Creates a Stripe test payment with a test Visa and checks the connected account, amount and payment status. No real charge.</p>';
    if(op==='sale')html+='<p>Checks inventory, order and receipt totals using a simulated payment.</p>';
  }else if(op==='cancel'){
    html=pair(reservation.name,clock(reservation.time))+pair('Practice reference',reservation.id);
  }else if(op==='member'){
    html='<label class="field">Practice member number<input id="lookup" value="'+esc(w.member.id)+'" autocomplete="off"></label><div id="match"></div>';
  }else if(op==='email')html=note('Creates a preview for a fictional golfer. No email will be sent.');
  else if(op==='reset')html=note('Clears this website’s practice reservations, orders, test ledger, credit changes and history for everyone. Stripe test payments stay in Stripe.');
  else return;
  if(field&&!list.length)return modal(titles[op],html+'<p class="sub">No eligible options are available. Run the checks again or reset the practice desk.</p>');
  pending={op,field,ref:reservation?.id};
  modal(titles[op],html+(field?options({time:'Available time',sku:'Item · quantity 1',event:'Test event'}[field],list):'')+
    '<div class="actionrow"><button id="confirm" class="primary">'+(op==='stripe'?'Create test payment':buttons[op])+'</button><button data-dismiss>Back</button></div>');
}
function confirmAction(){
  const {op,field,ref}=pending;
  if(op==='member'){
    const m=report.workspace.member;
    by('match').innerHTML=by('lookup').value.trim().toUpperCase()===m.id?pair('Member',m.name)+pair('Status',m.status)+pair('Practice credit',money(m.credit)):note('No matching practice member.');
    return;
  }
  const data=ref?{ref}:{};
  if(field)data[field]=field==='time'?Number(by('choice').value):by('choice').value;
  if(op==='stripe')data.quote=report.workspace.products.find(p=>p.sku===data.sku).amount;
  perform(op,data);
}
async function post(route,data){
  const response=await fetch('/demo/api/'+target+'/'+route,{method:'POST',headers:{'X-Course-Check':'1','Content-Type':'application/json'},body:JSON.stringify(data)});
  const json=await response.json().catch(()=>null);
  if(!response.ok||!json)throw Object.assign(new Error(json?.message||'No diagnostics response. Check the server connection.'),{status:response.status});
  return json;
}
function gate(title,txt,retry){
  report=null;baseline.clear();tab('connections');
  by('buttons').hidden=true;by('site-title').textContent='PROJECT X';
  by('course').textContent='Website & API demo';
  document.title='Website & API demo · LEMRO';
  by('endpoint').replaceChildren();by('expected').value='';by('sale-id').value='';by('request-body').textContent='';by('totals').replaceChildren();by('entries').replaceChildren();clearReply();
  by('detail').close();
  for(const id of ['stats','list','practice','history','content'])by(id).replaceChildren();
  by('dashboard').hidden=by('run').hidden=by('leave').hidden=true;
  by('gate').hidden=by('login').hidden=false;
  by('retry').hidden=!retry;
  by('welcome').textContent=title;
  by('intro').textContent=txt;
  message();
}
async function perform(action='read',payload={},launch){
  if(busy)return;
  busy=true;message();
  const update=action!=='read'&&action!=='close';
  by('run').textContent='Checking…';
  document.querySelectorAll('button').forEach(b=>b.disabled=true);
  try{
    if(launch)await post('open',{code:launch});
    const data=await post('check',{action,...payload,...(update?{request:crypto.randomUUID(),version:report.version}:{})});
    if(action==='close'){sessionStorage.removeItem('lemro-target');return gate('Session ended','Start another session from Demos in LEMRO Admin.',false);}
    if(!report)baseline=new Map(data.checks.map(r=>[r.id,r]));
    sessionStorage.setItem('lemro-target',target);report=data;
    render();
    if(action==='reset'){newSale();clearReply();}
    if(update){
      const e=data.history[0];
      modal('Practice result',activity(e)+note('Saved in the shared practice desk.')+'<div class="actionrow"><button class="primary" data-dismiss>Done</button><button data-act="practice">Open practice desk</button></div>');
    }
  }catch(err){
    if(action==='close'){sessionStorage.removeItem('lemro-target');return gate('Dashboard closed','The server could not confirm sign-out. Sessions expire after 30 minutes.',false);}
    const auth=[401,403].includes(err.status);
    if(!report||auth){
      const start=err.status===401&&!launch&&!report;
      gate(start?'Open from LEMRO Admin':'Connection interrupted',start?
        'Go to Demos, choose PROJECT X or another website, and select Advanced API tests.':err.message,!auth);
    }else{
      by('detail').close();by('dashboard').hidden=true;
      message(err.message+' Run all checks to reload the latest records.',true);
      by('flash').scrollIntoView({block:'nearest'});
    }
  }finally{
    busy=false;by('run').textContent='Run all checks';
    document.querySelectorAll('button').forEach(b=>b.disabled=false);
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b||busy)return;
  const d=b.dataset;
  if(b.id==='test-sale')chooseApi('sales');
  else if(d.api)chooseApi(d.api);
  else if(b.id==='new-id'){newSale();clearReply();}
  else if(b.id==='send')sendApi();
  else if(d.tab)tab(d.tab);
  else if(d.info)info(d.info);
  else if(d.act)promptAction(d.act);
  else if(d.cancel!=null)promptAction('cancel',report.workspace.active[Number(d.cancel)]);
  else if(b.id==='run'||b.id==='retry')perform();
  else if(b.id==='confirm')confirmAction();
  else if(b.id==='leave')perform('close');
  else if(b.id==='close'||d.dismiss!=null)by('detail').close();
});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden&&report&&!busy&&!by('detail').open&&!by('dashboard').hidden)perform();
});
by('filter').addEventListener('input',table);
by('status').addEventListener('change',table);
by('detail').addEventListener('cancel',e=>{if(busy)e.preventDefault();});
function clearReply(){
  by('response').hidden=true;by('response').textContent='';
  by('api-heading').textContent='Ready to send';
  by('result').replaceChildren();
  by('result-note').textContent=by('endpoint').value==='sales'?
    'The API records a test sale and reads the amount and channel back from this site’s ledger. No card is charged.':
    'Compare the returned value with what you expect. The website key stays on the server.';
}
function saleInput(){
  return {id:by('sale-id').value.trim(),channel:by('channel').value,amount_cents:Math.round(Number(by('amount').value)*100)};
}
function updateBody(){by('request-body').textContent=JSON.stringify(saleInput(),null,2);}
function newSale(){
  by('sale-id').value='test-'+crypto.randomUUID().slice(0,12);
  updateBody();
}
function configure(){
  const key=by('endpoint').value,sale=key==='sales';
  by('sale-fields').hidden=by('new-id').hidden=!sale;
  by('expect').hidden=sale;
  by('path').textContent=sale?'POST /api/v1/sales':key==='ping'?'GET /api/v1/ping':'GET /api/v1/diagnostics/data/'+key;
  const defaults={
    ping:['site',report.site],course:['data.site',report.site],ledger:['data.net_cents',report.ledger.net_cents],
    rates:['data.golf.nine',check('rates')?.data?.golf?.nine],
    hours:['data.summer.0.from',check('hours')?.data?.summer?.[0]?.from],
    shop:['data.0.price',check('shop')?.data?.[0]?.price],practice:['data.day',report.workspace?.day]
  };
  const args=Object.hasOwn(defaults,key)?defaults[key]:null;
  const [field,value]=args&&args[1]!=null?args:['status',check(key)?.status||'test'];
  by('field').value=field;by('expected').value=value;
  if(sale&&!by('sale-id').value)newSale();
  clearReply();
}
function chooseApi(key){
  by('detail').close();
  by('endpoint').value=key;
  configure();tab('api');
  by('api').scrollIntoView({block:'nearest'});
}
function renderApi(){
  if(!by('endpoint').options.length){
    for(const [id,name] of [['ping','Verify website key'],['sales','Report a sale or refund'],['ledger','Read test ledger'],
      ...report.checks.filter(x=>x.id!=='ledger').map(x=>[x.id,x.name])]){
      by('endpoint').add(new Option(name,id));
    }
    configure();
  }
  const l=report.ledger;
  by('totals').innerHTML='<div class="sums">'+[['Reports',l.count],['Online',money(l.online_cents)],['In person',money(l.in_person_cents)],['Net sales',money(l.net_cents)]]
    .map(([k,v])=>'<div><small>'+k+'</small><b>'+esc(v)+'</b></div>').join('')+'</div>';
  by('entries').innerHTML=l.sales.slice(0,10).map(x=>row(x.id,(x.channel==='online'?'Online':'In person')+' · '+stamp(x.at)+' · fee '+money(x.fee_cents),'<b>'+money(x.amount_cents)+'</b>')).join('')||
    '<p class="sub">No sales reports yet. Receipts from the practice shop are tracked separately.</p>';
}
function readField(value,field){
  for(const part of field.split('.')){
    if(value==null||!Object.hasOwn(value,part))return undefined;
    value=value[part];
  }
  return value;
}
function resultOf(test,text){
  by('result').innerHTML='<div class="note'+(test?'':' warn')+'">'+esc(text)+'</div>';
}
async function sendApi(){
  const key=by('endpoint').value,sale=key==='sales',input=sale?saleInput():undefined;
  const field=by('field').value.trim(),expected=by('expected').value;
  clearReply();message();
  if(sale&&(!input.id||!by('amount').value||!by('amount').checkValidity()||!input.amount_cents)){
    resultOf(false,'Enter a sale ID and a nonzero amount in dollars and cents.');return;
  }
  if(!sale&&!field){resultOf(false,'Enter the field you want to test.');return;}
  busy=true;
  const controls=[...document.querySelectorAll('button,#api input,#api select')];
  controls.forEach(el=>el.disabled=true);
  by('api-heading').textContent='Waiting for LEMRO…';
  try{
    const reply=await post('run',{check:key,input});
    const body=reply.response;
    by('api-heading').textContent='HTTP '+reply.status+' · '+reply.ms+' ms';
    by('response').textContent=JSON.stringify(body,null,2);by('response').hidden=false;
    by('result-note').textContent=reply.method+' '+reply.endpoint+' · '+stamp(Date.now());
    if(reply.status<200||reply.status>=300){
      resultOf(false,body?.message||'The API returned an error.');return;
    }
    if(sale){
      // Confirm against a separate read and the exact report, even on retries.
      const read=await post('run',{check:'ledger'});
      const found=read.response?.data?.sales?.find(x=>x.id===input.id);
      const same=found&&found.channel===input.channel&&found.amount_cents===input.amount_cents;
      const ok=read.status===200&&same&&body.ok&&body.added+body.already===1;
      const desc=!found?'Could not verify this ID in the last 50 reports. Check the ledger before resending.':
        !same?'This sale ID is already in use with different values. Choose New sale ID.':
        !ok?'The response did not match the expected result.':
        body.added?'Verified '+money(found.amount_cents)+' in the test ledger.':'Duplicate ignored. The original report is unchanged.';
      resultOf(ok,desc);
      const fresh=await post('check',{action:'read'});
      report=fresh;render();
    }else{
      const actual=readField(body,field);
      const asText=actual===undefined?'missing':typeof actual==='string'?actual:JSON.stringify(actual);
      const ok=actual!==undefined&&asText===expected&&(!body.status||!['setup','empty','error'].includes(body.status)||field!=='status');
      resultOf(ok,ok?'Match · '+field+' returned '+asText:body.status&&field==='status'&&actual===expected?
        'The request worked. The connection reports '+asText+'.':'Expected '+field+' to be '+expected+'. Received '+asText+'.');
    }
  }catch(e){
    if(e.status===401||e.status===403)return gate('Session ended',e.message,false);
    by('api-heading').textContent='Request interrupted';
    resultOf(false,e.message+' Check the ledger before retrying a sale.');
  }finally{
    controls.forEach(el=>el.disabled=false);busy=false;
  }
}
by('endpoint').addEventListener('change',configure);
for(const id of ['amount','sale-id','channel'])by(id).addEventListener('input',updateBody);
function start(){
  const hash=new URLSearchParams(location.hash.slice(1)),launch=hash.get('launch');
  if(launch){history.replaceState(null,'',location.pathname);sessionStorage.removeItem('lemro-target');}
  target=launch?hash.get('target'):sessionStorage.getItem('lemro-target');
  if(!/^(?:sample-)?(?:demo|site)-[a-f0-9]{12}$/.test(target||''))return gate('Open from LEMRO Admin',
    'In Demos, choose PROJECT X or another website and select Advanced API tests.',false);
  perform('read',{},launch);
}
start();
