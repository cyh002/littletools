import {MAX_FILE,MAX_TEXT,CHUNK,describe,manifest,verificationCode,Inbox} from './direct-core.js';
const $=id=>document.getElementById(id);
const enc=new TextEncoder(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
let direction='send',siteKey='',widget=null,epoch=0,challenge='',busy=false,active=null,downloadURL=null;
const state=t=>$('state').textContent=t;
const show=(id,on)=>{$(id).hidden=!on;};
function sync(){
  const file=$('file').files[0],n=enc.encode($('text').value).length;
  $('bytes').textContent=n+' / '+MAX_TEXT+' text bytes'+(file?' · '+file.size.toLocaleString()+' file bytes':'');
  $('start').textContent=direction==='send'?'Get pairing code':'Connect';
  $('start').disabled=busy||!!active||!challenge||(direction==='send'?(!file&&!n||n>MAX_TEXT||!!file&&file.size>MAX_FILE):!/^\d{6}$/.test($('pair').value));
  for(const id of ['send-tab','receive-tab','file','text','pair'])$(id).disabled=busy||!!active;
}
function verifyWidget(){
  challenge='';const e=++epoch;
  if(widget!==null){window.turnstile.remove(widget);widget=null;}
  sync();if(!siteKey)return;
  widget=window.turnstile.render('#challenge',{sitekey:siteKey,action:direction==='send'?'create_paste':'receive_paste',callback:t=>{if(e===epoch){challenge=t;sync();state('Ready.');}},'expired-callback':()=>{if(e===epoch){challenge='';sync();state('Verification expired.');}},'error-callback':()=>{if(e===epoch){challenge='';sync();state('Verification unavailable. Reload to retry.');}}});
}
function select(mode){
  if(active||busy)return;direction=mode;
  $('send-tab').setAttribute('aria-pressed',String(mode==='send'));$('receive-tab').setAttribute('aria-pressed',String(mode==='receive'));
  show('send-fields',mode==='send');show('receive-fields',mode==='receive');verifyWidget();
}
$('send-tab').onclick=()=>select('send');$('receive-tab').onclick=()=>select('receive');
$('file').onchange=$('text').oninput=sync;
$('pair').oninput=()=>{$('pair').value=$('pair').value.replace(/\D/g,'').slice(0,6);sync();};
$('pair').onkeydown=e=>{if(e.key==='Enter'&&!$('start').disabled)$('start').click();};
function guard(s){if(active!==s||Date.now()>=s.deadline)throw Error('Session ended or expired');}
function clear(message,reset=true){
  const s=active;active=null;
  if(s){clearInterval(s.timer);s.inbox?.clear();s.file=null;s.text='';try{s.dc?.close();s.pc?.close();}catch{}}
  if(downloadURL){URL.revokeObjectURL(downloadURL);downloadURL=null;}
  $('received').textContent='';$('file').value='';$('text').value='';$('pair').value='';$('pair-code').textContent='';$('verify-code').textContent='';
  for(const id of ['pairing','verify','approve-box','incoming','progress-box','result','session'])show(id,false);
  show('setup',true);busy=false;state(message);
  if(reset)verifyWidget();else sync();
}
function fail(s,message){if(active===s)clear(message);}
async function post(op,body,s){
  guard(s);
  const r=await fetch('/api/paste/direct/'+op,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(12000)});
  const v=await r.json();guard(s);if(!r.ok)throw Error(v.error||'Pairing failed');return v;
}
function gather(pc){
  if(pc.iceGatheringState==='complete')return Promise.resolve();
  return new Promise(resolve=>{
    let timer;const done=()=>{clearTimeout(timer);pc.removeEventListener('icegatheringstatechange',change);resolve();};
    const change=()=>{if(pc.iceGatheringState==='complete')done();};
    pc.addEventListener('icegatheringstatechange',change);timer=setTimeout(done,8000);change();
  });
}
function send(s,obj){guard(s);if(s.dc?.readyState!=='open')throw Error('Connection closed');s.dc.send(JSON.stringify(obj));}
function progress(s,done,total){
  $('progress').value=total?Math.min(1,done/total):1;
  $('progress-text').textContent=done.toLocaleString()+' / '+total.toLocaleString()+' bytes';
}
function ready(s){
  if(active!==s||!s.codeCheck||s.dc?.readyState!=='open'||s.verified||s.complete)return;
  show('pairing',false);show('verify',true);$('verify-code').textContent=s.codeCheck;$('confirm').disabled=false;
  state('Connected. Compare the verification code on both devices.');
}
function attach(s,dc){
  if(s.dc&&s.dc!==dc){dc.close();return;}
  s.dc=dc;dc.binaryType='arraybuffer';
  dc.onopen=()=>ready(s);
  dc.onclose=()=>{if(active===s&&!s.complete)fail(s,'Connection closed. Start a new transfer.');};
  dc.onerror=()=>fail(s,'Direct connection failed.');
  // Handle messages sequentially, including async finalization.
  dc.onmessage=e=>{
    if(active!==s||s.complete)return;
    const bytes=typeof e.data==='string'?e.data.length*3:e.data.byteLength;
    s.queued=(s.queued||0)+bytes;
    if(!Number.isFinite(bytes)||s.queued>2*1024*1024){fail(s,'Unexpected incoming traffic.');return;}
    s.queue=s.queue.then(()=>handle(s,e.data)).catch(()=>fail(s,'Invalid or interrupted transfer.')).finally(()=>{s.queued-=bytes;});
  };
}
function finish(s){
  s.complete=true;clearInterval(s.timer);s.timer=setTimeout(()=>{if(active===s)clear('Completed transfer cleared.');},300000);s.file=null;s.text='';$('file').value='';$('text').value='';
  $('remaining').textContent='';show('verify',false);show('approve-box',false);show('incoming',false);show('pairing',false);
}
async function handle(s,data){
  guard(s);
  if(typeof data!=='string'){
    if(s.role!=='receive'||s.phase!=='receiving'||!s.inbox)throw Error('Unsolicited data');
    s.inbox.push(data);progress(s,s.inbox.length,s.inbox.total);return;
  }
  if(data.length>2048)throw Error('Oversized control message');
  const m=JSON.parse(data);
  if(m.type==='ready'&&s.role==='send'&&!s.peerReady&&s.phase==='waiting'){
    s.peerReady=true;if(s.verified)show('approve-box',true);return;
  }
  if(m.type==='manifest'&&s.role==='receive'&&s.verified&&s.phase==='waiting'){
    s.info=manifest(m);s.phase='offered';$('description').textContent=(s.info.hasFile?s.info.name+' · '+s.info.fileBytes.toLocaleString()+' bytes':'No file')+' · '+s.info.textBytes+' text bytes';
    show('incoming',true);state('Review and accept this transfer.');return;
  }
  if(m.type==='accept'&&s.role==='send'&&s.phase==='offered'){
    s.phase='sending';s.deadline=Date.now()+15*60000;show('progress-box',true);
    state('Sending directly…');sendPayload(s).catch(()=>fail(s,'Transfer interrupted.'));return;
  }
  if(m.type==='done'&&s.role==='receive'&&s.phase==='receiving'){
    s.phase='finishing';const result=await s.inbox.finish();guard(s);
    $('received').textContent=result.text;show('text-result',!!result.text);
    if(result.file){downloadURL=URL.createObjectURL(result.file);$('download').dataset.name=result.name;}
    show('download',!!result.file);show('result',true);send(s,{type:'ack'});finish(s);state('Received. Copy the text or download the file.');return;
  }
  if(m.type==='ack'&&s.role==='send'&&s.phase==='awaiting-ack'){
    finish(s);s.dc.close();s.pc.close();state('Transfer complete. The receiver confirmed receipt.');return;
  }
  throw Error('Unexpected message');
}
async function sendPayload(s){
  const text=enc.encode(s.text),blob=new Blob([text,...(s.file?[s.file]:[])]),total=blob.size;
  progress(s,0,total);
  for(let offset=0;offset<total;){
    guard(s);
    while(s.dc.bufferedAmount>512*1024){guard(s);if(s.dc.readyState!=='open')throw Error('Closed');await sleep(25);}
    const part=await blob.slice(offset,offset+CHUNK).arrayBuffer();guard(s);
    if(s.dc.readyState!=='open')throw Error('Closed');s.dc.send(part);offset+=part.byteLength;progress(s,offset,total);
  }
  s.phase='awaiting-ack';send(s,{type:'done'});state('Waiting for receiver confirmation…');
}
$('confirm').onclick=()=>{
  const s=active;if(!s||s.verified||s.dc?.readyState!=='open')return;
  try{guard(s);s.verified=true;show('verify',false);if(s.role==='receive'){send(s,{type:'ready'});state('Waiting for sender approval…');}else{show('approve-box',s.peerReady);state(s.peerReady?'Approve to send.':'Waiting for receiver to verify…');}}catch(e){fail(s,e.message);}
};
$('approve').onclick=()=>{
  const s=active;if(!s||!s.verified||!s.peerReady||s.phase!=='waiting')return;
  try{guard(s);s.phase='offered';send(s,s.info);show('approve-box',false);state('Waiting for recipient to accept…');}catch(e){fail(s,e.message);}
};
$('accept').onclick=()=>{
  const s=active;if(!s||s.phase!=='offered'||!s.verified)return;
  try{guard(s);s.inbox=new Inbox(s.info);s.phase='receiving';s.deadline=Date.now()+15*60000;show('incoming',false);show('progress-box',true);progress(s,0,s.inbox.total);send(s,{type:'accept'});state('Receiving directly…');}catch(e){fail(s,e.message);}
};
$('copy-text').onclick=async()=>{try{await navigator.clipboard.writeText($('received').textContent);state('Copied.');}catch{state('Select and copy the text manually.');}};
$('download').onclick=()=>{if(!downloadURL)return;const a=document.createElement('a');a.href=downloadURL;a.download=$('download').dataset.name;a.click();};
$('cancel').onclick=()=>clear('Transfer ended.');
async function connect(s){
  const pc=s.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'}],iceTransportPolicy:'all'});
  pc.onconnectionstatechange=()=>{if(active===s&&!s.complete&&['failed','closed'].includes(pc.connectionState))fail(s,'Direct connection failed. Try the same Wi-Fi network; no relay is available.');};
  if(s.role==='send'){
    attach(s,pc.createDataChannel('littletools-direct-v1',{ordered:true}));
    await pc.setLocalDescription(await pc.createOffer());await gather(pc);guard(s);
    const offer=pc.localDescription.sdp;
    const v=await post('start',{offer,challenge},s);
    s.deadline=v.expires;s.code=v.code;s.token=v.token;
    $('pair-code').textContent=v.code.slice(0,3)+' '+v.code.slice(3);show('pairing',true);state('Waiting for the other device…');
    for(;;){await sleep(4000);guard(s);const r=await post('poll',{code:s.code,token:s.token},s);if(!r.answer)continue;
      s.codeCheck=await verificationCode(offer,r.answer);await pc.setRemoteDescription({type:'answer',sdp:r.answer});guard(s);ready(s);break;}
  }else{
    const v=await post('join',{code:s.code,challenge},s);s.deadline=v.expires;s.token=v.token;
    pc.ondatachannel=e=>{if(e.channel.label!=='littletools-direct-v1'){e.channel.close();return;}attach(s,e.channel);};
    await pc.setRemoteDescription({type:'offer',sdp:v.offer});await pc.setLocalDescription(await pc.createAnswer());await gather(pc);guard(s);
    const answer=pc.localDescription.sdp;s.codeCheck=await verificationCode(v.offer,answer);
    await post('answer',{code:s.code,token:s.token,answer},s);ready(s);
  }
}
$('start').onclick=async()=>{
  if($('start').disabled)return;
  const s={role:direction,file:direction==='send'?$('file').files[0]:null,text:direction==='send'?$('text').value:'',code:$('pair').value,deadline:Date.now()+300000,phase:'waiting',queue:Promise.resolve(),verified:false,peerReady:false,complete:false};
  try{if(direction==='send')s.info=describe(s.file,s.text);}catch(e){state(e.message);return;}
  active=s;busy=true;sync();show('setup',false);show('session',true);state('Negotiating direct connection…');
  s.timer=setInterval(()=>{if(active!==s)return;const left=Math.ceil((s.deadline-Date.now())/1000);if(left<=0){fail(s,'Session expired. Start again.');return;}$('remaining').textContent='Time remaining: '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0');},500);
  try{await connect(s);}catch(e){fail(s,e.message||'Connection failed');}
  finally{if(active===s){busy=false;challenge='';if(widget!==null){++epoch;window.turnstile.remove(widget);widget=null;}sync();}}
};
window.addEventListener('pagehide',()=>clear('Page closed.',false));
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
async function init(){
  sync();if(typeof RTCPeerConnection==='undefined')return state('This browser does not support WebRTC.');
  try{const c=await fetch('/config',{cache:'no-store'}).then(r=>r.json());if(!c.enabled)return state('Transfer is switched off right now.');if(!window.turnstile)return state('Verification unavailable. Reload to retry.');siteKey=c.siteKey;state('Complete the check to continue.');verifyWidget();}catch{state('Service unavailable.');}
}
init();
