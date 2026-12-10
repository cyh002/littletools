import {el} from '../ui.js?v=4';
import {availability,minute,timeLabel,apportion,settle,voting,simulate,quantile,outliers,abTest,sampleSize} from './algorithms-extra-core.js?v=2';
export const extraSamples={
 availability:'Person,Start,End\nAlice,09:00,12:00\nAlice,14:00,17:00\nBob,10:00,15:00\nCharlie,11:00,16:00\nDavid,13:00,17:00\nEmily,10:30,14:30',
 proportional:'Team,Weight\nDesign,40\nEngineering,30\nSales,20\nSupport,10',
 expense:'Person,Paid,Weight\nAlice,120,1\nBob,40,1\nCharlie,0,2\nDavid,20,1',
 voting:'First,Second,Third\nA,B,C\nA,B,C\nA,B,C\nA,B,C\nB,C,A\nB,C,A\nB,C,A\nC,B,A\nC,B,A',
 monte:'Component,Minimum,Likely,Maximum\nFlights,150,220,400\nHotel,80,120,180\nMeals,40,65,100\nActivities,20,50,90',
 outlier:'Request,Latency\n1,18\n2,22\n3,23\n4,24\n5,25\n6,27\n7,28\n8,29\n9,31\n10,33\n11,35\n12,68',
 ab:'Variant,Conversions,Visitors\nA,100,1000\nB,130,1000'
};
export const extraModes={availability:'Availability matcher',proportional:'Proportional allocation',expense:'Expense settlement',voting:'Ranked voting',monte:'Monte Carlo',outlier:'Outlier detection',ab:'A/B test & sample size'};
export const extraDescriptions={availability:'Find times when the same people are free for the whole meeting.',proportional:'Distribute whole units in proportion to weights.',expense:'Compare equal and weighted shares, then settle balances.',voting:'Compare voting rules and candidate exclusions.',monte:'Explore the distribution of uncertain totals and the chance of meeting a target.',outlier:'Adjust detection thresholds and inspect flagged observations.',ab:'Compare conversion rates and plan sample size for a target lift.'};
function note(c,s){c.result().append(el('p',s,'muted'));}
function grid(c){const g=el('div',undefined,'al-grid');c.root().append(g);return g;}
function names(c){return c.data.rows.map(r=>c.string(r[c.idx('label')]));}
function labelsUnique(a){if(a.some(x=>!x.trim()||x==='null')||new Set(a).size!==a.length)throw Error('Participant names must be unique and nonempty.');}
function ballotRows(c){return c.data.rows.map(r=>r.slice(c.val('skipFirst','no')==='yes'?1:0).filter(v=>v!==null&&String(v).trim()!=='').map(c.string));}
function cap(c,n){if(c.data.rows.length>n)throw Error('Limit: '+n+' rows for this task.');}
export function buildExtra(mode,c){
  const {col,select,range,input,row,val,rebuild,root,data}=c;
  switch(mode){
    case 'availability':{
      cap(c,500);const r=row();col('Person','label',0,data,r,rebuild);col('Start','start',1,data,r);col('End','end',2,data,r);
      const n=new Set(names(c)).size;range('Minimum people','quorum',Math.min(4,n),1,Math.max(1,Math.min(100,n)));
      range('Meeting minutes','duration',60,15,240,15);
      const t=row();input('Window start','windowStart','09:00',{type:'text',parent:t});input('Window end','windowEnd','18:00',{type:'text',parent:t});break;
    }
    case 'proportional':{
      cap(c,200);col('Recipient','label',0);col('Weight','weight',1);
      const n=input('Total whole units','total',100,{min:0,max:1e9,step:1});const s=el('input');s.type='range';s.min=0;s.max=Math.max(200,Number(n.value)||0);s.step=1;s.value=n.value;s.setAttribute('aria-label','Adjust total units');root().append(s);n.addEventListener('input',()=>{s.max=Math.max(200,Number(n.value)||0);s.value=n.value;});s.oninput=()=>{n.value=s.value;c.set('total',s.value);};break;
    }
    case 'expense':{
      cap(c,100);col('Participant','label',0);col('Amount paid','paid',1);select('Share method','share',[['equal','Equal shares'],['weighted','Weighted shares']],'equal',root(),rebuild);
      if(val('share','equal')==='weighted')col('Share weight','weight',2);break;
    }
    case 'voting':{
      cap(c,1000);if(data.columns.length>31)throw Error('Limit: 30 preference columns plus optional voter ID.');
      select('First column','skipFirst',[['no','First preference'],['yes','Voter identifier (ignore)']],'no',root(),rebuild);
      select('Voting rule','method',[['plurality','Plurality'],['borda','Borda count'],['irv','Instant runoff']],'borda');
      const options=[...new Set(ballotRows(c).flat())];if(options.length>30)throw Error('Limit: 30 candidates.');
      const d=el('details',undefined,'al-details');d.append(el('summary','Exclude candidates'));root().append(d);
      for(const name of options){const l=el('label',undefined,'check'),box=el('input');box.type='checkbox';box.checked=!!val('excluded:'+name,false);box.onchange=()=>c.set('excluded:'+name,box.checked);l.append(box,document.createTextNode(name));d.append(l);}break;
    }
    case 'monte':{
      cap(c,50);const r=row();col('Minimum','min',1,data,r,rebuild);col('Most likely','likely',2,data,r);col('Maximum','max',3,data,r,rebuild);
      const n=input('Target total','target',500,{step:'any'});const s=el('input');s.type='range';s.setAttribute('aria-label','Adjust target');const total=i=>data.rows.reduce((sum,r)=>sum+(Number(r[c.idx(i)])||0),0);const lo=total('min'),hi=total('max');s.min=Math.min(lo,hi,Number(n.value)||0);s.max=Math.max(lo,hi,Number(n.value)||0);s.step='any';s.value=n.value;root().append(s);n.addEventListener('input',()=>{s.min=Math.min(lo,hi,Number(n.value)||0);s.max=Math.max(lo,hi,Number(n.value)||0);s.value=n.value;});s.oninput=()=>{n.value=String(Number(Number(s.value).toPrecision(8)));c.set('target',n.value);};
      const sr=row();input('Seed','seed','42',{type:'text',parent:sr});c.action('Reseed',c.reseed,sr);break;
    }
    case 'outlier':col('Numeric column','value',1);select('Method','method',[['iqr','IQR fences'],['z','Z-score (population SD)']],'iqr',root(),rebuild);range(val('method','iqr')==='iqr'?'IQR multiplier':'Standard deviations',val('method','iqr')==='iqr'?'iqr':'z',val('method','iqr')==='iqr'?1.5:3,0.5,5,.25);break;
    case 'ab':{
      if(data.rows.length!==2)throw Error('Provide exactly two rows: A and B.');
      const r=row();col('Conversions','success',1,data,r);col('Visitors','trials',2,data,r);
      select('Confidence','confidence',[[90,'90%'],[95,'95%'],[99,'99%']],95);
      const g=grid(c);select('Planning power','power',[[80,'80%'],[90,'90%'],[95,'95%']],80,g);
      range('Target relative lift %','lift',20,1,100,1,g);break;
    }
  }
}
let simCache=null;
function histogram(c,values,low,high,title,leftName,rightName){
  const box=el('div',undefined,'al-chart'),heading=el('div',undefined,'panel-head');heading.append(el('h3',title));box.append(heading);
  const svg=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
  const min=values.reduce((a,b)=>Math.min(a,b),Infinity),max=values.reduce((a,b)=>Math.max(a,b),-Infinity);
  const span=max-min||Math.max(1,Math.abs(min)*.01),lo=min===max?min-span/2:min,hi=lo+span;
  const bins=Array.from({length:24},()=>[0,0]);for(const v of values){const i=Math.min(23,Math.max(0,Math.floor((v-lo)/span*24)));bins[i][v<low||v>high?1:0]++;}
  const peak=Math.max(1,...bins.map(b=>b[0]+b[1])),chart=svg('svg',{viewBox:'0 0 320 120',role:'img','aria-label':title+'; highlighted values outside selected limits'});
  bins.forEach(([inside,outside],i)=>{const x=10+i*12.5,h=inside/peak*82,k=outside/peak*82;chart.append(svg('rect',{x,y:92-h,width:11,height:h,fill:'#8fb5a0'}),svg('rect',{x,y:92-h-k,width:11,height:k,fill:'#e8946b'}));});
  for(const v of [low,high])if(Number.isFinite(v)&&v>=lo&&v<=hi)chart.append(svg('line',{x1:10+(v-lo)/span*300,x2:10+(v-lo)/span*300,y1:4,y2:93,stroke:'#f0c419','stroke-width':2,'stroke-dasharray':'3 3'}));
  for(const [x,v,align] of [[10,lo,'start'],[160,(lo+hi)/2,'middle'],[310,hi,'end']]){const label=svg('text',{x,y:110,'text-anchor':align,fill:'currentColor','font-size':9});label.textContent=c.fmt(v);chart.append(label);}
  const legend=el('div',undefined,'al-chart-legend');legend.append(el('span','● '+leftName,'positive'),el('span','● '+rightName,'negative'),el('span','┆ Limit','threshold'));box.append(chart,legend);c.result().append(box);
}
export function renderExtra(mode,c){
  const {data,val,idx,fmt,pct,statGrid,bar,section,string,result}=c,rows=data.rows,cols=data.columns;
  switch(mode){
    case 'availability':{
      const a=availability(rows.map(r=>({name:string(r[idx('label')]),start:r[idx('start',1)],end:r[idx('end',2)]})),val('duration',60),val('quorum',1),minute(val('windowStart','09:00')),minute(val('windowEnd','18:00')));
      const valid=a.slots.filter(s=>s.qualifies).sort((x,y)=>y.names.length-x.names.length||x.start-y.start),best=a.slots.reduce((m,s)=>Math.max(m,s.names.length),0);
      statGrid([['Matching starts',valid.length],['Best attendance',best+'/'+a.people.length]]);
      const strip=el('div',undefined,'al-slot-strip');for(const s of a.slots){const b=el('button',timeLabel(s.start),s.qualifies?'al-slot match':'al-slot');b.type='button';b.title=s.names.length+' available';b.setAttribute('aria-label',timeLabel(s.start)+', '+s.names.length+' available');b.onclick=()=>{detail.textContent=timeLabel(s.start)+'–'+timeLabel(s.end)+' · '+s.names.length+'/'+a.people.length+' · '+(s.names.join(', ')||'Nobody');};strip.append(b);}
      const detail=el('p',valid.length?timeLabel(valid[0].start)+'–'+timeLabel(valid[0].end)+' · '+valid[0].names.join(', '):'No matching start. Lower the quorum or duration.','al-slot-detail');result().append(strip,detail);
      section('Matching starts',['Start','End','Available','Participants'],valid.map(s=>[timeLabel(s.start),timeLabel(s.end),s.names.length,s.names.join('; ')]),'availability');break;
    }
    case 'proportional':{
      const a=apportion(rows.map(r=>r[idx('weight',1)]),val('total',100)),total=a.units.reduce((s,v)=>s+v,0);
      statGrid([['Allocated',total],['Recipients',rows.length]]);
      for(const [i,r] of rows.slice(0,20).entries())bar(string(r[idx('label')]),a.units[i],total,a.units[i]+' units');
      section('Allocation',[...cols,'Exact quota','Whole units'],rows.map((r,i)=>[...r,a.quotas[i],a.units[i]]),'proportional');note(c,'Largest remainder; ties follow input order.');break;
    }
    case 'expense':{
      const ns=names(c);labelsUnique(ns);const a=settle(rows.map(r=>r[idx('paid',1)]),rows.map(r=>val('share','equal')==='weighted'?r[idx('weight',2)]:1));
      statGrid([['Total paid',fmt(a.total)],['Transfers',a.transfers.length]]);
      const max=Math.max(1,...a.balances.map(Math.abs));a.balances.forEach((v,i)=>bar(ns[i],Math.abs(v),max,v>0?'Receives '+fmt(v):v<0?'Pays '+fmt(-v):'Settled',result(),v<0?'negative':'positive'));
      section('Transfers',['From','To','Amount'],a.transfers.map(t=>[ns[t.from],ns[t.to],t.amount]),'settlement');
      section('Shares',['Person','Paid','Share','Net balance'],rows.map((r,i)=>[ns[i],r[idx('paid',1)],a.shares[i],a.balances[i]]),'shares');note(c,'Exact cent rounding; greedy settlement, not guaranteed minimum transfer count.');break;
    }
    case 'voting':{
      const b=ballotRows(c),excluded=[...new Set(b.flat())].filter(n=>val('excluded:'+n,false)),v=voting(b,val('method','borda'),excluded);
      statGrid([['Result',v.tie?'Unresolved elimination tie':v.winners.join(' / ')||'No active ballots'],['Rounds',v.rounds.length],['Ballots',b.length]]);
      const last=v.rounds.at(-1);for(const x of last.scores)bar(x.candidate,x.score,Math.max(1,last.scores[0].score),String(x.score));
      section('Round results',['Round','Candidate','Score','Active ballots','Eliminated'],v.rounds.flatMap((r,i)=>r.scores.map(s=>[i+1,s.candidate,s.score,r.valid,r.eliminated===s.candidate?'Yes':'No'])),'voting');
      if(v.tie)note(c,'Tie for last place: no arbitrary elimination. Exclude a candidate only if your agreed tie-break permits it.');break;
    }
    case 'monte':{
      const components=rows.map(r=>({min:r[idx('min',1)],likely:r[idx('likely',2)],max:r[idx('max',3)]})),key=JSON.stringify([components,val('seed','42')]);
      if(simCache?.key!==key)simCache={key,values:simulate(components,val('seed','42'))};const a=simCache.values,target=Number(val('target',500));if(String(val('target',500)).trim()===''||!Number.isFinite(target))throw Error('Enter a numeric target.');
      const chance=a.filter(x=>x<=target).length/a.length,p50=quantile(a,.5),p90=quantile(a,.9);
      statGrid([['At or below target',pct(chance)],['Median (P50)',fmt(p50)],['P90',fmt(p90)]]);
      histogram(c,a,-Infinity,target,'Simulated totals','Within target','Above target');
      section('Export summary',['Metric','Value'],[['Target',target],['Chance within target',chance],['P10',quantile(a,.1)],['P50',p50],['P90',p90],['Samples',a.length],['Seed',val('seed','42')]],'simulation-summary',result(),false);
      section('Samples',['Simulated total'],a.map(x=>[x]),'simulation-samples',result(),false);note(c,'4,000 seeded samples; independent triangular inputs. Results depend on your assumptions.');break;
    }
    case 'outlier':{
      const vs=rows.map(r=>r[idx('value',1)]),method=val('method','iqr'),a=outliers(vs,method,val(method,method==='iqr'?1.5:3)),n=a.flags.filter(Boolean).length;
      statGrid([['Flagged',n+'/'+rows.length],['Lower fence',fmt(a.low)],['Upper fence',fmt(a.high)]]);
      histogram(c,vs.map(Number),a.low,a.high,'Observation distribution','Within fences','Flagged');
      section('Flagged rows',[...cols,'Outlier'],rows.filter((_,i)=>a.flags[i]).map(r=>[...r,'Yes']),'outliers');
      section('All annotated rows',[...cols,'Outlier'],rows.map((r,i)=>[...r,a.flags[i]?'Yes':'No']),'annotated',result(),false);note(c,'Flags are candidates for review, not proof of errors.');break;
    }
    case 'ab':{
      const confidence=Number(val('confidence',95)),power=Number(val('power',80)),lift=val('lift',20),a=abTest(rows[0][idx('success',1)],rows[0][idx('trials',2)],rows[1][idx('success',1)],rows[1][idx('trials',2)],confidence);
      const p=a.p===null?'—':a.p<.0001?'<0.0001':a.p.toFixed(4),pp=v=>v===null?'—':(v*100).toFixed(2)+' pp';
      statGrid([['Difference (B−A)',pp(a.diff)],['Relative lift',pct(a.lift)],['Two-sided p',p]]);
      bar('A conversion',a.pa,1,pct(a.pa));bar('B conversion',a.pb,1,pct(a.pb));
      statGrid([[confidence+'% difference CI',a.valid?pp(a.low)+' to '+pp(a.high):'Unavailable'],['Statistical result',!a.valid?'Sparse counts':a.p<(1-confidence/100)?'Significant':'Not significant']]);
      let n=null;try{n=sampleSize(a.pa,lift,confidence,power);}catch{}
      statGrid([['Planning: visitors per arm',n===null?'Unavailable':fmt(n)],['Target B conversion',pct(a.pa*(1+Number(lift)/100))]]);
      section('Export metrics',['Metric','Value'],[['A conversion',a.pa],['B conversion',a.pb],['Difference',a.diff],['Relative lift',a.lift],['p',a.p],['CI lower',a.low],['CI upper',a.high],['Confidence',confidence],['Planning power',power],['Target relative lift %',lift],['Visitors per arm',n]],'ab-test',result(),false);
      if(!a.valid)note(c,'Sparse counts: normal approximation is unreliable; inference suppressed.');
      if(n===null)note(c,'Planning requires a positive baseline and target below 100%.');
      note(c,'Two-sided pooled z-test, Wald difference interval and approximate equal-arm planning. Assumes independent fixed-horizon trials; repeated peeking invalidates nominal significance.');break;
    }
  }
}
