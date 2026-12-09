import test from 'node:test';
import assert from 'node:assert/strict';
import {checkUrl,ladder,chatPlan,shapeOf,percentile,sendOnce,runRamp,summarize,knee,flags,probePlans,judge,makeReport,readReport,analyze,cli,LIMITS} from '../public/js/loadcheck.mjs';

const sample=(o)=>({c:1,t:0,ms:100,ttfb:50,status:200,err:null,retry:null,gap:0,shape:null,...o});

test('URL rules, ladder and chat plan',()=>{
  assert.throws(()=>checkUrl('http://example.com'));
  assert.throws(()=>checkUrl('https://u:p@example.com'));
  assert.equal(checkUrl('http://localhost:8080/x').port,'8080');
  assert.deepEqual(ladder(16),[1,2,4,8,16]);
  assert.deepEqual(ladder(12),[1,2,4,8,12]);
  assert.deepEqual(ladder(1),[1]);
  const p=chatPlan('https://gw.example.com/v1/chat/completions','m','hi',true);
  assert.equal(p.url,'https://gw.example.com/v1/chat/completions');
  assert.equal(JSON.parse(p.body).stream,true);
  assert.throws(()=>chatPlan('https://gw.example.com/v1',' '));
});

test('error body shapes',()=>{
  assert.equal(shapeOf('{"error":{"type":"x","message":"y"}}'),'{error{message,type}}');
  assert.equal(shapeOf('{"detail":"no"}'),'{detail}');
  assert.equal(shapeOf('<!DOCTYPE html><html>'),'html');
  assert.equal(shapeOf(''),'empty');
  assert.equal(shapeOf('nope'),'text');
});

test('percentile is nearest-rank',()=>{
  const a=Array.from({length:100},(_,i)=>i+1);
  assert.equal(percentile(a,50),50);
  assert.equal(percentile(a,95),95);
  assert.equal(percentile(a,99),99);
  assert.equal(percentile([],50),null);
});

test('sendOnce: status, Retry-After, error shape, stream gap, timeout, network failure',async()=>{
  let clock=0;const tick=()=>clock;
  const r429=await sendOnce({url:'https://x.test',fetcher:async()=>new Response('{"detail":"slow"}',{status:429})});
  assert.equal(r429.status,429);assert.equal(r429.retry,false);assert.equal(r429.shape,'{detail}');
  const withRetry=await sendOnce({url:'https://x.test',fetcher:async()=>new Response('',{status:429,headers:{'retry-after':'2'}})});
  assert.equal(withRetry.retry,true);
  // A stream whose second chunk arrives 6 s after the first.
  const stream=new ReadableStream({pull(c){clock+=this.n?6000:10;c.enqueue(new TextEncoder().encode('data: x\n\n'));if(++this.n>1)c.close();},n:0});
  const s=await sendOnce({url:'https://x.test',clock:tick,fetcher:async()=>new Response(stream,{headers:{'content-type':'text/event-stream'}})});
  assert.ok(s.gap>=6000,'gap '+s.gap);
  const to=await sendOnce({url:'https://x.test',timeoutMs:20,fetcher:(u,i)=>new Promise((_,rej)=>i.signal.addEventListener('abort',()=>rej(Error('abort'))))});
  assert.equal(to.err,'timeout');
  const net=await sendOnce({url:'https://x.test',fetcher:async()=>{throw TypeError('Failed to fetch');}});
  assert.equal(net.err,'network');assert.equal(net.status,0);
  const init={};await sendOnce({url:'https://x.test',method:'POST',body:'{}',fetcher:async(u,i)=>{Object.assign(init,i);return new Response('');}});
  assert.equal(init.credentials,'omit');assert.equal(init.redirect,'error');assert.equal(init.headers.get('content-type'),'application/json');
});

test('runRamp honors the request cap, steps and early stop',async()=>{
  let clock=0;
  const send=async()=>{clock+=100;return sample({});};
  // The fake clock moves 100 ms per request, so each 1 s step sends 10 requests whatever the width.
  const r=await runRamp({send,steps:[1,2,4],stepSeconds:1,total:40,clock:()=>clock});
  assert.equal(r.samples.length,30);
  assert.deepEqual(r.windows.map(w=>w.c),[1,2,4]);
  assert.equal(r.stopped,null);
  const capped=await runRamp({send,steps:[1,2,4,8],stepSeconds:1,total:12,clock:()=>clock});
  assert.equal(capped.stopped,'request cap reached');
  // Half failing at a step stops the ramp there; the backoff after each 500 is real time, so keep it short.
  const bad=await runRamp({send:async()=>{clock+=300;return sample({status:500});},steps:[1,2],stepSeconds:1.2,total:50,clock:()=>clock});
  assert.match(bad.stopped,/half the requests failed at 1/);
  const ctl=new AbortController();ctl.abort();
  assert.equal((await runRamp({send,steps:[1],stepSeconds:1,total:5,signal:ctl.signal})).stopped,'cancelled');
});

function fakeRun(){
  // Healthy at 1 and 2; latency bends at 4; 429s without Retry-After and two 100 s proxy cut-offs at 8.
  const samples=[],windows=[];let t=0;
  for(const [c,ms,extra] of [[1,100],[2,110],[4,400],[8,900]]){
    windows.push({c,start:t,end:t+10000});
    for(let i=0;i<20;i++)samples.push(sample({c,t:t+i*400,ms,ttfb:ms/2}));
    if(c===8){
      for(let i=0;i<5;i++)samples.push(sample({c,t:t+i,ms:5,status:429,retry:false,shape:'{detail}'}));
      samples.push(sample({c,t:t+5,ms:100300,status:502,shape:'html'}),sample({c,t:t+6,ms:99800,status:524,shape:'html'}));
    }
    t+=10000;
  }
  return {env:'browser',samples,windows};
}

test('summary, knee and flags find the planted problems',()=>{
  const {env,samples,windows}=fakeRun();
  const steps=summarize(samples,windows);
  assert.equal(steps[0].p50,100);
  assert.equal(steps[3].codes['429'],5);
  assert.equal(steps[3].codes['5xx'],2);
  assert.deepEqual(knee(steps),{at:4,from:100,fromC:1,to:400});
  const f=flags({env,samples,steps,timeoutMs:60000});
  const titles=f.map(x=>x.title).join('\n');
  assert.match(titles,/Failures cluster at ~100 s/);
  assert.match(titles,/server errors \(502, 524\)/);
  assert.match(titles,/Rate limited from 8 in parallel, with no Retry-After/);
  assert.match(titles,/Latency bends at 4/);
  assert.match(titles,/Errors come back in 2 different shapes/);
  assert.equal(f[0].level,'bad');
  assert.ok(f.find(x=>/Retry-After/.test(x.title)).detail.includes('CORS'));
  assert.match(titles,/browser may queue/);
  assert.ok(!flags({env:'cli',samples,steps,timeoutMs:60000}).some(x=>/browser may queue/.test(x.title)));
});

test('a clean run says so, and latency creep is caught',()=>{
  const samples=Array.from({length:20},(_,i)=>sample({t:i*100,ms:100}));
  const steps=summarize(samples,[{c:1,start:0,end:2000}]);
  assert.equal(flags({env:'cli',samples,steps})[0].level,'ok');
  const creep=Array.from({length:20},(_,i)=>sample({t:i*100,ms:i<5?100:i>=15?600:300}));
  const f=flags({env:'cli',samples:creep,steps:summarize(creep,[{c:1,start:0,end:2000}])});
  assert.ok(f.some(x=>/creeps up/.test(x.title)));
});

test('a run where everything is rejected is not called clean',()=>{
  const samples=Array.from({length:6},(_,i)=>sample({t:i*10,status:404,shape:'{error}'}));
  const f=flags({env:'cli',samples,steps:summarize(samples,[{c:1,start:0,end:100}])});
  assert.equal(f[0].level,'bad');assert.match(f[0].title,/6 requests rejected \(404\)/);
  assert.ok(!f.some(x=>x.level==='ok'));
});

test('probes: plans, and 5xx or no-auth success are flagged',()=>{
  const plan={url:'https://x.test/v1/chat/completions',method:'POST',body:JSON.stringify({model:'m',messages:[{role:'user',content:'hi'}]}),headers:{Authorization:'Bearer t','Content-Type':'application/json'}};
  const ps=probePlans(plan);
  assert.deepEqual(ps.map(p=>p.id),['noauth','path','empty','badjson','ctype','maxtok','unicode','big']);
  assert.equal(ps[0].plan.headers.Authorization,undefined);
  assert.equal(ps[1].plan.url,'https://x.test/v1/chat/completions/__littletools_missing');
  assert.deepEqual(Object.keys(ps[4].plan.headers).filter(k=>/content-type/i.test(k)),['content-type']);
  assert.equal(JSON.parse(ps[6].plan.body).messages[0].content.includes('😀'),true);
  assert.ok(ps[7].plan.body.length>2*1024*1024);
  assert.deepEqual(probePlans({url:'https://x.test/a',method:'GET',headers:{}}).map(p=>p.id),['path']);
  assert.equal(judge('badjson',sample({status:500})).verdict,'bad');
  assert.equal(judge('noauth',sample({status:200})).verdict,'bad');
  assert.equal(judge('noauth',sample({status:401})).verdict,'ok');
  assert.equal(judge('empty',sample({status:200})).verdict,'warn');
});

test('report round-trips, keeps only the host, and rejects junk',()=>{
  const {samples,windows}=fakeRun();
  const rep=makeReport({env:'cli',url:'https://gw.example.com/tenant/123/v1?key=secret',mode:'chat POST',config:{timeoutMs:60000},ramp:{samples,windows,stopped:null},probes:[],startedAt:'2026-12-09T00:00:00Z'});
  const text=JSON.stringify(rep);
  assert.equal(rep.target,'gw.example.com');
  assert.ok(!text.includes('tenant')&&!text.includes('secret'));
  const back=readReport(JSON.parse(text));
  assert.equal(back.samples.length,samples.length);
  assert.deepEqual(back.samples[back.samples.length-1],{...samples[samples.length-1]});
  assert.equal(analyze(back).knee.at,4);
  assert.throws(()=>readReport({tool:'other'}));
  assert.throws(()=>readReport({...rep,samples:[[1,2,3]]}));
});

test('cli: help, argument errors, caps and a local run',async()=>{
  const lines=[];const log=(s)=>lines.push(s);
  assert.equal(await cli(['--help'],{log}),0);
  assert.match(lines.join('\n'),/--bearer-env/);
  await assert.rejects(cli(['--url','https://x.test','--max',String(LIMITS.cli.parallel+1)]),/--max/);
  await assert.rejects(cli(['--url','https://x.test','--nope','1']),/Unknown option/);
  await assert.rejects(cli(['--url','https://x.test','--bearer-env','LC_EMPTY_VAR'],{env:{}}),/empty/);
  const {mkdtemp,readFile}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');
  const out=join(await mkdtemp(join(tmpdir(),'lc-')),'r.json');
  let seenAuth=null;
  const fetcher=async(u,i)=>{seenAuth=i.headers.get('authorization');return new Response('{"choices":[{"message":{"content":"hi"}}]}',{headers:{'content-type':'application/json'}});};
  const code=await cli(['--url','http://localhost:1/v1','--mode','chat','--model','m','--bearer-env','LC_T','--max','2','--step-seconds','0.05','--total','6','--out',out],{env:{LC_T:'tok'},log,err:()=>{},fetcher});
  assert.equal(code,0);
  assert.equal(seenAuth,'Bearer tok');
  const rep=JSON.parse(await readFile(out,'utf8'));
  assert.equal(rep.target,'localhost:1');
  assert.ok(!JSON.stringify(rep).includes('tok'));
  assert.ok(readReport(rep).samples.length>0);
});
