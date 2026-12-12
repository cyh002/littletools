import {parseCron} from './quick-core.js?v=3';
export const COLORS=['#6598e9','#37b98a','#df9b39','#ad8ae8','#e46e87','#68b8c5'];
export function period(date,view){
  const start=new Date(date);start.setUTCHours(0,0,0,0);
  if(view==='Week')start.setUTCDate(start.getUTCDate()-(start.getUTCDay()+6)%7);
  if(view==='Month')start.setUTCDate(1);
  const end=new Date(start);
  if(view==='Month')end.setUTCMonth(end.getUTCMonth()+1);
  else end.setUTCDate(end.getUTCDate()+(view==='Week'?7:1));
  return {start,end};
}
export function bins(expr,start,end,view){
  const [min,hour,dom,month,dow]=parseCron(expr);
  const n=view==='Day'?24:Math.round((end-start)/86400000);
  const counts=Array(n).fill(0),minuteHits=new Set();
  for(let day=new Date(start),i=0;day<end;day.setUTCDate(day.getUTCDate()+1),i++){
    if(!month.values.includes(day.getUTCMonth()+1))continue;
    const d=dom.values.includes(day.getUTCDate()),w=dow.values.includes(day.getUTCDay());
    if(!(dom.wild||dow.wild?d&&w:d||w))continue;
    if(view==='Day')for(const h of hour.values){counts[h]=min.values.length;for(const m of min.values)minuteHits.add(h*60+m);}
    else counts[i]=hour.values.length*min.values.length;
  }
  return {counts,minuteHits,total:counts.reduce((a,b)=>a+b,0)};
}
export function exportPlan(jobs){
  return 'Timezone: UTC\nFormat: Standard 5-field cron\n\n'+jobs.map(j=>j.expr+'  # '+j.name.replace(/[\r\n]/g,' ')).join('\n');
}
export function importPlan(raw,old=[]){
  if(raw.length>20000)throw Error('Schedule is too long.');
  const lines=raw.split(/\r?\n/).map(x=>x.trim()).filter(x=>x&&!x.startsWith('#')&&!/^Format:/i.test(x));
  const used=new Set(), jobs=[];
  for(const line of lines){
    if(/^Timezone:/i.test(line)){if(!/^Timezone:\s*UTC$/i.test(line))throw Error('Only UTC schedules are supported.');continue;}
    const [expr,...rest]=line.split('#');const e=expr.trim().replace(/\s+/g,' ');parseCron(e);
    const name=(rest.join('#').trim()||'Job '+(jobs.length+1)).slice(0,120);
    if(jobs.length>=50)throw Error('Maximum 50 jobs.');
    let match=old.findIndex((j,i)=>!used.has(i)&&j.name===name);
    if(match<0)match=old.findIndex((j,i)=>!used.has(i)&&j.expr===e);
    if(match>=0)used.add(match);
    jobs.push({expr:e,name,color:old[match]?.color||COLORS[jobs.length%COLORS.length],enabled:true});
  }
  if(!jobs.length)throw Error('Paste at least one cron expression.');
  return jobs;
}

// Compress only identical sets of minutes; never create a Cartesian-product extra run.
export function visualCron(minutes,days='*',weekday='*'){
  const byHour=new Map(),groups=new Map();
  for(const m of new Set(minutes)){
    if(!Number.isInteger(m)||m<0||m>=1440)throw Error('Invalid minute of day.');
    const h=Math.floor(m/60);if(!byHour.has(h))byHour.set(h,[]);byHour.get(h).push(m%60);
  }
  const field=(xs,size)=>{const a=[...new Set(xs)].sort((a,b)=>a-b);return a.length===size?'*':a.join(',');};
  for(const [h,ms] of byHour){const k=field(ms,60);if(!groups.has(k))groups.set(k,[]);groups.get(k).push(h);}
  return [...groups].sort((a,b)=>Math.min(...a[1])-Math.min(...b[1])).map(([m,hs])=>{
    const expr=m+' '+field(hs,24)+' '+days+' * '+weekday;parseCron(expr);return expr;
  });
}
export function draftExpressions(raw){
  const lines=raw.trim().split(/\n/).map(x=>x.trim()).filter(Boolean);
  if(lines.length>50)throw Error('Maximum 50 expressions.');
  return lines.map(x=>{const e=x.replace(/\s+/g,' ');parseCron(e);return e;});
}
