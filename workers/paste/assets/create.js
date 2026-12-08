import {encrypt,MAX_BYTES} from './crypto.js';
const $=id=>document.getElementById(id);
let challenge='',widget=null,busy=false,expires=0,timer=null;
const len=()=>new TextEncoder().encode($('text').value).length;
const msg=t=>$('state').textContent=t;
function sync(){const n=len();$('bytes').textContent=n+' / '+MAX_BYTES+' bytes';$('create').disabled=busy||!challenge||n===0||n>MAX_BYTES;}
function resetChallenge(){challenge='';if(widget!==null)window.turnstile.reset(widget);sync();}
$('text').oninput=sync;
function update(){const seconds=Math.max(0,Math.ceil((expires-Date.now())/1000));$('remaining').textContent=seconds?'Expires in '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'):'Expired. Link cleared.';if(!seconds){$('link').value='';$('copy').disabled=true;clearInterval(timer);}}
$('create').onclick=async()=>{
  if(busy||!challenge)return;busy=true;sync();msg('Encrypting…');
  try{
    const {key,record}=await encrypt($('text').value);
    const r=await fetch('/api/create',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...record,challenge}),credentials:'omit',cache:'no-store',signal:AbortSignal.timeout(15000)});
    const v=await r.json();if(!r.ok)throw Error(v.error||'Creation failed');
    if(!/^[a-f0-9]{32}$/.test(v.id)||!Number.isFinite(v.expires)||v.expires<=Date.now())throw Error('Invalid server response');
    $('text').value='';$('link').value=location.origin+'/p/'+v.id+'#'+key;expires=v.expires;
    $('compose').hidden=true;$('result').hidden=false;$('copy').disabled=false;clearInterval(timer);timer=setInterval(update,500);update();
  }catch(e){msg(e.message||'Creation failed');}
  finally{busy=false;resetChallenge();}
};
$('copy').onclick=async()=>{if(expires<=Date.now())return update();try{await navigator.clipboard.writeText($('link').value);$('copy').textContent='Copied';}catch{$('link').select();}};
$('new').onclick=()=>{clearInterval(timer);$('link').value='';$('result').hidden=true;$('compose').hidden=false;$('copy').textContent='Copy link';msg('Create another paste.');sync();};
window.addEventListener('pagehide',()=>{$('text').value='';$('link').value='';});
async function init(){
  try{
    const cfg=await fetch('/config',{cache:'no-store'}).then(r=>r.json());
    if(!cfg.enabled)return msg('Pastebin is not enabled yet.');
    if(!window.turnstile)return msg('Verification could not load. Reload to retry.');
    widget=window.turnstile.render('#challenge',{sitekey:cfg.siteKey,action:'create_paste',callback:t=>{challenge=t;sync();msg('Verified.');},'expired-callback':()=>{challenge='';sync();msg('Verification expired.');},'error-callback':()=>{challenge='';sync();msg('Verification failed. Reload to retry.');}});
  }catch{msg('Service unavailable.');}
}
init();
