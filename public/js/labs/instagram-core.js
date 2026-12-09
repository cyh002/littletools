// Offline Instagram export comparison. Usernames are the only retained identifiers.
export const MAX_BYTES=20*1024*1024, MAX_ACCOUNTS=100000;
export function username(value){
  if(typeof value!=='string')return null;
  const v=value.trim().replace(/^@/,'').toLowerCase();
  return /^[a-z0-9._]{1,30}$/.test(v)&&/[a-z0-9_]/.test(v)?v:null;
}
export function profileName(href){
  if(typeof href!=='string')return null;
  try{
    const u=new URL(href);
    if(!['https:','http:'].includes(u.protocol)||!['instagram.com','www.instagram.com','m.instagram.com'].includes(u.hostname)||u.username||u.password||u.port)return null;
    const m=u.pathname.match(/^\/(?:_u\/)?([a-zA-Z0-9._]+)\/?$/);
    if(!m||['accounts','explore','direct','reels','reel','p','stories','about','legal','developer','web','challenge','oauth','_u'].includes(m[1].toLowerCase()))return null;
    return username(m[1]);
  }catch{return null;}
}
export function fileRole(name){
  const m=String(name).split(/[\\/]/).at(-1).match(/^(followers|following)(?:_(\d+))?\.(json|html|htm)$/i);
  return m?{role:m[1].toLowerCase(),part:m[2]?Number(m[2]):null,format:m[3].toLowerCase()==='json'?'json':'html'}:null;
}
export function parseExportJson(text,role){
  let v;
  try{v=JSON.parse(text.replace(/^\uFEFF/,''));}catch{throw Error('Invalid JSON export.');}
  let rows;
  if(Array.isArray(v))rows=v;
  else if(v&&typeof v==='object'&&Array.isArray(v['relationships_'+role]))rows=v['relationships_'+role];
  else throw Error('Not a '+role+' JSON list. Choose the matching export file.');
  if(rows.length>MAX_ACCOUNTS)throw Error('Account limit exceeded.');
  const names=new Set();
  for(const row of rows){
    if(!row||typeof row!=='object'||Array.isArray(row)||!Array.isArray(row.string_list_data))throw Error('Unrecognized relationship entry.');
    const candidates=new Set();
    for(const item of row.string_list_data){
      const val=username(item?.value),href=profileName(item?.href);
      if(val)candidates.add(val);
      if(href)candidates.add(href);
    }
    const title=username(row.title);
    if(title)candidates.add(title);
    if(candidates.size!==1)throw Error('An export entry has a missing or conflicting username.');
    names.add([...candidates][0]);
  }
  return names;
}
export function parsePasted(text){
  if(text.length>MAX_BYTES)throw Error('List too large.');
  const names=new Set();
  for(const [i,line] of text.split(/\r?\n/).entries()){
    if(!line.trim())continue;
    const n=username(line)||profileName(line.trim());
    if(!n)throw Error('Invalid username or profile URL on line '+(i+1)+'.');
    names.add(n);
    if(names.size>MAX_ACCOUNTS)throw Error('Account limit exceeded.');
  }
  return names;
}
export function compareFollowers(followers,following){
  const sorted=items=>[...items].sort((a,b)=>a.localeCompare(b,'en'));
  return {
    notBack:sorted([...following].filter(n=>!followers.has(n))),
    fans:sorted([...followers].filter(n=>!following.has(n))),
    mutual:sorted([...following].filter(n=>followers.has(n)))
  };
}
