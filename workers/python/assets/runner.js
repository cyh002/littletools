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
self.onmessage = async ({data}) => {
  self.onmessage = null;
  try {
    importScripts(CDN + 'pyodide.js');
    const py = await loadPyodide({indexURL: CDN, stdout: append, stderr: append});
    const fs = py.FS;
    fs.mkdir('/work'); fs.chdir('/work');
    for (const {name, bytes} of data.files) fs.writeFile('/work/' + name, new Uint8Array(bytes));
    await py.loadPackagesFromImports(data.code);
    if (data.packages.length) {
      await py.loadPackage('micropip');
      py.globals.set('_littletools_packages', data.packages.join('\n'));
      await py.runPythonAsync("import micropip\nawait micropip.install(_littletools_packages.splitlines())\ndel _littletools_packages");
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
    const exports = [];
    let size = 0, skipped = 0;
    for (const name of fs.readdir('/work')) {
      if (name === '.' || name === '..') continue;
      if (data.files.some(f => f.name === name)) continue;
      const path = '/work/' + name;
      const info = fs.lstat(path);
      if (!fs.isFile(info.mode)) continue;
      if (size + info.size > LIMIT || exports.length >= 20) { skipped++; continue; }
      const bytes = fs.readFile(path);
      size += bytes.length; exports.push({name, bytes});
    }
    send({type:'done',output,truncated,error,exports,skipped});
  } catch(e) { send({type:'done',output,truncated,error:String(e).slice(0,12000),exports:[],skipped:0}); }
};
