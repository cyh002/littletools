import {MAX_BYTES,FALLBACK_LIMIT} from './files-core.js?v=2';
const M=1048576,DIR='littletools-file-downloads-v1';
let root=null,available=false,active=null,probing=null,verifiedLimit=FALLBACK_LIMIT;
// These are conservative release ceilings demonstrated by real downloads in CI.
// A capability probe alone is not evidence that every browser can export gigabytes.
export function testedLimit(ua){if(/Mobile|Android|iPhone|iPad|iPod/i.test(ua))return FALLBACK_LIMIT;if(/\bFirefox\//.test(ua))return MAX_BYTES;if(/\b(?:Chrome|Chromium|HeadlessChrome|Edg)\//.test(ua))return 500*M;return FALLBACK_LIMIT;}
export function diskAvailable(){return available;}
export function downloadLimit(){return available?verifiedLimit:FALLBACK_LIMIT;}
export async function initDisk(){
  if(probing)return probing;
  probing=(async()=>{
    verifiedLimit=testedLimit(navigator.userAgent);
    if(verifiedLimit===FALLBACK_LIMIT||!navigator.storage?.getDirectory)return false;
    try{
      root=await (await navigator.storage.getDirectory()).getDirectoryHandle(DIR,{create:true});
      const name='probe-'+crypto.randomUUID(),h=await root.getFileHandle(name,{create:true});let w;
      try{w=await h.createWritable();await w.write(new Uint8Array([1]));await w.close();w=null;available=(await h.getFile()).size===1;}
      finally{if(w)await w.abort().catch(()=>{});await root.removeEntry(name).catch(()=>{});}
      // Clean abandoned temporary files older than one day. Never remove recent files belonging to another tab.
      const cutoff=Date.now()-86400000;
      for await(const [name,h] of root.entries()){const m=/^lt-(\d+)-[a-f0-9-]+$/.exec(name);if(m&&Number(m[1])<cutoff)await root.removeEntry(name).catch(()=>{});}
    }catch{available=false;}
    return available;
  })();return probing;
}
export async function checkSpace(bytes){
  if(bytes<=FALLBACK_LIMIT)return;
  if(!available)throw Error('This browser cannot prepare large local downloads. Limit: 128 MiB.');
  const estimate=await navigator.storage.estimate();
  if(Number.isFinite(estimate.quota)&&Number.isFinite(estimate.usage)&&estimate.quota-estimate.usage<bytes+16*M)throw Error('Not enough browser storage for this download. Free space or choose a smaller file.');
}
export function hasTemporary(){return !!active;}
export async function clearTemporary(){
  if(!active)return;const item=active;
  // Called only after the user confirms the downloaded copy is complete.
  await root.removeEntry(item.name);active=null;
}
export async function prepareDisk(bytes,write,{signal}={}){
  if(!available)throw Error('Large local downloads are unavailable in this browser.');
  if(active)throw Error('Finish or clear the previous temporary download before preparing another.');
  await checkSpace(bytes);signal?.throwIfAborted();
  const name='lt-'+Date.now()+'-'+crypto.randomUUID();let writer=null;
  try{
    const handle=await root.getFileHandle(name,{create:true});writer=await handle.createWritable();
    await write(writer);signal?.throwIfAborted();await writer.close();writer=null;
    const file=await handle.getFile();active={name,file};return file;
  }catch(e){if(writer)await writer.abort().catch(()=>{});await root.removeEntry(name).catch(()=>{});throw e;}
}
