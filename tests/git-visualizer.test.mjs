import test from 'node:test';
import assert from 'node:assert/strict';
import {sample,operation,layout,treeCommands} from '../public/js/labs/git-core.js';
test('merge preserves parents and source, rebase changes only source, squash has one parent',()=>{
 const s=sample(),m=operation(s,'merge','feature','main'),r=operation(s,'rebase','feature','main'),q=operation(s,'squash','feature','main');
 assert.deepEqual(m.state.commits.at(-1).parents,['c','e']);assert.equal(m.state.branches[1].tip,'e');
 assert.equal(r.state.branches[0].tip,'c');assert.equal(r.state.commits.at(-2).parents[0],'c');assert.notEqual(r.state.branches[1].tip,'e');
 assert.deepEqual(q.state.commits.at(-1).parents,['c']);assert.match(q.commands,/merge --squash/);assert.equal(s.commits.length,5);
});
test('layout orders parents before children',()=>{const points=layout(sample());for(const p of points)for(const id of p.parents)assert.ok(points.find(x=>x.id===id).x<p.x);});
test('shell tree commands quote paths and reject traversal',()=>{assert.equal(treeCommands('project/',[{name:'src/',depth:0},{name:"hello world.js",depth:1}]),"mkdir -p -- 'project'\nmkdir -p -- 'project/src'\ntouch -- 'project/src/hello world.js'");assert.throws(()=>treeCommands('project',[{name:'../bad',depth:0}]));});

test('disconnected six-commit branches occupy parallel columns, not twelve sequential columns',()=>{
 const commits=['a','b'].flatMap(prefix=>Array.from({length:6},(_,i)=>({id:prefix+i,parents:[prefix+(i-1)],message:'commit'})));
 const points=layout({commits,branches:[{name:'main',tip:'a5'},{name:'other',tip:'b5'}]});
 assert.equal(Math.max(...points.map(p=>p.column)),5);
 assert.equal(new Set(points.map(p=>p.x+','+p.y)).size,12);
});
