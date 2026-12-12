const $ = id => document.getElementById(id);
const LIMIT = 5 * 1024 * 1024, MAX_FILES = 20, MAX_CODE = 100000;
const initial = $('code').value;
const examples = {
  data: 'import pandas as pd\n\ndf = pd.DataFrame({"name": ["Alice", "Bob", "Charlie"], "score": [82, 67, 94]})\nprint(df.sort_values("score", ascending=False).to_string(index=False))',
  file: 'import csv\n\nwith open("result.csv", "w", newline="") as f:\n    writer = csv.writer(f)\n    writer.writerows([["name", "score"], ["Alice", 82], ["Bob", 67]])\nprint("Created result.csv")',
  package: 'import humanize\n\nprint(humanize.intcomma(1234567))',
};
let worker = null, timer, files = [], urls = [], busy = false, runId = 0;
const status = (message, error = false) => { $('status').textContent = message; $('status').dataset.error = String(error); };
function clearDownloads() {
  urls.forEach(URL.revokeObjectURL); urls = [];
  $('downloads').replaceChildren(); $('exports').hidden = true;
}
function setBusy(value) {
  busy = value; $('run').disabled = value; $('stop').disabled = !value;
  $('reset').disabled = value; $('files').disabled = value; $('clear-files').disabled = value || !files.length;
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
$('reset').onclick = () => { $('code').value=initial; $('packages').value=''; files=[]; fileList(); clearDownloads(); output(''); status('Reset · ready'); };
for (const b of document.querySelectorAll('[data-example]')) b.onclick = () => {
  if (busy) return;
  $('code').value = examples[b.dataset.example];
  $('packages').value = b.dataset.example === 'package' ? 'humanize==4.12.3' : '';
  $('code').focus();
};
$('stop').onclick = () => { if (busy) { output('Stopped. Run again to start clean.'); finish('Stopped'); } };
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('output').textContent); status('Copied output'); }
  catch { status('Clipboard unavailable; select the output and copy it.',true); }
};
async function run() {
  if (busy) return;
  const code = $('code').value;
  const packages = $('packages').value.split(',').map(s=>s.trim()).filter(Boolean);
  if (!code.trim() || code.length > MAX_CODE || packages.length > 10 || packages.some(p => !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*(?:==[a-zA-Z0-9][a-zA-Z0-9_.+-]*)?$/.test(p))) {
    status('Enter Python (up to 100,000 characters) and up to 10 package names or name==version.',true); return;
  }
  clearDownloads(); output(''); setBusy(true); status('Loading Python and packages…');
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
        executing = true;
        clearTimeout(timer); status('Running…');
        timer = setTimeout(()=>{output('Execution stopped after 30 seconds.');finish('Timed out',true);},30000);
      } else if (r.type === 'done') {
        const error = typeof r.error === 'string' ? r.error.slice(0,12000) : '';
        output((typeof r.output === 'string' ? r.output.slice(0,64000) : '') + (r.truncated ? '\n[Output truncated]\n' : '') + (error ? '\n' + error : ''));
        let size=0, count=0;
        for (const f of Array.isArray(r.exports) ? r.exports.slice(0,MAX_FILES) : []) {
          if (!f || !fileName(f.name) || !(f.bytes instanceof Uint8Array) || size+f.bytes.byteLength>LIMIT) continue;
          size+=f.bytes.byteLength; count++;
          const url=URL.createObjectURL(new Blob([f.bytes],{type:'application/octet-stream'}));urls.push(url);
          const b=document.createElement('button'); b.className='secondary';b.textContent='Download '+f.name;
          b.onclick=()=>{const a=document.createElement('a');a.href=url;a.download=f.name;a.click();};
          $('downloads').append(b);
        }
        $('exports').hidden=!count;
        finish((error ? 'Python error' : 'Finished') + (r.skipped ? ' · some files exceeded export limits' : ''),!!error);
      }
    };
    worker.postMessage({code,packages,files:input},input.map(f=>f.bytes));
  } catch(e) { if (runId === id) finish(String(e).slice(0,200),true); }
}
$('run').onclick=run;
$('code').addEventListener('keydown', e=>{
  if ((e.ctrlKey || e.metaKey) && e.key==='Enter') { e.preventDefault(); run(); }
});
const resize = () => parent.postMessage({type:'littletools:height',height:Math.ceil(document.querySelector('main').getBoundingClientRect().height)+8},'https://tools.chriscyanya.com');
new ResizeObserver(resize).observe(document.querySelector('main'));
resize();
