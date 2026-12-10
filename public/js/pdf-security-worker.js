// Classic worker: the Emscripten package exposes a Module factory.
// This Emscripten build binds console methods rather than honoring print/printErr.
// Keep sensitive engine diagnostics inside the disposable worker.
console.log=console.error=console.warn=console.info=console.debug=()=>{};
importScripts('/vendor/qpdf.js');
self.onmessage=async ({data})=>{
  // Do not forward engine diagnostics, which may contain document/password details.
  const fail=code=>self.postMessage({ok:false,code});
  try{
    const {bytes,args,mode}=data;
    const make=()=>Module({noInitialRun:true,locateFile:()=>'/vendor/qpdf.wasm',print:()=>{},printErr:()=>{}});
    // Use independent instances, since qpdf's main() is designed as a CLI.
    if(mode==='pdf-protect'||mode==='pdf-compress'||mode==='pdf-unlock'||mode==='pdf-password'){
      const probe=await make();probe.FS.writeFile('/input.pdf',new Uint8Array(bytes));
      const encrypted=probe.callMain(['--is-encrypted','/input.pdf']);
      if(encrypted!==0&&encrypted!==2){fail('invalid');return;}
      if(encrypted===0&&(mode==='pdf-protect'||mode==='pdf-compress')){fail('already-encrypted');return;}
      if(encrypted===2&&(mode==='pdf-unlock'||mode==='pdf-password')){fail('not-encrypted');return;}
    }
    const q=await make();q.FS.writeFile('/input.pdf',new Uint8Array(bytes));
    const code=q.callMain(args);
    if(code!==0){fail(code===3?'warning':'failed');return;}
    const result=q.FS.readFile('/output.pdf');
    if(result.length<5||result.length>64*1048576){fail('size');return;}
    const output=result.slice().buffer;
    self.postMessage({ok:true,output},[output]);
  }catch{fail('failed');}
};
