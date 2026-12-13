/* global loadPyodide */
const CDN = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
const LIMIT = 5 * 1024 * 1024, OUTPUT = 64000;
let output = '', truncated = false, lastSent=0;
const send = self.postMessage.bind(self);
function append(value) {
  const line = String(value) + '\n';
  if (output.length + line.length > OUTPUT) truncated = true;
  const previous=output.length;
  output += line.slice(0, Math.max(0, OUTPUT - output.length));
  if(output.length>previous&&Date.now()-lastSent>=100){lastSent=Date.now();send({type:'output',output});}
}
let py, active=false, inputNames=new Set(), installed=new Set(), sentFiles=new Map();
self.onmessage = async ({data}) => {
  if(active)return;active=true;output='';truncated=false;lastSent=0;
  try {
    if(!py){
      importScripts(CDN + 'pyodide.js');
      py=await loadPyodide({indexURL:CDN,stdout:append,stderr:append});
      py.FS.mkdir('/work');py.FS.chdir('/work');
      if(data.persistent)await py.runPythonAsync("import os as _lt_os\n_lt_os.environ.setdefault('MPLBACKEND', 'Agg')");
      for(const {name,bytes} of data.files){
        const parts=name.split('/');
        if(!parts.every(part=>part&&part!=='.'&&part!=='..'&&!/[\\\x00-\x1f]/.test(part)))throw Error('Invalid project path');
        if(parts.length>1)py.FS.mkdirTree('/work/'+parts.slice(0,-1).join('/'));
        py.FS.writeFile('/work/'+name,new Uint8Array(bytes));inputNames.add(name);
      }
      if(data.scriptPath){
        py.globals.set('__file__','/work/'+data.scriptPath);
        await py.runPythonAsync("import sys as _lt_sys, os as _lt_os\n_lt_sys.path.insert(0, '/work')\n_lt_sys.path.insert(0, _lt_os.path.dirname(__file__))\n_lt_sys.argv = [__file__]");
      }
    }
    const fs=py.FS;
    await py.loadPackagesFromImports(data.code);
    const packages=data.packages.filter(p=>!installed.has(p));
    if (packages.length) {
      await py.loadPackage('micropip');
      py.globals.set('_littletools_packages', packages.join('\n'));
      await py.runPythonAsync("import micropip\nawait micropip.install(_littletools_packages.splitlines())\ndel _littletools_packages");
      packages.forEach(p=>installed.add(p));
    }
    send({type:'executing'});
    let error = '';
    try {
      const result = await py.runPythonAsync(data.code);
      if (result !== undefined) {
        append(result);
        if (result && typeof result.destroy === 'function') result.destroy();
      }
    } catch(e) { error = String(e).slice(0, 12000); }
    if(data.persistent&&!error){
      try{await py.runPythonAsync("import sys as _lt_sys\nif 'matplotlib.pyplot' in _lt_sys.modules:\n    _lt_plt = _lt_sys.modules['matplotlib.pyplot']\n    for _lt_n in _lt_plt.get_fignums()[:5]:\n        _lt_plt.figure(_lt_n).savefig('/work/plot-'+str(_lt_n)+'.png', dpi=100)\n    _lt_plt.close('all')");}catch(e){append('Plot preview unavailable: '+String(e).slice(0,200));}
    }
    const exports = [];
    let size = 0, skipped = 0;
    for (const name of fs.readdir('/work')) {
      if (name === '.' || name === '..') continue;
      if (inputNames.has(name)) continue;
      const path = '/work/' + name;
      const info = fs.lstat(path);
      if (!fs.isFile(info.mode)) continue;
      if (size + info.size > LIMIT || exports.length >= 20) { skipped++; continue; }
      const bytes = fs.readFile(path);
      if(data.persistent){let hash=2166136261;for(const byte of bytes)hash=Math.imul(hash^byte,16777619);const key=bytes.length+':'+hash;if(sentFiles.get(name)===key)continue;sentFiles.set(name,key);}
      size += bytes.length; exports.push({name, bytes});
    }
    send({type:'done',output,truncated,error,exports,skipped});
  } catch(e) { send({type:'done',output,truncated,error:String(e).slice(0,12000),exports:[],skipped:0,fatal:true}); } finally {active=false;}
};
