import { $, copyWithFeedback, status } from '../ui.js?v=4';
import { parseRepo, parseLines, renderTree, githubLines, markdownTree } from './repotree-core.js?v=1';

const example = 'src/\n  index.js\n  lib/\n    util.js\nREADME.md\npackage.json';
async function github(url, signal) {
  const response=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',cache:'no-store',signal,headers:{Accept:'application/vnd.github+json'}});
  if (!response.ok) throw Error(response.status===403||response.status===429?'GitHub rate limit or access denied. Try again later.':response.status===404?'Public repository or branch not found.':'GitHub returned HTTP '+response.status+'.');
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let size=0, body='';
  try {
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>2000000)throw Error('GitHub response exceeds the import limit.');body+=decoder.decode(value,{stream:true});}
    return JSON.parse(body+decoder.decode());
  } finally { await reader.cancel().catch(()=>{}); }
}
export function init() {
  const root=$('rt-root'), editor=$('rt-editor'), output=$('rt-output'), run=$('rt-import'), repo=$('rt-repo'), branch=$('rt-branch');
  const copy=$('rt-copy'), md=$('rt-markdown');
  let controller, rendered='';
  function refresh(){
    try{
      const rows=parseLines(editor.value);
      rendered=renderTree(root.value,rows);
      output.textContent=rendered;
      copy.disabled=md.disabled=false;
      status('rt-status',rows.length+' entries');
    }catch(e){
      rendered='';output.textContent='Fix the editor to preview the tree.';
      copy.disabled=md.disabled=true;
      status('rt-status',e.message,true);
    }
  }
  function cancel(){
    if(controller){controller.abort();controller=undefined;run.disabled=false;status('rt-import-status','Import cancelled.');}
  }
  for(const field of [root,editor])field.addEventListener('input',()=>{cancel();refresh();});
  for(const field of [repo,branch])field.addEventListener('input',cancel);
  function edit(action){
    cancel();
    const lines=editor.value.split('\n');
    const line=editor.value.slice(0,editor.selectionStart).split('\n').length-1;
    const depth=s=>s.match(/^[ \t]*/)[0].replace(/\t/g,'  ').length;
    const d=depth(lines[line]);
    let end=line+1;
    if(lines[line].trim())while(end<lines.length&&lines[end].trim()&&depth(lines[end])>d)end++;
    const block=lines.slice(line,end);
    let target=line;
    if(action==='indent'||action==='outdent'){
      if(action==='indent'&&(line===0||!lines[line-1].trim()||depth(lines[line-1])<d))return;
      if(action==='outdent'&&d<2)return;
      const updated=block.map(s=>action==='indent'?'  '+s:s.replace(/^(?:  |\t)/,''));
      lines.splice(line,block.length,...updated);
    }else if(action==='up'){
      let prev=line-1;
      while(prev>=0&&depth(lines[prev])>d)prev--;
      if(prev<0||depth(lines[prev])!==d||!lines[prev].trim())return;
      const preceding=lines.slice(prev,line);
      lines.splice(prev,end-prev,...block,...preceding);target=prev;
    }else if(action==='down'){
      if(end>=lines.length||depth(lines[end])!==d||!lines[end].trim())return;
      let next=end+1;while(next<lines.length&&lines[next].trim()&&depth(lines[next])>d)next++;
      const following=lines.slice(end,next);
      lines.splice(line,next-line,...following,...block);target=line+following.length;
    }else return;
    const value=lines.join('\n');
    if(value.length>120000)return;
    try{parseLines(value);}catch(e){status('rt-status',e.message,true);return;}
    editor.value=value;
    const pos=lines.slice(0,target).reduce((n,s)=>n+s.length+1,0)+lines[target].length;
    editor.focus();editor.setSelectionRange(pos,pos);refresh();
  }
  for(const action of ['indent','outdent','up','down'])$('rt-'+action).onclick=()=>edit(action);
  editor.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();$('rt-indent').focus();return;}
    if(e.key==='Tab'&&!e.ctrlKey&&!e.altKey&&!e.metaKey){e.preventDefault();edit(e.shiftKey?'outdent':'indent');}
    else if(e.altKey&&(e.key==='ArrowUp'||e.key==='ArrowDown')){e.preventDefault();edit(e.key==='ArrowUp'?'up':'down');}
    else if(e.key==='Enter'&&!e.ctrlKey&&!e.metaKey&&!e.altKey){
      const start=editor.selectionStart,end=editor.selectionEnd;
      const line=editor.value.slice(0,start).split('\n').at(-1);
      const indent=line.match(/^[ \t]*/)[0];e.preventDefault();
      if(editor.value.length-(end-start)+indent.length+1>120000)return;
      editor.setRangeText('\n'+indent,start,end,'end');cancel();refresh();
    }
  });
  copy.onclick=()=>copyWithFeedback(copy,rendered);
  md.onclick=()=>copyWithFeedback(md,markdownTree(rendered));
  $('rt-example').onclick=()=>{cancel();root.value='project/';editor.value=example;refresh();};
  $('rt-clear').onclick=()=>{cancel();root.value='project/';editor.value='';repo.value='';branch.value='';status('rt-import-status','');refresh();};
  run.onclick=async()=>{
    cancel();
    let name;
    try{name=parseRepo(repo.value);}catch(e){status('rt-import-status',e.message,true);return;}
    const active=new AbortController();controller=active;run.disabled=true;
    const timeout=setTimeout(()=>active.abort(),12000);
    status('rt-import-status','Fetching public repository…');
    try{
      const base='https://api.github.com/repos/'+name.split('/').map(encodeURIComponent).join('/');
      let ref=branch.value.trim();
      if(!ref){const meta=await github(base,active.signal);ref=meta.default_branch;}
      if(typeof ref!=='string'||!ref||ref.length>200||/[\u0000-\u001f\u007f]/.test(ref))throw Error('Invalid branch name.');
      const data=await github(base+'/git/trees/'+encodeURIComponent(ref)+'?recursive=1',active.signal);
      const value=githubLines(data);
      if(controller!==active||active.signal.aborted)return;
      root.value=name.split('/')[1]+'/';editor.value=value;
      refresh();status('rt-import-status','Imported '+name+' · '+ref+'. Edit the tree below.');
    }catch(e){if(controller===active)status('rt-import-status',active.signal.aborted?'GitHub import timed out.':e.message,true);}
    finally{clearTimeout(timeout);if(controller===active){controller=undefined;run.disabled=false;}}
  };
  window.addEventListener('hashchange',()=>{if(location.hash.split('?')[0]!=='#repotree')cancel();});
  root.value='project/';editor.value=example;refresh();
}
