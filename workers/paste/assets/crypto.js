export const MAX_BYTES=8192;
const enc=new TextEncoder();
export const encode64=bytes=>btoa(String.fromCharCode(...bytes)).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
export function decode64(s){
  if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1)throw Error('Invalid key or paste');
  return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
}
const aad=enc.encode('littletools-paste-v1');
export async function encrypt(text){
  const data=enc.encode(text);
  if(!data.length||data.length>MAX_BYTES)throw Error('Paste must be 1–8192 UTF-8 bytes.');
  const key=await crypto.subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt','decrypt']);
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:aad},key,data);
  return {key:encode64(new Uint8Array(await crypto.subtle.exportKey('raw',key))),record:{v:1,iv:encode64(iv),ciphertext:encode64(new Uint8Array(ciphertext))}};
}
export async function decrypt(record,secret){
  if(record.v!==1||secret.length!==43||record.iv?.length!==16||typeof record.ciphertext!=='string'||record.ciphertext.length>10944)throw Error('Invalid paste or key');
  const raw=decode64(secret);if(raw.length!==32)throw Error('Invalid key');
  const key=await crypto.subtle.importKey('raw',raw,'AES-GCM',false,['decrypt']);
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:decode64(record.iv),additionalData:aad},key,decode64(record.ciphertext));
  return new TextDecoder('utf-8',{fatal:true}).decode(data);
}
