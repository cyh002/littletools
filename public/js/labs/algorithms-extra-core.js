import {numeric,integer} from './algorithms-core.js?v=1';
const check=(ok,msg)=>{if(!ok)throw Error(msg);};
export function minute(v){const m=/^(\d{1,2}):([0-5]\d)$/.exec(String(v).trim());check(m&&(+m[1]<24||(+m[1]===24&&+m[2]===0)),'Use HH:MM, from 00:00 to 24:00.');return +m[1]*60+ +m[2];}
export function timeLabel(n){return String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');}
export function availability(entries,duration,quorum,start=0,end=1440){
  duration=integer(duration,15,240,'Duration');quorum=integer(quorum,1,100,'Quorum');
  check(entries.length<=500,'Limit: 500 availability intervals.');check(end>start,'End must follow start.');
  const people=new Map();
  for(const e of entries){const name=String(e.name).trim();check(name&&name!=='null','Participant name required.');const a=minute(e.start),b=minute(e.end);check(b>a,'Each interval must end after it starts (same day).');if(!people.has(name))people.set(name,[]);people.get(name).push([a,b]);}
  check(people.size<=100,'Limit: 100 people.');check(quorum<=people.size,'Quorum exceeds number of people.');
  for(const [name,intervals] of people){const merged=[];for(const [a,b] of intervals.sort((x,y)=>x[0]-y[0])){const last=merged.at(-1);if(last&&a<=last[1])last[1]=Math.max(last[1],b);else merged.push([a,b]);}people.set(name,merged);}
  const slots=[];for(let a=Math.ceil(start/15)*15;a+duration<=end;a+=15){const names=[...people].filter(([,xs])=>xs.some(([s,e])=>s<=a&&e>=a+duration)).map(([n])=>n);slots.push({start:a,end:a+duration,names,qualifies:names.length>=quorum});}
  return {people:[...people.keys()],slots};
}
export function apportion(weights,total){
  total=integer(total,0,1e9,'Total units');check(weights.length>0&&weights.length<=200,'Use 1–200 recipients.');
  const w=weights.map(v=>numeric(v,'Weight'));check(w.every(v=>v>=0)&&w.some(v=>v>0),'Weights must be nonnegative, with at least one positive.');
  const sum=w.reduce((a,b)=>a+b,0),quotas=w.map(v=>v/sum*total),units=quotas.map(Math.floor);
  const order=quotas.map((q,i)=>({i,f:q-units[i]})).sort((a,b)=>b.f-a.f||a.i-b.i);
  const remaining=total-units.reduce((a,b)=>a+b,0);check(remaining>=0&&remaining<=w.length,'Cannot round these weights reliably.');
  for(let i=0;i<remaining;i++)units[order[i].i]++;
  return {units,quotas};
}
function cents(v){const n=numeric(v,'Amount');check(n>=0&&n<=1e7&&Math.abs(n*100-Math.round(n*100))<.001,'Amounts must be 0–10 million with at most two decimals.');return Math.round(n*100);}
export function settle(paid,weights){
  check(paid.length===weights.length&&paid.length<=100,'Use up to 100 participants.');const p=paid.map(cents),total=p.reduce((a,b)=>a+b,0);
  const {units:shares}=apportion(weights,total),balances=p.map((v,i)=>v-shares[i]),remaining=[...balances],transfers=[];
  while(true){let d=0,c=0;for(let i=1;i<remaining.length;i++){if(remaining[i]<remaining[d])d=i;if(remaining[i]>remaining[c])c=i;}if(remaining[d]>=0||remaining[c]<=0)break;const amount=Math.min(-remaining[d],remaining[c]);remaining[d]+=amount;remaining[c]-=amount;transfers.push({from:d,to:c,amount:amount/100});}
  return {total:total/100,shares:shares.map(x=>x/100),balances:balances.map(x=>x/100),transfers};
}
export function voting(ballots,method='borda',excluded=[]){
  check(ballots.length>0&&ballots.length<=1000,'Use 1–1,000 ballots.');
  const candidates=[...new Set(ballots.flat())];check(candidates.length<=30,'Limit: 30 candidates.');check(ballots.every(b=>new Set(b).size===b.length),'A ballot repeats a candidate.');
  let active=candidates.filter(c=>!excluded.includes(c));check(active.length>0,'At least one candidate must remain.');
  const rounds=[];
  function tally(type){const counts=new Map(active.map(c=>[c,0]));let valid=0;for(const raw of ballots){const b=raw.filter(c=>counts.has(c));if(!b.length)continue;valid++;if(type==='borda')b.forEach((c,i)=>counts.set(c,counts.get(c)+active.length-1-i));else counts.set(b[0],counts.get(b[0])+1);}
    const scores=[...counts].map(([candidate,score])=>({candidate,score})).sort((a,b)=>b.score-a.score);return {scores,valid};}
  if(method!=='irv'){const r=tally(method);return {rounds:[r],winners:r.valid?r.scores.filter(x=>x.score===r.scores[0].score).map(x=>x.candidate):[],tie:false};}
  while(active.length){const r=tally('plurality');rounds.push(r);if(!r.valid)return {rounds,winners:[],tie:false};if(r.scores[0].score>r.valid/2||active.length===1)return {rounds,winners:[r.scores[0].candidate],tie:false};const bottom=r.scores.filter(x=>x.score===r.scores.at(-1).score);if(bottom.length>1)return {rounds,winners:[],tie:true};r.eliminated=bottom[0].candidate;active=active.filter(c=>c!==r.eliminated);}
}
function rng(seed){let s=2166136261;for(const c of String(seed))s=Math.imul(s^c.charCodeAt(0),16777619)>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/4294967296;};}
export function simulate(components,seed,count=4000){
  check(components.length>0&&components.length<=50,'Use 1–50 components.');count=integer(count,100,10000,'Samples');
  const rows=components.map(r=>{const a=numeric(r.min,'Minimum'),m=numeric(r.likely,'Most likely'),b=numeric(r.max,'Maximum');check(a<=m&&m<=b,'Require min ≤ most likely ≤ max.');return [a,m,b];});
  const random=rng(seed),out=[];for(let i=0;i<count;i++){let sum=0;for(const [a,m,b] of rows){if(a===b){sum+=a;continue;}const u=random(),f=(m-a)/(b-a);sum+=u<f?a+Math.sqrt(u*(b-a)*(m-a)):b-Math.sqrt((1-u)*(b-a)*(b-m));}out.push(sum);}return out.sort((a,b)=>a-b);
}
export function quantile(sorted,p){check(sorted.length>0,'No values.');const i=(sorted.length-1)*p,lo=Math.floor(i),hi=Math.ceil(i);return sorted[lo]+(sorted[hi]-sorted[lo])*(i-lo);}
export function outliers(values,method,threshold){
  check(values.length>0,'No values.');const a=values.map(v=>numeric(v,'Observation')),sorted=[...a].sort((a,b)=>a-b);
  const mean=a.reduce((s,v)=>s+v,0)/a.length,sd=Math.sqrt(a.reduce((s,v)=>s+(v-mean)**2,0)/a.length),q1=quantile(sorted,.25),q3=quantile(sorted,.75);
  threshold=numeric(threshold,'Threshold');check(threshold>=0,'Threshold must be nonnegative.');
  const [low,high]=method==='z'?[mean-threshold*sd,mean+threshold*sd]:[q1-threshold*(q3-q1),q3+threshold*(q3-q1)];
  return {low,high,mean,sd,q1,q3,flags:a.map(v=>v<low||v>high)};
}
// Standard normal CDF approximation, absolute error below 8e-8.
export function normalCDF(x){const z=Math.abs(x),t=1/(1+.2316419*z),p=1-.3989422804014327*Math.exp(-z*z/2)*t*(.31938153+t*(-.356563782+t*(1.781477937+t*(-1.821255978+t*1.330274429))));return x>=0?p:1-p;}
function zFor(p){let a=-9,b=9;for(let i=0;i<60;i++){const m=(a+b)/2;if(normalCDF(m)<p)a=m;else b=m;}return (a+b)/2;}
export function abTest(a,n,b,m,confidence=95){
  n=integer(n,1,1e9,'A trials');m=integer(m,1,1e9,'B trials');a=integer(a,0,n,'A successes');b=integer(b,0,m,'B successes');
  check([90,95,99].includes(confidence),'Choose 90, 95 or 99% confidence.');
  const pa=a/n,pb=b/m,p=(a+b)/(n+m),diff=pb-pa,pooled=Math.sqrt(p*(1-p)*(1/n+1/m)),se=Math.sqrt(pa*(1-pa)/n+pb*(1-pb)/m),z=zFor((1+confidence/100)/2);
  const valid=[n*p,n*(1-p),m*p,m*(1-p),a,n-a,b,m-b].every(x=>x>=5);
  return {pa,pb,diff,lift:pa?diff/pa:null,p:valid&&pooled?Math.max(0,2*normalCDF(-Math.abs(diff/pooled))):null,low:valid?diff-z*se:null,high:valid?diff+z*se:null,valid};
}
export function sampleSize(baseline,relativeLift,confidence,power){
  const p=numeric(baseline,'Baseline'),lift=numeric(relativeLift,'Relative lift'),q=p*(1+lift/100);check(p>0&&q<1&&lift>0,'Baseline and target must be between 0 and 100%.');
  check([90,95,99].includes(confidence)&&[80,90,95].includes(power),'Unsupported confidence or power.');
  const avg=(p+q)/2,z=zFor((1+confidence/100)/2),zp=zFor(power/100);
  return Math.ceil(((z*Math.sqrt(2*avg*(1-avg))+zp*Math.sqrt(p*(1-p)+q*(1-q)))/(q-p))**2);
}
