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

test('connect c to intermediate d without changing feature branch e',async()=>{
 const {nodeOperation}=await import('../public/js/labs/git-core.js');
 const s=sample(),m=nodeOperation(s,'merge','c','d'),r=nodeOperation(s,'rebase','c','d'),p=nodeOperation(s,'cherry-pick','c','d');
 assert.match(m.commands,/git switch -c 'git-plan-d' 'd' &&\ngit merge --no-ff 'main'/);
 assert.equal(m.state.branches.find(b=>b.name==='feature').tip,'e');
 assert.deepEqual(m.state.commits.at(-1).parents,['d','c']);
 assert.match(r.commands,/git switch 'main' &&\ngit rebase 'd'/);
 assert.equal(r.state.branches.find(b=>b.name==='feature').tip,'e');
 assert.match(p.commands,/git cherry-pick 'c'/);
 assert.deepEqual(p.state.commits.at(-1).parents,['d']);
 const reverse=nodeOperation(s,'rebase','d','c');
 assert.match(reverse.commands,/git switch -c 'git-plan-d' 'd' &&\ngit rebase 'main'/);
 assert.equal(reverse.state.branches.find(b=>b.name==='feature').tip,'e');
 assert.throws(()=>nodeOperation(s,'merge','c','c'));
});

import {plan,initialHead,headId,options,linearRange} from '../public/js/labs/git-plan.js';
const graph=()=>initialHead(sample());
const run=(kind,ids,to=null,extra={})=>plan(graph(),kind,{ids,to,...extra});
test('HEAD is independent of branch tips; create, rename, safe/force delete and recovery',()=>{
 const s=graph();assert.equal(headId(s),'c');
 const detached=run('checkout',['d']);assert.equal(headId(detached.state),'d');assert.equal(detached.state.head.branch,null);assert.equal(detached.state.branches[1].tip,'e');
 const switched=run('checkout',['e'],null,{branchName:'feature'});assert.equal(switched.state.head.branch,'feature');
 const created=run('create',['d'],null,{value:'recovered'});assert.equal(created.state.branches.at(-1).tip,'d');assert.equal(created.state.head.branch,'recovered');
 const renamed=run('rename',['c'],null,{branchName:'main',value:'trunk'});assert.equal(renamed.state.head.branch,'trunk');
 const safe=run('delete',['e'],null,{branchName:'feature'});assert.equal(safe.unverified,true);assert.equal(safe.state.branches.length,2);
 const forced=run('force-delete',['e'],null,{branchName:'feature'});assert.equal(forced.state.branches.length,1);assert.ok(forced.state.commits.some(c=>c.id==='e'));
 assert.equal(run('create',['d'],null,{value:'--bad'}).commands,'');
 assert.match(run('force-push',['e'],null,{branchName:'feature'}).commands,/--force-with-lease/);
 assert.match(run('remote-delete',['e'],null,{branchName:'feature'}).commands,/--delete/);
});
test('E to D: revert adds F, retains E and marks D equivalent; reset moves pointer',()=>{
 const r=run('revert-range',['e'],'d'),f=r.state.commits.at(-1);
 assert.equal(f.equivalent,'d');assert.equal(f.conditional,true);assert.deepEqual(f.parents,['e']);assert.ok(r.state.commits.some(c=>c.id==='e'));assert.equal(headId(r.state),f.id);assert.match(r.commands,/git revert --no-edit 'e'/);
 const range=run('revert-range',['e'],'b');assert.match(range.commands,/git revert --no-commit 'e' 'd'/);
 const restore=run('restore',['e'],'d');assert.equal(restore.state.commits.at(-1).equivalent,'d');assert.match(restore.commands,/git restore --source='d'/);
 for(const mode of ['soft','mixed','hard','keep']){const z=run('reset',['e'],'d',{resetMode:mode});assert.equal(z.state.branches[1].tip,'d');assert.equal(z.state.commits.length,5);assert.match(z.commands,new RegExp('--'+mode));}
 assert.equal(options(graph(),{ids:['e'],to:'d'})[0][0],'revert-range');
});
test('rewrite todo and topology: reword, squash, fixup, drop, reorder',()=>{
 const s=graph();
 for(const kind of ['squash-commits','fixup']){const r=run(kind,['d','e']);assert.match(r.todo,new RegExp(kind==='fixup'?'fixup e':'squash e'));const tip=r.state.commits.find(c=>c.id===r.state.branches[1].tip);assert.deepEqual(tip.parents,['b']);}
 const drop=run('drop',['d']);assert.match(drop.todo,/drop d/);assert.deepEqual(drop.state.commits.at(-1).parents,['b']);
 const reorder=run('reorder',['e'],'d');assert.match(reorder.todo,/pick e[^\n]*\npick d/);assert.equal(reorder.state.commits.at(-1).origin,'d');
 const msg=run('reword',['d'],null,{value:'Changed'});assert.match(msg.todo,/reword d/);assert.equal(msg.state.commits.at(-2).message,'Changed');
 assert.equal(run('drop',['a']).commands,'');
 assert.equal(run('squash-commits',['c','e']).commands,'');
 assert.equal(s.branches[1].tip,'e');
});
test('advance, move range, copy range, amend, commit, tag, merge parent and truncated range',()=>{
 const s=graph();s.branches.push({name:'older',tip:'b'});
 const ff=plan(s,'fast-forward',{ids:['b'],to:'e',branchName:'older'});assert.equal(ff.state.branches.at(-1).tip,'e');assert.match(ff.commands,/--ff-only/);
 const onto=run('rebase-onto',['d','e'],'c');assert.match(onto.commands,/rebase --onto 'c' 'b'/);assert.equal(onto.state.commits.at(-2).parents[0],'c');
 const picks=run('cherry-pick',['d','e'],'c');assert.match(picks.commands,/cherry-pick 'd' 'e'/);assert.equal(picks.state.commits.at(-2).parents[0],'c');
 assert.match(run('commit',['e'],null,{value:'New'}).commands,/git commit -m/);
 const amend=run('amend',['e'],null,{value:'New'});assert.deepEqual(amend.state.commits.at(-1).parents,['d']);assert.match(amend.commands,/--amend/);
 const tag=run('tag',['d'],null,{value:'v1'});assert.equal(tag.state.tags[0].tip,'d');assert.match(plan(tag.state,'untag',{ids:['d'],value:'v1'}).commands,/tag -d/);
 s.commits.push({id:'m',parents:['e','c'],message:'Merge'});s.branches[1].tip='m';
 const merged=plan(s,'revert-merge',{ids:['m'],branchName:'feature',parent:2});assert.match(merged.commands,/-m 2/);assert.equal(merged.state.commits.at(-1).equivalent,'c');
 assert.equal(plan(s,'revert-range',{ids:['m'],to:'d',branchName:'feature'}).commands,'');
 assert.equal(linearRange(s,'m','d'),null);
});

import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
test('generated commands agree with actual Git trees in a disposable repository',()=>{
const dir=mkdtempSync(join(tmpdir(),'git-plan-real-'));
const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
const execute=cmd=>execFileSync('sh',['-c',cmd],{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']});
try{
 git('init','-b','main');git('config','user.name','Test');git('config','user.email','test@example.invalid');
 const commit=(file,content,msg)=>{writeFileSync(join(dir,file),content);git('add',file);git('commit','-m',msg);return git('rev-parse','HEAD');};
 const a=commit('base','a','A'),b=commit('base','b','B'),c=commit('main-file','c','C');
 git('switch','-c','feature',b);const d=commit('feature-file','d','D'),e=commit('feature-file','e','E');
 const graph=initialHead({commits:[[a,[],'A'],[b,[a],'B'],[c,[b],'C'],[d,[b],'D'],[e,[d],'E']].map(([id,parents,message])=>({id,parents,message})),branches:[{name:'main',tip:c},{name:'feature',tip:e}]});
 const p=(kind,ids,to=null,extra={})=>plan(graph,kind,{ids,to,...extra});
 const restore=()=>{git('switch','feature');git('reset','--hard',e);};
 execute(p('revert-range',[e],d).commands);assert.equal(git('rev-parse','HEAD^{tree}'),git('rev-parse',d+'^{tree}'));assert.equal(git('rev-parse','HEAD^'),e);restore();
 execute(p('revert-range',[e],b).commands);assert.equal(git('rev-parse','HEAD^{tree}'),git('rev-parse',b+'^{tree}'));assert.equal(git('rev-parse','HEAD^'),e);restore();
 execute(p('restore',[e],d).commands);assert.equal(git('rev-parse','HEAD^{tree}'),git('rev-parse',d+'^{tree}'));assert.equal(git('rev-parse','HEAD^'),e);restore();
 execute(p('reset',[e],d,{resetMode:'hard'}).commands);assert.equal(git('rev-parse','HEAD'),d);restore();
 execute(p('create',[d],null,{value:'recovery'}).commands);assert.equal(git('rev-parse','HEAD'),d);git('switch','feature');
 execute(p('rebase-onto',[d,e],c).commands);assert.equal(git('rev-parse','HEAD~2'),c);restore();
 const fix=p('fixup',[d,e]);const todo=join(dir,'todo');writeFileSync(todo,fix.todo+'\n');
 const editor=join(dir,'editor.sh');writeFileSync(editor,'#!/bin/sh\ncp '+JSON.stringify(todo)+' "$1"\n',{mode:0o755});
 execFileSync('sh',['-c',fix.commands],{cwd:dir,env:{...process.env,GIT_SEQUENCE_EDITOR:editor,GIT_EDITOR:'true'},stdio:['ignore','pipe','pipe']});
 assert.equal(git('rev-parse','HEAD^'),b);assert.equal(git('rev-parse','HEAD^{tree}'),git('rev-parse',e+'^{tree}'));restore();

}finally{rmSync(dir,{recursive:true,force:true});}

});

import {timeline,at,navigate,record,recordable,exportSequence,todoExport} from '../public/js/labs/git-timeline.js';
test('timeline records only applied operations, navigates exact snapshots and replaces future steps',()=>{
 let t=timeline(graph());const first=plan(at(t),'revert-range',{ids:['e'],to:'d'});
 assert.equal(t.entries.length,1);
 t=record(t,first,'revert-range','Revert e to d');const f=headId(at(t));
 assert.equal(f,'preview-6');assert.equal(at(t).commits.find(c=>c.id===f).equivalent,'d');
 t=record(t,plan(at(t),'create',{ids:[f],value:'hotfix'}),'create','Create hotfix');
 assert.equal(t.entries.length,3);assert.equal(at(t).head.branch,'hotfix');
 assert.match(exportSequence(t),/gg_commit_preview_6=\$\(git rev-parse --verify HEAD\)[\s\S]*git switch -c 'hotfix' "\$\{gg_commit_preview_6:/);
 const past=navigate(t,1);assert.equal(at(past).branches.length,2);assert.doesNotMatch(exportSequence(past),/switch -c 'hotfix'/);
 assert.equal(at(navigate(past,2)).head.branch,'hotfix');
 const changed=record(past,plan(at(past),'create',{ids:[f],value:'other'}),'create','New future');
 assert.equal(changed.entries.length,3);assert.equal(at(changed).head.branch,'other');assert.doesNotMatch(exportSequence(changed),/hotfix/);
 assert.equal(recordable({commands:'git rebase main',unverified:true},'rebase'),false);
 assert.equal(recordable({commands:'git push',unverified:true},'push'),true);
});
test('generated multi-step command sequence runs in actual Git and resolves dynamic rebase todo',()=>{
 const dir=mkdtempSync(join(tmpdir(),'git-timeline-real-'));
 const git=(...args)=>execFileSync('git',args,{cwd:dir,encoding:'utf8',stdio:['ignore','pipe','pipe']}).trim();
 try{
  git('init','-b','main');git('config','user.name','Test');git('config','user.email','test@example.invalid');
  const commit=(file,content,msg)=>{writeFileSync(join(dir,file),content);git('add',file);git('commit','-m',msg);return git('rev-parse','HEAD');};
  const a=commit('base','a','A'),b=commit('base','b','B'),c=commit('main-file','c','C');
  git('switch','-c','feature',b);const d=commit('feature-file','d','D'),e=commit('feature-file','e','E');
  let t=timeline({commits:[[a,[],'A'],[b,[a],'B'],[c,[b],'C'],[d,[b],'D'],[e,[d],'E']].map(([id,parents,message])=>({id,parents,message})),branches:[{name:'main',tip:c},{name:'feature',tip:e}]});
  const apply=(kind,args)=>{const r=plan(at(t),kind,args);assert.ok(r.commands,r.note);t=record(t,r,kind,kind);return headId(at(t));};
  const f=apply('revert-range',{ids:[e],to:d});
  apply('create',{ids:[f],value:'hotfix'});
  const g=apply('cherry-pick',{ids:[c],to:f,targetBranch:'hotfix'});
  const h=apply('cherry-pick',{ids:[e],to:g,targetBranch:'hotfix'});
  const fix=plan(at(t),'fixup',{ids:[g,h],branchName:'hotfix'});
  assert.equal(todoExport(fix.todo).dynamic,true);
  t=record(t,fix,'fixup','Fixup');
  const script=exportSequence(t);
  const editor=join(dir,'editor.sh');writeFileSync(editor,"#!/bin/sh\nsed -i '2s/^pick /fixup /' \"$1\"\n",{mode:0o755});
  const stdout=execFileSync('sh',['-c',script],{cwd:dir,env:{...process.env,GIT_SEQUENCE_EDITOR:editor,GIT_EDITOR:'true'},encoding:'utf8',stdio:['ignore','pipe','pipe']});
  assert.match(stdout,/fixup [a-f0-9]{40} E/);
  assert.equal(git('rev-parse','HEAD~2'),e);assert.equal(git('rev-parse','HEAD^1^{tree}'),git('rev-parse',d+'^{tree}'));
  assert.equal(git('show','HEAD:main-file'),'c');assert.equal(git('show','HEAD:feature-file'),'e');
  // A failed command cannot execute later recorded steps.
  const bad=exportSequence(navigate(t,1)).replace(/git revert --no-edit '[a-f0-9]+'/,"false")+' &&\ngit branch should-not-exist';
  assert.throws(()=>execFileSync('sh',['-c',bad],{cwd:dir,stdio:'ignore'}));assert.equal(git('branch','--list','should-not-exist'),'');
 }finally{rmSync(dir,{recursive:true,force:true});}
});
