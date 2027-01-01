// Fixed upstream, fixed methods, per-target sessions. Never forward browser-supplied
// authorization, arbitrary URLs or a production key to the sales endpoint.
const express=require('express');
const path=require('node:path');
const {performance}=require('node:perf_hooks');
const root='/demo', host='https://backco.us', service='https://lemro.us';
const targetId=/^(?:sample-)?(?:demo|site)-[a-f0-9]{12}$/;
const credential=/^[A-Za-z0-9_-]{30,120}$/;
const actions=new Set(['read','tee','cancel','lesson','simulator','credit','stripe','sale','event','email','reset','close']);

function configuredKey(target) {
  // A bad configuration must never take down Backco's unrelated routes.
  const keys=JSON.parse(process.env.LEMRO_DEMO_KEYS||'{}');
  if(!keys||typeof keys!=='object'||Array.isArray(keys))throw Error();
  if(Object.hasOwn(keys,target)){
    const key=keys[target];
    if(typeof key!=='string'||!key.trim())throw Error();
    return key.trim();
  }
  if(process.env.LEMRO_WEBSITE_TARGET?.trim()===target){
    const key=process.env.LEMRO_WEBSITE_KEY?.trim();
    if(!key)throw Error();
    return key;
  }
  return '';
}

function router({upstream=service,origin=host,keys}={}){
  const r=express.Router(),secure=origin.startsWith('https:');
  const test=origin!==host||upstream!==service;
  if(test&&(![origin,upstream].every(s=>/^http:\/\/127\.0\.0\.1:\d+$/.test(s))||
    !Object.values(keys||{}).every(k=>k.startsWith('lemro_fixture_'))))throw Error('Use loopback and fixture keys.');
  r.use((_req,res,next)=>{
    res.set({
      'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
      'X-Robots-Tag':'noindex, nofollow, noarchive','X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY',
      'Content-Security-Policy':"default-src 'none'; style-src 'self'; img-src 'self' data:; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
    });
    next();
  });
  require('./preview')(r,{origin,upstream,keys:test?(keys||{}):undefined,configuredKey});
  r.get('/',(_req,res)=>res.sendFile(path.join(__dirname,'public/demo.html')));
  r.get('/tools',(_req,res)=>res.sendFile(path.join(__dirname,'public/index.html')));
  r.use('/assets',express.static(path.join(__dirname,'public'),{index:false,redirect:false}));
  r.post('/api/:target/:verb',express.json({limit:'32kb'}),async(req,res)=>{
    const t=performance.now(), {target,verb}=req.params, opening=verb==='open';
    const fail=(n,message)=>res.status(n).json({message});
    if(req.headers.origin!==origin||req.headers['x-course-check']!=='1'||!req.is('application/json'))
      return fail(403,'Open the dashboard on its own website.');
    if(!targetId.test(target)||!['open','check','run'].includes(verb))return fail(404,'Choose a demo or website in LEMRO.');
    const name=(secure?'__Secure-':'')+'lemro_test_'+target;
    const opts={httpOnly:true,secure,sameSite:'strict',path:root+'/api/'+target};
    const data=req.body||{};
    const auth=opening?data.code:(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1);
    if(typeof auth!=='string'||!credential.test(auth))return fail(401,'Open the API demo from LEMRO Admin.');
    const headers={'Content-Type':'application/json','X-Lemro-Diagnostics':auth,'X-Lemro-Target':target};
    let method='POST',endpoint='/api/v1/diagnostics',body={};
    if(opening){
      endpoint+='/session';
      try{
        const key=test?keys?.[target]:configuredKey(target);
        if(key)headers.Authorization='Bearer '+key;
      }catch{return fail(503,'Check the demo key settings on the Backco server.');}
    }else if(verb==='check'){
      if(!actions.has(data.action))return fail(400,'Choose a listed check.');
      for(const k of ['action','version','request','sku','ref','event','time','quote']){
        if(typeof data[k]==='string'||typeof data[k]==='number')body[k]=data[k];
      }
      if(body.action==='close')res.clearCookie(name,opts);
    }else{
      method='GET';
      if(data.check==='ping')endpoint='/api/v1/ping';
      else if(data.check==='sales'){
        method='POST';endpoint='/api/v1/sales';
        if(!data.input||typeof data.input!=='object'||Array.isArray(data.input))return fail(400,'Enter a sale request.');
        body=data.input;
      }else if(typeof data.check==='string'&&/^[a-z][a-z0-9_-]{0,40}$/.test(data.check))endpoint+='/data/'+data.check;
      else return fail(400,'Choose a listed API.');
    }
    try{
      const result=await fetch(upstream+endpoint,{method,redirect:'error',headers,
        ...(method==='POST'?{body:JSON.stringify(body)}:{}),
        signal:AbortSignal.timeout(body.action==='stripe'?45000:18000)});
      if(!result.headers.get('content-type')?.includes('application/json'))
        return fail(502,'LEMRO did not return JSON. Check the API deployment.');
      const reply=await result.json();
      if([401,403].includes(result.status)){
        res.clearCookie(name,opts);
        return fail(result.status,reply.message||'Start a new session.');
      }
      const ms=Math.round(performance.now()-t);
      if(verb==='run'){
        if(result.ok&&(reply.target!==target||reply.mode!=='test'))return fail(502,'The response did not match this test site.');
        return res.json({method,endpoint,status:result.status,ms,
          response:result.status>=500?{message:'The API could not complete the request.'}:reply});
      }
      if(!result.ok)return fail(result.status,result.status<500&&typeof reply.message==='string'?reply.message:'LEMRO could not finish the check. Refresh before retrying.');
      if(body.action==='close')return res.json({closed:true});
      if(reply.target!==target)return fail(502,'Unexpected site. Open a fresh session.');
      if(opening){
        if(!credential.test(reply.token||''))return fail(502,'LEMRO did not create a session.');
        res.cookie(name,reply.token,{...opts,maxAge:30*60*1000});
        return res.json({opened:true});
      }
      if(!Array.isArray(reply.checks)||!Array.isArray(reply.history))return fail(502,'Incomplete diagnostics response.');
      const {site,course,at,checks,workspace,history,version,via,demo,sample,kind,ledger}=reply;
      return res.json({site,course,at,checks,workspace,history,version,via,demo,sample,kind,ledger,target,roundtrip:ms});
    }catch{
      return fail(502,'Could not reach LEMRO. Refresh before retrying.');
    }
  });
  r.use((_req,res)=>res.status(404).json({message:'Unknown demo route.'}));
  r.use((err,_req,res,_next)=>res.status(err.status===413?413:400).json({message:'Invalid demo request.'}));
  return r;
}
module.exports=router;
