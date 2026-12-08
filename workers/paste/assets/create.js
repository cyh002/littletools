import {encrypt,MAX_BYTES} from './crypto.js';
const $=id=>document.getElementById(id);
let challenge='',widget=null,widgetEpoch=0,siteKey='',busy=false,expires=0,timer=null,direction='send',resultMode='';
const len=()=>new TextEncoder().encode($('text').value).length;
const digits=()=>$('receive-code').value.replace(/\s/g,'');
const msg=t=>$('state').textContent=t;
function sync(){
  const n=len(),isSend=direction==='send';
  $('bytes').textContent=n+' / '+MAX_BYTES+' bytes';
  $('create').textContent=isSend?($('private').checked?'Create encrypted link':'Get transfer code'):'Receive text';
  $('create').disabled=busy||!challenge||(isSend?(n===0||n>MAX_BYTES||!$('text').value.trim()):!(/^\d{6}$/.test(digits())));
  $('send-tab').disabled=$('receive-tab').disabled=$('private').disabled=$('text').disabled=$('receive-code').disabled=busy;
}
function verification(){
  challenge='';const epoch=++widgetEpoch;
  if(widget!==null){window.turnstile.remove(widget);widget=null;}
  sync();
  if(!siteKey)return;
  widget=window.turnstile.render('#challenge',{sitekey:siteKey,action:direction==='send'?'create_paste':'receive_paste',callback:t=>{if(epoch!==widgetEpoch)return;challenge=t;sync();msg('Verified.');},'expired-callback':()=>{if(epoch!==widgetEpoch)return;challenge='';sync();msg('Verification expired.');},'error-callback':()=>{if(epoch!==widgetEpoch)return;challenge='';sync();msg('Verification failed. Reload to retry.');}});
}
function clearResult(){
  clearInterval(timer);timer=null;expires=0;resultMode='';
  $('code').textContent='';$('link').value='';$('received').textContent='';
  $('result').hidden=true;$('compose').hidden=false;
}
function select(mode){
  if(busy)return;clearResult();direction=mode;
  $('send-tab').setAttribute('aria-pressed',String(mode==='send'));$('receive-tab').setAttribute('aria-pressed',String(mode==='receive'));
  $('send-fields').hidden=mode!=='send';$('receive-fields').hidden=mode!=='receive';
  $('receive-code').value='';$('text').value='';
  msg(siteKey?'Complete verification.':'Checking availability…');verification();sync();
}
function notice(){
  $('notice').textContent=direction==='receive'?'Use codes only for non-sensitive text. Codes are single-use and guessable.':$('private').checked?'Browser-encrypted links have stronger confidentiality. Anyone with the full link can read it. Use synthetic snippets only.':'Use synthetic, non-sensitive snippets only. Six-digit codes can be guessed. The server can decrypt quick transfers; never transfer passwords, API keys or customer data.';
}
$('send-tab').onclick=()=>{select('send');notice();};
$('receive-tab').onclick=()=>{select('receive');notice();};
$('text').oninput=sync;$('private').onchange=()=>{notice();sync();};
$('receive-code').oninput=()=>{$('receive-code').value=$('receive-code').value.replace(/\D/g,'').slice(0,6);sync();};
$('receive-code').onkeydown=e=>{if(e.key==='Enter'&&!$('create').disabled)$('create').click();};
function update(){
  const seconds=Math.max(0,Math.ceil((expires-Date.now())/1000));
  $('remaining').textContent=seconds?'Expires in '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Expired. Cleared.';
  if(!seconds){$('code').textContent='';$('link').value='';$('received').textContent='';$('copy').disabled=true;clearInterval(timer);}
}
function showResult(mode,v,key){
  resultMode=mode;expires=v.expires;
  if(!Number.isFinite(expires)||expires<=Date.now())throw Error('Transfer expired');
  $('code-result').hidden=mode!=='code';$('link-result').hidden=mode!=='link';$('received-result').hidden=mode!=='received';
  if(mode==='code'){
    if(!/^\d{6}$/.test(v.code))throw Error('Invalid code response');
    $('result-title').textContent='Your transfer code';$('code').textContent=v.code.slice(0,3)+' '+v.code.slice(3);$('copy').textContent='Copy code';
  }else if(mode==='link'){
    if(!/^[a-f0-9]{32}$/.test(v.id))throw Error('Invalid link response');
    $('result-title').textContent='Your encrypted link';$('link').value=location.origin+'/p/'+v.id+'#'+key;$('copy').textContent='Copy link';
  }else{
    if(typeof v.text!=='string')throw Error('Invalid transfer response');
    $('result-title').textContent='Received text';$('received').textContent=v.text;$('copy').textContent='Copy text';
  }
  $('text').value='';$('receive-code').value='';$('compose').hidden=true;$('result').hidden=false;$('copy').disabled=false;
  clearInterval(timer);timer=setInterval(update,500);update();
}
async function post(path,body){
  const r=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
  const v=await r.json();if(!r.ok)throw Error(v.error||'Transfer failed');return v;
}
$('create').onclick=async()=>{
  if(busy||$('create').disabled)return;busy=true;sync();msg('Working…');
  try{
    if(direction==='receive'){
      const v=await post('/api/paste/receive',{code:digits(),challenge});showResult('received',v);
    }else if($('private').checked){
      const {key,record}=await encrypt($('text').value);
      const v=await post('/api/create',{...record,challenge});showResult('link',v,key);
    }else{
      const v=await post('/api/create',{mode:'quick',text:$('text').value,challenge});showResult('code',v);
    }
  }catch(e){msg(e.message||'Transfer failed');}
  finally{busy=false;challenge='';if($('result').hidden)verification();else if(widget!==null){++widgetEpoch;window.turnstile.remove(widget);widget=null;}sync();}
};
$('copy').onclick=async()=>{if(expires<=Date.now())return update();const value=resultMode==='code'?$('code').textContent.replace(/\s/g,''):resultMode==='link'?$('link').value:$('received').textContent;try{await navigator.clipboard.writeText(value);$('copy').textContent='Copied';}catch{if(resultMode==='link')$('link').select();else $('remaining').textContent='Clipboard unavailable. Select the displayed text manually.';}};
$('new').onclick=()=>{select(direction);notice();};
window.addEventListener('pagehide',()=>{$('text').value='';$('receive-code').value='';clearResult();});
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
document.addEventListener('visibilitychange',()=>{if(expires)update();});
async function init(){
  try{
    const cfg=await fetch('/config',{cache:'no-store'}).then(r=>r.json());
    if(!cfg.enabled)return msg('Pastebin is not enabled yet.');
    if(!window.turnstile)return msg('Verification could not load. Reload to retry.');
    siteKey=cfg.siteKey;verification();
  }catch{msg('Service unavailable.');}
}
sync();init();
