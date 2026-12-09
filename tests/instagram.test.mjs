import test from 'node:test';
import assert from 'node:assert/strict';
import {username,profileName,fileRole,parseExportJson,parsePasted,compareFollowers} from '../public/js/labs/instagram-core.js';
test('Instagram export filename routing and numbered parts',()=>{
  assert.deepEqual(fileRole('followers_2.json'),{role:'followers',part:2,format:'json'});
  assert.deepEqual(fileRole('following.html'),{role:'following',part:null,format:'html'});
  assert.equal(fileRole('pending_follow_requests.json'),null);
});
test('followers array and following wrapper with title/href; deduplicate case',()=>{
  const f=parseExportJson(JSON.stringify([{title:'',string_list_data:[{value:'ALICE',href:'https://www.instagram.com/alice/'}]},{title:'',string_list_data:[{value:'alice'}]},{string_list_data:[{value:'bob'}]}]),'followers');
  const g=parseExportJson(JSON.stringify({relationships_following:[{title:'alice',string_list_data:[{href:'https://www.instagram.com/_u/alice'}]},{title:'carol',string_list_data:[{href:'https://www.instagram.com/_u/carol'}]}]}),'following');
  assert.deepEqual(compareFollowers(f,g),{notBack:['carol'],fans:['bob'],mutual:['alice']});
});
test('empty JSON lists are valid; wrong relationship wrappers and malformed entries fail',()=>{
  assert.equal(parseExportJson('[]','followers').size,0);
  assert.equal(parseExportJson('{"relationships_following":[]}','following').size,0);
  assert.throws(()=>parseExportJson('{"relationships_following":[]}','followers'),/Not a followers/);
  assert.throws(()=>parseExportJson('[{}]','followers'),/Unrecognized/);
  assert.throws(()=>parseExportJson('[{"title":"alice","string_list_data":[{"value":"bob"}]}]','followers'),/conflicting/);
  assert.throws(()=>parseExportJson('[{"string_list_data":[]}]','followers'),/missing/);
});
test('username and URL validation; pasted lists normalize and deduplicate',()=>{
  assert.equal(username('@Alice_1'),'alice_1');
  assert.equal(username('..'),null);
  assert.equal(profileName('https://www.instagram.com/_u/alice'),'alice');
  for(const s of ['https://instagram.com.evil.test/alice','https://www.instagram.com/p/abc','javascript:alert(1)','https://www.instagram.com/accounts/','https://x@instagram.com/alice'])assert.equal(profileName(s),null);
  assert.deepEqual([...parsePasted('@Alice\nhttps://instagram.com/alice/\nBOB\n')],['alice','bob']);
  assert.throws(()=>parsePasted('alice\nnot a username'),/line 2/);
});
