// Pure, bounded graph planner. A plan is one operation against the imported snapshot,
// not a Git working tree. Nothing in this module executes commands.
import {ancestors,ordered,quote,nodeOperation,operation} from './git-core.js?v=8';

const find=(s,id)=>s.commits.find(c=>c.id===id);
const branch=(s,name)=>s.branches.find(b=>b.name===name);
const tipBranch=(s,id,name)=>name?branch(s,name):s.branches.find(b=>b.tip===id);
const ref=(id)=>quote(id);
const join=(...lines)=>lines.filter(Boolean).join(' &&\n');
export const headId=s=>s.head?.branch?branch(s,s.head.branch)?.tip:s.head?.id;
export const initialHead=s=>({...s,head:s.head||{branch:s.branches[0]?.name||null,id:null},tags:s.tags||[]});
export function validName(name){
  return typeof name==='string'&&name.length>0&&name.length<=100&&/^[A-Za-z0-9_][A-Za-z0-9_./-]*$/.test(name)&&!name.includes('..')&&!name.includes('//')&&!name.endsWith('.')&&name.split('/').every(x=>x&&!x.startsWith('.')&&!x.endsWith('.lock'))&&name!=='HEAD';
}
function fresh(s,id){let name='git-plan-'+id.slice(0,12);while(branch(s,name))name+='-new';return name;}
function nextState(s){return structuredClone(initialHead(s));}
function add(s,parents,message,meta={}){
  let id='preview-'+(s.commits.length+1);while(find(s,id))id+='x';
  s.commits.push({id,parents,message,...meta});return id;
}
function finish(s,commands,note='',extra={}){return {state:s,commands,note,...extra};}
function fail(s,note){return finish(s,'',note,{unverified:true});}
function checked(s,name,id){
  const b=tipBranch(s,id,name);
  if(b&&b.tip!==id)throw Error('Selected branch does not point at this commit.');
  return b?{name:b.name,command:'git switch '+quote(b.name),existing:true}:{name:fresh(s,id),command:'git switch -c '+quote(fresh(s,id))+' '+ref(id),existing:false};
}
function ensure(s,d,id){let b=branch(s,d.name);if(!b){b={name:d.name,tip:id};s.branches.push(b);}s.head={branch:b.name,id:null};return b;}
// Return newest first along the first-parent chain; refuse unknown or merge
// histories for operations that need a provably linear segment.
export function linearRange(s,tip,base,{merges=false}={}){
  const out=[],seen=new Set();let id=tip;
  while(id!==base){if(seen.has(id))return null;seen.add(id);const c=find(s,id);if(!c||c.parents.length!==1&&!(merges&&c.parents.length))return null;out.push(c);id=c.parents[0];}
  return out;
}
function branchFor(s,ids,preferred){
  const candidates=s.branches.filter(b=>ids.every(id=>ancestors(s,b.tip).has(id)));
  return preferred?candidates.find(b=>b.name===preferred)||null:candidates.find(b=>b.name===s.head?.branch)||(candidates.length===1?candidates[0]:null);
}
export function containingBranches(s,ids){return s.branches.filter(b=>ids.every(id=>ancestors(s,b.tip).has(id)));}
function contiguous(s,ids){
  const set=new Set(ids),seq=ordered(s.commits).filter(c=>set.has(c.id));
  if(!seq.length||seq.length!==set.size||seq.some((c,i)=>c.parents.length!==1||i&&c.parents[0]!==seq[i-1].id))return null;
  return seq;
}
function rewrite(s,kind,ids,to,preferred,value){
  const b=branchFor(s,[...ids,...(kind==='reorder'?[to]:[])],preferred);
  if(!b)return fail(s,'Select the branch to rewrite; the commits may belong to several branches.');
  const selected=new Set(ids);
  if(kind==='reorder')selected.add(to);
  const all=ordered(s.commits).filter(c=>selected.has(c.id));
  const first=all[0];if(!first||first.parents.length!==1||!find(s,first.parents[0]))return fail(s,'The parent of the oldest selected commit must be loaded. Root and truncated rewrites are not simulated.');
  const base=first.parents[0],reverse=linearRange(s,b.tip,base);
  if(!reverse||!all.every(c=>reverse.some(x=>x.id===c.id)))return fail(s,'The replay range is not a complete linear history. Merge commits and missing ancestors need manual planning.');
  const seq=reverse.slice().reverse(),entries=seq.map(c=>({c,verb:'pick'}));
  if(kind==='drop')entries.forEach(e=>{if(ids.includes(e.c.id))e.verb='drop';});
  else if(kind==='reword')entries.find(e=>e.c.id===ids[0]).verb='reword';
  else if(kind==='squash-commits'||kind==='fixup'){
    const group=contiguous(s,ids);
    if(!group||group.length<2)return fail(s,'Select at least two consecutive commits on one linear branch.');
    entries.forEach(e=>{if(ids.includes(e.c.id)&&e.c.id!==group[0].id)e.verb=kind==='fixup'?'fixup':'squash';});
  }else if(kind==='reorder'){
    if(ids.length!==1||to===ids[0])return fail(s,'Choose one commit and a different insertion point.');
    const idx=entries.findIndex(e=>e.c.id===ids[0]),[entry]=entries.splice(idx,1);
    entries.splice(entries.findIndex(e=>e.c.id===to),0,entry);
  }else return fail(s,'Unknown rewrite.');
  if(kind==='reword'&&!String(value||'').trim())return fail(s,'Enter the new commit message.');
  const next=nextState(s),dest=branch(next,b.name);let parent=base,last=null,changed=false;
  for(const e of entries){
    if(e.verb==='drop'){changed=true;continue;}
    if(e.verb==='squash'||e.verb==='fixup'){
      if(!last||!last.id.startsWith('preview-')){
        const original=last;
        const id=add(next,original.parents,original.message,{rewritten:true,origin:original.id});
        last=find(next,id);parent=id;
      }
      if(e.verb==='squash')last.message+='\n'+e.c.message;
      changed=true;continue;
    }
    if(!changed&&e.verb==='pick'&&e.c.parents[0]===parent){parent=e.c.id;last=find(next,parent);continue;}
    changed=true;parent=add(next,[parent],e.verb==='reword'?value:e.c.message,{rewritten:true,origin:e.c.id});last=find(next,parent);
  }
  dest.tip=parent;next.head={branch:b.name,id:null};
  const todo=entries.map(e=>e.verb+' '+e.c.id+' '+e.c.message.split('\n')[0].replace(/[\r\n]/g,' ')).join('\n');
  return finish(next,join('git switch '+quote(b.name),'git rebase -i '+ref(base)), 'Rewrites '+b.name+'. Replace the rebase todo with the lines below.'+(kind==='reword'?' When prompted, enter the new message: '+value:'')+' Conflicts may interrupt the replay.',{todo,rewrite:true});
}
export function plan(s,kind,{ids=[],to=null,branchName=null,targetBranch=null,value='',resetMode='mixed',parent=1}={}){
  s=initialHead(s);
  ids=[...new Set(ids)].filter(id=>find(s,id));
  const id=ids[0],source=branch(s,branchName),target=branch(s,targetBranch);
  if(source&&!ids.length)ids=[source.tip];
  const from=ids[0],next=nextState(s);
  if(kind==='create'||kind==='tag'){
    if(!from||!validName(value))return fail(s,'Enter a valid new '+(kind==='tag'?'tag':'branch')+' name.');
    if(kind==='create'){
      if(branch(s,value))return fail(s,'Branch already exists in the snapshot.');
      if(s.branches.length>=12)return fail(s,'Canvas branch limit reached (12 simulated branches).');
      next.branches.push({name:value,tip:from});next.head={branch:value,id:null};
      return finish(next,'git switch -c '+quote(value)+' '+ref(from),'Create and check out a local branch; also recovers a visible commit.');
    }
    if(s.tags.some(t=>t.name===value))return fail(s,'Tag already exists in the plan.');
    next.tags.push({name:value,tip:from});
    return finish(next,'git tag '+quote(value)+' '+ref(from),'Local lightweight tag; remote tags are not imported.');
  }
  if(kind==='untag'){
    if(!validName(value))return fail(s,'Enter the local tag name.');
    const known=s.tags.some(t=>t.name===value);next.tags=next.tags.filter(t=>t.name!==value);return finish(next,'git tag -d '+quote(value),known?'Remove the local tag only.':'Local tags were not imported; command only.',{unverified:!known});
  }
  if(kind==='checkout'){
    if(source){next.head={branch:source.name,id:null};return finish(next,'git switch '+quote(source.name),'Move simulated HEAD to the branch.');}
    if(!from)return fail(s,'Choose a commit.');
    next.head={branch:null,id:from};return finish(next,'git switch --detach '+ref(from),'Detached HEAD; no branch pointer moves.');
  }
  if(['rename','delete','force-delete','push','force-push','remote-delete'].includes(kind)){
    if(!source)return fail(s,'Select a branch label.');
    const name=source.name,q=quote(name);
    if(kind==='rename'){
      if(!validName(value)||branch(s,value))return fail(s,'Enter a valid unused branch name.');
      branch(next,name).name=value;if(next.head.branch===name)next.head.branch=value;
      return finish(next,'git branch -m '+q+' '+quote(value),'Rename the local branch; commits do not change.');
    }
    if(kind==='push'||kind==='force-push'||kind==='remote-delete'){
      const command=kind==='remote-delete'?'git push origin --delete '+q:kind==='force-push'?'git push --force-with-lease origin '+quote(name+':'+name):'git push -u origin '+q;
      return finish(s,command,kind==='force-push'?'Replaces remote history only if the lease matches. Fetch and inspect remote changes first.':kind==='remote-delete'?'Deletes the remote reference, not the local branch.':'Publishes the local branch. Remote state is not simulated.',{unverified:true,rewrite:kind!=='push'});
    }
    const other=s.branches.find(b=>b.name!==name&&b.name===targetBranch)||s.branches.find(b=>b.name!==name);
    if(!other){
      if(kind==='delete')return fail(s,'Select another branch to establish the safe deletion context.');
      next.branches=[];next.head={branch:null,id:source.tip};
      return finish(next,join('git switch --detach '+ref(source.tip),'git branch -D '+q),'Force-delete the pointer while retaining the commit in detached HEAD.',{rewrite:true});
    }
    const knownMerged=ancestors(s,other.tip).has(source.tip);
    const cmd=join('git switch '+quote(other.name),'git branch '+(kind==='force-delete'?'-D ':'-d ')+q);
    if(kind==='delete'&&!knownMerged)return finish(s,cmd,'Safe deletion is conditional on Git’s merged/upstream check; not shown as deleted.',{unverified:true});
    next.branches=next.branches.filter(b=>b.name!==name);next.head={branch:other.name,id:null};
    return finish(next,cmd,kind==='force-delete'?'Force-delete the local pointer. Unreferenced commits may eventually be pruned.':'Safe deletion: Git also checks the real local/upstream state.',{rewrite:kind==='force-delete'});
  }
  if(kind==='commit'||kind==='amend'){
    const b=source||branchFor(s,[from],branchName);
    if(!b||b.tip!==from)return fail(s,'Select the branch tip.');
    if(!value.trim())return fail(s,'Enter a commit message.');
    const c=find(s,from),dest=branch(next,b.name);
    if(kind==='amend'){dest.tip=add(next,c.parents,value,{rewritten:true,origin:from});}
    else dest.tip=add(next,[from],value);
    next.head={branch:b.name,id:null};
    return finish(next,join('git switch '+quote(b.name),'git commit '+(kind==='amend'?'--amend -m ':'-m ')+quote(value)),kind==='amend'?'Replaces the tip; staged changes, if any, will also be included.':'Creates a commit from staged changes; file contents are not simulated.',{rewrite:kind==='amend'});
  }
  if(['drop','reword','squash-commits','fixup','reorder'].includes(kind))return rewrite(s,kind,ids,to,branchName,value);
  if(kind==='revert'||kind==='revert-merge'){
    const b=source||branchFor(s,ids,branchName);
    if(!b||!ids.length||!ids.every(x=>ancestors(s,b.tip).has(x)))return fail(s,'Choose the branch whose history contains the selected commits.');
    const seq=ordered(s.commits).filter(c=>ids.includes(c.id)).reverse();
    if(kind==='revert-merge'){
      if(seq.length!==1||seq[0].parents.length<2||parent<1||parent>seq[0].parents.length)return fail(s,'Select a merge commit and its mainline parent.');
    }else if(seq.some(c=>c.parents.length>1))return fail(s,'Select merge revert and a mainline parent for merge commits.');
    const dest=branch(next,b.name);let p=b.tip;
    const lines=seq.map(c=>'git revert --no-edit '+(kind==='revert-merge'?'-m '+parent+' ':'')+ref(c.id));
    for(const c of seq){const meta=c.id===p&&c.parents.length?{equivalent:c.parents[kind==='revert-merge'?parent-1:0],conditional:true}:{};p=add(next,[p],'Revert '+c.message.split('\n')[0],meta);}
    dest.tip=p;next.head={branch:b.name,id:null};
    return finish(next,join('git switch '+quote(b.name),...lines),'Adds inverse commits; existing history remains. Content equivalence is conditional on a clean successful revert.');
  }
  if(['restore','revert-range','reset','fast-forward'].includes(kind)){
    if(!from||!to)return fail(s,'Choose a branch tip and another commit.');
    const d=checked(s,branchName,from);
    if(!d.existing)return fail(s,'Select an existing branch pointer at the source commit.');
    const dest=branch(next,d.name);next.head={branch:d.name,id:null};
    if(kind==='fast-forward'){
      if(!ancestors(s,to).has(from))return fail(s,'Fast-forward requires the current tip to be an ancestor of the destination.');
      dest.tip=to;return finish(next,join(d.command,'git merge --ff-only '+ref(to)),'Advance the branch pointer without adding a commit.');
    }
    if(!ancestors(s,from).has(to))return fail(s,'The destination must be an earlier ancestor of this branch.');
    if(kind==='reset'){
      const mode=['soft','mixed','hard','keep'].includes(resetMode)?resetMode:'mixed';dest.tip=to;
      return finish(next,join(d.command,'git reset --'+mode+' '+ref(to)),'Moves the branch pointer backwards. '+(mode==='hard'?'Discards tracked working changes.':mode==='soft'?'Keeps changes staged.':mode==='mixed'?'Keeps changes unstaged.':'Stops if local changes would be overwritten.'),{rewrite:true});
    }
    if(kind==='restore'){
      dest.tip=add(next,[from],'Restore version '+to.slice(0,12),{equivalent:to,conditional:true});
      return finish(next,join(d.command,'git restore --source='+ref(to)+' --staged --worktree -- :/','git commit -m '+quote('Restore version '+to.slice(0,12))),'New commit targets the selected tracked tree; verify the result and submodules locally. Existing history stays intact.');
    }
    const range=linearRange(s,from,to);
    if(!range?.length)return fail(s,'Range revert requires a fully loaded linear segment. Restore version can preserve history across merges.');
    dest.tip=add(next,[from],'Revert to '+to.slice(0,12),{equivalent:to,conditional:true});
    const command=range.length===1?'git revert --no-edit '+ref(range[0].id):join('git revert --no-commit '+range.map(c=>ref(c.id)).join(' '),'git commit -m '+quote('Revert to '+to.slice(0,12)));
    return finish(next,join(d.command,command),'Adds a new commit intended to restore the earlier version; conflicts and content equivalence are not checked.');
  }
  if(kind==='rebase-onto'){
    const seq=contiguous(s,ids);
    if(!seq||!to||seq.some(c=>c.id===to)||!find(s,seq[0].parents[0]))return fail(s,'Select a complete consecutive commit range and a different base.');
    const last=seq.at(-1),d=checked(s,branchName,last.id),dest=ensure(next,d,last.id);let p=to;
    for(const c of seq)p=add(next,[p],c.message,{rewritten:true,origin:c.id});
    dest.tip=p;
    return finish(next,join(d.command,'git rebase --onto '+ref(to)+' '+ref(seq[0].parents[0])),'Replay exactly the selected consecutive range; later commits on other branches stay intact.',{rewrite:true});
  }
  if(kind==='cherry-pick'&&ids.length>1){
    if(!to||ids.includes(to))return fail(s,'Choose a different destination.');
    const seq=ordered(s.commits).filter(c=>ids.includes(c.id));
    if(seq.some(c=>c.parents.length>1))return fail(s,'Cherry-picking merge commits needs an explicit mainline; select ordinary commits.');
    const d=checked(s,targetBranch,to),dest=ensure(next,d,to);let p=to;
    for(const c of seq)p=add(next,[p],c.message,{origin:c.id});
    dest.tip=p;return finish(next,join(d.command,'git cherry-pick '+seq.map(c=>ref(c.id)).join(' ')),'Copy selected commits in graph order; patch conflicts are not checked.');
  }
  if(['merge','rebase','squash','cherry-pick'].includes(kind)&&from&&to&&from!==to){
    let result;
    // Preserve explicit branch choice when several branch pointers share a tip.
    if(source&&target&&kind!=='cherry-pick'){
      try{result=operation(s,kind,source.name,target.name);}
      catch(e){return fail(s,e.message);}
      if(![...ancestors(s,from)].some(x=>ancestors(s,to).has(x)))return finish(s,result.commands,'Common ancestor is outside the loaded history; commands only.',{unverified:true});
    }else result=nodeOperation(s,kind,from,to,branchName,targetBranch);
    const output=initialHead(result.state);
    if(!result.unverified){
      const switched=kind==='rebase'?(source?.name||tipBranch(s,from)?.name||fresh(s,from)):(target?.name||tipBranch(s,to)?.name||fresh(s,to));
      output.head={branch:switched,id:null};
    }
    return {...result,commands:result.commands?result.commands.split('\n').map(x=>x.replace(/ &&$/,'')).join(' &&\n'):'',state:output,rewrite:kind==='rebase'};
  }
  return fail(s,'Choose a supported graph operation.');
}
export function options(s,{ids=[],to=null,branchName=null,branchOnly=false}={}){
  const n=ids.length,from=ids[0],b=branch(s,branchName);
  if(branchOnly&&b)return [['checkout','Switch HEAD'],['rename','Rename branch'],['delete','Delete branch (safe)'],['force-delete','Force-delete branch'],['commit','Add commit'],['amend','Amend tip message'],['push','Push command'],['force-push','Force-push with lease'],['remote-delete','Delete remote branch (command)']];
  if(to&&n){
    if(n>1)return [['cherry-pick','Cherry-pick selected commits'],['rebase-onto','Rebase selected range onto target']];
    const tip=tipBranch(s,from,branchName),backward=ancestors(s,from).has(to)&&tip?.tip===from,forward=ancestors(s,to).has(from)&&tip?.tip===from;
    const common=[['merge','Merge (preserve history)'],['rebase','Rebase source onto target'],['squash','Squash into target'],['cherry-pick','Cherry-pick source commit']];
    const reorder=containingBranches(s,[from,to]).length?[['reorder','Move source before target']]:[];
    if(backward)return [['revert-range','Revert to earlier version (keep history)'],['restore','Restore version (new commit)'],['reset','Reset branch backwards'],...common,...reorder,['rebase-onto','Rebase just this commit onto target']];
    if(forward)return [['fast-forward','Fast-forward branch'],...common,...reorder,['rebase-onto','Rebase just this commit onto target']];
    return [...common,...reorder,['rebase-onto','Rebase just this commit onto target']];
  }
  if(n>1)return [['revert','Revert selected commits'],['squash-commits','Squash selected commits'],['fixup','Fixup selected commits'],['drop','Drop selected commits']];
  if(n===1){
    const c=find(s,from),tip=tipBranch(s,from,branchName);
    return [['checkout','Checkout (detached HEAD)'],['create','Create / recover branch here'],[c?.parents.length>1?'revert-merge':'revert',c?.parents.length>1?'Revert merge':'Revert commit'],['reword','Reword commit'],['drop','Drop commit'],['tag','Create tag'],['untag','Delete local tag (command)'],...(tip?[['commit','Add commit'],['amend','Amend tip message']]:[])];
  }
  return [];
}
