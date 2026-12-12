import test from 'node:test';
import assert from 'node:assert/strict';
import {period,bins,importPlan,exportPlan} from '../public/js/labs/cron-plan-core.js';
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

[executed on device: gc-pango (a23dd5ec-91be-4b8d-a62f-e0ee16e83f8b)]