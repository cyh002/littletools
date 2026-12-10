// Bounded, dependency-free algorithms. Inputs are validated before computation.
export function numeric(value, name='Value'){
  if((typeof value!=='number' && typeof value!=='string') || String(value).trim()==='' || !Number.isFinite(Number(value))) throw Error(name+' must be numeric.');
  const n=Number(value); if(Math.abs(n)>1e12) throw Error(name+' exceeds numeric limit.'); return n;
}
export function integer(v,min,max,name){const n=numeric(v,name);if(!Number.isInteger(n)||n<min||n>max)throw Error(name+' must be an integer from '+min+' to '+max+'.');return n;}
export function shuffle(rows,seed){
  let s=2166136261;for(const c of String(seed))s=Math.imul(s^c.charCodeAt(0),16777619)>>>0;
  const a=[...rows];for(let i=a.length-1;i>0;i--){s=(Math.imul(s,1664525)+1013904223)>>>0;const j=Math.floor(s/4294967296*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;
}
export function splitRows(rows,percent,seed,strata=-1){
  const p=integer(percent,0,100,'Percentage')/100,n=Math.round(rows.length*p);
  if(strata<0){const a=shuffle(rows,seed);return [a.slice(0,n),a.slice(n)];}
  const map=new Map();for(const r of rows){const k=JSON.stringify(r[strata]);if(!map.has(k))map.set(k,[]);map.get(k).push(r);}
  const sets=[...map.values()].map((r,i)=>({rows:shuffle(r,seed+':'+i),n:Math.floor(r.length*p),fraction:r.length*p%1}));
  let extra=n-sets.reduce((s,g)=>s+g.n,0);for(const g of [...sets].sort((a,b)=>b.fraction-a.fraction)){if(extra<=0)break;g.n++;extra--;}
  return [shuffle(sets.flatMap(g=>g.rows.slice(0,g.n)),seed+'a'),shuffle(sets.flatMap(g=>g.rows.slice(g.n)),seed+'b')];
}
export function rankRows(rows,criteria,normalize=true){
  if(!criteria.length||criteria.length>20)throw Error('Choose 1–20 criteria.');
  const weights=criteria.map(c=>numeric(c.weight,'Weight'));if(weights.some(w=>w<0)||!weights.some(w=>w>0))throw Error('At least one positive weight is required.');
  const cols=criteria.map(c=>rows.map((r,i)=>numeric(r[c.index],'Row '+(i+1)+' criterion')));
  const ranges=cols.map(v=>v.reduce(([lo,hi],x)=>[Math.min(lo,x),Math.max(hi,x)],[Infinity,-Infinity]));
  const total=weights.reduce((a,b)=>a+b,0);
  return rows.map((row,i)=>({row,score:cols.reduce((s,c,j)=>{const [lo,hi]=ranges[j];const v=normalize?(hi===lo?0.5:(c[i]-lo)/(hi-lo)):c[i];return s+weights[j]*(criteria[j].minimize?(normalize?1-v:-v):v);},0)/total})).sort((a,b)=>b.score-a.score);
}
export function similarity(a,b){
  a=String(a).trim().toLocaleLowerCase('en');b=String(b).trim().toLocaleLowerCase('en');
  if(a===b)return 1;let d=Array.from({length:b.length+1},(_,i)=>i);
  for(let i=1;i<=a.length;i++){let prev=d[0];d[0]=i;for(let j=1;j<=b.length;j++){const old=d[j];d[j]=Math.min(d[j]+1,d[j-1]+1,prev+(a[i-1]===b[j-1]?0:1));prev=old;}}
  return 1-d[b.length]/Math.max(a.length,b.length,1);
}
export function fuzzyBest(a,b){
  if(a.length>200||b.length>200||[...a,...b].some(x=>String(x).length>128))throw Error('Limit: 200 values per list, 128 characters per value.');
  const size=x=>x.reduce((s,v)=>s+Math.max(1,String(v).length),0);
  if(size(a)*size(b)>12e6)throw Error('Comparison too large; shorten the lists.');
  return a.map(x=>{let best=null;for(const y of b){if(!String(y).trim())continue;const score=similarity(x,y);if(!best||score>best.score)best={match:y,score};if(score===1)break;}return {original:x,match:best?.match??'',score:best?.score??null};});
}
// Successive shortest augmenting paths: maximize assigned count, then minimize summed preference ranks.
export function allocate(preferences,capacities){
  const choices=[...capacities.keys()],n=preferences.length,m=choices.length;
  if(n>100||m>30)throw Error('Limit: 100 people and 30 choices.');
  const sink=n+m+1,graph=Array.from({length:sink+1},()=>[]);
  function edge(u,v,cap,cost){const e={v,cap,cost,rev:graph[v].length};graph[u].push(e);graph[v].push({v:u,cap:0,cost:-cost,rev:graph[u].length-1});return e;}
  const links=preferences.map((p,i)=>{edge(0,i+1,1,0);const seen=new Set();return p.flatMap((c,j)=>{if(!c||seen.has(c)||!capacities.has(c))return [];seen.add(c);return [{choice:c,rank:j+1,e:edge(i+1,n+1+choices.indexOf(c),1,j)}];});});
  choices.forEach((c,j)=>edge(n+1+j,sink,integer(capacities.get(c),0,100,'Capacity'),0));
  for(let k=0;k<n;k++){
    const dist=Array(sink+1).fill(Infinity),parent=Array(sink+1).fill(null);dist[0]=0;
    for(let pass=0;pass<sink;pass++){let changed=false;for(let u=0;u<=sink;u++){if(!Number.isFinite(dist[u]))continue;for(const e of graph[u])if(e.cap>0&&dist[e.v]>dist[u]+e.cost){dist[e.v]=dist[u]+e.cost;parent[e.v]=[u,e];changed=true;}}if(!changed)break;}
    if(!parent[sink])break;
    for(let v=sink;v!==0;){const [u,e]=parent[v];e.cap--;graph[v][e.rev].cap++;v=u;}
  }
  return links.map(l=>{const x=l.find(a=>a.e.cap===0);return x?{choice:x.choice,rank:x.rank}:{choice:null,rank:null};});
}
// Exact meet-in-the-middle knapsack (up to 24 optional items). Integer cents avoid budget drift.
export function optimize(items,budget){
  const cents=v=>{const n=numeric(v,'Cost/budget');if(n<0||n>1e9||Math.abs(n*100-Math.round(n*100))>0.0001)throw Error('Costs/budget must be nonnegative, at most 1 billion, with up to 2 decimals.');return Math.round(n*100);};
  const limit=cents(budget);if(items.length>24)throw Error('Limit: 24 items.');
  const a=items.map((x,i)=>({i,c:cents(x.cost),v:numeric(x.value,'Value'),mode:x.mode||'auto'}));
  const mandatory=a.filter(x=>x.mode==='include'),optional=a.filter(x=>x.mode==='auto');
  const base=mandatory.reduce((s,x)=>s+x.c,0),baseValue=mandatory.reduce((s,x)=>s+x.v,0);
  if(base>limit)throw Error('Required items exceed budget.');
  const enumerate=xs=>{const out=[];for(let mask=0;mask<2**xs.length;mask++){let c=0,v=0;for(let j=0;j<xs.length;j++)if(mask&(1<<j)){c+=xs[j].c;v+=xs[j].v;}if(c<=limit-base)out.push({c,v,mask});}return out;};
  const mid=Math.floor(optional.length/2),left=optional.slice(0,mid),right=optional.slice(mid);
  const r=enumerate(right).sort((a,b)=>a.c-b.c||b.v-a.v),prefix=[];let bestR=null;
  for(const x of r){if(!bestR||x.v>bestR.v||x.v===bestR.v&&x.c<bestR.c)bestR=x;prefix.push(bestR);}
  let best={c:0,v:0,l:0,r:0};
  for(const x of enumerate(left)){let lo=0,hi=r.length;while(lo<hi){const m=(lo+hi)>>1;if(r[m].c<=limit-base-x.c)lo=m+1;else hi=m;}const y=prefix[lo-1];if(y&&(x.v+y.v>best.v||x.v+y.v===best.v&&x.c+y.c<best.c))best={c:x.c+y.c,v:x.v+y.v,l:x.mask,r:y.mask};}
  const chosen=new Set(mandatory.map(x=>x.i));left.forEach((x,j)=>{if(best.l&(1<<j))chosen.add(x.i);});right.forEach((x,j)=>{if(best.r&(1<<j))chosen.add(x.i);});
  return {chosen,cost:(base+best.c)/100,value:baseValue+best.v};
}
export function balance(rows,scores,count,seed,balanced=true){
  count=integer(count,2,20,'Groups');if(rows.length<count)throw Error('More groups than participants.');
  const a=shuffle(rows.map((row,i)=>{const score=numeric(scores[i],'Score');if(score<0)throw Error('Group scores must be nonnegative.');return {row,score};}),seed);
  if(balanced)a.sort((a,b)=>b.score-a.score);
  const groups=Array.from({length:count},()=>({members:[],total:0}));
  for(const x of a){const g=[...groups].sort((a,b)=>a.members.length-b.members.length||(balanced?a.total-b.total:0))[0];g.members.push(x.row);g.total+=x.score;}return groups;
}
export function confusion(actual,scores,threshold){
  if(actual.length!==scores.length)throw Error('Unequal input lengths.');
  if(threshold<0||threshold>1||!Number.isFinite(threshold))throw Error('Threshold must be between 0 and 1.');
  let tp=0,fp=0,fn=0,tn=0;
  scores.forEach((v,i)=>{const p=numeric(v,'Row '+(i+1)+' probability');if(p<0||p>1)throw Error('Probabilities must be between 0 and 1.');if(actual[i]!==0&&actual[i]!==1)throw Error('Actual labels must be binary.');if(actual[i]){if(p>=threshold)tp++;else fn++;}else{if(p>=threshold)fp++;else tn++;}});
  return metrics(tp,fp,fn,tn);
}
export function metrics(tp,fp,fn,tn){
  [tp,fp,fn,tn]=[tp,fp,fn,tn].map(v=>integer(v,0,1e9,'Count'));
  const div=(a,b)=>b?a/b:null,recall=div(tp,tp+fn),specificity=div(tn,tn+fp);
  return {tp,fp,fn,tn,accuracy:div(tp+tn,tp+fp+fn+tn),precision:div(tp,tp+fp),recall,f1:div(2*tp,2*tp+fp+fn),specificity,balancedAccuracy:recall===null||specificity===null?null:(recall+specificity)/2};
}
