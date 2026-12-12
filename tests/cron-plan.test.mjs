import test from 'node:test';
import assert from 'node:assert/strict';
import {period,bins,importPlan,exportPlan,visualCron,draftExpressions} from '../public/js/labs/cron-plan-core.js';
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
