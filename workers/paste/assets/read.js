import {decrypt} from './crypto.js';
const $=id=>document.getElementById(id);
let expires=0,timer=null;
const msg=t=>$('state').textContent=t;
function clear(message){$('text').textContent='';$('text').hidden=true;$('copy').disabled=true;clearInterval(timer);msg(message);}
function update(){const left=Math.max(0,Math.ceil((expires-Date.now())/1000));if(!left)return clear('This paste has expired.');msg('Expires in '+Math.floor(left/60)+':'+String(left%60).padStart(2,'0'));}
$('copy').onclick=async()=>{if(Date.now()>=expires)return update();try{await navigator.clipboard.writeText($('text').textContent);$('copy').textContent='Copied';}catch{msg('Clipboard unavailable. Select the text manually.');}};
window.addEventListener('pagehide',()=>clear('Reload to reopen if the paste is still valid.'));
window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
document.addEventListener('visibilitychange',()=>{if(expires)update();});
async function init(){
  const id=location.pathname.match(/^\/p\/([a-f0-9]{32})$/)?.[1],key=location.hash.slice(1);
  if(!id||! /^[A-Za-z0-9_-]{43}$/.test(key))return clear('Invalid or incomplete link. The decryption key is required.');
  try{
    const r=await fetch('/api/paste/'+id,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(10000)});
    if(!r.ok){const v=await r.json();return clear(v.error||'Paste unavailable');}
    const v=await r.json();expires=v.expires;
    if(!Number.isFinite(expires)||expires<=Date.now())return clear('This paste has expired.');
    const text=await decrypt(v,key);
    if(expires<=Date.now())return clear('This paste has expired.');
    $('text').textContent=text;$('text').hidden=false;$('copy').disabled=false;timer=setInterval(update,500);update();
  }catch{clear('Could not open paste. It may be expired, unavailable or the key may be incorrect.');}
}
init();
