// Local-only preview and explicit formatting. No user-supplied HTML enters the DOM.
import {el,copyWithFeedback} from './ui.js?v=3';
const alias={py:'python',js:'javascript',ts:'typescript',yml:'yaml',sh:'bash',zsh:'bash',html:'xml',md:'markdown',postgres:'postgresql',psql:'postgresql'};
export const language=s=>{const n=String(s??'').trim().split(/\s+/)[0].toLowerCase();return Object.hasOwn(alias,n)?alias[n]:n;};
const sqlDialects={sql:'sql',sqlite:'sqlite',postgresql:'postgresql',mysql:'mysql',mariadb:'mariadb',tsql:'transactsql',bigquery:'bigquery',duckdb:'duckdb'};
const prettierParsers={json:['json',['babel','estree']],jsonc:['jsonc',['babel','estree']],yaml:['yaml',['yaml']],javascript:['babel',['babel','estree']],typescript:['typescript',['typescript','estree']],xml:['html',['html']],css:['css',['postcss']],scss:['scss',['postcss']],markdown:['markdown',['markdown']]};
const isSQL=l=>Object.hasOwn(sqlDialects,l);
let pythonReady;
export async function formatCode(raw,lang){
  const l=language(lang);
  if(isSQL(l)){
    const {default:formatter}=await import('/vendor/sql-formatter.mjs');
    return formatter.format(raw,{language:sqlDialects[l],tabWidth:2,keywordCase:'upper'});
  }
  if(l==='python'){
    pythonReady??=import('/vendor/ruff/ruff_fmt_web.js').then(async m=>{await m.default();return m;}).catch(e=>{pythonReady=null;throw e;});
    return (await pythonReady).format(raw);
  }
  if(Object.hasOwn(prettierParsers,l)){
    if(l==='json')JSON.parse(raw);
    // XML has a different grammar than HTML. Only explicit html fences use the HTML formatter.
    if(l==='xml'&&String(lang).trim().split(/\s+/)[0].toLowerCase()!=='html')return null;
    const [parser,names]=prettierParsers[l],p=await import('/vendor/prettier/standalone.mjs');
    const plugins=await Promise.all(names.map(n=>import('/vendor/prettier/plugins/'+n+'.mjs')));
    return p.format(raw,{parser,plugins,tabWidth:2});
  }
  return null;
}
// Only closed, top-level Markdown fences are rewritten. The surrounding prose and delimiters
// are retained exactly. Unclosed and indented/list fences still preview normally.
export function fencedBlocks(source){
  const lines=source.match(/[^\n]*\n|[^\n]+$/g)||[],out=[];let at=0,open=null;
  for(const line of lines){
    const s=line.replace(/\r?\n$/,'');
    if(open){
      const end=/^ {0,3}(\x60{3,}|~{3,})[ \t]*$/.exec(s);
      if(end&&end[1][0]===open.fence[0]&&end[1].length>=open.fence.length){out.push({...open,end:at,raw:source.slice(open.start,at)});open=null;}
    }else{
      const begin=/^(\x60{3,}|~{3,})[ \t]*([A-Za-z0-9_+-]*)[^\n]*$/.exec(s);
      if(begin&&line.endsWith('\n'))open={fence:begin[1],lang:begin[2],start:at+line.length};
    }
    at+=line.length;
  }
  return out;
}
export async function beautifyFences(source,formatter=formatCode){
  const blocks=fencedBlocks(source);let changed=0,skipped=0,failed=0,result='',at=0;
  for(const b of blocks){
    result+=source.slice(at,b.start);let replacement=b.raw;
    try{
      if(!b.raw.trim()){skipped++;}
      else{
        const formatted=await formatter(b.raw,b.lang);
        if(formatted===null){skipped++;}
        else{
          const candidate=formatted.replace(/\r?\n$/,'')+'\n';
          // A formatter must not create a line that prematurely closes the original fence.
          if(candidate.split('\n').some(line=>{const m=/^ {0,3}(\x60{3,}|~{3,})[ \t]*$/.exec(line);return m&&m[1][0]===b.fence[0]&&m[1].length>=b.fence.length;}))throw Error('Fence collision');
          if(candidate!==b.raw){replacement=candidate;changed++;}
        }
      }
    }catch{failed++;}
    result+=replacement;at=b.end;
  }
  return {text:result+source.slice(at),changed,skipped,failed,total:blocks.length};
}
export async function previewNote(source){
  const [{marked},{default:hljs}]=await Promise.all([import('/vendor/marked.esm.js'),import('/vendor/highlight.min.js')]);
  const root=document.createDocumentFragment();
  function inline(tokens,parent){
    for(const t of tokens||[]){
      if(t.type==='strong'||t.type==='em'||t.type==='del'){
        const n=el(t.type);inline(t.tokens,n);parent.append(n);
      }else if(t.type==='codespan')parent.append(el('code',t.text));
      else if(t.type==='br')parent.append(el('br'));
      else if(t.type==='link'||t.type==='image')parent.append(document.createTextNode((t.text||'')+' ('+t.href+')'));
      else if(t.tokens)inline(t.tokens,parent);
      else parent.append(document.createTextNode(t.text??t.raw??''));
    }
  }
  function blocks(tokens,parent,depth=0){
    if(depth>20){parent.append(document.createTextNode(tokens.map(t=>t.raw||'').join('')));return;}
    for(const t of tokens){
      if(t.type==='space')continue;
      if(t.type==='code'){
        const wrap=el('div',undefined,'scratch-code'),head=el('div',undefined,'scratch-code-head'),l=language(t.lang),copy=el('button','Copy','secondary small');copy.type='button';copy.onclick=()=>copyWithFeedback(copy,t.text);
        head.append(el('span',t.lang||'text','muted'),copy);const pre=el('pre'),code=el('code',t.text);pre.append(code);wrap.append(head,pre);parent.append(wrap);
        const lang=isSQL(l)?'sql':l;
        if(lang&&hljs.getLanguage(lang)&&t.text.length<=20000){code.className='language-'+lang;hljs.highlightElement(code);}
      }else if(t.type==='heading'){const h=el('h'+Math.min(6,Math.max(1,t.depth)));inline(t.tokens,h);parent.append(h);}
      else if(t.type==='paragraph'||t.type==='text'){const p=el('p');if(t.tokens)inline(t.tokens,p);else p.textContent=t.text??t.raw;parent.append(p);}
      else if(t.type==='blockquote'){const b=el('blockquote');blocks(t.tokens,b,depth+1);parent.append(b);}
      else if(t.type==='list'){const list=el(t.ordered?'ol':'ul');if(t.ordered&&Number.isInteger(t.start))list.start=t.start;for(const item of t.items){const li=el('li');if(item.task)li.append(document.createTextNode(item.checked?'☑ ':'☐ '));blocks(item.tokens,li,depth+1);list.append(li);}parent.append(list);}
      else if(t.type==='hr')parent.append(el('hr'));
      else if(t.type==='table'){const table=el('table');for(const [i,row] of [t.header,...t.rows].entries()){const tr=el('tr');for(const cell of row){const td=el(i===0?'th':'td');inline(cell.tokens,td);tr.append(td);}table.append(tr);}parent.append(table);}
      else parent.append(el('p',t.raw??t.text??''));
    }
  }
  if(source.trim())blocks(marked.lexer(source),root);else root.append(el('p','Nothing to preview yet.','muted'));
  return root;
}
