import {renderConsole} from '../console.js?v=2';
import {$,el,status,copyWithFeedback,download,table} from '../ui.js?v=4';
import {jsonEditor,refreshJsonEditor} from '../pretty-json.js?v=3';
import {endpoint,modelPlan,mcpRequest,request,evaluate,classify,LEGACY,MODERN} from './endpoint-core.js?v=1';
import {LIMITS,ladder,chatPlan,sendOnce,runRamp,runProbes,makeReport,readReport,analyze} from '../loadcheck.mjs?v=1';
import {renderLoad} from './load-view.js?v=2';
import {statusHelp} from '../http-status.js?v=2';
let active=null,results=[],baseline=[],last=null,session=null,loadReport=null;
const val=id=>$(id).value;
const modelKinds=['models','chat','responses','stream','tools','json','embeddings'];
function config(){
  const url=endpoint(val('ep-url')).href;
  const headers={};
  const secret=val('ep-secret');
  const auth=val('ep-auth');
  if(auth==='bearer'&&secret) headers.Authorization='Bearer '+secret;
  if(auth==='key'&&secret) {
    const name=val('ep-key-name').trim();
    if(!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name)) throw Error('Invalid header name.');
    headers[name]=secret;
  }
  const extra=JSON.parse(val('ep-headers')||'{}');
  if(!extra||Array.isArray(extra)||typeof extra!=='object') throw Error('Headers must be a JSON object.');
  for(const [k,v] of Object.entries(extra)) {
    if(typeof v!=='string')throw Error('Header values must be strings.');
    if(/^(cookie|host|origin|referer|content-length|mcp-session-id|mcp-protocol-version|mcp-method|mcp-name)$/i.test(k))throw Error('Reserved header: '+k);
    if(Object.keys(headers).some(h=>h.toLowerCase()===k.toLowerCase()))throw Error('Duplicate header: '+k);
    Object.defineProperty(headers,k,{value:v,enumerable:true,configurable:true});
  }
  new Headers(headers);
  return {url,headers,model:val('ep-model'),prompt:val('ep-prompt'),version:val('ep-version')};
}
function render(){
  const root=$('ep-results');root.replaceChildren();
  for(const r of results){
    const d=el('details'), head=el('summary',undefined,'ep-result-head');
    const badge=el('span',r.outcome,'pill '+(r.outcome==='PASS'?'ok':r.outcome==='FAIL'?'bad':''));
    head.append(el('strong',r.label),badge,statusHelp(r.status??'network',String(r.status??'—')),el('span',r.ms==null?'—':r.ms+' ms','muted ep-time'));
    d.append(head);
    d.append(el('p',r.note,'muted'));
    if(Number.isInteger(r.status)&&r.status>=100&&r.status<=599){
      const a=el('a','Understand HTTP '+r.status+' ↗','muted');
      a.href='https://dumps.chriscyanya.com/explorables/http-status.html#'+r.status;a.target='_blank';a.rel='noopener noreferrer';d.append(a);
    }
    if(r.raw!==undefined){const out=el('div',undefined,'preview structured-output');out.tabIndex=0;renderConsole(out,r.raw||'(empty response)');d.append(out);}
    root.append(d);
  }
  const compare=$('ep-compare');compare.replaceChildren();
  if(baseline.length)compare.append(table(['Test','Baseline','Current','Δ ms'],baseline.map(a=>{
    const b=results.findLast(x=>x.label===a.label);
    return [a.label,a.outcome+' / '+(a.status??'—'),b?b.outcome+' / '+(b.status??'—'):'Not run',Number.isFinite(a.ms)&&Number.isFinite(b?.ms)?b.ms-a.ms:'—'];
  })));
}
function record(r){results.push(r);if(results.length>24)results.shift();render();}
function summary(){return results.map(({label,outcome,status,ms,ttfb})=>({label,outcome,status,ms,ttfb}));}
async function execute(label,plan,headers,check=()=>true,rpcId){
  last={method:plan.method,url:plan.url,headers:[...new Headers({...headers,...plan.headers}).keys()],body:plan.body!==undefined};
  try{
    const r=await request({...plan,headers:{...headers,...plan.headers},signal:active.signal,rpcId});
    const pass=r.ok&&!r.truncated&&check(r);
    record({label,outcome:pass?'PASS':r.truncated?'INCOMPLETE':'FAIL',status:r.status,ms:r.ms,ttfb:r.ttfb,note:classify(r.status)+' Headers received '+r.ttfb+' ms; '+(r.type||'unknown content type')+'. '+(r.truncated?'Response capped at 128 KiB. ':r.ok&&!pass?'Expected protocol response not observed. ':'')+'Visible headers: '+r.headers.join(', '),raw:r.raw});
    return {r,pass};
  }catch{
    record({label,outcome:active.signal.aborted?'CANCELLED':'INCONCLUSIVE',note:'No readable HTTP response. Possible CORS, DNS, TLS, redirect, timeout, network or browser policy issue. Try the same request from a trusted terminal.'});
    return {r:null,pass:false};
  }
}
async function run(fn,clear=false){
  if(active)return;
  try {
    const cfg=config();
    if(clear){results=[];render();}
    active=new AbortController();
    $('ep-cancel').disabled=false;
    document.querySelectorAll('[data-ep-run]').forEach(b=>b.disabled=true);
    status('ep-status','Running…');
    const msg=await fn(cfg);
    status('ep-status',active.signal.aborted?'Cancelled.':msg||'Finished.');
  }catch(e){status('ep-status',e.message,true);}
  finally{
    active=null;$('ep-cancel').disabled=true;
    document.querySelectorAll('[data-ep-run]').forEach(b=>b.disabled=false);
  }
}
async function modelTest(cfg,kind){
  const plan=modelPlan(kind,cfg.url,cfg.model,cfg.prompt);
  const {r,pass}=await execute(kind,plan,cfg.headers,r=>evaluate(kind,r.data,r.events));
  if(kind==='models'&&pass){
    const ids=r.data.data.map(m=>m.id).slice(0,200);
    $('ep-models').replaceChildren(...ids.map(id=>{const opt=el('option');opt.value=id;return opt;}));
    if(!cfg.model&&ids.length){$('ep-model').value=ids[0];cfg.model=ids[0];}
  }
}
let seq=0;
async function rpc(cfg,method,params={},version=cfg.version,notification=false){
  const id=notification?null:++seq;
  const plan=mcpRequest(method,params,id,version);
  if(session?.id&&version!==MODERN)plan.headers['Mcp-Session-Id']=session.id;
  return execute(method,{url:cfg.url,method:'POST',...plan},cfg.headers,r=>{
    if(notification)return r.status===202||r.status===204;
    const data=r.data;
    if(data?.jsonrpc!=='2.0'||data.id!==id||data.error||!data.result)return false;
    if(method==='initialize')return typeof data.result.protocolVersion==='string';
    if(method.endsWith('/list'))return Array.isArray(data.result[method.split('/')[0]]);
    if(method==='tools/call')return data.result.isError!==true&&data.result.resultType!=='input_required';
    return true;
  },notification?undefined:id);
}
async function connectMcp(cfg){
  session=null;
  if(cfg.version===MODERN){
    const {r,pass}=await rpc(cfg,'server/discover');
    if(pass)session={version:MODERN,cap:r.data.result.capabilities||{}};
    else return false;
  }else{
    const {r,pass}=await rpc(cfg,'initialize',{protocolVersion:LEGACY,capabilities:{},clientInfo:{name:'littletools',version:'1.0'}},'');
    if(!pass)return false;
    const v=r.data.result.protocolVersion;
    if(!['2025-11-25','2025-06-18','2025-03-26'].includes(v))throw Error('Unsupported negotiated MCP version: '+v);
    session={version:v,id:r.session,cap:r.data.result.capabilities||{}};
    if(!(await rpc(cfg,'notifications/initialized',{},v,true)).pass)return false;
  }
  return true;
}
async function discover(cfg){
  if(!await connectMcp(cfg))return;
  for(const kind of ['tools','resources','prompts']){
    if(active.signal.aborted)break;
    if(!session.cap[kind])continue;
    const {r,pass}=await rpc(cfg,kind+'/list',{},session.version);
    if(kind==='tools'&&pass){
      const names=r.data.result.tools.map(t=>t.name).filter(n=>typeof n==='string');
      $('ep-tools').replaceChildren(...names.slice(0,200).map(n=>{const opt=el('option');opt.value=n;return opt;}));
    }
  }
}
function quote(s){return "'"+String(s).replace(/'/g,"'\\''")+"'";}
function curl(){
  if(!last)return '';
  const u=endpoint(last.url);for(const k of [...u.searchParams.keys()])u.searchParams.set(k,'REPLACE_ME');
  return ['curl -i --max-time 25 -X '+last.method+' '+quote(u.href),...last.headers.map(h=>'-H '+quote(h+': '+(h==='content-type'?'application/json':'REPLACE_ME'))),...(last.body?['--data-binary @request.json']:[])].join(' \\\n  ');
}
const MAXES=[1,2,4,8,16];
const loadMax=()=>MAXES[+val('ep-load-max')]||8;
function loadPlan(cfg){
  const mode=val('ep-load-mode');
  if(mode==='rest'){
    const method=val('ep-method');
    return {mode,plan:{url:cfg.url,method,body:['GET','HEAD'].includes(method)?undefined:JSON.stringify(JSON.parse(val('ep-body')||'{}')),headers:cfg.headers}};
  }
  return {mode,plan:{...chatPlan(cfg.url,cfg.model,cfg.prompt,mode==='stream'),headers:cfg.headers}};
}
function showLoad(r,live){
  $('ep-load-section').hidden=false;
  renderLoad($('ep-load-out'),r,analyze(r),live);
}
async function loadRun(cfg){
  const {mode,plan}=loadPlan(cfg);
  const max=Math.min(loadMax(),LIMITS.browser.parallel);
  const total=Math.min(LIMITS.browser.total,Math.max(10,Math.round(+val('ep-load-total')||200)));
  const stepSeconds=Math.min(30,Math.max(3,+val('ep-load-secs')||8));
  const steps=ladder(max), host=new URL(plan.url).host;
  if(!confirm(`Send up to ${total} ${plan.method} requests to ${host}, ramping ${steps.join(', ')} in parallel?\n\nOnly test endpoints you're authorized to test. Inference endpoints bill per request.`))return 'Load check not sent.';
  const config={max,stepSeconds,total,timeoutMs:60000};
  const startedAt=new Date().toISOString();
  const send=(p=plan)=>sendOnce({...p,timeoutMs:config.timeoutMs,signal:active.signal});
  const live={env:'browser',target:host,mode:mode+' '+plan.method,config,stopped:null,windows:[],samples:[],probes:[]};
  let cur=null,timer=0;
  const paint=()=>{timer=0;const w=cur?[...live.windows,{...cur,end:Math.max(cur.start+1,performance.now()-t0)}]:live.windows;showLoad({...live,windows:w},true);};
  const t0=performance.now();
  $('ep-load-save').disabled=true;loadReport=null;
  status('ep-status','Load check running. Cancel stops it.');
  paint();
  const ramp=await runRamp({send,steps,stepSeconds,total,signal:active.signal,
    onStep:s=>{if(cur)live.windows.push({...cur,end:s.start});cur=s;},
    onSample:(s,all)=>{live.samples=all;if(!timer)timer=setTimeout(paint,300);}});
  clearTimeout(timer);
  const probes=$('ep-load-probes').checked&&!active.signal.aborted?await runProbes({plan,send,signal:active.signal}):[];
  loadReport=makeReport({env:'browser',url:plan.url,mode:live.mode,config,ramp,probes,startedAt});
  showLoad(readReport(loadReport),false);
  $('ep-load-save').disabled=false;
  return 'Load check finished: findings and charts are on the right.';
}
function loadCommand(){
  const cfg=config();
  const {mode,plan}=loadPlan(cfg);
  const q=s=>"'"+String(s).replace(/'/g,"'\\''")+"'";
  const parts=['node loadcheck.mjs','--url '+q(mode==='rest'?plan.url:cfg.url),'--mode '+mode];
  const env=[];
  if(mode==='rest'){parts.push('--method '+plan.method);if(plan.body!==undefined)parts.push('--data @request.json');}
  else{parts.push('--model '+q(cfg.model.trim()));if(cfg.prompt)parts.push('--prompt '+q(cfg.prompt));}
  const auth=val('ep-auth'),keyName=val('ep-key-name').trim().toLowerCase();
  for(const k of Object.keys(cfg.headers)){
    const lk=k.toLowerCase();
    if(auth==='bearer'&&lk==='authorization'){parts.push('--bearer-env LOADCHECK_TOKEN');env.push("read -rs LOADCHECK_TOKEN && export LOADCHECK_TOKEN");}
    else if(auth==='key'&&lk===keyName){parts.push('--key-env '+q(keyName+'=LOADCHECK_KEY'));env.push("read -rs LOADCHECK_KEY && export LOADCHECK_KEY");}
    else parts.push('-H '+q(k+': REPLACE_ME'));
  }
  parts.push('--max '+Math.max(16,loadMax()),'--step-seconds '+val('ep-load-secs'),'--total '+Math.max(500,+val('ep-load-total')||0));
  if($('ep-load-probes').checked)parts.push('--probes');
  return ['curl -fsSO '+location.origin+'/js/loadcheck.mjs',...env,parts.join(' \\\n  ')].join('\n');
}
export function init(){
  $('ep-http-help').append(statusHelp());
  for(const id of ['ep-headers','ep-args','ep-body'])jsonEditor($(id));
  const fields=()=>{
    $('ep-key-field').hidden=val('ep-auth')!=='key';
    $('ep-secret-field').hidden=val('ep-auth')==='none';
    $('ep-body-field').hidden=['GET','HEAD'].includes(val('ep-method'));
  };
  $('ep-auth').addEventListener('change',fields);
  $('ep-method').addEventListener('change',fields);
  fields();
  $('ep-models-run').onclick=()=>run(c=>modelTest(c,'models'),true);
  $('ep-suite').onclick=()=>{
    if(!confirm('Run selected synthetic inference tests? Provider charges may apply. Tool calls are simulated and never executed.'))return;
    run(async c=>{for(const k of modelKinds)if($('ep-test-'+k).checked&&!active.signal.aborted)await modelTest(c,k);},true);
  };
  $('ep-rest-run').onclick=()=>{
    const method=val('ep-method');
    if(!['GET','HEAD'].includes(method)&&!confirm('Send '+method+' to the exact URL? This may modify the remote system.'))return;
    run(c=>execute('REST '+method,{url:c.url,method,body:['GET','HEAD'].includes(method)?undefined:JSON.parse(val('ep-body'))},c.headers),true);
  };
  $('ep-mcp-run').onclick=()=>run(discover,true);
  $('ep-call').onclick=()=>{
    const name=val('ep-tool').trim();
    if(!name||!confirm('Execute MCP tool "'+name+'"? It may modify remote systems or incur charges.'))return;
    run(async c=>{
      const args=JSON.parse(val('ep-args'));
      if(!args||Array.isArray(args)||typeof args!=='object')throw Error('Arguments must be an object.');
      if(await connectMcp(c))await rpc(c,'tools/call',{name,arguments:args},session.version);
    },true);
  };
  $('ep-cancel').onclick=()=>active?.abort();
  const outs=()=>{$('ep-load-max-out').textContent=loadMax();$('ep-load-secs-out').textContent=val('ep-load-secs');};
  $('ep-load-max').oninput=outs;$('ep-load-secs').oninput=outs;outs();
  $('ep-load-run').onclick=()=>run(loadRun);
  $('ep-load-cli').onclick=()=>{try{copyWithFeedback($('ep-load-cli'),loadCommand());}catch(e){status('ep-status',e.message,true);}};
  $('ep-load-save').onclick=()=>{if(loadReport)download('loadcheck-'+loadReport.target.replace(/[^a-z0-9.-]/gi,'_')+'.json',JSON.stringify(loadReport),'application/json');};
  $('ep-load-import').onchange=async e=>{
    const f=e.target.files[0];e.target.value='';
    if(!f)return;
    try{
      if(f.size>8*1024*1024)throw Error('Report is larger than 8 MiB.');
      const raw=JSON.parse(await f.text());
      const r=readReport(raw);loadReport=raw;showLoad(r,false);$('ep-load-save').disabled=false;
      status('ep-status','Imported a '+(r.env==='cli'?'terminal':'browser')+' report for '+r.target+'.');
    }catch(err){status('ep-status',err.message,true);}
  };
  $('ep-save-baseline').onclick=()=>{baseline=summary();render();};
  $('ep-export').onclick=()=>download('endpoint-diagnostics.json',JSON.stringify({results:summary(),baseline},null,2),'application/json');
  $('ep-curl').onclick=()=>{if(last)copyWithFeedback($('ep-curl'),curl());};
  $('ep-clear').onclick=()=>{
    if(active){status('ep-status','Cancel the current run first.',true);return;}
    for(const id of ['ep-secret','ep-headers','ep-url','ep-model','ep-tool','ep-prompt'])$(id).value='';
    $('ep-args').value='{}';$('ep-body').value='{}';
    for(const id of ['ep-headers','ep-args','ep-body'])refreshJsonEditor($(id));
    $('ep-models').replaceChildren();$('ep-tools').replaceChildren();
    results=[];baseline=[];last=null;session=null;loadReport=null;render();
    $('ep-load-out').replaceChildren();$('ep-load-section').hidden=true;$('ep-load-save').disabled=true;
    status('ep-status','Cleared.');
  };
  $('ep-url').addEventListener('input',()=>{$('ep-secret').value='';$('ep-headers').value='';refreshJsonEditor($('ep-headers'));$('ep-models').replaceChildren();$('ep-tools').replaceChildren();session=null;});
}
