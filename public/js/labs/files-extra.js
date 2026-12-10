import {parsePages,validateInputs,flatZipNames,inspectFile,encryptFile,decryptFile,DOCUMENT_LIMIT,ZIP_OUTPUT_LIMIT,PAGE_LIMIT,ARCHIVE_LIMIT} from './files-extra-core.js?v=1';
import {safeName} from './files-core.js?v=2';
import {selectionForEdit} from './pdf-security-core.js?v=1';
const pdf=()=>import('/vendor/pdf-lib.mjs');
const zip=async()=>{if(typeof CompressionStream!=='function'||typeof DecompressionStream!=='function')throw Error('ZIP requires browser compression stream support.');const {default:z}=await import('/vendor/zip-native.mjs');z.configure({useWebWorkers:false});return z;};
const out=(name,bytes,type)=>({name,blob:new Blob([bytes],{type})});
async function pdfInput(lib,f){const d=await lib.PDFDocument.load(await f.arrayBuffer(),{updateMetadata:false,throwOnInvalidObject:true});if(d.getPageCount()<1||d.getPageCount()>PAGE_LIMIT)throw Error('PDF must contain 1–500 pages.');return d;}
async function pdfOutput(lib,source,indices,name,signal){
  signal.throwIfAborted();const target=await lib.PDFDocument.create();for(const p of await target.copyPages(source,indices))target.addPage(p);signal.throwIfAborted();const b=await target.save();if(b.length>ZIP_OUTPUT_LIMIT)throw Error('PDF output exceeds 64 MiB.');return out(name,b,'application/pdf');
}
export async function extraFiles(mode,files,settings,{signal,progress}){
  if(mode==='inspect'){
    if(!files.length||files.length>200)throw Error('Select up to 200 files.');
    const rows=[];for(const f of files){signal.throwIfAborted();rows.push(await inspectFile(f));progress(rows.length,files.length);}
    return {rows,description:'Signature guesses and browser-provided metadata, not a malware scan.'};
  }
  if(mode==='encrypt'){
    if(files.length!==1)throw Error('Select one file.');
    const blob=await encryptFile(files[0],settings.password);signal.throwIfAborted();
    return {items:[{name:'encrypted.ltenc',blob}],description:'AES-256-GCM encrypted content and original name. Keep the password separately.'};
  }
  if(mode==='decrypt'){
    if(files.length!==1)throw Error('Select one encrypted file.');
    const item=await decryptFile(files[0],settings.password);signal.throwIfAborted();return {items:[item],description:'Authentication succeeded. Original filename restored.'};
  }
  if(mode==='pdf-merge'){
    validateInputs(files,50);const lib=await pdf(),target=await lib.PDFDocument.create();let pages=0;
    for(let i=0;i<files.length;i++){signal.throwIfAborted();const d=await pdfInput(lib,files[i]);pages+=d.getPageCount();if(pages>PAGE_LIMIT)throw Error('Maximum 500 total pages.');for(const p of await target.copyPages(d,d.getPageIndices()))target.addPage(p);progress(i+1,files.length);}
    signal.throwIfAborted();const b=await target.save();if(b.length>ZIP_OUTPUT_LIMIT)throw Error('PDF output exceeds 64 MiB.');return {items:[out('merged.pdf',b,'application/pdf')],description:pages+' pages in displayed file order.'};
  }
  if(mode==='pdf-rotate'||mode==='pdf-delete'){
    if(files.length!==1)throw Error('Select one PDF.');validateInputs(files,1);
    if(mode==='pdf-delete'&&!String(settings.editPages).trim())throw Error('Enter pages to delete.');
    const lib=await pdf(),d=await pdfInput(lib,files[0]),count=d.getPageCount();
    const indices=selectionForEdit(parsePages(settings.editPages,count),count,mode==='pdf-delete'?'delete':'rotate');
    if(mode==='pdf-delete')for(const i of [...indices].sort((a,b)=>b-a))d.removePage(i);
    else{
      if(![90,180,270].includes(settings.rotation))throw Error('Invalid rotation angle.');
      for(const i of indices){const p=d.getPage(i);p.setRotation(lib.degrees((p.getRotation().angle+settings.rotation)%360));}
    }
    signal.throwIfAborted();const bytes=await d.save();if(bytes.length>ZIP_OUTPUT_LIMIT)throw Error('PDF output exceeds 64 MiB.');
    const base=files[0].name.replace(/\.pdf$/i,'').slice(0,180)||'document';
    return {items:[out(safeName(base+(mode==='pdf-delete'?'-pages-removed':'-rotated')+'.pdf'),bytes,'application/pdf')],description:indices.length+' page(s) '+(mode==='pdf-delete'?'removed.':'rotated clockwise.')+' Original file unchanged; not a sanitizer.'};
  }
  if(mode==='pdf-pages'){
    if(files.length!==1)throw Error('Select one PDF.');validateInputs(files,1);
    const lib=await pdf(),d=await pdfInput(lib,files[0]),indices=parsePages(settings.pages,d.getPageCount());
    const base=files[0].name.replace(/\.pdf$/i,'').slice(0,180),items=[];
    if(settings.separate){
      if(indices.length>100)throw Error('Separate output: at most 100 selected pages.');
      let total=0;for(let i=0;i<indices.length;i++){const item=await pdfOutput(lib,d,[indices[i]],safeName(base+'-page-'+(indices[i]+1)+'-'+(i+1)+'.pdf'),signal);total+=item.blob.size;if(total>ZIP_OUTPUT_LIMIT)throw Error('Combined output exceeds 64 MiB.');items.push(item);progress(i+1,indices.length);}
    }else items.push(await pdfOutput(lib,d,indices,safeName(base+'-pages.pdf'),signal));
    return {items,description:indices.length+' selected page(s), in requested order. PDF restructuring does not sanitize embedded content.'};
  }
  if(mode==='zip-create'){
    validateInputs(files);const names=new Set();for(const f of files){const n=safeName(f.name).normalize('NFC').toLowerCase();if(names.has(n))throw Error('Duplicate archive filename.');names.add(n);}
    const z=await zip(),writer=new z.ZipWriter(new z.BlobWriter('application/zip'),{useWebWorkers:false});
    try{for(let i=0;i<files.length;i++){signal.throwIfAborted();await writer.add(safeName(files[i].name),new z.BlobReader(files[i]),{level:6,signal,useWebWorkers:false});progress(i+1,files.length);}const blob=await writer.close();signal.throwIfAborted();return {items:[{name:'archive.zip',blob}],description:files.length+' file(s) compressed locally.'};}
    catch(e){await writer.close().catch(()=>{});throw e;}
  }
  if(mode==='zip-extract'){
    if(files.length!==1)throw Error('Select one ZIP archive.');validateInputs(files,1);
    const z=await zip(),reader=new z.ZipReader(new z.BlobReader(files[0]),{useWebWorkers:false});
    try{
      const entries=[];for await(const e of reader.getEntriesGenerator()){signal.throwIfAborted();if(entries.length>=ARCHIVE_LIMIT)throw Error('Maximum 200 ZIP entries.');entries.push(e);}
      const plan=flatZipNames(entries),items=[];if(!plan.length)throw Error('Archive contains no regular file entries.');let total=0;
      for(const p of plan){
        signal.throwIfAborted();let size=0;const chunks=[];
        const sink=new WritableStream({write(chunk){signal.throwIfAborted();size+=chunk.byteLength;total+=chunk.byteLength;if(total>ZIP_OUTPUT_LIMIT||size>p.entry.uncompressedSize)throw Error('ZIP expanded size exceeds declared or allowed size.');chunks.push(chunk.slice());}});
        await p.entry.getData(sink,{signal,checkSignature:true,useWebWorkers:false});
        if(size!==p.entry.uncompressedSize)throw Error('ZIP size mismatch.');
        items.push({name:p.name,source:p.source,blob:new Blob(chunks)});progress(items.length,plan.length);
      }
      return {items,description:items.length+' verified ZIP entries. Nested paths flattened; no files automatically opened.'};
    }finally{await reader.close();}
  }
  throw Error('Unknown file operation.');
}
