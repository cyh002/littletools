// Pure RepoTree parsing, import and export; no browser or network dependencies.
export function parseRepo(value) {
  let input=value.trim().replace(/^https:\/\/github\.com\//i,"").replace(/\/$/,"").replace(/\.git$/i,"");
  if(!/^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_.-]{1,100}$/.test(input)||/\/\.{1,2}$/.test(input)) throw Error("Enter owner/repo or a public github.com repository URL.");
  return input;
}

export function parseLines(value) {
  if(value.length>120000) throw Error("Tree text exceeds the editor limit.");
  const rows=[];
  for(const [i,line] of value.replace(/\r\n?/g,"\n").split("\n").entries()){
    if(!line.trim()) continue;
    const lead=line.match(/^[ \t]*/)[0].replace(/\t/g,"  ").length;
    if(lead%2) throw Error("Line "+(i+1)+": indent with two spaces per level.");
    const depth=lead/2,name=line.trim();
    if(depth>30 || depth>(rows.length?rows.at(-1).depth+1:0)) throw Error("Line "+(i+1)+": invalid nesting.");
    if(/[\u0000-\u001f\u007f]/.test(name)) throw Error("Line "+(i+1)+": invalid control character.");
    rows.push({depth,name});
    if(rows.length>1000) throw Error("Tree exceeds 1,000 entries.");
  }
  return rows;
}

export function renderTree(root,rows) {
  const lines=[root.trim()||"project/"], last=[];
  for(let i=0;i<rows.length;i++){
    const {depth,name}=rows[i];
    let j=i+1;
    while(j<rows.length&&rows[j].depth>depth) j++;
    const end=j===rows.length||rows[j].depth<depth;
    let prefix="";
    for(let d=0;d<depth;d++) prefix+=last[d]?"    ":"│   ";
    lines.push(prefix+(end?"└── ":"├── ")+name);
    last[depth]=end;last.length=depth+1;
  }
  return lines.join("\n");
}

export function githubLines(data) {
  if(!data||!Array.isArray(data.tree)||data.truncated!==false) throw Error("GitHub returned an incomplete or invalid tree.");
  if(data.tree.length>1000) throw Error("Repository exceeds the 1,000-entry editor limit.");
  const children=new Map([["",[]]]), seen=new Set();
  for(const entry of data.tree){
    if(!entry||typeof entry.path!=="string"||!["tree","blob","commit"].includes(entry.type)) throw Error("Unexpected GitHub tree entry.");
    const parts=entry.path.split("/");
    if(parts.length>31||parts.some(p=>!p||p==="."||p===".."||p!==p.trim()||/[\u0000-\u001f\u007f]/.test(p))) throw Error("Repository contains a path the editor cannot represent.");
    if(seen.has(entry.path)) throw Error("Duplicate GitHub path.");
    seen.add(entry.path);
    const parent=parts.slice(0,-1).join("/");
    if(!children.has(parent)) children.set(parent,[]);
    children.get(parent).push({path:entry.path,name:parts.at(-1),folder:entry.type==="tree"});
  }
  const rows=[];
  function walk(parent,depth){
    const list=children.get(parent)||[];
    list.sort((a,b)=>Number(b.folder)-Number(a.folder)||(a.name<b.name?-1:a.name>b.name?1:0));
    for(const e of list){rows.push("  ".repeat(depth)+e.name+(e.folder?"/":""));if(e.folder)walk(e.path,depth+1);}
  }
  walk("",0);
  if(rows.length!==data.tree.length) throw Error("GitHub tree contains orphaned entries.");
  const value=rows.join("\n");parseLines(value);return value;
}

export function markdownTree(value) {
  const runs=value.match(/`+/g)||[];
  let length=3;
  for(const run of runs) length=Math.max(length,run.length+1);
  const fence="`".repeat(length);
  return fence+"text\n"+value+"\n"+fence;
}

export function annotatedRows(value) {
  if (value.length > 720000) throw Error("Annotated tree text exceeds the editor limit.");
  const names=[], notes=[];
  for(const line of value.replace(/\r\n?/g,"\n").split("\n")){
    if(!line.trim())continue;
    const at=line.indexOf("\t# ");
    names.push(at<0?line:line.slice(0,at));
    let note="";
    if(at>=0){
      try{note=JSON.parse(line.slice(at+3));}catch{throw Error("Invalid note JSON: "+line.slice(0,80));}
      checkNote(note);
    }
    notes.push(note);
  }
  const rows=parseLines(names.join("\n"));
  if(rows.length!==notes.length)throw Error("A note must belong to a file or folder.");
  return rows.map((row,i)=>({...row,note:notes[i]}));
}

export function checkNote(note) {
  if(typeof note!=="string"||note.length>500||/[\u0000-\u001f\u007f]/.test(note))throw Error("Notes must be single-line text, up to 500 characters.");
  return note;
}

export function serializeRows(rows) {
  return rows.map(r=>"  ".repeat(r.depth)+r.name+(r.note?"\t# "+JSON.stringify(checkNote(r.note)):"")).join("\n");
}

export function annotatedTree(root,rows,rootNote="",include=true) {
  const lines=renderTree(root,rows).split("\n");
  if(!include)return lines.join("\n");
  const notes=[rootNote,...rows.map(r=>r.note||"")];
  return lines.map((line,i)=>line+(notes[i]?"  # "+notes[i]:"")).join("\n");
}

export function subtreeEnd(rows,index) {
  let end=index+1;
  while(end<rows.length&&rows[end].depth>rows[index].depth)end++;
  return end;
}

export function parentIndex(rows,index) {
  if(index<0||rows[index].depth===0)return -1;
  for(let j=index-1;j>=0;j--)if(rows[j].depth===rows[index].depth-1)return j;
  return -1;
}

export function moveBefore(rows,from,to) {
  if(from===to||from<0||to<0||from>=rows.length||to>=rows.length||parentIndex(rows,from)!==parentIndex(rows,to))return null;
  const result=rows.slice(),end=subtreeEnd(rows,from);
  const block=result.splice(from,end-from);
  const index=to>from?to-block.length:to;
  result.splice(index,0,...block);
  return {rows:result,index};
}

export function readProject(data) {
  if(!data||data.version!==1||typeof data.root!=="string"||data.root.length>160||/[\u0000-\u001f\u007f]/.test(data.root)||!Array.isArray(data.rows)||data.rows.length>1000)throw Error("Invalid Tree project file.");
  const rootNote=checkNote(data.rootNote??"");
  const rows=data.rows.map(r=>{
    if(!r||!Number.isInteger(r.depth)||r.depth<0||r.depth>30||typeof r.name!=="string"||!r.name||r.name!==r.name.trim()||/[\u0000-\u001f\u007f]/.test(r.name))throw Error("Invalid project entry.");
    return {depth:r.depth,name:r.name,note:checkNote(r.note??"")};
  });
  const encoded=serializeRows(rows);
  const parsed=annotatedRows(encoded);
  if(parsed.length!==rows.length)throw Error("Invalid project hierarchy.");
  return {version:1,root:data.root,rootNote,rows:parsed};
}
