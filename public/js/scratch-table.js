// Table tabs keep exact CSV in the existing Scratchpad note storage. No network or new storage.
import {parseCSV,parseTable,toCSV} from './csv.js?v=3';
import {el,copyWithFeedback} from './ui.js?v=4';

export const TABLE_LIMIT=20000, MAX_ROWS=100, MAX_COLS=30, MAX_CELLS=1000;
const quote=value=>'"'+String(value).replaceAll('"','""')+'"';
export const rawCSV=rows=>rows.map(row=>row.map(quote).join(',')).join('\n');
export const blankTable=()=>rawCSV(Array.from({length:3},()=>['','','']));
export function normalizeTable(rows){
  if(!rows.length)rows=[['']];
  if(rows.length>MAX_ROWS)throw Error('Table limit: 100 rows, 30 columns, 1,000 cells.');
  const width=Math.max(1,...rows.map(row=>row.length));
  if(rows.length>MAX_ROWS||width>MAX_COLS||rows.length*width>MAX_CELLS)throw Error('Table limit: 100 rows, 30 columns, 1,000 cells.');
  const result=rows.map(row=>Array.from({length:width},(_,i)=>String(row[i]??'')));
  if(rawCSV(result).length>TABLE_LIMIT)throw Error('Table limit: 20,000 CSV characters.');
  return result;
}
export function tableRows(text){
  if(text.length>TABLE_LIMIT)throw Error('Table limit: 20,000 CSV characters.');
  return normalizeTable(parseCSV(text.replace(/^\uFEFF/,'')));
}
export function pasteCells(rows,text,r,c){
  if(text.length>TABLE_LIMIT)throw Error('Paste exceeds 20,000 characters.');
  const pasted=normalizeTable(text.includes('\t')?parseTable(text,'auto'):parseCSV(text.replace(/^\uFEFF/,'')));
  const h=Math.max(rows.length,r+pasted.length),w=Math.max(rows[0].length,c+pasted[0].length);
  if(h>MAX_ROWS||w>MAX_COLS||h*w>MAX_CELLS)throw Error('Table limit: 100 rows, 30 columns, 1,000 cells.');
  const next=Array.from({length:h},(_,i)=>Array.from({length:w},(_,j)=>rows[i]?.[j]??''));
  pasted.forEach((row,i)=>row.forEach((value,j)=>{next[r+i][c+j]=value;}));
  return normalizeTable(next);
}
export function spreadsheetTSV(rows){
  return rows.map(row=>row.map(value=>{
    const s=/^[\t\r\n ]*[=+\-@]/.test(value)?"'"+value:value;
    return /["\t\r\n]/.test(s)?quote(s):s;
  }).join('\t')).join('\r\n');
}
export function markdownTable(rows){
  const line=row=>'| '+row.map(v=>v.replaceAll('\\','\\\\').replaceAll('|','\\|').replace(/\r\n|\r|\n/g,' ')).join(' | ')+' |';
  return [line(rows[0]),line(rows[0].map(()=> '---')),...rows.slice(1).map(line)].join('\n');
}
const columnName=i=>i<26?String.fromCharCode(65+i):'A'+String.fromCharCode(65+i-26);
const button=(label,fn)=>{const b=el('button',label,'secondary small');b.type='button';b.onclick=fn;return b;};

export function mountTable(root,note,changed,message){
  root.replaceChildren();
  let rows,raw=false,selected=[0,0],selection='cell',undo=[],redo=[],widths=[];
  const toolbar=el('div',undefined,'scratch-table-toolbar'),mode=el('div',undefined,'scratch-edit-switch');
  const gridMode=button('Table',()=>{try{rows=tableRows(note.text);raw=false;render();}catch(e){message(e.message,true);}});
  const rawMode=button('Raw CSV',()=>{raw=true;render();textarea.focus();});
  mode.append(gridMode,rawMode);
  const iconButton=(glyph,label,fn)=>{const b=button(glyph,fn);b.title=label;b.setAttribute('aria-label',label);return b;};
  const back=iconButton('↶','Undo',()=>restore(undo,redo)),forward=iconButton('↷','Redo',()=>restore(redo,undo));
  const formats=el('select',undefined,'compact scratch-copy-format');formats.setAttribute('aria-label','Copy format');
  for(const [value,label] of [['csv','CSV'],['tsv','TSV'],['md','Markdown']])formats.append(new Option(label,value));
  const copy=button('Copy',()=>copyRows(copy,({csv:toCSV,tsv:spreadsheetTSV,md:markdownTable})[formats.value]));
  const copyGroup=el('div',undefined,'scratch-table-control-group');copyGroup.append(formats,copy);
  const history=el('div',undefined,'scratch-table-control-group');history.append(back,forward);
  toolbar.append(mode,history,copyGroup);
  const actions=el('div',undefined,'scratch-table-context'),contextLabel=el('span',undefined,'muted');
  const before=button('Insert before',()=>insert(false)),after=button('Insert after',()=>insert(true)),removeButton=button('Delete',()=>remove());
  actions.append(contextLabel,before,after,removeButton);
  const addRow=iconButton('+','Add row',()=>{const index=rows.length;mutate(next=>next.push(next[0].map(()=>'')),[index,selected[1]]);});
  const addCol=iconButton('+','Add column',()=>{const index=rows[0].length;mutate(next=>next.forEach(row=>row.push('')),[selected[0],index]);});
  const grid=el('div',undefined,'scratch-table-grid'),textarea=el('textarea'),stats=el('p',undefined,'muted scratch-table-stats');
  textarea.maxLength=TABLE_LIMIT;textarea.rows=6;textarea.spellcheck=false;textarea.setAttribute('aria-label','Raw CSV');textarea.className='scratch-table-raw';
  textarea.oninput=()=>{setText(textarea.value);update();};
  root.append(toolbar,grid,textarea,actions,stats);
  function setText(text){
    if(text===note.text)return;
    undo.push(note.text);if(undo.length>30)undo.shift();redo=[];note.text=text;changed();
  }
  function restore(from,to){
    if(!from.length)return;
    to.push(note.text);note.text=from.pop();changed();
    try{rows=tableRows(note.text);}catch{raw=true;}
    render();
  }
  function copyRows(btn,format){
    try{copyWithFeedback(btn,format(tableRows(note.text)));}catch(e){message(e.message,true);}
  }
  function commit(next){
    next=normalizeTable(next);setText(rawCSV(next));rows=next;
  }
  function mutate(fn,target=selected){
    try{const next=rows.map(row=>row.slice());fn(next);commit(next);selected=target;selection='cell';render();focusCell(...selected);}
    catch(e){message(e.message,true);}
  }
  function insert(after){
    const axis=selection==='row'?0:1,index=selected[axis]+Number(after);
    const target=selected.slice();target[axis]=index;
    mutate(next=>axis===0?next.splice(index,0,next[0].map(()=>'')):next.forEach(row=>row.splice(index,0,'')),target);
  }
  function remove(){
    const axis=selection==='row'?0:1,index=selected[axis];
    if(axis===0&&rows.length<=1||axis===1&&rows[0].length<=1)return;
    const values=axis===0?rows[index]:rows.map(row=>row[index]);
    if(values.some(Boolean)&&!confirm('Delete selected '+(axis===0?'row':'column')+' and its values?'))return;
    mutate(next=>axis===0?next.splice(index,1):next.forEach(row=>row.splice(index,1)));
  }
  function focusCell(r,c){grid.querySelector('[data-cell="'+r+','+c+'"]')?.focus();}
  function select(kind,r,c){selection=kind;selected=[r,c];update();}
  function paintSelection(){
    grid.querySelectorAll('[data-cell]').forEach(cell=>{
      const [r,c]=cell.dataset.cell.split(',').map(Number);
      cell.classList.toggle('scratch-cell-selected',selection==='row'?r===selected[0]:selection==='column'?c===selected[1]:r===selected[0]&&c===selected[1]);
    });
    grid.querySelectorAll('[data-row-header]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.rowHeader)===selected[0])));
    grid.querySelectorAll('[data-col-header]').forEach(b=>b.setAttribute('aria-pressed',String(Number(b.dataset.colHeader)===selected[1])));
  }
  function update(){
    back.disabled=!undo.length;forward.disabled=!redo.length;
    let valid=true;try{rows=tableRows(note.text);}catch{valid=false;}
    copy.disabled=formats.disabled=!valid;
    actions.hidden=raw||!valid||selection==='cell';
    if(valid){
      selected=[Math.min(selected[0],rows.length-1),Math.min(selected[1],rows[0].length-1)];
      const label=selection==='row'?'Row '+(selected[0]+1):selection==='column'?'Column '+columnName(selected[1]):columnName(selected[1])+(selected[0]+1);
      stats.textContent=rows.length+' rows · '+rows[0].length+' cols · '+label+' selected';
      addRow.disabled=rows.length>=MAX_ROWS||(rows.length+1)*rows[0].length>MAX_CELLS;
      addCol.disabled=rows[0].length>=MAX_COLS||rows.length*(rows[0].length+1)>MAX_CELLS;
      contextLabel.textContent=label;
      before.disabled=after.disabled=selection==='row'?addRow.disabled:addCol.disabled;
      removeButton.disabled=selection==='row'?rows.length<=1:rows[0].length<=1;
      removeButton.textContent=selection==='row'?'Delete row':'Delete column';
      paintSelection();
    }else stats.textContent='Invalid or oversized CSV. Edit raw text to recover; text is preserved.';
  }
  function render(){
    mode.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===Number(raw))));
    grid.hidden=raw;textarea.hidden=!raw;
    if(raw){textarea.value=note.text;grid.replaceChildren();update();return;}
    update();
    const table=el('table'),cols=el('colgroup'),head=el('thead'),hr=el('tr');
    const index=el('col');index.style.width='34px';cols.append(index);
    const dataCols=rows[0].map((_,c)=>{const col=el('col');col.style.width=(widths[c]??128)+'px';cols.append(col);return col;});
    const extra=el('col');extra.style.width='34px';cols.append(extra);table.append(cols);
    const size=()=>{table.style.width=(68+dataCols.reduce((sum,_,c)=>sum+(widths[c]??128),0))+'px';};
    const resize=(c,w)=>{widths[c]=Math.round(Math.max(72,Math.min(600,w)));dataCols[c].style.width=widths[c]+'px';hr.querySelectorAll('.scratch-col-resize')[c]?.setAttribute('aria-valuenow',String(widths[c]));size();};
    size();hr.append(el('th',''));
    rows[0].forEach((_,c)=>{
      const th=el('th');th.scope='col';
      const header=button(columnName(c),()=>select('column',selected[0],c));header.className='scratch-grid-header';header.dataset.colHeader=String(c);header.setAttribute('aria-label','Select column '+columnName(c));th.append(header);
      const grip=el('div',undefined,'scratch-col-resize');grip.tabIndex=0;grip.setAttribute('role','separator');grip.setAttribute('aria-orientation','vertical');grip.setAttribute('aria-valuemin','72');grip.setAttribute('aria-valuemax','600');grip.setAttribute('aria-valuenow',String(widths[c]??128));grip.setAttribute('aria-label','Resize column '+columnName(c));grip.title='Drag or use arrow keys to resize';
      grip.onpointerdown=e=>{
        if(e.button!==0)return;e.preventDefault();grip.setPointerCapture(e.pointerId);
        const start=e.clientX,w=widths[c]??128;
        grip.onpointermove=event=>resize(c,w+event.clientX-start);
        grip.onpointerup=grip.onpointercancel=()=>{grip.onpointermove=null;};
      };
      grip.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();resize(c,(widths[c]??128)+(e.key==='ArrowRight'?16:-16));}};
      th.append(grip);hr.append(th);
    });
    const plusCol=el('th');plusCol.append(addCol);hr.append(plusCol);head.append(hr);table.append(head);
    const body=el('tbody');
    rows.forEach((row,r)=>{
      const tr=el('tr'),th=el('th');th.scope='row';
      const header=button(String(r+1),()=>select('row',r,selected[1]));header.className='scratch-grid-header';header.dataset.rowHeader=String(r);header.setAttribute('aria-label','Select row '+(r+1));th.append(header);tr.append(th);
      row.forEach((value,c)=>{
        const td=el('td'),cell=el('textarea');cell.rows=1;cell.value=value;cell.spellcheck=false;cell.dataset.cell=r+','+c;cell.setAttribute('aria-label',columnName(c)+(r+1));
        cell.onfocus=()=>select('cell',r,c);
        cell.onclick=()=>select('cell',r,c);
        cell.oninput=()=>{
          try{const next=rows.map(row=>row.slice());next[r][c]=cell.value;commit(next);update();}
          catch(e){cell.value=rows[r][c];message(e.message,true);}
        };
        cell.onpaste=e=>{
          const text=e.clipboardData?.getData('text/plain');if(!text||!/[\t\r\n]/.test(text))return;
          e.preventDefault();
          try{commit(pasteCells(rows,text,r,c));render();focusCell(r,c);}catch(err){message(err.message,true);}
        };
        cell.onkeydown=e=>{
          if(e.isComposing||e.ctrlKey||e.altKey||e.metaKey)return;
          let i=r*rows[0].length+c;
          if(e.key==='Tab')i+=e.shiftKey?-1:1;
          else if(e.key==='Enter'&&!e.shiftKey)i+=rows[0].length;
          else return;
          if(i<0||i>=rows.length*rows[0].length)return;
          e.preventDefault();focusCell(Math.floor(i/rows[0].length),i%rows[0].length);
        };
        td.append(cell);tr.append(td);
      });tr.append(el('td'));body.append(tr);
    });table.append(body);
    const foot=el('tfoot'),fr=el('tr'),plusRow=el('th');plusRow.append(addRow);fr.append(plusRow);
    const filler=el('td');filler.colSpan=rows[0].length+1;fr.append(filler);foot.append(fr);table.append(foot);
    grid.replaceChildren(table);update();
  }
  try{rows=tableRows(note.text);}catch{raw=true;}
  render();
}
