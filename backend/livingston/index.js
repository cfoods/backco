// A narrow, same-origin gateway. Never proxy arbitrary URLs, customer cookies,
// admin credentials or an API key supplied by a browser.
const express = require('express');
const path = require('node:path');
const { performance } = require('node:perf_hooks');
const actions = new Set(['read','tee','cancel','lesson','simulator','credit','stripe','sale','event','email','reset','close']);
const token = /^[a-zA-Z0-9_-]{30,120}$/;
const root = '/livingston';
const site = 'https://backco.us';

function router({ upstream = 'https://lemro.us', origin = site, key = process.env.LEMRO_WEBSITE_KEY || '' } = {}) {
  const r = express.Router(), secure = origin.startsWith('https:');
  const name = secure ? '__Secure-lgc_check' : 'lgc_check';
  const opts = { httpOnly:true, secure, sameSite:'strict', path:root+'/api' };
  // The factory's origin/upstream overrides are only for loopback tests.
  if (origin !== site || upstream !== 'https://lemro.us') {
    if (![origin,upstream].every(x=>/^http:\/\/127\.0\.0\.1:\d+$/.test(x)) || key && !key.startsWith('lemro_fixture_'))
      throw Error('Use loopback and a fixture key for tests.');
  }
  r.use((_req,res,next)=>{
    res.set({
      'Cache-Control':'private, no-store',
      'Referrer-Policy':'no-referrer',
      'X-Robots-Tag':'noindex, nofollow, noarchive',
      'X-Content-Type-Options':'nosniff',
      'X-Frame-Options':'DENY',
      'Content-Security-Policy':"default-src 'none'; style-src 'self'; img-src 'self' data:; script-src 'self'; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"
    });
    next();
  });
  r.get('/',(_req,res)=>res.redirect(302,root+'/demo'));
  r.get('/demo',(_req,res)=>res.sendFile(path.join(__dirname,'public/index.html')));
  r.use('/assets',express.static(path.join(__dirname,'public'),{index:false,redirect:false}));
  // Consume the invite once. The short-lived grant stays in an HttpOnly cookie.
  r.post(['/api/open','/api/check'],express.json({limit:'3kb'}),async (req,res)=>{
    const t=performance.now(), opening=req.path==='/api/open';
    const fail=(n,message)=>res.status(n).json({message});
    if(req.headers.origin!==origin || req.headers['x-course-check']!=='1' || !req.is('application/json'))
      return fail(403,'Open the dashboard on its own website.');
    const data=req.body || {};
    const auth=opening ? data.code : (req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='))?.slice(name.length+1);
    if(typeof auth!=='string'||!token.test(auth))return fail(401,'Start a session in LEMRO Admin.');
    if(!opening&&!actions.has(data.action))return fail(400,'Choose a listed check.');
    const body={};
    if(!opening)for(const k of ['action','version','request','sku','ref','event','time','quote']){
      if(typeof data[k]==='string' || typeof data[k]==='number')body[k]=data[k];
    }
    if(body.action==='close')res.clearCookie(name,opts);
    const headers={'Content-Type':'application/json','X-Lemro-Diagnostics':auth};
    if(key.trim())headers.Authorization='Bearer '+key.trim();
    try{
      const result=await fetch(upstream+'/api/v1/diagnostics'+(opening?'/session':''),{
        method:'POST',redirect:'error',headers,body:JSON.stringify(body),
        signal:AbortSignal.timeout(body.action==='stripe'?45000:15000)
      });
      if(!result.headers.get('content-type')?.includes('application/json'))
        return fail(502,'LEMRO did not return diagnostics. Check the API deployment.');
      const reply=await result.json();
      if(!result.ok){
        if([401,403].includes(result.status))res.clearCookie(name,opts);
        return fail(result.status,result.status===404?'Update the LEMRO diagnostics service first.':
          result.status<500 && typeof reply.message==='string'?reply.message:'LEMRO could not finish the check. Refresh to verify the result.');
      }
      if(opening){
        if(!token.test(reply.token||''))return fail(502,'LEMRO did not create a session.');
        res.cookie(name,reply.token,{...opts,maxAge:30*60*1000});
        return res.json({opened:true});
      }
      if(body.action==='close')return res.json({closed:true});
      if(!Array.isArray(reply.checks)||!Array.isArray(reply.history))return fail(502,'Incomplete diagnostics response.');
      const {site,course,at,checks,workspace,history,version,via,ms}=reply;
      return res.json({site,course,at,checks,workspace,history,version,via,ms,roundtrip:Math.round(performance.now()-t)});
    }catch{
      return fail(502,'Could not reach LEMRO. Refresh to check the result before trying again.');
    }
  });
  r.use((_req,res)=>res.status(404).json({message:'Unknown diagnostics route.'}));
  r.use((err,_req,res,_next)=>res.status(err.status===413?413:400).json({message:'Invalid diagnostics request.'}));
  return r;
}
module.exports=router;
