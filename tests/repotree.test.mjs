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
