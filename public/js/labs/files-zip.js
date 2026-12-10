import {safeName,MAX_BYTES} from './files-core.js?v=1';
const M=1048576;
export const ZIP_LIMIT=128*M, ZIP_ENTRIES=1001;
// Portable flat names; case-insensitive collisions rejected before any write.
export function zipPlan(items,manifest=null){
  if(!items.length||items.length>1000)throw Error('Choose 1–1,000 output files.');
  const seen=new Set(),entries=items.map(x=>{
    const name=safeName(x.name),key=name.normalize('NFC').toLowerCase();
    if(seen.has(key))throw Error('Duplicate ZIP entry: '+name);seen.add(key);
    if(!x.blob||!Number.isSafeInteger(x.blob.size)||x.blob.size<0)throw Error('Invalid ZIP entry.');
    return {name,blob:x.blob};
  });
  const bytes=entries.reduce((n,x)=>n+x.blob.size,0);
  if(bytes>MAX_BYTES)throw Error('ZIP input exceeds 16 GiB.');
  if(manifest){
    let name='littletools-manifest.json',n=1;
    while(seen.has(name.toLowerCase()))name='littletools-manifest-'+(n++)+'.json';
    entries.push({name,blob:new Blob([JSON.stringify({...manifest,entries:entries.map(e=>({name:e.name,bytes:e.blob.size}))},null,2)+'\n'],{type:'application/json'})});
  }
  const total=entries.reduce((n,x)=>n+x.blob.size,0);
  // Deliberately conservative upper bound for stored entries, headers, descriptors and ZIP64 extras.
  const estimated=total+entries.reduce((n,x)=>n+4096+2*new TextEncoder().encode(x.name).length,0)+4096;
  return {entries,total,estimated};
}
// Library injected for pure Node tests; app loads vendored module only on explicit click.
// Writer accepts BlobWriter or an actual WritableStream. ZIP64 is selected automatically.
export async function writeZip(plan,zip,sink,{signal,progress=()=>{}}={}){
  const writer=new zip.ZipWriter(sink,{level:0,useWebWorkers:false,bufferedWrite:false,preventClose:true});
  let done=0;
  for(const entry of plan.entries){
    signal?.throwIfAborted();
    await writer.add(entry.name,new zip.BlobReader(entry.blob),{level:0,signal,onprogress:n=>progress(done+n,plan.total)});
    done+=entry.blob.size;progress(done,plan.total);
  }
  signal?.throwIfAborted();
  const result=await writer.close();
  signal?.throwIfAborted();
  return result;
}
