import {el,button,copyWithFeedback} from '../ui.js?v=4';
import {actions,machine,commands} from './homelab-core.js?v=1';
const key='littletools.homelab.v1';
const $=id=>document.getElementById('hl-'+id);
let hosts=[],source='',dest='',action='ssh',editing='',role='source',output=[];
const byId=id=>hosts.find(h=>h.id===id);
const newId=()=>crypto.randomUUID?.()||Date.now().toString(36)+Math.random().toString(36).slice(2);
const status=t=>{$('status').textContent=t;};
function save(){try{localStorage.setItem(key,JSON.stringify(hosts));status('Saved on this browser.');}catch{status('Storage unavailable; copy inventory JSON before leaving.');}}
function opt(value,label){const o=el('option',label);o.value=value;return o;}
function selectAddress(id,h){const s=$(id),old=s.value;s.replaceChildren(...(h?.addresses||[]).map(a=>opt(a,a)));if(h?.addresses.includes(old))s.value=old;}
function pick(id){if(role==='source'){source=id;if(dest===id)dest='';role='dest';}else{dest=id;if(source===id)source='';role='source';}render();}
function render(){
  const list=$('machines');list.replaceChildren();
  for(const h of hosts){
    const card=el('div',undefined,'hl-machine');card.dataset.role=source===h.id?'source':dest===h.id?'destination':'';
    const b=button('',()=>pick(h.id));b.className='hl-pick';b.setAttribute('aria-pressed',String(source===h.id||dest===h.id));
    b.append(el('strong',h.name),el('span',h.addresses[0]+' · '+h.user+':'+h.sshPort,'mono'),el('span',h.description||'','muted'));
    const chips=el('div',undefined,'hl-chips');chips.append(el('span',h.sshPort+'/tcp SSH'));
    for(const s of h.services)chips.append(el('span',s.port+'/'+s.protocol+' '+s.name));
    b.append(chips);card.append(b);
    const bar=el('div',undefined,'actions tight');if(card.dataset.role)bar.append(el('strong',card.dataset.role==='source'?'① Source':'② Destination'));
    const edit=button('Edit',()=>editHost(h));edit.classList.add('small');bar.append(edit);card.append(bar);list.append(card);
  }
  $('empty').hidden=hosts.length>0;
  $('source-name').textContent=byId(source)?.name||'Select source';
  $('dest-name').textContent=byId(dest)?.name||'Select destination';
  $('source-role').setAttribute('aria-pressed',String(role==='source'));$('dest-role').setAttribute('aria-pressed',String(role==='dest'));
  $('swap').disabled=!source||!dest;
  selectAddress('source-address',byId(source));selectAddress('dest-address',byId(dest));
  const s=$('services'),old=s.value;s.replaceChildren(opt('','Custom port'));
  const d=byId(dest);if(d){for(const p of [{port:d.sshPort,protocol:'tcp',name:'SSH'},...d.services])s.append(opt(p.port+'/'+p.protocol,p.port+'/'+p.protocol+' '+p.name));}
  if([...s.options].some(o=>o.value===old))s.value=old;else if(d?.services.length){s.selectedIndex=2;useService();}
  $('workspace').hidden=!hosts.length;renderCommand();
}
function useService(){const [p,proto]=$('services').value.split('/');if(p){$('port').value=p;$('protocol').value=proto;}}
function editHost(h){
  editing=h?.id||'';$('edit').hidden=false;$('edit-title').textContent=h?'Edit machine':'Add machine';
  for(const [id,value] of Object.entries({name:h?.name||'',user:h?.user||'ubuntu',addresses:h?.addresses.join('\n')||'',ssh:h?.sshPort||22,desc:h?.description||'',services:undefined,firewall:h?.firewall||'unknown'})){if(id!=='services')$('edit-'+id).value=value;}
  $('edit-services').value=(h?.services||[]).map(s=>s.port+'/'+s.protocol+' '+s.name).join('\n');
  $('delete').hidden=!h;$('edit-error').textContent='';$('edit-name').focus();
}
function closeEdit(){$('edit').hidden=true;editing='';$('add').focus();}
function renderCommand(){
  for(const b of $('actions').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.action===action));
  $('paths').hidden=!['scp','sync','preview'].includes(action);
  $('service-fields').hidden=!['tcp','http','allow','deny','undo','tunnel','speed'].includes(action);
  $('protocol-field').hidden=!['allow','deny','undo'].includes(action);
  $('local-field').hidden=action!=='tunnel';$('key-field').hidden=!['trust','auth'].includes(action);$('alias-field').hidden=action!=='config';
  const view=$('output');view.replaceChildren();output=[];
  try{
    output=commands({action,source:byId(source),dest:byId(dest),sourceAddress:$('source-address').value,destAddress:$('dest-address').value,servicePort:$('port').value,protocol:$('protocol').value,localPort:$('local-port').value,fromPath:$('from').value,toPath:$('to').value,keyName:$('key').value,alias:$('alias').value});
    for(const item of output){const panel=el('div',undefined,'hl-command');const head=el('div',undefined,'panel-head');head.append(el('strong','On '+item.where),button('Copy',()=>{}));const copy=head.lastChild;copy.onclick=()=>copyWithFeedback(copy,item.command);const pre=el('pre',item.command);panel.append(head,pre);if(item.note)panel.append(el('p',item.note,'muted'));view.append(panel);}
  }catch(e){view.append(el('p',e.message,'muted'));}
  $('copy-all').disabled=!output.length;
}
export function initHomelab(){
  try{const parsed=JSON.parse(localStorage.getItem(key)||'[]');if(Array.isArray(parsed))hosts=parsed.slice(0,100).map(machine);}catch{status('Could not load saved inventory. Import a valid backup.');}
  $('add').onclick=()=>editHost();$('cancel').onclick=closeEdit;
  $('edit').onsubmit=e=>{e.preventDefault();try{const h=machine({id:editing||newId(),name:$('edit-name').value,user:$('edit-user').value,addresses:$('edit-addresses').value,sshPort:$('edit-ssh').value,description:$('edit-desc').value,services:$('edit-services').value,firewall:$('edit-firewall').value});if(!editing&&hosts.length>=100)throw Error('Maximum 100 machines.');hosts=editing?hosts.map(x=>x.id===editing?h:x):[...hosts,h];if(!source){source=h.id;role='dest';}else if(!dest&&source!==h.id){dest=h.id;role='source';}save();closeEdit();render();}catch(e){$('edit-error').textContent=e.message;}};
  $('delete').onclick=()=>{if(!confirm('Delete this machine from the local inventory?'))return;hosts=hosts.filter(h=>h.id!==editing);if(source===editing)source='';if(dest===editing)dest='';save();closeEdit();render();};
  $('source-role').onclick=()=>{role='source';render();};$('dest-role').onclick=()=>{role='dest';render();};
  $('swap').onclick=()=>{[source,dest]=[dest,source];render();};
  for(const [id,label,tech] of actions){const b=button(label,()=>{action=id;renderCommand();});b.dataset.action=id;b.append(el('small',tech));$('actions').append(b);}
  $('services').onchange=()=>{useService();renderCommand();};
  for(const id of ['source-address','dest-address','port','protocol','local-port','from','to','key','alias'])$(id).addEventListener('input',renderCommand);
  $('copy-all').onclick=()=>copyWithFeedback($('copy-all'),output.map(x=>'# On '+x.where.replace(/[\r\n]/g,' ')+'\n'+x.command).join('\n\n'));
  $('export').onclick=()=>copyWithFeedback($('export'),JSON.stringify(hosts,null,2));
  $('import').onclick=()=>{$('import-area').hidden=!$('import-area').hidden;if(!$('import-area').hidden)$('json').focus();};
  $('import-save').onclick=()=>{try{const raw=JSON.parse($('json').value);if(!Array.isArray(raw)||raw.length>100)throw Error('Expected an array of up to 100 machines.');const next=raw.map(x=>machine({...x,id:newId()}));if(hosts.length&&!confirm('Replace the current inventory?'))return;hosts=next;source='';dest='';role='source';save();$('import-area').hidden=true;render();}catch(e){status('Import: '+e.message);}};
  $('example').onclick=()=>{if(hosts.length)return;hosts=[machine({id:newId(),name:'Control',user:'ubuntu',addresses:['10.66.66.10'],sshPort:22,services:[],firewall:'ufw'}),machine({id:newId(),name:'Worker',user:'ubuntu',addresses:['10.66.66.11'],sshPort:2222,services:[{port:11434,protocol:'tcp',name:'Ollama'}],firewall:'ufw'})];source=hosts[0].id;dest=hosts[1].id;save();render();};
  render();
}
