const $=id=>document.getElementById(id);
let challenge='',widget=null,socket=null,active=null,history=[],selected=-1,timer=null;
const sample={event:'workflow.completed',id:'demo-123',data:{ok:true,duration_ms:1240}};
const status=(id,text)=>{$(id).textContent=text;};
function node(tag,text){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n;}
function clearChallenge(){challenge='';$('create').disabled=true;if(widget!==null)window.turnstile.reset(widget);}
function sync(){
  const connected=socket?.readyState===WebSocket.OPEN&&active?.ready;
  $('sample').disabled=!connected;
  $('copy-url').disabled=!connected;
  $('curl').disabled=!connected;
}
async function copy(text){try{await navigator.clipboard.writeText(text);status('state','Copied.');}catch{status('state','Clipboard unavailable; copy the URL manually.');}}
function detail(){
  const root=$('detail');root.replaceChildren();
  const entry=history[selected];if(!entry){root.textContent='Select a request.';return;}
  root.append(node('p',entry.method+' '+(entry.path||'/')+' · '+entry.bytes+' bytes · '+new Date(entry.at).toLocaleTimeString()));
  const blocks=[['Payload shape',entry.shape===null?'No structured JSON or form payload detected.':JSON.stringify(entry.shape,null,2)],['Headers',JSON.stringify(entry.headers,null,2)],['Query parameters',JSON.stringify(entry.query,null,2)],[entry.mode==='raw'?'Body':'Body preview',entry.body===null?'Hidden in shape-only mode.':entry.body]];
  const template=node('button','Copy request cURL template');template.onclick=()=>{
    const u=new URL($('url').value+(entry.path&&entry.path!=='/'?entry.path:''));for(const [key] of entry.query)u.searchParams.append(key,'REPLACE_ME');
    const quote=x=>"'"+String(x).replace(/'/g,"'\\''")+"'";
    const args=['curl -i -X '+entry.method+' '+quote(u.href)];
    if(entry.format==='json')args.push("-H 'Content-Type: application/json'");
    if(entry.format==='form')args.push("-H 'Content-Type: application/x-www-form-urlencoded'");
    if(entry.bytes&&!['GET','HEAD'].includes(entry.method))args.push('--data-binary @request-body.txt');
    copy(args.join(' '));
  };root.append(template);
  for(const [label,text] of blocks){const d=node('details');d.open=label==='Payload shape'||label.startsWith('Body')||(entry.mode==='raw'&&label==='Headers');d.append(node('summary',label),node('pre',text));if(label.startsWith('Body')&&entry.body!==null){const b=node('button',entry.mode==='raw'?'Copy body':'Copy preview');b.onclick=()=>copy(entry.body);d.append(b);}root.append(d);}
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
  const mode=$('mode').value;
  let response;
  try{response=JSON.parse($('response').value);}catch{status('setup-state','Invalid JSON response.');return;}
  $('create').disabled=true;status('setup-state','Creating…');
  try{
    const r=await fetch('/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge,mode,status:Number($('status').value),response}),cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(15000)});
    const data=await r.json();if(!r.ok)throw Error(data.error||'Creation failed');
    challenge='';connect(data);
  }catch(e){clearChallenge();status('setup-state',e.message);}
}
$('create').onclick=create;
$('mode').onchange=()=>{$('raw-note').hidden=$('mode').value!=='raw';};
$('copy-url').onclick=()=>copy($('url').value);
$('curl').onclick=()=>copy("curl -i -X POST '"+$('url').value+"' -H 'Content-Type: application/json' --data '"+JSON.stringify(sample)+"'");
$('sample').onclick=async()=>{try{const r=await fetch($('url').value,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(sample),credentials:'omit',signal:AbortSignal.timeout(10000)});status('state','Sample returned HTTP '+r.status+' (see request list if captured).');}catch{status('state','Sample request failed.');}};
$('clear').onclick=()=>{history=[];selected=-1;render();};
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
