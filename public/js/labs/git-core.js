export const palette=['#218739','#3478d4','#a855c9','#c07812','#df557c','#148b8b'];
export const quote=s=>"'"+String(s).replaceAll("'","'\\''")+"'";
export const plannedVar=id=>'gg_commit_'+String(id).replace(/[^A-Za-z0-9_]/g,'_');
export const commitRef=id=>String(id).startsWith('preview-')?'"\${'+plannedVar(id)+':?Run the preceding recorded steps in this shell}"':quote(id);
export function sample(){
  const commits=[['a',[],'Initial commit'],['b',['a'],'Set up project'],['c',['b'],'Update README'],['d',['b'],'Add feature'],['e',['d'],'Test feature']].map(([id,parents,message])=>({id,parents,message}));
  return {commits,branches:[{name:'main',tip:'c'},{name:'feature',tip:'e'}],dummy:true};
}
export function ordered(commits){
  const map=new Map(commits.map(c=>[c.id,c])),seen=new Set(),out=[];
  function visit(c){if(!c||seen.has(c.id))return;seen.add(c.id);c.parents.forEach(p=>visit(map.get(p)));out.push(c);}
  commits.forEach(visit);return out;
}
export function ancestors(state,tip){
  const map=new Map(state.commits.map(c=>[c.id,c])),seen=new Set(),stack=[tip];
  while(stack.length){const id=stack.pop();if(seen.has(id))continue;seen.add(id);stack.push(...(map.get(id)?.parents||[]));}
  return seen;
}
export function layout(state){
  const commits=ordered(state.commits), lanes=new Map();
  state.branches.forEach((b,i)=>{for(const id of ancestors(state,b.tip))if(!lanes.has(id))lanes.set(id,i);});
  const columns=new Map(),lastByLane=new Map();
  return commits.map(c=>{const lane=lanes.get(c.id)??state.laneHints?.get(c.id)??0;const column=Math.max(0,(lastByLane.get(lane)??-1)+1,...c.parents.filter(p=>columns.has(p)).map(p=>columns.get(p)+1));columns.set(c.id,column);lastByLane.set(lane,column);return {...c,column,x:32+column*62,y:32+lane*58,lane};});
}
export function commandFor(kind,source,target){
  const a=quote(source),b=quote(target);
  if(kind==='merge')return 'git switch '+b+'\ngit merge --no-ff '+a;
  if(kind==='rebase')return 'git switch '+a+'\ngit rebase '+b;
  if(kind==='squash')return 'git switch '+b+'\ngit merge --squash '+a+'\ngit commit -m '+quote('Merge '+source);
  throw Error('Unknown operation.');
}
export function operation(state,kind,source,target){
  const a=state.branches.find(b=>b.name===source), b=state.branches.find(b=>b.name===target);
  if(!b||!a||a===b)throw Error('Select two different branches.');
  const next=structuredClone(state), dest=next.branches.find(x=>x.name===target), src=next.branches.find(x=>x.name===source);
  const add=(parents,message,meta={})=>{let id='preview-'+(next.commits.length+1);while(next.commits.some(c=>c.id===id))id+='x';next.commits.push({id,parents,message,...meta});return id;};
  const qa=quote(a.name),qb=quote(b.name), before=ancestors(state,b.tip), from=ancestors(state,a.tip);
  let commands='',note='';
  if(kind==='merge'){
    commands='git switch '+qb+'\ngit merge --no-ff '+qa;
    if(!before.has(a.tip))dest.tip=add([b.tip,a.tip],'Merge '+source);
    else note='Already contained in target; no merge needed.';
  }else if(kind==='squash'){
    commands='git switch '+qb+'\ngit merge --squash '+qa+'\ngit commit -m '+quote('Merge '+source);
    if(!before.has(a.tip))dest.tip=add([b.tip],'Squash '+source);
    else {commands='';note='Already contained in target.';}
  }else if(kind==='rebase'){
    commands='git switch '+qa+'\ngit rebase '+qb;
    if(before.has(a.tip)){src.tip=b.tip;}else if(!from.has(b.tip)){
      const unique=ordered(state.commits).filter(c=>from.has(c.id)&&!before.has(c.id));
      if(unique.some(c=>c.parents.some(p=>!before.has(p)&&!state.commits.some(x=>x.id===p))))throw Error('Replay range is incomplete in the loaded history.');
      if(unique.some(c=>c.parents.length>1))throw Error('Merge commits in the replay range; this simple preview does not support that rebase.');
      if(![...from].some(id=>before.has(id)))throw Error('No common ancestor in the loaded history.');
      let tip=b.tip;for(const c of unique)tip=add([tip],c.message,{rewritten:true,origin:c.id});src.tip=tip;
      const keep=new Set(next.branches.flatMap(x=>[...ancestors(next,x.tip)]));next.commits=next.commits.filter(c=>keep.has(c.id));
    }
    note='Source commits may get new IDs; target stays unchanged.';
  }else throw Error('Unknown operation.');
  return {state:next,commands,note};
}
// Connect exact commits. Never silently move a branch which points past the selected node.
export function nodeOperation(state,kind,from,to,sourceBranch=null,targetBranch=null){
  const a=state.commits.find(c=>c.id===from),b=state.commits.find(c=>c.id===to);
  if(!a||!b||from===to)throw Error('Select two different original commits.');
  const existing=(id,name)=>state.branches.find(x=>x.tip===id&&(!name||x.name===name));
  const used=new Set(state.branches.map(x=>x.name));
  const fresh=id=>{let name='git-plan-'+id.slice(0,12);while(used.has(name))name+='-new';used.add(name);return name;};
  const source=existing(from,sourceBranch),target=existing(to,targetBranch),sourceName=source?.name||fresh(from),targetName=target?.name||fresh(to);
  const checkout=(branch,name,id)=>branch?'git switch '+quote(branch.name):'git switch -c '+quote(name)+' '+commitRef(id);
  const ref=(branch,id)=>branch?quote(branch.name):commitRef(id);
  const replay=kind==='rebase',destination=replay?sourceName:targetName;
  let commands;
  if(replay)commands=checkout(source,sourceName,from)+' &&\ngit rebase '+ref(target,to);
  else if(kind==='merge')commands=checkout(target,targetName,to)+' &&\ngit merge --no-ff '+ref(source,from);
  else if(kind==='squash')commands=checkout(target,targetName,to)+' &&\ngit merge --squash '+ref(source,from)+' &&\ngit commit -m '+quote('Merge '+from.slice(0,12));
  else if(kind==='cherry-pick')commands=checkout(target,targetName,to)+' &&\ngit cherry-pick '+commitRef(from);
  else throw Error('Unknown operation.');
  const note=(replay?!source:!target)?'Creates local branch '+destination+' at the selected commit; existing branch tips stay intact.':'Updates local branch '+destination+'.';
  if(kind==='cherry-pick'&&a.parents.length>1)return {state,commands:'',unverified:true,note:'A merge commit needs a mainline parent; cherry-pick is unavailable for this node.'};
  const next=structuredClone(state);
  if(kind==='cherry-pick'){
    const dest=next.branches.find(x=>x.name===targetName)||{name:targetName,tip:to};
    if(!target)next.branches.push(dest);
    let id='preview-'+(next.commits.length+1);while(next.commits.some(c=>c.id===id))id+='x';
    next.commits.push({id,parents:[to],message:a.message});dest.tip=id;
    return {state:next,commands,note:note+' Patch conflicts are not checked.'};
  }
  const fromAnc=ancestors(state,from),toAnc=ancestors(state,to);
  if(![...fromAnc].some(id=>toAnc.has(id)))return {state,commands,unverified:true,note:note+' Common ancestor outside loaded history; commands only.'};
  if(!source)next.branches.push({name:sourceName,tip:from});
  if(!target)next.branches.push({name:targetName,tip:to});
  try{
    const result=operation(next,kind,sourceName,targetName);
    result.state.branches=result.state.branches.filter(x=>x.name!==(!source&&!replay?sourceName:!target&&replay?targetName:null));
    return {...result,commands:result.commands?commands:'',note:note+' '+result.note};
  }catch(e){return {state,commands,unverified:true,note:note+' '+e.message+' Commands only.'};}
}
export function treeCommands(root,rows){
  const clean=s=>{const t=String(s).replace(/\/$/,'');if(!t||t==='.'||t==='..'||t.includes('/')||/[\u0000-\u001f\u007f]/.test(t))throw Error('Use single safe file or folder names.');return t;};
  const base=clean(root),stack=[],out=['mkdir -p -- '+quote(base)];
  for(const r of rows){stack.length=r.depth;const name=clean(r.name),path=[base,...stack,name].join('/');const folder=r.name.endsWith('/');out.push((folder?'mkdir -p -- ':'touch -- ')+quote(path));if(folder)stack.push(name);}
  return out.join('\n');
}
