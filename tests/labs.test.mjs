import {test} from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import vm from 'node:vm';import {ALL_SECRETS} from '../public/js/credential-patterns.js';import {parseCSV,parseTable,toCSV} from '../public/js/csv.js';
test('CSV quoted commas, line breaks, escaped quotes and formula-safe export',()=>{assert.deepEqual(parseCSV('a,b\r\n"hello, world","line\n""two"""\r\n'),[['a','b'],['hello, world','line\n"two"']]);assert.throws(()=>parseCSV('a,"bad'));assert.equal(toCSV([['=1+1','safe']]),'"\'=1+1","safe"');});
test('spreadsheet paste detects tab separators and preserves quoted values and blank cells', () => {
  const cells = '\uFEFFid\tnote\tqty\r\n1\t"comma, tab\there\n""quoted"""\t3\r\n2\t10" screen\t\r\n\t\t\r\n';
  assert.deepEqual(parseTable(cells), [
    ['id', 'note', 'qty'], ['1', 'comma, tab\there\n"quoted"', '3'], ['2', '10" screen', ''], ['', '', ''],
  ]);
  assert.deepEqual(parseTable('id,note\n1,"has\ta tab"\n,\n'), [['id', 'note'], ['1', 'has\ta tab']]);
  assert.deepEqual(parseTable('Company\nAcme, Inc.', 'tsv'), [['Company'], ['Acme, Inc.']]);
  assert.deepEqual(parseTable('name,extra\tinfo\nAlice,more\tinfo', 'csv'), [['name', 'extra\tinfo'], ['Alice', 'more\tinfo']]);
});
test('regex engine captures groups, handles zero-width matches and bad patterns',()=>{let result;const self={postMessage:v=>result=v};vm.runInNewContext(readFileSync(new URL('../public/js/regex-worker.js',import.meta.url),'utf8').replace(/^import .*credential-patterns.*;$/m,''),{self,ALL_SECRETS});self.onmessage({data:{pattern:'(a)',flags:'g',text:'aba'}});assert.equal(result.matches.length,2);assert.equal(result.matches[0].groups[0],'a');self.onmessage({data:{pattern:'(?=.)',flags:'gu',text:'😀a'}});assert.equal(result.matches.length,2);self.onmessage({data:{pattern:'[',flags:'g',text:'a'}});assert.ok(result.error);});
