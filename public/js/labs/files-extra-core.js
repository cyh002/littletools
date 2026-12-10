import {safeName} from './files-core.js?v=3';
const M=1048576;
export const DOCUMENT_LIMIT=32*M, ZIP_OUTPUT_LIMIT=64*M, PAGE_LIMIT=500, ARCHIVE_LIMIT=200;
const hex=a=>Array.from(a,x=>x.toString(16).padStart(2,'0')).join(' ');
const ascii=(a,start=0,length=a.length)=>String.fromCharCode(...a.subarray(start,start+length));
export function identify(bytes){
  const a=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
  const match=(...b)=>b.every((v,i)=>a[i]===v);
  if(ascii(a,0,5)==='%PDF-')return 'PDF';
  if(match(0x89,0x50,0x4e,0x47,13,10,26,10))return 'PNG';
  if(match(0xff,0xd8,0xff))return 'JPEG';
  if(['GIF87a','GIF89a'].includes(ascii(a,0,6)))return 'GIF';
  if(ascii(a,0,4)==='RIFF'&&ascii(a,8,4)==='WEBP')return 'WebP';
  if(match(0x50,0x4b,3,4)||match(0x50,0x4b,5,6)||match(0x50,0x4b,7,8))return 'ZIP container (also Office formats, APK, etc.)';
  if(match(0x1f,0x8b))return 'GZIP';
  if(match(0x37,0x7a,0xbc,0xaf,0x27,0x1c))return '7-Zip';
  if(ascii(a,0,4)==='Rar!')return 'RAR';
  if(match(0x7f,0x45,0x4c,0x46))return 'ELF executable';
  if(ascii(a,0,2)==='MZ')return 'MZ executable';
  if(ascii(a,0,4)==='RIFF'&&ascii(a,8,4)==='WAVE')return 'WAV';
  if(ascii(a,4,4)==='ftyp')return 'ISO base media container (MP4/HEIF family)';
  if(ascii(a,0,8)==='LTENC001')return 'LittleTools encrypted file';
  return 'Unrecognized signature';
}
export async function inspectFile(file){
  const a=new Uint8Array(await file.slice(0,64).arrayBuffer());
  return {name:file.name,size:file.size,browserMime:file.type||'Not provided',lastModified:Number.isFinite(file.lastModified)?new Date(file.lastModified).toISOString():null,signature:identify(a),firstBytes:hex(a)};
}
export function parsePages(spec,count){
  if(!Number.isInteger(count)||count<1||count>PAGE_LIMIT)throw Error('PDF must contain 1–500 pages.');
  if(!String(spec).trim())return Array.from({length:count},(_,i)=>i);
  const out=[];
  for(const part of String(spec).split(',')){
    const m=/^\s*(\d+)(?:\s*-\s*(\d+))?\s*$/.exec(part);if(!m)throw Error('Use page numbers and ranges, e.g. 3,1-2.');
    const start=Number(m[1]),end=Number(m[2]??m[1]);if(start<1||start>count||end<1||end>count)throw Error('Page number outside PDF.');
    for(let n=start;;n+=start<=end?1:-1){out.push(n-1);if(out.length>PAGE_LIMIT)throw Error('Maximum 500 output pages.');if(n===end)break;}
  }
  return out;
}
export function validateInputs(files,max=ARCHIVE_LIMIT){
  if(!files.length||files.length>max||files.reduce((s,f)=>s+f.size,0)>DOCUMENT_LIMIT)throw Error('Select 1–'+max+' files, up to 32 MiB combined.');
}
export function flatZipNames(entries){
  if(entries.length>ARCHIVE_LIMIT)throw Error('Maximum 200 ZIP entries.');
  const seen=new Set(),out=[];let total=0;
  for(const e of entries){
    const path=String(e.filename),parts=path.split('/');
    if(path.startsWith('/')||/\\|:|\x00/.test(path)||parts.some(p=>p==='..'||p==='.'))throw Error('Unsafe archive path.');
    if(e.directory)continue;
    if(e.encrypted)throw Error('Password-protected ZIPs are not supported.');
    const name=safeName(parts.at(-1)),key=name.normalize('NFC').toLowerCase();
    if(seen.has(key))throw Error('Flattened archive has duplicate names: '+name);
    seen.add(key);
    if(!Number.isSafeInteger(e.uncompressedSize)||e.uncompressedSize<0)throw Error('Invalid entry size.');
    total+=e.uncompressedSize;if(total>ZIP_OUTPUT_LIMIT)throw Error('Maximum 64 MiB expanded ZIP.');
    out.push({entry:e,name,source:path});
  }
  return out;
}
const MAGIC=new TextEncoder().encode('LTENC001'),HEADER=36,ROUNDS=600000;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
function passwordBytes(password,encrypt){
  if(typeof password!=='string'||!password.length||password.length>1024||(encrypt&&password.length<12))throw Error(encrypt?'Use a password of 12–1,024 characters.':'Enter the file password.');
  return encoder.encode(password);
}
async function key(password,salt,encrypt,cryptoAPI){
  const secret=await cryptoAPI.subtle.importKey('raw',passwordBytes(password,encrypt),'PBKDF2',false,['deriveKey']);
  return cryptoAPI.subtle.deriveKey({name:'PBKDF2',salt,iterations:ROUNDS,hash:'SHA-256'},secret,{name:'AES-GCM',length:256},false,[encrypt?'encrypt':'decrypt']);
}
export async function encryptFile(file,password,cryptoAPI=globalThis.crypto){
  validateInputs([file],1);
  const name=encoder.encode(safeName(file.name)),head=new Uint8Array(HEADER);head.set(MAGIC);cryptoAPI.getRandomValues(head.subarray(8));
  const bytes=new Uint8Array(2+name.length+file.size);new DataView(bytes.buffer).setUint16(0,name.length);bytes.set(name,2);bytes.set(new Uint8Array(await file.arrayBuffer()),2+name.length);
  const k=await key(password,head.subarray(8,24),true,cryptoAPI);
  const cipher=await cryptoAPI.subtle.encrypt({name:'AES-GCM',iv:head.subarray(24),additionalData:head,tagLength:128},k,bytes);
  return new Blob([head,cipher],{type:'application/octet-stream'});
}
export async function decryptFile(file,password,cryptoAPI=globalThis.crypto){
  if(file.size<HEADER+18||file.size>DOCUMENT_LIMIT+1024)throw Error('Invalid or oversized encrypted file.');
  const head=new Uint8Array(await file.slice(0,HEADER).arrayBuffer());
  if(!MAGIC.every((v,i)=>head[i]===v))throw Error('Not a LittleTools encrypted file.');
  const k=await key(password,head.subarray(8,24),false,cryptoAPI);
  let plain;try{plain=new Uint8Array(await cryptoAPI.subtle.decrypt({name:'AES-GCM',iv:head.subarray(24),additionalData:head,tagLength:128},k,await file.slice(HEADER).arrayBuffer()));}catch{throw Error('Wrong password or damaged encrypted file.');}
  if(plain.length<2)throw Error('Invalid encrypted payload.');
  const n=new DataView(plain.buffer).getUint16(0);if(n<1||n>plain.length-2||plain.length-2-n>DOCUMENT_LIMIT)throw Error('Invalid encrypted payload.');
  const name=safeName(decoder.decode(plain.subarray(2,2+n)));
  return {name,blob:new Blob([plain.subarray(2+n)],{type:'application/octet-stream'})};
}
