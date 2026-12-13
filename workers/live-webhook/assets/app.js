import { jsonView } from './json-view.js';

import { statusHelp } from './http-status.js?v=1';

const $=id=>document.getElementById(id);
$('http-help').append(statusHelp());
let challenge='',widget=null,socket=null,active=null,history=[],selected=-1,timer=null,sendingSample=false;
const status=(id,text)=>{$(id).textContent=text;};
const quote=x=>"'"+String(x).replace(/'/g,"'\\''")+"'";
function node(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
function clearChallenge(){challenge='';$('create').disabled=true;if(widget!==null)window.turnstile.reset(widget);}
function sync(){
  const connected=socket?.readyState===WebSocket.OPEN&&active?.ready;
  $('sample').disabled=!connected||sendingSample;
  $('copy-url').disabled=!connected;
  $('curl').disabled=!connected;
}
async function copy(text,id='state'){try{await navigator.clipboard.writeText(text);status(id,'Copied.');}catch{status(id,'Clipboard unavailable. Select the text to copy it manually.');}}
function detail(){
  const root=$('detail');root.replaceChildren();
  const entry=history[selected];if(!entry){root.textContent='Select a request.';return;}
  root.append(node('p',entry.method+' '+(entry.path||'/')+' · '+entry.bytes+' bytes · '+new Date(entry.at).toLocaleTimeString()));
  const bodyLabel=entry.mode==='raw'?'Body':'Body preview';
  const blocks=[
    ['Payload shape',entry.shape===null?'No structured JSON or form payload detected.':JSON.stringify(entry.shape,null,2),true],
    ['Headers',JSON.stringify(entry.headers,null,2),entry.mode==='raw'],
    ['Query parameters',JSON.stringify(entry.query,null,2),false],
    [bodyLabel,entry.body===null?'Hidden in shape-only mode.':entry.body,true],
  ];
  const template=node('button','Copy request cURL template');template.onclick=()=>{
    const u=new URL($('url').value+(entry.path&&entry.path!=='/'?entry.path:''));for(const [key] of entry.query)u.searchParams.append(key,'REPLACE_ME');
    const args=['curl -i -X '+entry.method+' '+quote(u.href)];
    if(entry.format==='json')args.push("-H 'Content-Type: application/json'");
    if(entry.format==='form')args.push("-H 'Content-Type: application/x-www-form-urlencoded'");
    if(entry.bytes&&!['GET','HEAD'].includes(entry.method))args.push('--data-binary @request-body.txt');
    copy(args.join(' '));
  };root.append(template);
  for(const [label,text,open] of blocks){
    const section=node('details');
    section.open=open;
    section.append(node('summary',label),jsonView(text,label));
    if(label===bodyLabel&&entry.body!==null){
      const button=node('button',entry.mode==='raw'?'Copy body':'Copy preview');
      button.onclick=()=>copy(entry.body);
      section.append(button);
    }
    root.append(section);
  }
}
function render(){
  const list=$('requests');list.replaceChildren();
  history.forEach((entry,i)=>{const b=node('button',entry.method+' '+(entry.path||'/')+' · '+new Date(entry.at).toLocaleTimeString()+' · '+entry.bytes+' B');b.className='request';b.setAttribute('aria-pressed',String(i===selected));b.onclick=()=>{selected=i;render();};list.append(b);});
  status('count',active?active.count+' / 50':'');detail();
}
function stop(message){
  if(socket){socket.onclose=null;socket.close();socket=null;}clearInterval(timer);timer=null;active=null;history=[];selected=-1;$('url').value='';$('session').hidden=true;$('setup').hidden=false;render();clearChallenge();status('setup-state',message);
}
function connect(session){
  active={...session,count:0,ready:false};history=[];selected=-1;
  sendingSample=false;
  clearSampleResult();
  $('setup').hidden=true;$('session').hidden=false;
  $('url').value=location.origin+'/w/'+session.id;
  status('state','Connecting…');render();sync();
  const ws=new WebSocket('wss://'+location.host+'/listen/'+session.id,['littletools-v1','lt.'+session.token]);socket=ws;
  ws.onmessage=e=>{
    if(socket!==ws||!active)return;
    let m;try{m=JSON.parse(e.data);}catch{return;}
    if(m.type==='ready'){active.ready=true;active.count=m.count;sync();}
    if(m.type==='request'&&m.event){active.count=m.count;history.unshift(m.event);history=history.slice(0,50);selected=0;render();}
    update();
  };
  ws.onerror=()=>{if(socket===ws)status('state','Connection failed. No requests are being captured.');};
  ws.onclose=()=>{if(socket===ws&&active){active.ready=false;sync();status('state','Disconnected. Captures stay here; start a new URL to listen again.');}};
  function update(){if(!active)return;const left=Math.max(0,Math.ceil((active.expires-Date.now())/1000));if(!left){stop('Session expired. Captures discarded.');return;}if(active.ready)status('state',(active.count>=50?'Request limit reached':'Listening')+' · '+Math.floor(left/60)+'m '+left%60+'s remaining');}
  timer=setInterval(update,1000);
}
async function create(){
  if(!challenge)return;
  const error=$('setup-error');
  error.hidden=true;
  error.textContent='';
  const mode=$('mode').value;
  let response;
  try{response=JSON.parse($('response').value);}catch{status('setup-state','Invalid JSON response.');return;}
  $('create').disabled=true;status('setup-state','Creating…');
  try{
    const r=await fetch('/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge,mode,status:Number($('status').value),response}),cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
    const data=await r.json();if(!r.ok)throw Error(data.error||'Creation failed');
    challenge='';connect(data);
  }catch(e){
    error.textContent=e.message;
    error.hidden=false;
    status('setup-state','Complete the check to try again.');
    clearChallenge();
  }
}

function clearSampleResult(){
  $('sample-result').hidden=true;
  $('sample-result-body').replaceChildren();
  status('sample-status','');
  $('sample-status').dataset.error='false';
}

function sampleBody(){
  const text=$('sample-body').value;
  if(new TextEncoder().encode(text).length>8192)throw Error('Sample JSON can be up to 8 KiB.');
  try{JSON.parse(text);}catch{throw Error('Enter a valid JSON sample body.');}
  return text;
}

function sampleError(error){
  $('sample-status').dataset.error='true';
  status('sample-status',error.message);
}

async function sendSample(){
  if(!active?.ready||sendingSample)return;
  clearSampleResult();
  let body;
  try{body=sampleBody();}catch(error){sampleError(error);return;}
  const current=active;
  sendingSample=true;
  sync();
  status('sample-status','Sending sample…');
  try{
    const response=await fetch($('url').value,{method:'POST',headers:{'Content-Type':'application/json'},body,credentials:'omit',signal:AbortSignal.timeout(10000)});
    const text=await response.text();
    if(active!==current)return;
    status('sample-status','');
    $('sample-result-title').replaceChildren(document.createTextNode('Sample response · '),statusHelp(response.status,'HTTP '+response.status));
    $('sample-result-body').replaceChildren(jsonView(text||'(empty response)','Sample response'));
    $('sample-result').hidden=false;
    $('sample-result').open=true;
  }catch{
    if(active===current)sampleError(Error('Sample request failed.'));
  }finally{
    if(active===current){sendingSample=false;sync();}
  }
}

$('create').onclick=create;
$('mode').onchange=()=>{$('raw-note').hidden=$('mode').value!=='raw';};
$('copy-url').onclick=()=>copy($('url').value);
$('curl').onclick=()=>{
  try{
    const body=sampleBody();
    $('sample-status').dataset.error='false';
    copy('curl -i -X POST '+quote($('url').value)+" -H 'Content-Type: application/json' --data-binary "+quote(body),'sample-status');
  }catch(error){sampleError(error);}
};
$('sample').onclick=sendSample;
$('clear').onclick=()=>{history=[];selected=-1;clearSampleResult();render();};
$('stop').onclick=()=>stop('Listener closed. This URL will expire automatically.');
window.addEventListener('pagehide',()=>{socket?.close();});
async function init(){
  try{
    const cfg=await fetch('/config',{cache:'no-store'}).then(r=>r.json());
    if(!cfg.enabled){status('setup-state','Webhook Inspector is switched off right now.');return;}
    if(!window.turnstile){status('setup-state','Verification script could not load. Reload to retry.');return;}
    status('setup-state','Complete the check to create a URL.');
    widget=window.turnstile.render('#challenge',{sitekey:cfg.siteKey,action:'create_hook',callback:t=>{challenge=t;$('create').disabled=false;status('setup-state','Ready.');},'expired-callback':()=>{challenge='';$('create').disabled=true;status('setup-state','Verification expired. Complete it again.');},'error-callback':()=>{challenge='';$('create').disabled=true;status('setup-state','Verification failed. Reload to retry.');}});
  }catch{status('setup-state','Service unavailable.');}
}
init();

// Explicit read-only page context for the trusted parent. No session credentials or raw request data.
window.addEventListener('message',e=>{
 if(window===parent||e.source!==parent||e.origin!=='https://tools.chriscyanya.com'||e.data?.type!=='littletools:context-request'||typeof e.data.id!=='string'||!/^[a-f0-9-]{36}$/i.test(e.data.id))return;
 const fields=(()=>{const entry=history[selected];return {requestCount:history.length,selectedMethod:['GET','POST','PUT','PATCH','DELETE','HEAD','OPTIONS'].includes(entry?.method)?entry.method:'',selectedBytes:Number.isFinite(entry?.bytes)?entry.bytes:'',active:!!active};})();
 parent.postMessage({type:'littletools:context-response',id:e.data.id,fields},e.origin);
});
