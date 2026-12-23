import test from 'node:test';
import assert from 'node:assert/strict';
import {tableRows,rawCSV,pasteCells,spreadsheetTSV,markdownTable,blankTable,normalizeTable} from '../public/js/scratch-table.js';
import {validateScratch,scratchText,isCSVNote} from '../public/js/scratchpad.js';
import {toCSV,parseCSV} from '../public/js/csv.js';
test('raw CSV round trips quoted cells, whitespace, zeros, empty cells and multiline values',()=>{
  const rows=[['A,B','He said "yes"','0001'],['line\nnext','  space  ',''],['','','']];
  assert.deepEqual(tableRows(rawCSV(rows)),rows);
  assert.deepEqual(tableRows('a,b\rc'),[['a','b'],['c','']]);
  assert.equal(tableRows(blankTable()).length,3);
  assert.throws(()=>tableRows('"oops'),/Unclosed/);
});
test('paste expands from selected cell, retains adjacent cells and supports Excel TSV',()=>{
  assert.deepEqual(pasteCells([['old','kept']], 'x\t"comma, ""quote"""\r\ny\t0004',1,1),[['old','kept',''],['','x','comma, "quote"'],['','y','0004']]);
  assert.throws(()=>pasteCells([['']], 'a\tb',0,29),/limit/);
});
test('exact limits enforced without mutating input; ragged cells padded',()=>{
  const boundary=Array.from({length:100},()=>Array(10).fill('x'));
  assert.deepEqual(normalizeTable(boundary),boundary);
  assert.throws(()=>normalizeTable(Array.from({length:101},()=>[''])),/limit/);
  assert.throws(()=>normalizeTable([Array(31).fill('')]),/limit/);
  assert.throws(()=>normalizeTable(Array.from({length:100},()=>Array(11).fill(''))),/limit/);
  assert.throws(()=>tableRows('x'.repeat(20001)),/limit/);
});
test('spreadsheet exports protect formulas but preserve raw representation',()=>{
  const rows=[['=1+1','001','line\nnext','a|b']];
  assert.equal(parseCSV(toCSV(rows))[0][0],"'=1+1");
  assert.match(spreadsheetTSV(rows),/^'=1\+1\t001\t"line\nnext"/);
  assert.equal(tableRows(rawCSV(rows))[0][0],'=1+1');
  assert.match(markdownTable(rows),/a\\\|b/);
});
test('legacy notes and table tab storage coexist; Copy all includes fenced CSV',()=>{
  const s=validateScratch({noteTabs:[{name:'Notes',text:'legacy'},{name:'orders.CSV',text:'a,b'}],activeNote:1});
  assert.deepEqual(s.noteTabs[0],{name:'Notes',text:'legacy'});
  assert.equal(isCSVNote(s.noteTabs[1]),true);
  assert.match(scratchText(s),/\x60\x60\x60csv orders.CSV\na,b/);
});

test('CSV suffix alone selects the editor; renaming does not rewrite content',()=>{
  const note={name:'notes.txt',text:'a,b\n1,2'};
  assert.equal(isCSVNote(note),false);
  note.name='notes.csv';assert.equal(isCSVNote(note),true);
  assert.deepEqual(tableRows(note.text),[['a','b'],['1','2']]);
  note.name='notes.CsV';assert.equal(isCSVNote(note),true);
  note.name='notes.csv.txt';assert.equal(isCSVNote(note),false);
  assert.equal(note.text,'a,b\n1,2');
  assert.equal(isCSVNote({name:'csv',kind:'table'}),false);
});
