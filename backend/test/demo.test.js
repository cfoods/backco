// node --test test/demo.test.js. Uses only loopback and generated fixtures.
const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const express=require('express');
const router=require('../demo');

async function host(t,app) {
  const server=await new Promise(resolve=>{
    const s=app.listen(0,'127.0.0.1',()=>resolve(s));
  });
  t.after(()=>server.close());
  return 'http://127.0.0.1:'+server.address().port;
}

test('The API demo stays inside its prefix and keeps the website key on the server',async t=>{
  const api=express(),app=express(),key='lemro_fixture_'+randomUUID(),invite=randomUUID(),token=randomUUID();
  const requests=[],target='demo-abcd1234ef00';
  api.use(express.json());
  api.post('/api/v1/diagnostics/session',(req,res)=>{
    requests.push(req);
    res.json({token,target});
  });
  api.post('/api/v1/diagnostics',(req,res)=>{
    requests.push(req);
    if(req.body.action==='reset')return res.status(403).json({message:'Expired.'});
    if(req.body.action==='email')return res.status(503).json({message:key});
    res.json({checks:[],history:[],secret:key,target});
  });
  api.post('/api/v1/sales',(req,res)=>{
    requests.push(req);
    res.json({ok:true,target,mode:'test',added:1,already:0});
  });
  api.get('/api/v1/ping',(req,res)=>{
    requests.push(req);
    res.json({ok:true,target,mode:'test',site:'PROJECT X'});
  });
  const upstream=await host(t,api),origin=await host(t,app);
  app.use('/demo',router({origin,upstream,keys:{[target]:key}}));
  app.get('/',(_req,res)=>res.send('existing home'));
  app.get('/admin',(_req,res)=>res.send('existing admin'));
  assert.equal(await (await fetch(origin)).text(),'existing home');
  assert.equal(await (await fetch(origin+'/admin')).text(),'existing admin');
  const landing=await fetch(origin+'/demo');
  assert.equal(landing.url,origin+'/demo');
  assert.match(await landing.text(),/demo\.js/);
  assert.match(await (await fetch(origin+'/demo/tools')).text(),/Open LEMRO Admin/);
  assert.equal((await fetch(origin+'/demo/preview')).status,503);
  assert.match(landing.headers.get('cache-control'),/no-store/);
  assert.equal((await fetch(origin+'/demo/unknown')).status,404);
  const send=(route,data,cookie='',src=origin)=>fetch(origin+'/demo/api/'+target+'/'+route,{method:'POST',
    headers:{origin:src,cookie,'Content-Type':'application/json','X-Course-Check':'1'},body:JSON.stringify(data)});
  assert.equal((await send('check',{action:'read'})).status,401);
  assert.equal((await send('open',{code:invite},'','https://example.invalid')).status,403);
  assert.equal(requests.length,0);
  const pass=await send('open',{code:invite});
  const cookies=pass.headers.get('set-cookie');
  assert.match(cookies,/HttpOnly/);
  assert.match(cookies,/Path=\/demo\/api/);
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
  assert.equal(requests[0].get('authorization'),'Bearer '+key);
  assert.equal(requests[1].get('authorization'),undefined);
  assert.equal(requests[1].get('X-Lemro-Target'),target);
  assert.equal(requests[1].get('X-Lemro-Diagnostics'),token);
  assert.equal(requests[1].get('cookie'),undefined);
  const sale={id:'test-1',channel:'online',amount_cents:2500};
  const paid=await (await send('run',{check:'sales',input:sale},cookie)).json();
  assert.equal(paid.status,200);
  assert.equal(paid.response.added,1);
  assert.equal(requests[2].get('authorization'),undefined);
  assert.equal(requests[2].get('X-Lemro-Diagnostics'),token);
  assert.deepEqual(requests[2].body,sale);
  const ping=await (await send('run',{check:'ping'},cookie)).json();
  assert.equal(ping.response.site,'PROJECT X');
  assert.equal(ping.method,'GET');
  assert.equal((await send('run',{check:'invalid/path'},cookie)).status,400);
  const failed=await send('check',{action:'email'},cookie);
  assert.equal(failed.status,503);assert.ok(!(await failed.text()).includes(key));
  const revoked=await send('check',{action:'reset'},cookie);
  assert.equal(revoked.status,403);
  assert.match(revoked.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/);
  const ended=await send('check',{action:'close'},cookie);
  assert.match(ended.headers.get('set-cookie'),/Expires=Thu, 01 Jan 1970/);
});

test('Anyone can send a simulated sale, but only to the installed website demo',async t=>{
  const api=express(),app=express(),key='lemro_fixture_'+randomUUID(),target='site-123456789abc';
  const batch='987654321abc', id=randomUUID().replaceAll('-',''),requests=[];
  const sale={action:'sale',amount:2500,id,batch}, refund={action:'refund',id,batch};
  api.use(express.json());
  api.all('/api/v1/website-demo',(req,res)=>{
    requests.push(req);
    const receipt={ref:'ABCD1234',amount:req.body?.action==='refund'?-2500:2500,at:123,private:key};
    res.json({target,mode:'test',batch,total:0,count:0,ready:true,name:'PROJECT X',message:'Open at noon.',secret:key,receipt});
  });
  const upstream=await host(t,api),origin=await host(t,app);
  app.use('/demo',router({origin,upstream,keys:{[target]:key}}));
  const url=origin+'/demo/preview';
  const send=(body,src=origin)=>fetch(url,{method:'POST',headers:{origin:src,'Content-Type':'application/json',
    'X-Backco-Demo':'1',authorization:'Bearer ignored',cookie:'other=ignored'},body:JSON.stringify(body)});
  const status=await (await fetch(url)).json();
  assert.deepEqual(status,{mode:'test',batch,total:0,count:0,ready:true,name:'PROJECT X',message:'Open at noon.'});
  assert.equal((await send(sale,'https://example.invalid')).status,403);
  for (const bad of [{...sale,target},{...sale,amount:0},{...sale,amount:100001},{...sale,amount:'1000'},
    {...sale,id:'id'},{...refund,amount:1},{...sale,action:'save'},{...sale,action:'stripe'}])
    assert.equal((await send(bad)).status,400);
  assert.equal(requests.length,1);
  for(const body of [sale,refund]){
    const r=await send(body);
    assert.equal(r.status,200);
    const data=await r.json();
    assert.ok(!JSON.stringify(data).includes(key));
    assert.equal(data.receipt.amount,body===sale?2500:-2500);
    assert.deepEqual(requests.at(-1).body,body);
  }
  assert.equal(requests.length,3);
  for(const req of requests){
    assert.equal(req.get('authorization'),'Bearer '+key);
    assert.equal(req.get('x-lemro-target'),target);
    assert.equal(req.get('cookie'),undefined);
  }
});

test('A rejected key, a mismatched target or a non-test response cannot appear connected',async t=>{
  const api=express(),key='lemro_fixture_'+randomUUID(),target='site-abcdef123456';
  let fault;
  api.get('/api/v1/website-demo',(_req,res)=>{
    if(fault===401) return res.status(401).json({message:key});
    res.json({target,mode:'test',batch:'0123456789ab',total:0,count:0,ready:true,name:'X',message:'Hi',...fault});
  });
  const upstream=await host(t,api);
  for(fault of [401,{mode:'live'},{target:'site-fedcba654321'},{message:key}]){
    const app=express(),origin=await host(t,app);
    app.use('/demo',router({origin,upstream,keys:{[target]:key}}));
    const r=await fetch(origin+'/demo/preview');
    assert.equal(r.status,fault===401?403:502);
    assert.ok(!(await r.text()).includes(key));
  }
});
