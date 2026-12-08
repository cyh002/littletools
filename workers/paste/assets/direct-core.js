export const MAX_FILE=100*1024*1024, MAX_TEXT=8192, CHUNK=16384;
const enc=new TextEncoder();
export function safeName(name){
  if(typeof name!=='string')throw Error('Invalid filename');
  const cleaned=name.replace(/[\x00-\x1f\x7f/\\:*?"<>|\u202a-\u202e\u2066-\u2069]/g,'_').trim().slice(0,180);
  return !cleaned||cleaned==='.'||cleaned==='..'?'received-file':cleaned;
}
export function manifest(v){
  if(!v||v.type!=='manifest'||typeof v.hasFile!=='boolean'||!Number.isSafeInteger(v.fileBytes)||v.fileBytes<0||v.fileBytes>MAX_FILE||!Number.isSafeInteger(v.textBytes)||v.textBytes<0||v.textBytes>MAX_TEXT||(!v.hasFile&&v.fileBytes!==0)||(!v.hasFile&&!v.textBytes))throw Error('Invalid transfer description');
  return {type:'manifest',hasFile:v.hasFile,name:v.hasFile?safeName(v.name):'',fileBytes:v.fileBytes,textBytes:v.textBytes};
}
export function describe(file,text){
  return manifest({type:'manifest',hasFile:!!file,name:file?.name||'',fileBytes:file?.size||0,textBytes:enc.encode(text).length});
}
export function fingerprint(sdp){
  const matches=[...sdp.matchAll(/^a=fingerprint:sha-256 ([0-9a-f:]+)\r?$/gmi)].map(m=>m[1].toUpperCase());
  if(!matches.length||matches.some(x=>!/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/.test(x)||x!==matches[0]))throw Error('Missing or ambiguous connection fingerprint');
  return matches[0];
}
export async function verificationCode(offer,answer){
  const bytes=await crypto.subtle.digest('SHA-256',enc.encode('littletools-direct-v1:'+fingerprint(offer)+':'+fingerprint(answer)));
  // 48-bit fingerprint comparison, distinct from the six-digit pairing code.
  return Array.from(new Uint8Array(bytes).slice(0,6),x=>x.toString(16).padStart(2,'0').toUpperCase()).join('').match(/.{4}/g).join(' ');
}
export class Inbox{
  constructor(m){this.info=manifest(m);this.total=this.info.textBytes+this.info.fileBytes;this.length=0;this.parts=[];}
  push(chunk){
    if(!(chunk instanceof ArrayBuffer)||!chunk.byteLength||chunk.byteLength>CHUNK||this.length+chunk.byteLength>this.total)throw Error('Unexpected transfer data');
    this.parts.push(chunk);this.length+=chunk.byteLength;
  }
  async finish(){
    if(this.length!==this.total)throw Error('Incomplete transfer');
    const all=new Blob(this.parts);this.parts=[];
    const text=new TextDecoder('utf-8',{fatal:true}).decode(await all.slice(0,this.info.textBytes).arrayBuffer());
    const file=this.info.hasFile?all.slice(this.info.textBytes,undefined,'application/octet-stream'):null;
    return {text,file,name:this.info.name};
  }
  clear(){this.parts=[];this.length=0;}
}
