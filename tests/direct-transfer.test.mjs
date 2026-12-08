import test from 'node:test';
import assert from 'node:assert/strict';
import {MAX_FILE,MAX_TEXT,CHUNK,manifest,describe,Inbox,safeName,verificationCode} from '../workers/paste/assets/direct-core.js';
import {signal,tokenHash,newToken} from '../workers/paste/core.js';
const fingerprint=n=>Array(32).fill(n).join(':');
const sdp=n=>'v=0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=fingerprint:sha-256 '+fingerprint(n)+'\r\n';
test('only bounded data-channel SDP accepted, relay and media refused',async()=>{
  assert.equal(signal(sdp('AA'),'offer'),sdp('AA'));
  assert.throws(()=>signal(sdp('AA')+'m=audio 9 RTP/AVP 0\r\n','offer'));
  assert.throws(()=>signal(sdp('AA')+'a=candidate:1 1 UDP 1 1.2.3.4 123 typ relay\r\n','offer'));
  assert.throws(()=>signal(sdp('AA')+'x'.repeat(16384),'offer'));
  const token=newToken();assert.match(token,/^[a-f0-9]{64}$/);assert.notEqual(await tokenHash(token),token);
});
test('verification matches only same ordered fingerprints',async()=>{
  const code=await verificationCode(sdp('AA'),sdp('BB'));
  assert.match(code,/^[A-F0-9]{4} [A-F0-9]{4} [A-F0-9]{4}$/);
  assert.equal(await verificationCode(sdp('AA'),sdp('BB')),code);
  assert.notEqual(await verificationCode(sdp('AA'),sdp('CC')),code);
  await assert.rejects(verificationCode('bad',sdp('BB')));
});
test('file and UTF-8 text limits, zero-byte files and safe names',()=>{
  assert.equal(describe(null,'你好').textBytes,6);
  assert.equal(describe({name:'empty',size:0},'').hasFile,true);
  assert.throws(()=>describe(null,''));
  assert.throws(()=>describe(null,'x'.repeat(MAX_TEXT+1)));
  assert.throws(()=>describe({name:'large',size:MAX_FILE+1},''));
  assert.equal(safeName('../test.html'),'.._test.html');
  assert.throws(()=>manifest({type:'manifest',hasFile:false,fileBytes:2,textBytes:1}));
});
test('binary reassembly supports text plus file, rejects overflow and incomplete data',async()=>{
  const text='你好 🌱',enc=new TextEncoder().encode(text),payload=new Uint8Array([...enc,0,255,1]);
  const inbox=new Inbox(describe({name:'sample.bin',size:3},text));
  inbox.push(payload.slice(0,2).buffer);inbox.push(payload.slice(2).buffer);
  const v=await inbox.finish();assert.equal(v.text,text);assert.equal(v.name,'sample.bin');assert.deepEqual([...new Uint8Array(await v.file.arrayBuffer())],[0,255,1]);
  const a=new Inbox(describe(null,'a'));assert.throws(()=>a.push(new ArrayBuffer(2)));await assert.rejects(a.finish());
  const b=new Inbox(describe({name:'big',size:MAX_FILE},''));assert.throws(()=>b.push(new ArrayBuffer(CHUNK+1)));
  const zero=new Inbox(describe({name:'empty',size:0},''));assert.equal((await zero.finish()).file.size,0);
});
