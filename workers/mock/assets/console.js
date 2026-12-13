// Presentation only: saved output, clipboard and notebook export keep the original text.
const MAX_DEPTH=40, MAX_NODES=2500, MAX_ATTEMPTS=80, MAX_TEXT=131072;
const cache=new WeakMap();
function jsonEnd(s,start){
 const stack=[];let quoted=false,escape=false;
 for(let i=start;i<s.length;i++){
  const c=s[i];
  if(quoted){if(escape)escape=false;else if(c==='\\')escape=true;else if(c==='"')quoted=false;continue;}
  if(c==='"'){quoted=true;continue;}
  if(c==='{'||c==='['){stack.push(c);if(stack.length>MAX_DEPTH)return -1;}
  else if(c==='}'||c===']'){if(stack.pop()!==(c==='}'?'{':'['))return -1;if(!stack.length)return i+1;}
 }
 return -1;
}
// Tokenize validated JSON without converting numbers or losing duplicate keys.
function jsonTree(raw,budget){
 JSON.parse(raw);
 const tokens=raw.match(/"(?:\\[\s\S]|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null|[{}\[\],:]/g)||[];
 let i=0;
 function value(depth){
  if(--budget.remaining<0||depth>MAX_DEPTH)throw Error('Tree limit');
  const t=tokens[i++];
  if(t==='{'||t==='['){
   const children=[],end=t==='{'?'}':']';
   while(tokens[i]!==end){
    const key=t==='{'?tokens[i++]:null;if(key!==null)i++;
    const child=value(depth+1);child.key=key;children.push(child);
    if(tokens[i]===','){child.comma=',';i++;}else break;
   }
   i++;return {open:t,close:end,children};
  }
  return {text:t,kind:t[0]==='"'?'string':t==='null'||t==='true'||t==='false'?'literal':'number'};
 }
 return value(0);
}
// Match XML lexical tokens rather than serializing DOM nodes (preserves spelling/entities).
const xmlPattern=()=>/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<\/[^\s<>/]+\s*>|<[^\s<>!?/]+(?:[^<>"']|"[^"]*"|'[^']*')*>|[^<]+/gy;
function xmlBlock(s,start,budget,validateXML){
 const re=xmlPattern();re.lastIndex=start;const top=[],stack=[];let root=false,end=-1;
 for(let token;(token=re.exec(s));){
  const t=token[0], list=stack.length?stack.at(-1).children:top;
  if(--budget.remaining<0)throw Error('Tree limit');
  if(t.startsWith('</')){
   if(!stack.length)return null;const node=stack.pop();node.close=t;
   if(!stack.length){end=re.lastIndex;break;}
  }else if(t.startsWith('<!--')||t.startsWith('<?')||t.startsWith('<![CDATA[')){
   list.push({text:t,kind:t.startsWith('<!--')?'comment':'xml'});
  }else if(t.startsWith('<')){
   if(!stack.length){if(root)return null;root=true;}
   if(t.endsWith('/>')){list.push({text:t,kind:'xml'});if(!stack.length){end=re.lastIndex;break;}}
   else {const node={open:t,close:'',children:[],xml:true};list.push(node);stack.push(node);if(stack.length>MAX_DEPTH)return null;}
  }else{
   if(!stack.length&&t.trim())return null;
   if(t.trim())list.push({text:t,kind:'string'});
  }
 }
 if(!root||end<0)return null;
 const raw=s.slice(start,end);
 if(!validateXML(raw))return null;
 return {end,nodes:top};
}
function validXML(raw){
 // Never parse DTDs or external entities. Never insert the parsed document into the page.
 if(/<!DOCTYPE|<!ENTITY/i.test(raw))return false;
 const doc=new DOMParser().parseFromString(raw,'application/xml');
 return !!doc.documentElement&&!doc.getElementsByTagNameNS('http://www.mozilla.org/newlayout/xml/parsererror.xml','parsererror').length&&doc.documentElement.localName!=='parsererror';
}
export function splitOutput(text,validateXML=validXML){
 if(text.length>MAX_TEXT)return [{raw:text}];
 const result=[];let pos=0,line=0,attempts=0;const budget={remaining:MAX_NODES};
 // Recognize standalone blocks and common "Response: {...}" prefixes, not arbitrary code.
 while(line<text.length&&attempts<MAX_ATTEMPTS&&budget.remaining>0){
  const next=text.indexOf('\n',line),limit=next<0?text.length:next;
  const head=text.slice(line,limit),match=/^\s*(?:[^\s{}\[\]<>][^{}\[\]<>\n]*?:[ \t]+)?([{\[<])/.exec(head);
  if(match){
   const start=line+match[0].length-1,kind=match[1]==='<'?'xml':'json';attempts++;
   let block;
   try{
    if(kind==='json'){const end=jsonEnd(text,start);if(end>start)block={end,nodes:[jsonTree(text.slice(start,end),budget)]};}
    else block=xmlBlock(text,start,budget,validateXML);
   }catch{}
   if(block){
    const tail=text.indexOf('\n',block.end),tailEnd=tail<0?text.length:tail;
    // Avoid styling JSON-like fragments inside a larger, invalid line.
    if(!text.slice(block.end,tailEnd).trim()){
     if(start>pos)result.push({raw:text.slice(pos,start)});
     result.push({raw:text.slice(start,block.end),kind,nodes:block.nodes});
     pos=block.end;line=tailEnd+1;continue;
    }
   }
  }
  line=limit+1;
 }
 if(pos<text.length)result.push({raw:text.slice(pos)});
 return result;
}
function el(tag,cls,text){
 const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=text;return node;
}
function xmlTokens(node,text){
 // Use text nodes for every token, including markup and attribute values.
 const parts=text.match(/"(?:[^"]*)"|'(?:[^']*)'|[^\s=<>/"']+|[\s\S]/g)||[];
 let first=true;
 for(const t of parts){
  const cls=t[0]==='"'||t[0]==="'"?'string':first&&/^[^\s<>/!?]+$/.test(t)?'tag':/^[^\s=<>/"']+$/.test(t)?'key':'tag';
  node.append(el('span','console-'+cls,t));if(/^[^\s<>/!?]+$/.test(t))first=false;
 }
}
function paint(node,t,kind){if(kind==='xml')xmlTokens(node,t);else node.append(el('span','console-'+kind+(['key','number','string'].includes(kind)?' json-'+kind:kind==='literal'?(t==='null'?' json-null':' json-boolean'):''),t));}
function key(node,item){if(item.key!=null){paint(node,item.key,'key');node.append(': ');}}
function branch(item,depth){
 const row=el('div','console-row');
 if(!item.children){key(row,item);paint(row,item.text,item.kind);row.append(item.comma||'');return row;}
 const kind=item.xml?'xml':'punctuation';
 if(!item.children.length){key(row,item);paint(row,item.open+item.close,kind);row.append(item.comma||'');return row;}
 const fold=el('details','console-fold'),summary=el('summary');
 fold.open=depth<4;key(summary,item);paint(summary,item.open,kind);
 const count=item.children.length;
 const hint=el('span','console-fold-hint',' … '+count+(item.xml?' nodes':item.open==='['?' items':' keys')+' ');
 summary.append(hint);
 const close=el('span','console-fold-hint');paint(close,item.close,kind);close.append(item.comma||'');summary.append(close);
 const children=el('div','console-children');for(const child of item.children)children.append(branch(child,depth+1));
 const end=el('div','console-row');paint(end,item.close,kind);end.append(item.comma||'');
 fold.append(summary,children,end);return fold;
}
export function renderConsole(target,text,streaming=false,label=''){
 const old=cache.get(target);if(old?.text===text&&old.streaming===streaming&&old.label===label)return;
 cache.set(target,{text,streaming,label});
 if(streaming){target.textContent=text;return;}
 const blocks=splitOutput(text);
 if(!blocks.some(b=>b.kind)){target.textContent=text;return;}
 const formatted=el('div','console-formatted'),raw=el('div','console-raw',text);raw.hidden=true;
 const toolbar=el('div','console-view-actions'),toggle=el('button','secondary','Raw output');
 toggle.type='button';toggle.setAttribute('aria-pressed','false');
 toggle.onclick=()=>{raw.hidden=!raw.hidden;formatted.hidden=!raw.hidden;toggle.textContent=raw.hidden?'Raw output':'Formatted output';toggle.setAttribute('aria-pressed',String(!raw.hidden));};
 toolbar.append(toggle);
 const foldButtons=[];
 for(const [open,name] of [[true,'Expand all'],[false,'Collapse all']]){
  const b=el('button','secondary',name);b.type='button';b.onclick=()=>{for(const fold of formatted.querySelectorAll('details'))fold.open=open;};toolbar.append(b);foldButtons.push(b);
 }
 toggle.addEventListener('click',()=>{for(const b of foldButtons)b.hidden=!raw.hidden||!formatted.querySelector('details');});
 for(const b of blocks){
  if(!b.kind){formatted.append(document.createTextNode(b.raw));continue;}
  const region=el('div','console-structured');region.setAttribute('role','region');region.setAttribute('aria-label',label?label+' '+b.kind.toUpperCase()+' tree':b.kind.toUpperCase()+' output');
  const formatLabel=el('div','console-format-label',b.kind.toUpperCase());region.append(formatLabel);
  for(const n of b.nodes)region.append(branch(n,0));formatted.append(region);
 }
 if(!formatted.querySelector('details'))for(const b of foldButtons)b.hidden=true;
 target.replaceChildren(toolbar,formatted,raw);
}
