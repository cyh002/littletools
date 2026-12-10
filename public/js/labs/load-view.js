// Charts and findings for a load check report (live run or imported from the terminal).
import {el,table} from '../ui.js?v=3';
import {fmtMs,bucket} from '../loadcheck.mjs?v=1';

const NS='http://www.w3.org/2000/svg';
function svg(tag,attrs={},text){
  const n=document.createElementNS(NS,tag);
  for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);
  if(text!==undefined)n.textContent=text;
  return n;
}
const BUCKETS=[['ok','2xx/3xx'],['4xx','4xx'],['429','429'],['5xx','5xx'],['none','no response']];
const legend=items=>{
  const d=el('div',undefined,'vr-legend');
  for(const [cls,label] of items){const s=el('span');const i=el('i',undefined,'lc-sw '+cls);s.append(i,label);d.append(s);}
  return d;
};
const box=(title,...kids)=>{const b=el('div',undefined,'result');b.append(el('strong',title),...kids);return b;};
const width=root=>Math.max(280,Math.min(760,(root.clientWidth||560)-26));
const niceMax=v=>{if(v<=0)return 1;const p=10**Math.floor(Math.log10(v));return Math.ceil(v/p*1.1)*p;};

/** p50 / p95 / p99 and time-to-first-byte at each step, with the bend marked. */
function latencyChart(steps,knee,W){
  const H=210,L=48,R=14,T=16,B=28;
  const pts=steps.filter(s=>s.p50!==null);
  const yMax=niceMax(Math.max(1,...pts.map(s=>s.p99)));
  const x=i=>steps.length===1?(L+W-R)/2:L+(W-L-R)*i/(steps.length-1);
  const y=v=>H-B-(H-T-B)*v/yMax;
  const c=svg('svg',{viewBox:`0 0 ${W} ${H}`,class:'vr-chart lc-chart',role:'img','aria-label':'Latency percentiles at each concurrency step'});
  for(const f of [0,.5,1]){
    c.append(svg('line',{x1:L,x2:W-R,y1:y(yMax*f),y2:y(yMax*f),class:f?'grid':'axis'}));
    c.append(svg('text',{x:L-6,y:y(yMax*f)+4,'text-anchor':'end',class:'tick'},fmtMs(yMax*f)));
  }
  if(knee){const i=steps.findIndex(s=>s.c===knee.at);c.append(svg('line',{x1:x(i),x2:x(i),y1:T-6,y2:H-B,class:'need'}));c.append(svg('text',{x:x(i)-4,y:T+4,'text-anchor':'end',class:'need-label'},'bends'));}
  for(const [key,cls] of [['ttfb50','ttfb'],['p50','p50'],['p95','p95'],['p99','p99']]){
    const p=steps.map((s,i)=>s[key]===null?null:`${x(i).toFixed(1)},${y(s[key]).toFixed(1)}`).filter(Boolean);
    if(p.length>1)c.append(svg('polyline',{points:p.join(' '),class:'lc-line '+cls}));
    steps.forEach((s,i)=>{if(s[key]!==null)c.append(svg('circle',{cx:x(i),cy:y(s[key]),r:3,class:'lc-dot '+cls},undefined));});
  }
  steps.forEach((s,i)=>c.append(svg('text',{x:x(i),y:H-8,'text-anchor':'middle',class:'tick'},s.c+'×')));
  return box('Latency vs parallel requests',c,legend([['p50','p50'],['p95','p95'],['p99','p99'],['ttfb','first byte p50']]));
}

/** Requests per second at each step, split by outcome. Flat tops mean queuing; colors mean errors. */
function throughputChart(steps,W){
  const H=170,L=40,R=14,T=16,B=28;
  const yMax=niceMax(Math.max(.1,...steps.map(s=>s.rps)));
  const slot=(W-L-R)/steps.length,bw=Math.min(46,slot*.6);
  const y=v=>H-B-(H-T-B)*v/yMax;
  const c=svg('svg',{viewBox:`0 0 ${W} ${H}`,class:'vr-chart lc-chart',role:'img','aria-label':'Requests per second at each step by outcome'});
  c.append(svg('line',{x1:L,x2:W-R,y1:H-B,y2:H-B,class:'axis'}));
  c.append(svg('text',{x:L-6,y:y(yMax)+4,'text-anchor':'end',class:'tick'},yMax<10?yMax.toFixed(1):Math.round(yMax)));
  steps.forEach((s,i)=>{
    const cx=L+slot*(i+.5);let base=0;
    for(const [k] of BUCKETS){
      const v=s.n?s.rps*s.codes[k]/s.n:0;if(!v)continue;
      c.append(svg('rect',{x:cx-bw/2,y:y(base+v),width:bw,height:Math.max(1,y(base)-y(base+v)),class:'lc-bar '+k}));base+=v;
    }
    c.append(svg('text',{x:cx,y:y(base)-5,'text-anchor':'middle',class:'val'},s.rps<10?s.rps.toFixed(1):Math.round(s.rps)));
    c.append(svg('text',{x:cx,y:H-8,'text-anchor':'middle',class:'tick'},s.c+'×'));
  });
  return box('Requests per second',c,legend(BUCKETS));
}

/** Every request over time (log scale), colored by outcome, steps shaded. Shows creep and stalls. */
function timelineChart(r,W){
  const H=190,L=48,R=14,T=12,B=26;
  const end=Math.max(1,...r.windows.map(w=>w.end),...r.samples.map(s=>s.t+s.ms));
  const msMax=Math.max(10,...r.samples.map(s=>s.ms));
  const lo=Math.log10(Math.max(1,Math.min(...r.samples.map(s=>s.ms||1)))),hi=Math.log10(msMax)*1.02;
  const x=t=>L+(W-L-R)*t/end;
  const y=v=>H-B-(H-T-B)*((Math.log10(Math.max(1,v))-lo)/Math.max(.3,hi-lo));
  const c=svg('svg',{viewBox:`0 0 ${W} ${H}`,class:'vr-chart lc-chart',role:'img','aria-label':'Each request duration over time'});
  r.windows.forEach((w,i)=>{
    c.append(svg('rect',{x:x(w.start),y:T,width:Math.max(1,x(w.end)-x(w.start)),height:H-T-B,class:i%2?'lc-band alt':'lc-band'}));
    if(x(w.end)-x(w.start)>18)c.append(svg('text',{x:(x(w.start)+x(w.end))/2,y:H-8,'text-anchor':'middle',class:'tick'},w.c+'×'));
  });
  for(const v of [10**lo,10**((lo+hi)/2),msMax])c.append(svg('text',{x:L-6,y:y(v)+4,'text-anchor':'end',class:'tick'},fmtMs(v)));
  const step=Math.max(1,Math.ceil(r.samples.length/3000));
  r.samples.forEach((s,i)=>{if(i%step===0)c.append(svg('circle',{cx:x(s.t+s.ms).toFixed(1),cy:y(s.ms).toFixed(1),r:2.2,class:'lc-pt '+bucket(s)}));});
  return box('Every request over time',c,el('p','Each dot is one request: when it finished and how long it took. A rising cloud inside one band is latency creep.','muted'));
}

function findings(flags){
  const ul=el('ul',undefined,'lc-flags');
  const mark={bad:'✗',warn:'!',info:'·',ok:'✓'};
  for(const f of flags){const li=el('li',undefined,'lc-flag '+f.level);li.append(el('b',mark[f.level]+' '+f.title),el('span',f.detail));ul.append(li);}
  return ul;
}

/** Render a report and its analysis into root. live=true while a run is still going. */
export function renderLoad(root,r,a,live=false){
  root.replaceChildren();
  if(!r.samples.length&&!r.probes.length){root.append(el('p',live?'Waiting for the first response…':'No requests in this report.','muted'));return;}
  const W=width(root);
  const ok=r.samples.filter(s=>bucket(s)==='ok').length;
  const peak=Math.max(0,...a.steps.map(s=>s.okRps));
  const stats=el('div',undefined,'vr-stats');
  for(const [v,label] of [[r.samples.length,'requests ('+ok+' ok)'],[peak<10?peak.toFixed(1):Math.round(peak),'peak ok req/s'],[a.knee?a.knee.at+'×':'—','latency bends at']]){const d=el('div');d.append(el('b',String(v)),el('span',label));stats.append(d);}
  root.append(el('p',(live?'Running · ':'')+r.target+' · '+r.mode+' · '+(r.env==='cli'?'terminal':'browser')+(r.stopped?' · stopped: '+r.stopped:''),'muted'),stats);
  if(!live)root.append(findings(a.flags));
  if(a.steps.length){root.append(latencyChart(a.steps,a.knee,W),throughputChart(a.steps,W));if(r.samples.length)root.append(timelineChart(r,W));}
  if(r.probes.length)root.append(box('Bad-input probes',table(['Probe','Expect','Got',''],r.probes.map(p=>[p.name,p.expect,p.err||String(p.status),p.verdict==='bad'?'✗':p.verdict==='warn'?'!':p.verdict==='ok'?'✓':'—']))));
}
