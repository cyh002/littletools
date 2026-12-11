import {test} from 'node:test';
import assert from 'node:assert/strict';
import {passwordHash,breachCount,domainName,dnsRequests,dnsSummary,packageQuery} from '../public/js/labs/security-core.js';
test('HIBP range match, padding and malformed response',async()=>{
  const hash=await passwordHash('password');
  assert.equal(hash,'5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8');
  assert.equal(breachCount(hash,hash.slice(5)+':42\r\n'+'A'.repeat(35)+':0'),42);
  assert.equal(breachCount(hash,'A'.repeat(35)+':0'),0);
  assert.throws(()=>breachCount(hash,'not a range'));
  await assert.rejects(passwordHash(''));
});
test('DNS public names, fixed record types and status',()=>{
  assert.equal(domainName('EXAMPLE.COM.'),'example.com');
  for(const bad of ['http://example.com','127.0.0.1','a..com','local','foo.com/?x=1'])assert.throws(()=>domainName(bad));
  assert.equal(dnsRequests('example.com','s1').length,6);
  assert.throws(()=>dnsRequests('example.com','a/b'));
  assert.deepEqual(dnsSummary('example.com','TXT',{Status:0,Answer:[{type:16,data:'"v=spf1 -all"'},{type:16,data:'"other"'}]}).records,['v=spf1 -all']);
  assert.equal(dnsSummary('example.com','MX',{Status:2}).status,'DNS error 2');
  assert.throws(()=>dnsSummary('example.com','MX',{}));
});
test('OSV exact package query',()=>{
  assert.deepEqual(packageQuery('npm','lodash','4.17.20'),{package:{ecosystem:'npm',name:'lodash'},version:'4.17.20'});
  for(const bad of ['latest','^4.0.0','*',''])assert.throws(()=>packageQuery('npm','lodash',bad));
});
