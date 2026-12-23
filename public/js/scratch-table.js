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
  let rows,raw=false,selected=[0,0],undo=[],redo=[];
  const toolbar=el('div',undefined,'scratch-table-toolbar'),mode=el('div',undefined,'scratch-edit-switch');
  const gridMode=button('Table',()=>{try{rows=tableRows(note.text);raw=false;render();}catch(e){message(e.message,true);}});
  const rawMode=button('Raw CSV',()=>{raw=true;render();textarea.focus();});
  mode.append(gridMode,rawMode);
  const back=button('Undo',()=>restore(undo,redo)),forward=button('Redo',()=>restore(redo,undo));
  const copy=button('Copy CSV',()=>copyRows(copy,toCSV)),tsv=button('Copy TSV',()=>copyRows(tsv,spreadsheetTSV));
  const md=button('Copy MD',()=>copyRows(md,markdownTable));
  const copyBar=el('div',undefined,'scratch-table-toolbar');copyBar.append(copy,tsv,md);
  toolbar.append(mode,back,forward);
  const actions=el('div',undefined,'scratch-table-toolbar');
  const addRow=button('+ Row',()=>mutate(next=>next.push(next[0].map(()=>''))));
  const addCol=button('+ Col',()=>mutate(next=>next.forEach(row=>row.push(''))));
  const delRow=button('− Row',()=>remove(0)),delCol=button('− Col',()=>remove(1));
  actions.append(addRow,addCol,delRow,delCol);
  const grid=el('div',undefined,'scratch-table-grid'),textarea=el('textarea'),stats=el('p',undefined,'muted scratch-table-stats');
  textarea.maxLength=TABLE_LIMIT;textarea.rows=6;textarea.spellcheck=false;textarea.setAttribute('aria-label','Raw CSV');textarea.className='scratch-table-raw';
  textarea.oninput=()=>{setText(textarea.value);update();};
  root.append(toolbar,copyBar,actions,grid,textarea,stats);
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
  function mutate(fn){
    try{const next=rows.map(row=>row.slice());fn(next);commit(next);render();focusCell(...selected);}
    catch(e){message(e.message,true);}
  }
  function remove(axis){
    const index=selected[axis];
    if(axis===0&&rows.length<=1||axis===1&&rows[0].length<=1)return;
    const values=axis===0?rows[index]:rows.map(row=>row[index]);
    if(values.some(Boolean)&&!confirm('Delete selected '+(axis===0?'row':'column')+' and its values?'))return;
    mutate(next=>axis===0?next.splice(index,1):next.forEach(row=>row.splice(index,1)));
  }
  function focusCell(r,c){
    grid.querySelector('[data-cell="'+r+','+c+'"]')?.focus();
  }
  function update(){
    back.disabled=!undo.length;forward.disabled=!redo.length;
    let valid=true;try{rows=tableRows(note.text);}catch{valid=false;}
    copy.disabled=tsv.disabled=md.disabled=!valid;
    if(valid){
      selected=[Math.min(selected[0],rows.length-1),Math.min(selected[1],rows[0].length-1)];
      stats.textContent=rows.length+' rows · '+rows[0].length+' cols · '+columnName(selected[1])+(selected[0]+1)+' selected';
      addRow.disabled=rows.length>=MAX_ROWS||(rows.length+1)*rows[0].length>MAX_CELLS;
      addCol.disabled=rows[0].length>=MAX_COLS||rows.length*(rows[0].length+1)>MAX_CELLS;
      delRow.disabled=rows.length<=1;delCol.disabled=rows[0].length<=1;
    }else stats.textContent='Invalid or oversized CSV. Edit raw text to recover; text is preserved.';
  }
  function render(){
    mode.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-pressed',String(i===Number(raw))));
    grid.hidden=actions.hidden=raw;textarea.hidden=!raw;
    if(raw){textarea.value=note.text;grid.replaceChildren();update();return;}
    update();
    const table=el('table'),head=el('thead'),hr=el('tr');hr.append(el('th',''));
    rows[0].forEach((_,c)=>{const th=el('th',columnName(c));th.scope='col';hr.append(th);});head.append(hr);table.append(head);
    const body=el('tbody');
    rows.forEach((row,r)=>{
      const tr=el('tr'),th=el('th',String(r+1));th.scope='row';tr.append(th);
      row.forEach((value,c)=>{
        const td=el('td'),cell=el('textarea');cell.rows=1;cell.value=value;cell.spellcheck=false;cell.dataset.cell=r+','+c;cell.setAttribute('aria-label',columnName(c)+(r+1));
        cell.onfocus=()=>{selected=[r,c];update();};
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
      });body.append(tr);
    });table.append(body);grid.replaceChildren(table);
  }
  try{rows=tableRows(note.text);}catch{raw=true;}
  render();
}
