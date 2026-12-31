// node --test test/livingston.test.js. Uses only loopback and generated fixtures.
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const express=require('express');
const router=require('../livingston');

async function host(t,app) {
  const server=await new Promise(resolve=>{
    const s=app.listen(0,'127.0.0.1',()=>resolve(s));
  });
  t.after(()=>server.close());
  return 'http://127.0.0.1:'+server.address().port;
}

test('Livingston stays inside its prefix and keeps the website key on the server',async t=>{
  const api=express(),app=express(),key='lemro_fixture_'+randomUUID(),invite=randomUUID(),token=randomUUID();
  const requests=[];
  api.use(express.json());
  api.post('/api/v1/diagnostics/session',(req,res)=>{
    requests.push(req);
    res.json({token});
  });
  api.post('/api/v1/diagnostics',(req,res)=>{
    requests.push(req);
    if(req.body.action==='reset')return res.status(403).json({message:'Expired.'});
    if(req.body.action==='email')return res.status(503).json({message:key});
    res.json({checks:[],history:[],secret:key});
  });
  const upstream=await host(t,api),origin=await host(t,app);
  app.use('/livingston',router({origin,upstream,key}));
  app.get('/',(_req,res)=>res.send('existing home'));
  app.get('/admin',(_req,res)=>res.send('existing admin'));
  assert.equal(await (await fetch(origin)).text(),'existing home');
  assert.equal(await (await fetch(origin+'/admin')).text(),'existing admin');
  const landing=await fetch(origin+'/livingston');
  assert.equal(landing.url,origin+'/livingston/demo');
  assert.match(await landing.text(),/Website diagnostics/);
  assert.match(landing.headers.get('cache-control'),/no-store/);
  assert.equal((await fetch(origin+'/livingston/unknown')).status,404);
  const send=(route,data,cookie='',src=origin)=>fetch(origin+'/livingston/api/'+route,{method:'POST',
    headers:{origin:src,cookie,'Content-Type':'application/json','X-Course-Check':'1'},body:JSON.stringify(data)});
  assert.equal((await send('check',{action:'read'})).status,401);
  assert.equal((await send('open',{code:invite},'','https://example.invalid')).status,403);
  assert.equal(requests.length,0);
  const pass=await send('open',{code:invite});
  const cookies=pass.headers.get('set-cookie');
  assert.match(cookies,/HttpOnly/);
  assert.match(cookies,/Path=\/livingston\/api/);
  assert.match(cookies,/SameSite=Strict/);
  assert.deepEqual(await pass.json(),{opened:true});
  const cookie=cookies.split(';')[0]+'; other=unused';
  assert.equal(requests[0].get('X-Lemro-Diagnostics'),invite);
  assert.equal((await send('check',{action:'not-supported'},cookie)).status,400);
  const checked=await send('check',{action:'read',club:'other',password:'unused'},cookie);
  assert.equal(checked.status,200);
  const body=await checked.text();
  for(const secret of [invite,key,token])assert.ok(!body.includes(secret));
  assert.deepEqual(requests[1].body,{action:'read'});
  assert.equal(requests[1].get('authorization'),'Bearer '+key);
  assert.equal(requests[1].get('X-Lemro-Diagnostics'),token);
  assert.equal(requests[1].get('cookie'),undefined);
  const failed=await send('check',{action:'email'},cookie);
  assert.equal(failed.status,503);assert.ok(!(await failed.text()).includes(key));
  const revoked=await send('check',{action:'reset'},cookie);
  assert.equal(revoked.status,403);
  assert.match(revoked.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/);
  const ended=await send('check',{action:'close'},cookie);
  assert.match(ended.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/);
});
