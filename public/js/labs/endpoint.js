import {$,el,status,copyWithFeedback,download,table} from '../ui.js?v=2';
import {jsonPre} from '../pretty-json.js?v=1';
import {endpoint,modelPlan,mcpRequest,request,evaluate,classify,LEGACY,MODERN} from './endpoint-core.js';
let active=null,results=[],baseline=[],last=null,session=null;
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
    const d=el('details');d.append(el('summary',r.label+' · '+r.outcome+' · '+(r.status??'—')+' · '+(r.ms??'—')+' ms'));
    d.append(el('p',r.note,'muted'));
    if(r.raw!==undefined)d.append(r.raw?jsonPre(r.raw):el('pre','(empty response)','preview'));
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
    status('ep-status','Running… Requests go directly to the selected endpoint.');
    await fn(cfg);
    status('ep-status',active.signal.aborted?'Cancelled.':'Finished. Expand a result to inspect its response.');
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
export function init(){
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
  $('ep-save-baseline').onclick=()=>{baseline=summary();render();};
  $('ep-export').onclick=()=>download('endpoint-diagnostics.json',JSON.stringify({results:summary(),baseline},null,2),'application/json');
  $('ep-curl').onclick=()=>{if(last)copyWithFeedback($('ep-curl'),curl());};
  $('ep-clear').onclick=()=>{
    if(active){status('ep-status','Cancel the current run first.',true);return;}
    for(const id of ['ep-secret','ep-headers','ep-url','ep-model','ep-tool','ep-prompt'])$(id).value='';
    $('ep-args').value='{}';$('ep-body').value='{}';
    $('ep-models').replaceChildren();$('ep-tools').replaceChildren();
    results=[];baseline=[];last=null;session=null;render();status('ep-status','Cleared.');
  };
  $('ep-url').addEventListener('input',()=>{$('ep-secret').value='';$('ep-headers').value='';$('ep-models').replaceChildren();$('ep-tools').replaceChildren();session=null;});
}
