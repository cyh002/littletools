import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseRepo,parseLines,renderTree,githubLines,markdownTree} from '../public/js/labs/repotree-core.js';

test('public GitHub repository syntax only',()=>{
  for(const value of ['owner/repo','https://github.com/owner/repo/','https://github.com/owner/repo.git'])
    assert.equal(parseRepo(value),'owner/repo');
  for(const value of ['https://evil.example/owner/repo','https://github.com/owner/repo/tree/main','https://github.com/owner/repo?token=x','owner/..','https://github.com@evil.example/owner/repo'])
    assert.throws(()=>parseRepo(value));
});
test('nested branch connectors and empty project',()=>{
  const rows=parseLines('src/\n  index.js\n  lib/\n    util.js\nREADME.md');
  assert.equal(renderTree('demo/',rows),'demo/\n├── src/\n│   ├── index.js\n│   └── lib/\n│       └── util.js\n└── README.md');
  assert.equal(renderTree('',[]),'project/');
  assert.equal(renderTree('root',parseLines('a/\n\tb\nc/ \n  d')),'root\n├── a/\n│   └── b\n└── c/\n    └── d');
});
test('invalid indentation and bounds',()=>{
  for(const text of ['  first','a\n    jump','a\n odd','a\u0000b','x'.repeat(120001),Array(1001).fill('x').join('\n'),Array.from({length:32},(_,i)=>'  '.repeat(i)+'x').join('\n')])
    assert.throws(()=>parseLines(text));
  assert.equal(parseLines(Array(1000).fill('x').join('\n')).length,1000);
});
test('GitHub tree import preserves hierarchy, deterministic ordering and submodules',()=>{
  const tree=[{path:'z',type:'blob'},{path:'src/z',type:'blob'},{path:'src/a',type:'blob'},{path:'src',type:'tree'},{path:'dep',type:'commit'}];
  assert.equal(githubLines({tree,truncated:false}),'src/\n  a\n  z\ndep\nz');
  assert.throws(()=>githubLines({tree,truncated:true}));
  assert.throws(()=>githubLines({tree:[{path:'missing/file',type:'blob'}],truncated:false}));
  assert.throws(()=>githubLines({tree:[{path:'a',type:'blob'},{path:'a',type:'blob'}],truncated:false}));
  assert.throws(()=>githubLines({tree:[{path:'bad\nname',type:'blob'}],truncated:false}));
});
test('Markdown fences cannot be closed by a filename',()=>{
  assert.equal(markdownTree('root\n└── file'),'```text\nroot\n└── file\n```');
  assert.equal(markdownTree('file```name'),'````text\nfile```name\n````');
});

import {annotatedRows,serializeRows,annotatedTree,moveBefore,readProject,checkNote} from '../public/js/labs/repotree-core.js';
test('notes are lossless, stay with moved subtrees, and can be omitted',()=>{
  const rows=[{depth:0,name:'src/',note:'Code'},{depth:1,name:'app.js',note:'Router "main" \ path'},{depth:0,name:'README.md',note:'Docs'}];
  const encoded=serializeRows(rows);
  assert.deepEqual(annotatedRows(encoded),rows);
  const moved=moveBefore(rows,0,2);
  assert.equal(moved.index,0); // already immediately before the destination
  const reordered=moveBefore(rows,2,0).rows;
  assert.deepEqual(reordered,[rows[2],rows[0],rows[1]]);
  assert.equal(moveBefore(rows,1,2),null);
  assert.match(annotatedTree('project/',reordered,'Root'),/project\/  # Root/);
  assert.match(annotatedTree('project/',reordered,'Root'),/app\.js  # Router/);
  assert.equal(annotatedTree('project/',reordered,'Root',false),renderTree('project/',reordered));
});
test('project JSON roundtrip and rejects malformed input',()=>{
  const project={version:1,root:'project/',rootNote:'Root',rows:[{depth:0,name:'file',note:'💡 note'}]};
  assert.deepEqual(readProject(JSON.parse(JSON.stringify(project))),project);
  for(const bad of [{...project,version:2},{...project,rows:[{depth:1,name:'file'}]},{...project,rootNote:'a\nb'},{...project,rows:[{depth:0,name:'x',note:'x'.repeat(501)}]}])
    assert.throws(()=>readProject(bad));
  assert.throws(()=>annotatedRows('a\t# invalid'));
  assert.throws(()=>checkNote('x'.repeat(501)));
  const rows=Array.from({length:1000},(_,i)=>({depth:0,name:'file-'+i,note:'x'.repeat(500)}));
  assert.deepEqual(annotatedRows(serializeRows(rows)),rows);
});
