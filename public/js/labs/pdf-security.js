import {qpdfArgs,PDF_LIMIT,PDF_OUTPUT_LIMIT,QPDF_MODES} from './pdf-security-core.js?v=1';
import {safeName} from './files-core.js?v=2';
const errors={'invalid':'Invalid or unsupported PDF.','already-encrypted':'PDF is already encrypted. Use Change PDF password or Unlock PDF first.','not-encrypted':'PDF is not encrypted.','warning':'QPDF reported warnings; no output was returned. Repair the PDF first.','failed':'PDF operation failed. Check the password and whether the PDF is encrypted and supported.','size':'Output exceeds 64 MiB or is invalid.'};
function workerRun(bytes,args,mode,signal){
  return new Promise((resolve,reject)=>{
    if(signal.aborted){reject(signal.reason);return;}
    let worker,timer,settled=false;
    const finish=(err,result)=>{if(settled)return;settled=true;clearTimeout(timer);signal.removeEventListener('abort',abort);worker?.terminate();err?reject(err):resolve(result);};
    const abort=()=>finish(signal.reason||new DOMException('Cancelled','AbortError'));
    try{
      worker=new Worker('/js/pdf-security-worker.js?v=3');timer=setTimeout(()=>finish(Error('PDF operation exceeded 60 seconds.')),60000);
      signal.addEventListener('abort',abort,{once:true});
      worker.onmessage=e=>{const r=e.data;if(r?.ok&&r.output instanceof ArrayBuffer)finish(null,r.output);else finish(Error(errors[r?.code]||'PDF operation failed.'));};
      worker.onerror=e=>{e.preventDefault();finish(Error('Local PDF engine unavailable.'));};
      worker.onmessageerror=()=>finish(Error('Invalid local PDF response.'));
      worker.postMessage({bytes,args,mode},[bytes]);
    }catch(e){finish(e);}
  });
}
export async function pdfSecurity(mode,files,settings,{signal,progress}){
  if(!QPDF_MODES.includes(mode)||files.length!==1||files[0].size>PDF_LIMIT)throw Error('Choose one PDF up to 32 MiB.');
  const args=qpdfArgs(mode,settings),file=files[0],base=file.name.replace(/\.pdf$/i,'').slice(0,180)||'document';
  const data=await file.arrayBuffer();signal.throwIfAborted();progress(0,1);
  const result=await workerRun(data,args,mode,signal);signal.throwIfAborted();progress(1,1);
  if(result.byteLength>PDF_OUTPUT_LIMIT)throw Error('Output exceeds 64 MiB.');
  const suffix={'pdf-protect':'protected','pdf-unlock':'unlocked','pdf-password':'new-password','pdf-compress':'optimized'}[mode];
  let blob=new Blob([result],{type:'application/pdf'}),description;
  if(mode==='pdf-compress'){
    if(blob.size>=file.size){blob=file;description='Already optimized for this method. Original bytes retained; no size reduction.';}
    else description='Lossless structural optimization: '+((1-blob.size/file.size)*100).toFixed(1)+'% smaller. No image downsampling.';
  }else description=mode==='pdf-unlock'?'Password removed. Output is no longer encrypted.':'Standard AES-256 password-protected PDF. Keep the password separately.';
  return {items:[{name:safeName(base+'-'+suffix+'.pdf'),blob}],description};
}
