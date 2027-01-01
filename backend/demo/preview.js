'use strict';

// Direct, public demo. No delegated credentials or browser-selected targets.
// Even if the configured key also has production privileges, this module can
// reach only the simulated website endpoint, never the sales or payment API.
const express = require('express');
const site = /^site-[0-9a-f]{12}$/;
const batch = /^[0-9a-f]{12}$/;
const request = /^[0-9a-f]{32}$/;
const configError = 'Set the website target and its LEMRO key on the Backco server.';
const unavailable = 'LEMRO did not confirm the connection. Try again shortly.';

function configured(keys, configuredKey) {
  const options = keys || JSON.parse(process.env.LEMRO_DEMO_KEYS || '{}');
  const ids = Object.keys(options).filter(k => site.test(k));
  const target = (!keys && process.env.LEMRO_WEBSITE_TARGET?.trim()) || (ids.length === 1 ? ids[0] : '');
  if (!site.test(target)) return;
  const key = keys ? keys[target] : configuredKey(target);
  if (!key || !/^lemro_[a-zA-Z0-9_-]+$/.test(key) || key.startsWith('lemro_demo_')) return;
  return {target, key};
}

function payload(b) {
  if (!b || typeof b.id !== 'string' || !request.test(b.id) || typeof b.batch !== 'string' || !batch.test(b.batch)) return;
  const {action,id,batch: group,amount}=b;
  if (action==='refund' && Object.keys(b).length===3) return {action,id,batch:group};
  if (action==='sale' && Object.keys(b).length===4 && Number.isInteger(amount) && amount>=100 && amount<=100000)
    return {action,id,batch:group,amount};
}

module.exports = function preview(r,{origin,upstream,keys,configuredKey}) {
  let shared;
  async function handle(req,res) {
    const fail=(status,message)=>res.status(status).json({message});
    const write=req.method==='POST';
    if (write && (req.get('Origin')!==origin || req.get('X-Backco-Demo')!=='1' || !req.is('application/json')))
      return fail(403,'Use the demo page to send a test sale.');
    const input=write && payload(req.body);
    if (write && !input) return fail(400,'Choose a test amount from $1 to $1,000.');
    let config;
    try { config=configured(keys,configuredKey); } catch {}
    if(!config) return fail(503,configError);
    const {key,target}=config;
    const read=async()=>{
      const response=await fetch(upstream+'/api/v1/website-demo',{
        method:write?'POST':'GET',redirect:'error',signal:AbortSignal.timeout(10000),
        headers:{Authorization:'Bearer '+key,'X-Lemro-Target':target,'Content-Type':'application/json'},
        ...(write?{body:JSON.stringify(input)}:{})
      });
      if(!response.ok) return {status:response.status};
      const d=await response.json();
      if(d.mode!=='test'||d.target!==target||typeof d.message!=='string'||typeof d.name!=='string'||
         !Number.isSafeInteger(d.count)||!Number.isSafeInteger(d.total)||typeof d.ready!=='boolean'||
         typeof d.batch!=='string'||!batch.test(d.batch)||d.name.includes(key)||d.message.includes(key)) throw Error();
      const result={mode:'test',name:d.name,message:d.message,ready:d.ready,batch:d.batch,count:d.count,total:d.total};
      if(write){
        const receipt=d.receipt;
        if(d.batch!==input.batch||!receipt||!Number.isSafeInteger(receipt.at)||typeof receipt.ref!=='string'||
          !/^[0-9A-F]{8}$/.test(receipt.ref)||!Number.isSafeInteger(receipt.amount)||
          (input.action==='refund'?receipt.amount>=0:receipt.amount!==input.amount)) throw Error();
        result.receipt={ref:receipt.ref,at:receipt.at,amount:receipt.amount};
      }
      return {status:200,result};
    };
    try {
      // Share simultaneous reads for one second. Never cache or coalesce writes.
      if (!write && (!shared || shared.until<Date.now() || shared.key!==key || shared.target!==target))
        shared={key,target,until:Date.now()+1000,task:read()};
      const {result,status}=await (write?read():shared.task);
      if(write) shared=null;
      if(status===401||status===403) return fail(403,'The website key or target was rejected. Check the pairing in LEMRO Admin.');
      if(status===404) return fail(502,'The demo endpoint is unavailable. Check that LEMRO has been updated.');
      if(status===409) return fail(409,'The demo changed. Refresh before trying again.');
      if(status===429) return fail(429,'The demo is busy. Please wait a minute.');
      if(!result) return fail(502,unavailable);
      return res.json(result);
    } catch { return fail(502,unavailable); }
  }
  r.get('/preview',handle);
  r.post('/preview',express.json({limit:'1kb'}),handle);
};
