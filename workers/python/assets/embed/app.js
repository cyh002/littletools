import {createEditor} from './vendor/editor.js';
const $ = id => document.getElementById(id);
const LIMIT = 5 * 1024 * 1024, MAX_FILES = 20, MAX_CODE = 100000;
const initial = 'numbers = [10, 20, 30]\nprint("Sum:", sum(numbers))\nprint("Average:", sum(numbers) / len(numbers))';
const examples = {
  data: 'import pandas as pd\n\ndf = pd.DataFrame({"name": ["Alice", "Bob", "Charlie"], "score": [82, 67, 94]})\nprint(df.sort_values("score", ascending=False).to_string(index=False))',
  file: 'import csv\n\nwith open("result.csv", "w", newline="") as f:\n    writer = csv.writer(f)\n    writer.writerows([["name", "score"], ["Alice", 82], ["Bob", 67]])\nprint("Created result.csv")',
  package: 'import humanize\n\nprint(humanize.intcomma(1234567))',
};
let worker = null, timer, files = [], urls = [], busy = false, runId = 0, started = 0, errorAt = 0;
const editor = createEditor($('code'), initial, {run,format,cursor:(line,col)=>{$('cursor').textContent='Ln '+line+', Col '+col;}});
let formatter;
async function format(){
  if(busy)return;
  const before=editor.value;
  try{
    formatter ??= import('./vendor/ruff/ruff_fmt_web.js').then(async m=>{await m.default();return m;}).catch(e=>{formatter=null;throw e;});
    const result=(await formatter).format(before);
    if(editor.value!==before)return;
    editor.value=result;status('Formatted');editor.focus();
  }catch(e){status('Unable to format: '+String(e).slice(0,150),true);}
}
$('format').onclick=format;
$('open-code').onchange=async()=>{
  const file=$('open-code').files[0];$('open-code').value='';
  if(!file||busy)return;
  if(file.size>MAX_CODE*4){status('Python file too large.',true);return;}
  const code=await file.text();
  if(code.length>MAX_CODE){status('Python file too large.',true);return;}
  if(busy)return;editor.value=code;editor.focus();status('Opened '+file.name);
};
$('save-code').onclick=()=>{
  const url=URL.createObjectURL(new Blob([editor.value],{type:'text/plain'}));
  const a=document.createElement('a');a.href=url;a.download='script.py';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('clear-output').onclick=()=>output('');
$('jump-error').onclick=()=>editor.goto(errorAt);
function markError(line){errorAt=line;editor.error(line);$('jump-error').hidden=!line;}
function previewFile(f){
  if(/\.png$/i.test(f.name)&&f.bytes.length>=24&&[137,80,78,71,13,10,26,10].every((b,i)=>f.bytes[i]===b)){
    const dimensions=new DataView(f.bytes.buffer,f.bytes.byteOffset,f.bytes.byteLength);
    const w=dimensions.getUint32(16),h=dimensions.getUint32(20);
    if(!w||!h||w*h>16000000)return;
    const url=URL.createObjectURL(new Blob([f.bytes],{type:'image/png'}));urls.push(url);
    const img=document.createElement('img');img.className='preview';img.alt=f.name;img.src=url;$('downloads').append(img);
  }else if(/\.csv$/i.test(f.name)){
    const raw=new TextDecoder().decode(f.bytes.slice(0,32768)),rows=[];let row=[],cell='',quoted=false;
    for(let i=0;i<raw.length&&rows.length<10;i++){
      const c=raw[i];
      if(c==='"'){if(quoted&&raw[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}
      else if(!quoted&&c===','){row.push(cell);cell='';}
      else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&raw[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}
      else cell+=c;
    }
    if(rows.length<10&&(cell||row.length)&&!quoted&&f.bytes.length<=32768)rows.push([...row,cell]);
    if(!rows.length)return;
    const wrap=document.createElement('div');wrap.className='csv-preview';
    const title=document.createElement('p');title.className='muted';title.textContent=f.name+' · preview (up to 10 rows, 12 columns)';wrap.append(title);
    const table=document.createElement('table');
    for(const values of rows){const tr=table.insertRow();for(const value of values.slice(0,12))tr.insertCell().textContent=value.slice(0,500);}
    wrap.append(table);$('downloads').append(wrap);
  }
}
const status = (message, error = false) => { $('status').textContent = message; $('status').dataset.error = String(error); };
function clearDownloads() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('downloads').replaceChildren(); $('exports').hidden = true;
}
function setBusy(value) {
  busy = value; $('run').disabled = value; $('stop').disabled = !value;
  $('reset').disabled = value; $('format').disabled=value; $('open-code').disabled=value; $('files').disabled = value; $('clear-files').disabled = value || !files.length;
}
function finish(message, error = false) {
  runId++; clearTimeout(timer); worker?.terminate(); worker = null; setBusy(false); status(message,error);
}
function output(text) {
  $('output').textContent = text || '(No output)';
  $('copy').disabled = !text;
}
function fileName(name) { return typeof name === 'string' && name.length > 0 && name.length <= 200 && !/[\/\\\x00-\x1f]/.test(name) && !['.','..'].includes(name); }
function fileList() {
  $('file-list').textContent = files.length ? files.map(f => f.name).join(', ') : 'No files';
  $('clear-files').disabled = busy || !files.length;
}
$('files').addEventListener('change', () => {
  const selected = [...$('files').files]; $('files').value = '';
  const next = [...files.filter(f => !selected.some(s => s.name === f.name)), ...selected];
  if (next.length > MAX_FILES || next.reduce((n,f) => n + f.size,0) > LIMIT || next.some(f => !fileName(f.name))) {
    status('Use up to 20 files, 5 MiB total, with ordinary file names.',true); return;
  }
  files = next; fileList();
});
$('clear-files').onclick = () => { files=[]; fileList(); };
$('reset').onclick = () => { editor.value=initial; markError(0); $('packages').value=''; files=[]; fileList(); clearDownloads(); output(''); status('Reset · ready'); };
for (const b of document.querySelectorAll('[data-example]')) b.onclick = () => {
  if (busy) return;
  editor.value = examples[b.dataset.example]; markError(0);
  $('packages').value = b.dataset.example === 'package' ? 'humanize==4.12.3' : '';
  editor.focus();
};
$('stop').onclick = () => { if (busy) { output('Stopped. Run again to start clean.'); finish('Stopped'); } };
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('output').textContent); status('Copied output'); }
  catch { status('Clipboard unavailable; select the output and copy it.',true); }
};
async function run(selected = false) {
  if (busy) return;
  const selection=editor.selection(); const useSelection=selected===true&&!!selection.text.trim(); const source=editor.value; const code=useSelection?selection.text:source;
  const packages = $('packages').value.split(',').map(s=>s.trim()).filter(Boolean);
  if (!code.trim() || code.length > MAX_CODE || packages.length > 10 || packages.some(p => !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*(?:==[a-zA-Z0-9][a-zA-Z0-9_.+-]*)?$/.test(p))) {
    status('Enter Python (up to 100,000 characters) and up to 10 package names or name==version.',true); return;
  }
  clearDownloads(); output(''); markError(0); setBusy(true); status('Loading Python and packages…');
  const id = ++runId;
  let executing = false;
  try {
    const input = await Promise.all(files.map(async f=>({name:f.name,bytes:await f.arrayBuffer()})));
    if (runId !== id) return;
    worker = new Worker('/runner.js');
    timer = setTimeout(()=>finish('Runtime or package load timed out. Try again.',true),120000);
    worker.onerror = () => finish('Python runtime failed to load. Check your network and try again.',true);
    worker.onmessage = ({data:r}) => {
      if (runId !== id || !r || typeof r !== 'object') return;
      if (r.type === 'executing' && !executing) {
        executing = true; started=performance.now();
        clearTimeout(timer); status('Running…');
        timer = setTimeout(()=>{output('Execution stopped after 30 seconds.');finish('Timed out',true);},30000);
      } else if (r.type === 'output') {
        output(typeof r.output==='string'?r.output.slice(0,64000):'');
      } else if (r.type === 'done') {
        const error = typeof r.error === 'string' ? r.error.slice(0,12000) : '';
        output((typeof r.output === 'string' ? r.output.slice(0,64000) : '') + (r.truncated ? '\n[Output truncated]\n' : '') + (error ? '\n' + error : ''));
        if(error&&editor.value===source){const matches=[...error.matchAll(/File "<(?:exec|string)>", line (\d+)/g)];if(matches.length)markError(Number(matches.at(-1)[1])+(useSelection?selection.line-1:0));}
        let size=0, count=0;
        for (const f of Array.isArray(r.exports) ? r.exports.slice(0,MAX_FILES) : []) {
          if (!f || !fileName(f.name) || !(f.bytes instanceof Uint8Array) || size+f.bytes.byteLength>LIMIT) continue;
          size+=f.bytes.byteLength; count++;
          const url=URL.createObjectURL(new Blob([f.bytes],{type:'application/octet-stream'}));urls.push(url);
          const b=document.createElement('button'); b.className='secondary';b.textContent='Download '+f.name;
          b.onclick=()=>{const a=document.createElement('a');a.href=url;a.download=f.name;a.click();};
          $('downloads').append(b); previewFile(f);
        }
        $('exports').hidden=!count;
        finish((error ? 'Python error' : 'Finished') + (executing?' · '+((performance.now()-started)/1000).toFixed(2)+'s':'') + (r.skipped ? ' · some files exceeded export limits' : ''),!!error);
      }
    };
    worker.postMessage({code,packages,files:input},input.map(f=>f.bytes));
  } catch(e) { if (runId === id) finish(String(e).slice(0,200),true); }
}
$('run').onclick=()=>run(false);
const resize = () => parent.postMessage({type:'littletools:height',height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)+8},'https://tools.chriscyanya.com');
new ResizeObserver(resize).observe(document.querySelector('main'));
resize();
