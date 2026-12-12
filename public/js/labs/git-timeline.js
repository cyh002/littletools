// Ordered, client-side simulation. Real commit IDs are captured only when the
// user executes the exported shell commands in their own repository.
import {quote,commitRef,plannedVar} from './git-core.js?v=10';
import {initialHead,headId} from './git-plan.js?v=7';
export const MAX_STEPS=40;
const clone=s=>structuredClone(s);
const cmdOnly=new Set(['push','force-push','remote-delete','untag']);
export function timeline(s){return {entries:[{state:clone(initialHead(s)),label:'Initial state'}],cursor:0};}
export function at(t){return t.entries[t.cursor].state;}
export function navigate(t,cursor){return {...t,cursor:Math.max(0,Math.min(t.entries.length-1,cursor))};}
export function recordable(result,kind){return !!result?.commands&&(!result.unverified||cmdOnly.has(kind));}
const joined=lines=>lines.filter(Boolean).join(' &&\n');
const rev=id=>'git rev-parse --verify '+commitRef(id);
const safeComment=s=>String(s||'').replace(/[\r\n]+/g,' ').replace(/[\u0000-\u001f]/g,' ');
function todoLines(todo){
  return todo.split('\n').filter(Boolean).flatMap(line=>{
    const m=line.match(/^(\S+) (\S+)(?: (.*))?$/);if(!m)throw Error('Invalid rebase todo.');
    return [rev(m[2])+' >/dev/null','printf \'%s %s %s\\n\' '+quote(m[1])+' "$('+rev(m[2])+')" '+quote(m[3]||'')];
  });
}
export function exportStep(before,result,kind){
  const commands=result.commands;
  if(!commands)return '';
  const old=new Set(before.commits.map(c=>c.id)),created=result.state.commits.filter(c=>!old.has(c.id));
  const createdIds=new Set(created.map(c=>c.id)),map=new Map(result.state.commits.map(c=>[c.id,c]));
  const lines=[];
  if(result.todo){
    lines.push("printf '%s\\n' 'Replace the interactive rebase todo with the following resolved lines:'",...todoLines(result.todo));
  }
  lines.push(commands);
  if(result.todo||['rebase','rebase-onto'].includes(kind)){
    lines.push('test ! -d "$(git rev-parse --git-path rebase-merge)"','test ! -d "$(git rev-parse --git-path rebase-apply)"');
  }
  if(created.length){
    // All currently supported transformations create a first-parent chain at HEAD.
    // Do not emit a guessed SHA: capture actual IDs and check predicted parent links.
    let tip=headId(result.state),depth=0;const positions=new Map();
    while(createdIds.has(tip)){positions.set(tip,depth++);tip=map.get(tip)?.parents[0];}
    if(positions.size!==created.length)throw Error('Cannot resolve generated commits for this operation.');
    for(const c of created){const n=positions.get(c.id);lines.push(plannedVar(c.id)+'=$(git rev-parse --verify HEAD'+(n?'~'+n:'')+')');}
    for(const c of created){
      const expected=c.parents.map(p=>'$('+rev(p)+')').join(' ');
      lines.push('test "$(git show -s --format=%P '+commitRef(c.id)+')" = "'+expected+'"');
    }
  }
  if(!result.unverified&&headId(result.state)&&['checkout','create','commit','amend','merge','squash','rebase','rebase-onto','cherry-pick','revert','revert-merge','revert-range','restore','reset','fast-forward','drop','reword','squash-commits','fixup','reorder','delete','force-delete'].includes(kind)){
    lines.push('test "$(git rev-parse --verify HEAD)" = "$('+rev(headId(result.state))+')"');
  }
  return joined(lines);
}
export function record(t,result,kind,label){
  if(!recordable(result,kind))throw Error('This preview cannot be recorded: its graph outcome is unknown.');
  if(t.cursor>=MAX_STEPS)throw Error('Plan limit reached ('+MAX_STEPS+' operations). Start a new plan.');
  const before=at(t),next=clone(initialHead(result.state));
  // Keep old commits as recoverable/faded nodes; never re-use a planned ID.
  const commits=new Map(before.commits.map(c=>[c.id,clone(c)]));next.commits.forEach(c=>commits.set(c.id,c));next.commits=[...commits.values()];
  const entry={state:next,label:safeComment(label),kind,note:safeComment(result.note),shell:exportStep(before,result,kind),todo:result.todo||''};
  return {entries:[...t.entries.slice(0,t.cursor+1),entry],cursor:t.cursor+1};
}
export function exportSequence(t){
  const entries=t.entries.slice(1,t.cursor+1);
  if(!entries.length)return '';
  const intro=['# Git workflow plan — review each step before running.','# Run in the same POSIX shell, in your repository, with the expected starting refs.','# Stop on conflicts or topology mismatches; generated commit IDs are captured in shell variables.'];
  if(at(t).dummy)intro.push('# SAMPLE ONLY: a/b/c/d/e are illustrative refs, not real commit hashes.');
  const body=entries.map((e,i)=>'# '+(i+1)+'. '+e.label+' \n'+(e.note?'# '+e.note+' \n':'')+e.shell);
  // One AND-list across all steps: failure never advances to the next operation.
  return intro.join('\n')+'\n\n'+body.join(' &&\n\n');
}
export function todoExport(todo){
  if(!todo)return {text:'',dynamic:false};
  const dynamic=todo.split('\n').some(l=>/^\S+ preview-/.test(l));
  return {text:dynamic?todoLines(todo).join(' &&\n'):todo,dynamic};
}
