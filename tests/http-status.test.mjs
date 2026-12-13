import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {codes, lookup, matches, noResponse} from '../public/js/http-status.js';
import {STATUSES} from '../workers/mock/assets/endpoints.js';
test('HTTP reference covers mock statuses with unique codes and meaningful guidance',()=>{
  assert.equal(new Set(codes.map(c=>c[0])).size,codes.length);
  for(const status of STATUSES)assert.ok(lookup(status));
  assert.match(lookup(401)[2],/authentication/i);
  assert.match(lookup(403)[2],/roles/i);
  assert.match(lookup(429)[2],/Retry-After/);
  assert.match(lookup(503)[2],/overloaded/);
  assert.equal(lookup(599),undefined);
  assert.ok(matches('authentication','2').some(c=>c[0]===401));
  assert.ok(matches('','5').every(c=>String(c[0]).startsWith('5')));
  assert.equal(matches('zzzzzzz').length,0);
  assert.ok(noResponse.some(c=>c[0]==='CORS'));
});
test('isolated Worker assets match the canonical status reference',()=>{
  for(const worker of ['mock','live-webhook']){
    for(const [name,canonical] of [['http-status.js','public/js/http-status.js'],['http-status.css','public/http-status.css']]){
      assert.deepEqual(readFileSync(new URL('../workers/'+worker+'/assets/'+name,import.meta.url)),readFileSync(new URL('../'+canonical,import.meta.url)));
    }
  }
});
