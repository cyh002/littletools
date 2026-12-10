import { passwordHash, breachCount, dnsRequests, dnsSummary, packageQuery } from './security-core.js?v=1';
import { $, el } from '../ui.js?v=2';
import { jsonPre } from '../pretty-json.js?v=2';

async function request(url, opts, format='json', signal) {
  const r = await fetch(url,{...opts,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal});
  if (!r.ok) throw Error('Provider returned HTTP '+r.status+'. Try again later.');
  const body=await r.text();
  if (body.length > 2000000) throw Error('Provider response exceeds the display limit.');
  return format==='text'?body:JSON.parse(body);
}
export function init() {
  let controller, generation=0;
  const mode=$('sec-mode'), status=$('sec-status'), result=$('sec-result'), run=$('sec-run');
  function clear(message='') {
    generation++; controller?.abort(); controller=undefined;
    status.textContent=message; status.dataset.error='false'; result.replaceChildren(); run.disabled=false;
  }
  function switchMode() {
    clear(); $('sec-password').value='';
    for (const id of ['password','dns','osv']) $('sec-'+id+'-fields').hidden=mode.value!==id;
  }
  mode.addEventListener('change',switchMode);
  $('sec-clear').onclick=()=>{ clear(); $('sec-password').value=''; $('sec-domain').value=''; $('sec-selector').value=''; $('sec-package').value=''; $('sec-version').value=''; };
  for (const id of ['password','domain','selector','ecosystem','package','version']) $('sec-'+id).addEventListener('input',()=>clear());
  window.addEventListener('hashchange',()=>{if(location.hash.split('?')[0]!=='#security'){clear();$('sec-password').value='';}});
  run.onclick=async()=>{
    clear('Checking…'); const current= generation; const active=new AbortController(); controller=active;
    const timeout=setTimeout(()=>active.abort(),12000); run.disabled=true;
    const show=(message,data)=>{if(current!==generation)return;status.textContent=message;if(data!==undefined) result.append(jsonPre(JSON.stringify(data, null, 2)));};
    try {
      if(mode.value==='password'){
        const candidate=$('sec-password').value; $('sec-password').value='';
        const hash=await passwordHash(candidate);
        const body=await request('https://api.pwnedpasswords.com/range/'+hash.slice(0,5),{headers:{'Add-Padding':'true'}},'text',active.signal);
        const count=breachCount(hash,body);
        show(count? 'Found in known breaches '+count.toLocaleString()+' times. Do not use this password.':'Not found in this dataset. This does not establish that the password is safe.');
      } else if(mode.value==='dns'){
        const queries=dnsRequests($('sec-domain').value,$('sec-selector').value);
        const records=await Promise.all(queries.map(async ([name,type])=>{
          const url=new URL('https://dns.google/resolve');url.search=new URLSearchParams({name,type});
          try{return dnsSummary(name,type,await request(url,{},'json',active.signal));}catch(e){return {name,type,status:'Lookup failed',detail:e.name==='AbortError'?'Timed out or cancelled': 'Provider unavailable or invalid response'};}
        }));
        show('DNS results (record presence is not a security audit).',records);
      } else {
        const query=packageQuery($('sec-ecosystem').value,$('sec-package').value,$('sec-version').value);
        const data=await request('https://api.osv.dev/v1/query',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(query)},'json',active.signal);
        if (!data || typeof data!=='object' || Array.isArray(data) || (data.vulns!==undefined&&!Array.isArray(data.vulns))) throw Error('Unexpected OSV response.');
        const vulns=data.vulns||[];
        const findings=vulns.map(v=>({id:v.id,summary:v.summary,aliases:v.aliases,withdrawn:v.withdrawn}));
        show((vulns.length?vulns.length+' known advisory records found. Review affected versions and withdrawn status.':'No known advisories returned; not proof of safety.')+(data.next_page_token?' Additional pages exist; results incomplete.':''),findings);
      }
    } catch(e) {
      if(current===generation){status.dataset.error='true';status.textContent=e.name==='AbortError'?'Request timed out. Try again.':e.message||'Lookup failed.';}
    } finally {clearTimeout(timeout);if(current===generation){run.disabled=false;controller=undefined;}}
  };
  switchMode();
}
