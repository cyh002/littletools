import test from 'node:test';
import assert from 'node:assert/strict';
import {period,bins,importPlan,exportPlan,visualCron,draftExpressions,paintPattern,paintExpression,jobBins,upcomingRuns} from '../public/js/labs/cron-plan-core.js';
test('cron planner respects weekdays, leap month, and minute density',()=>{
 const p=period(new Date('2028-02-15T12:00Z'),'Month');
 assert.equal(bins('0 9 * * MON-FRI',p.start,p.end,'Month').total,21);
 assert.equal(bins('* * * * *',p.start,p.end,'Month').total,29*1440);
 const d=period(new Date('2028-02-15T12:00Z'),'Day');
 assert.equal(bins('*/15 9-17 * * *',d.start,d.end,'Day').total,36);
});
test('schedule roundtrip, matching colors, invalid timezone',()=>{
 const jobs=importPlan('0 2 * * * # Backup\n0 9 * * MON-FRI # Report');
 assert.deepEqual(importPlan(exportPlan(jobs),jobs),jobs);
 assert.throws(()=>importPlan('Timezone: Asia/Singapore\n0 2 * * *'));
 assert.throws(()=>importPlan('0 2 * * *\ninvalid'));
});

test('visual daily selections round-trip without cross-product executions',()=>{
 const selected=[9*60,9*60+30,10*60+15,14*60,14*60+30];
 const exprs=visualCron(selected);
 const {start,end}=period(new Date('2028-02-15T12:00Z'),'Day');
 assert.deepEqual([...new Set(exprs.flatMap(e=>[...bins(e,start,end,'Day').minuteHits]))].sort((a,b)=>a-b),selected);
 assert.deepEqual(draftExpressions(exprs.join('\n')),exprs);
 assert.deepEqual(visualCron([]),[]);
 assert.throws(()=>visualCron([1440]));
});
test('weekly and monthly selections remain recurring and exact',()=>{
 assert.deepEqual(visualCron([540],'*','1,3,5'),['0 9 * * 1,3,5']);
 assert.deepEqual(visualCron([540],'1,31'),['0 9 1,31 * *']);
 const p=period(new Date('2028-02-15T12:00Z'),'Month');
 assert.equal(bins(visualCron([540],'1,31')[0],p.start,p.end,'Month').total,1);
});

test('horizontal painting retains calendar restrictions and logical job grouping',()=>{
 const p=paintPattern('0 9 * JAN MON-FRI','Day');
 p.slots.add(570);p.slots.add(615);
 const result=paintExpression(p,'Day');
 assert.equal(result,'0,30 9 * JAN MON-FRI\n15 10 * JAN MON-FRI');
 const jobs=importPlan(result.split('\n').map(e=>e+' # Backup').join('\n'));
 assert.equal(jobs.length,1);
 assert.equal(jobs[0].expr,result);
 assert.deepEqual(importPlan(exportPlan(jobs),jobs),jobs);
 const duplicates=[jobs[0],{...jobs[0],expr:'0 2 * * *'}];
 assert.equal(importPlan(exportPlan(duplicates)).length,2);
 const d=period(new Date('2028-01-03T12:00Z'),'Day');
 assert.equal(jobBins(result,d.start,d.end,'Day').total,3);
 assert.equal(paintPattern(result,'Week'),null);
});
test('week and month edit preserves every execution time',()=>{
 const p=paintPattern('0,30 9 * * MON-FRI','Week');
 p.slots.delete(1);p.slots.add(0);
 assert.equal(paintExpression(p,'Week'),'0,30 9 * * 0,2,3,4,5');
 const m=paintPattern('15 7 1,31 * *','Month');m.slots.add(15);
 assert.equal(paintExpression(m,'Month'),'15 7 1,15,31 * *');
});

test('upcoming runs merge jobs, preserve simultaneous jobs, dedupe within one job',()=>{
 const jobs=[{name:'Backup',color:'#6598e9',expr:'0,30 9 * * *\n0 9 * * *'},{name:'Report',color:'#37b98a',expr:'0 9,10 * * *'}];
 const runs=upcomingRuns(jobs,new Date('2026-12-13T08:59Z'),4);
 assert.deepEqual(runs.map(r=>[new Date(r.ts).toISOString().slice(11,16),r.name,r.color]),[['09:00','Backup','#6598e9'],['09:00','Report','#37b98a'],['09:30','Backup','#6598e9'],['10:00','Report','#37b98a']]);
});
