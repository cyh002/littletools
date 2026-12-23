import {$,el,status,copyWithFeedback,download,table} from '../ui.js?v=4';
import {dataRows,cellText} from './quick-core.js?v=3';
import {toCSV} from '../csv.js?v=3';
import {bindScratchSelect} from '../scratchpad.js?v=11';
import {numeric,integer,splitRows,shuffle,rankRows,fuzzyBest,allocate,optimize,balance,confusion,metrics} from './algorithms-core.js?v=2';

import {extraSamples,extraModes,extraDescriptions,buildExtra,renderExtra} from './algorithms-extra.js?v=2';

const samples={
 ...extraSamples,
 split:'name,region,score\nAlice,SG,82\nBob,MY,75\nCharlie,SG,91\nDavid,MY,67\nEmily,SG,88\nFrank,MY,72\nGrace,SG,95\nHenry,MY,83\nIrene,SG,79\nJack,MY,86',
 rank:'Option,Affordability,Quality,Convenience\nA,9,6,7\nB,5,10,8\nC,7,8,10\nD,8,7,5',
 fuzzy:'Name\nJohn Tan\nSarah Lim\nMichael Lee\nChris Wong\nDavid Chan',
 pref:'Person,First,Second,Third\nAlice,A,B,C\nBob,A,C,B\nCharlie,B,A,C\nDavid,C,B,A\nEmily,A,B,C\nFrank,B,C,A',
 budget:'Item,Cost,Value\nCoffee,30,9\nHeadphones,65,8\nBooks,20,7\nIngredients,40,8\nAccessories,25,4\nBoard game,35,6',
 groups:'Person,Skill\nAlice,95\nBob,85\nCharlie,80\nDavid,75\nEmily,70\nFrank,65\nGrace,60\nHenry,55\nIrene,50\nJack,45\nKevin,40\nLisa,35',
 eval:'Actual,Probability\n1,0.95\n0,0.82\n1,0.79\n0,0.62\n1,0.61\n1,0.48\n0,0.43\n1,0.34\n0,0.25\n0,0.09'
};
const fuzzySample='Name\nJon Tan\nSara Lim\nMichael Lee\nChristopher Wong\nDaniel Chan';
const modes={...extraModes,split:'Split & sample',rank:'Weighted ranking',fuzzy:'Fuzzy match',pref:'Preference allocation',budget:'Budget optimizer',groups:'Balanced groups',eval:'Classification'};
const descriptions={...extraDescriptions,split:'Adjust the ratio, seed and optional class column.',rank:'Change weights and directions to compare options.',fuzzy:'Slide the similarity threshold to review accepted matches.',pref:'Change capacities to see the best available allocation.',budget:'Change the limit and require or exclude individual items.',groups:'Change group count or seed to compare team balance.',eval:'Move the threshold to see the confusion matrix and metrics change.'};
// Discovery illustrations are static, illustrative examples, never computed user results.
const catalog={
 split:['Divide a list randomly','Split 10 records into 7 and 3.','random sample shuffle train test dataset percentage'],
 rank:['Rank my options','Compare job offers by salary and flexibility.','best option compare decision score criteria weight job laptop'],
 fuzzy:['Match similar entries','Connect John Tan with Jon Tan.','duplicate names spelling reconcile records approximate'],
 pref:['Give people their preferred choices','Assign students to projects with limited slots.','assignment capacity matching school choices preferences'],
 budget:['Get more value from my budget','Choose the best items without overspending.','money shopping knapsack cost purchase optimize best option'],
 groups:['Create balanced teams','Divide players into teams with similar skill.','group generator random fair skill players teams'],
 eval:['Check how accurate predictions are','Compare spam predictions with actual results.','classification model AI ML precision recall confusion matrix probability'],
 availability:['Find a time to meet','Overlap everyone’s free time.','calendar schedule meeting availability time overlap'],
 proportional:['Divide resources proportionally','Split 100 units according to contributions.','money allocation shares bonus ratio percentage distribute'],
 expense:['Settle shared expenses','Find who owes whom after a trip.','money bills split debt friends holiday reimbursement'],
 voting:['Choose a winner from preferences','Rank group choices for dinner.','election ballot ranked vote preference decision'],
 monte:['Estimate possible outcomes','Estimate the chance a trip exceeds a budget.','random probability risk simulation uncertainty forecast money'],
 outlier:['Find unusual data','Spot an unusually slow request.','anomaly statistics extreme unusual transaction data'],
 ab:['Compare two experiments','Compare sign-up rates and plan sample size.','experiment conversion statistical significance hypothesis sample size website']
};
const cardOrder=['split','rank','fuzzy','pref','budget','groups','eval','availability','proportional','expense','voting','monte','outlier','ab'];
const rect=(x,y,w,h,c='neutral')=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="3" class="'+c+'"/>';
const label=(x,y,s,cls='')=>'<text x="'+x+'" y="'+y+'" class="'+cls+'" text-anchor="middle">'+s+'</text>';
const line=(x,y,X,Y)=>'<path class="link" d="M'+x+' '+y+' L'+X+' '+Y+'"/>';
const arrow=()=>'<path class="link" d="M106 52 H132 m-5 -5 l5 5 -5 5"/>';
const dots=(x,y,count,c='neutral',step=10)=>Array.from({length:count},(_,i)=>rect(x+i*step,y,7,13,c)).join('');
const bars=(x,y,arr)=>arr.map(([s,v,c],i)=>label(x+8,y+i*19+9,s,'small')+rect(x+20,y+i*19,v,12,c)).join('');
const resultPart=s=>'<g class="out">'+s+'</g>';
const demos={
 split:()=>label(51,20,'10 records')+dots(10,33,10,'neutral',9)+arrow()+resultPart(label(178,20,'7 / 3 split','em')+dots(143,31,7,'a')+dots(143,57,3,'b')+label(177,85,'70% / 30%')),
 rank:()=>label(51,18,'Salary + flexibility')+bars(9,28,[['A',38,'neutral'],['B',57,'neutral'],['C',47,'neutral']])+arrow()+resultPart(label(182,18,'Ranked','em')+bars(138,28,[['B',63,'a'],['C',45,'b'],['A',28,'neutral']])),
 fuzzy:()=>label(48,18,'List A')+label(190,18,'List B')+['John Tan','Sarah Lim','David Lee'].map((s,i)=>label(48,36+i*25,s)).join('')+resultPart(['Sara Lim','Jon Tan','David Lee'].map((s,i)=>label(190,36+i*25,s)).join('')+line(83,32,153,57)+line(83,57,153,32)+line(83,82,153,82)),
 pref:()=>label(51,16,'First choices')+['Ana → A','Ben → A','Cal → B'].map((s,i)=>label(48,35+i*24,s)).join('')+arrow()+resultPart(label(181,16,'1 slot each','em')+['A: Ana','B: Cal','C: Ben'].map((s,i)=>rect(144,22+i*24,75,19,i===2?'b':'a')+label(181,36+i*24,s)).join('')),
 budget:()=>label(48,15,'Cost / value')+['A $40 / 9','B $30 / 8','C $20 / 7','D $35 / 1'].map((s,i)=>label(49,32+i*17,s,'small')).join('')+arrow()+resultPart(label(183,16,'$100 budget','em')+rect(144,24,77,49,'a')+label(183,44,'A + B + C')+label(183,59,'$90 · value 24')+label(183,89,'Best value')),
 groups:()=>label(51,18,'Mixed skills')+['9','8','5','4','3','1'].map((s,i)=>rect(14+(i%3)*27,26+Math.floor(i/3)*27,23,21,'outline')+label(25+(i%3)*27,41+Math.floor(i/3)*27,s)).join('')+arrow()+resultPart(label(181,18,'Equal totals','em')+rect(142,27,79,25,'outline')+label(181,44,'9 + 5 + 1 = 15')+rect(142,58,79,25,'outline')+label(181,75,'8 + 4 + 3 = 15')+label(181,95,'Same score')),
 eval:()=>label(50,16,'Actual / predicted')+['Spam / Spam','OK / OK','Spam / OK'].map((s,i)=>label(53,37+i*23,s,'small')).join('')+arrow()+resultPart(label(182,17,'2 of 3 correct','em')+rect(144,29,75,14,'outline')+rect(144,29,50,14,'a')+label(181,64,'✓ 2 correct')+label(181,83,'× 1 missed')),
 availability:()=>label(51,15,'Free times')+label(13,37,'A')+rect(26,26,68,13,'a')+label(13,59,'B')+rect(44,48,57,13,'b')+label(13,81,'C')+rect(39,70,44,13,'neutral')+arrow()+resultPart(label(180,17,'Overlap','em')+rect(141,44,85,15,'outline')+rect(159,44,37,15,'a')+label(178,77,'All free')),
 proportional:()=>label(51,16,'Contributions')+bars(9,27,[['A',60,'neutral'],['B',36,'neutral'],['C',24,'neutral']])+arrow()+resultPart(label(181,16,'100 units','em')+bars(138,27,[['A',60,'a'],['B',36,'b'],['C',24,'neutral']])+label(182,95,'50 / 30 / 20')),
 expense:()=>label(51,17,'Paid')+['Ana $60','Ben $0','Cal $30'].map((s,i)=>label(51,37+i*23,s)).join('')+arrow()+resultPart(label(181,18,'Settle up','em')+label(181,36,'Ben')+line(181,42,181,66)+line(181,66,176,61)+line(181,66,186,61)+label(198,56,'$30')+label(181,80,'Ana')+label(181,98,'$30 each')),
 voting:()=>label(51,17,'Ranked ballots')+['A › B › C','B › A › C','A › C › B'].map((s,i)=>label(51,36+i*24,s)).join('')+arrow()+resultPart(label(181,17,'Ranked result','em')+bars(137,29,[['A',63,'a'],['B',43,'b'],['C',24,'neutral']])+label(182,96,'A wins')),
 monte:()=>label(51,17,'Possible costs')+['Flight $150–400','Hotel $80–180','Meals $40–100'].map((s,i)=>label(51,36+i*23,s,'small')).join('')+arrow()+resultPart(label(181,17,'Simulated totals','em')+[8,16,33,48,42,24,12,5].map((v,i)=>rect(141+i*10,77-v,8,v,i>5?'c':'a')).join('')+line(200,23,200,79)+label(181,95,'Over budget?')),
 outlier:()=>label(51,18,'Request times')+[18,24,25,28,30,68].map((v,i)=>rect(10+i*15,77-v*.75,10,v*.75,'neutral')).join('')+arrow()+resultPart(label(182,18,'Unusual value','em')+[18,24,25,28,30,68].map((v,i)=>rect(140+i*15,77-v*.75,10,v*.75,i===5?'c':'a')).join('')+label(182,95,'68 ms flagged')),
 ab:()=>label(51,17,'Sign-up rates')+label(30,37,'A 10%')+rect(13,43,34,28,'neutral')+label(75,37,'B 13%')+rect(58,43,34,37,'a')+arrow()+resultPart(label(181,17,'Compare rates','em')+label(181,40,'+3 percentage points')+label(181,61,'Is it real?')+label(181,81,'Check uncertainty'))
};
function filterGallery(){
 const tokens=$('al-search').value.toLowerCase().trim().split(/\s+/).filter(Boolean);let visible=0;
 for(const card of $('al-gallery').children){const key=card.dataset.mode;const hay=[modes[key],...catalog[key]].join(' ').toLowerCase();card.hidden=!tokens.every(t=>hay.includes(t));if(!card.hidden)visible++;}
 $('al-empty').hidden=visible!==0;
}
function openAlgorithm(key){
 $('al-directory').hidden=true;$('al-workspace').hidden=false;
 $('al-title').textContent=catalog[key][0]+' · '+modes[key];$('al-purpose').textContent=catalog[key][1];
 choose(key);$('al-title').focus();
}
function backToGallery(){
 clearTimeout(timer);fileGeneration++;$('al-workspace').hidden=true;$('al-directory').hidden=false;
 const card=$('al-gallery').querySelector('[data-mode="'+mode+'"]');if(card&&!card.hidden)card.focus();else $('al-search').focus();
}
function initGallery(){
 for(const key of cardOrder){const [goal,example]=catalog[key];const b=el('button',undefined,'al-card');b.type='button';b.dataset.mode=key;
 const picture=el('div');picture.innerHTML='<svg class="al-demo" viewBox="0 0 240 104" aria-hidden="true" focusable="false">'+demos[key]()+'</svg>';
 b.append(picture.firstElementChild,el('span',goal,'al-card-title'),el('span',modes[key],'al-card-name'),el('span',example,'al-card-example'));b.onclick=()=>openAlgorithm(key);$('al-gallery').append(b);}
 $('al-search').oninput=filterGallery;$('al-back').onclick=backToGallery;
 filterGallery();
}

const state={};let mode='split',data=null,other=null,signature='',timer=0,outputs=[],fuzzyCache=null,fileGeneration=0;
const root=()=> $('al-controls'), result=()=> $('al-results');
const settings=()=>state[mode].settings;
const val=(key,fallback)=>settings()[key]??fallback;
function set(key,value,redraw=true){settings()[key]=value;if(redraw)render();}
function text(v){return cellText(v);}
function string(v){if(v===null||typeof v==='object')return JSON.stringify(v);return String(v??'');}
function fmt(n){return n===null?'—':Number.isFinite(n)?Number(n.toFixed(4)).toLocaleString(undefined,{maximumFractionDigits:4}):'—';}
function pct(n){return n===null?'—':(n*100).toFixed(1)+'%';}
function control(label,node,parent=root()){const l=el('label',label);l.append(node);parent.append(l);return node;}
function select(label,key,options,def,parent=root(),callback=render){
  const n=el('select');for(const [v,t] of options)n.add(new Option(t,String(v)));
  const current=String(val(key,def));n.value=options.some(o=>String(o[0])===current)?current:String(def);settings()[key]=n.value;
  n.onchange=()=>{set(key,n.value,false);callback();};return control(label,n,parent);
}
function input(label,key,def,{type='number',min,max,step,parent=root()}={}){
  const n=el('input');n.type=type;n.value=val(key,def);settings()[key]=n.value;
  if(min!==undefined)n.min=min;if(max!==undefined)n.max=max;if(step!==undefined)n.step=step;
  if(type==='text'){n.maxLength=128;n.spellcheck=false;}
  n.oninput=()=>set(key,n.value);return control(label,n,parent);
}
function range(label,key,def,min,max,step=1,parent=root()){
  const n=el('input'),l=el('label'),head=el('span',undefined,'al-range-label'),out=el('output');
  n.type='range';n.min=min;n.max=max;n.step=step;n.value=val(key,def);settings()[key]=Number(n.value);out.textContent=n.value;
  head.append(el('span',label),out);l.append(head,n);parent.append(l);
  n.oninput=()=>{out.textContent=n.value;set(key,Number(n.value));};return n;
}
function action(label,fn,parent=root()){const b=el('button',label,'secondary small');b.type='button';b.onclick=fn;parent.append(b);return b;}
function row(){const r=el('div',undefined,'row al-fields');root().append(r);return r;}
function columns(d=data){return d.columns.map((c,i)=>[i,c]);}
function col(label,key,def,d=data,parent=root(),callback=render){return select(label,key,columns(d),Math.min(def,d.columns.length-1),parent,callback);}
function idx(k,def=0){return Number(val(k,def));}
function labelValues(){const a=data.rows.map(r=>string(r[idx('actual')]));if(val('kind','probability')==='labels')a.push(...data.rows.map(r=>string(r[idx('predicted',1)])));return [...new Set(a)];}
function uniqueChoices(){return [...new Set(data.rows.flatMap(r=>r.slice(1).filter(v=>v!==null&&String(v).trim()).map(string)))];}
function reseed(){set('seed',String(crypto.getRandomValues(new Uint32Array(1))[0]),false);rebuild();}
function rebuild(){try{buildControls();render();}catch(e){result().replaceChildren();status('al-status',e.message,true);}}
function extraContext(){return {data,root,result,settings,val,set,string,fmt,pct,control,select,input,range,action,row,columns,col,idx,rebuild,reseed,statGrid,bar,section};}
function buildControls(){
  root().replaceChildren();if(!data)return;
  $('al-source').hidden=mode==='eval'&&val('kind','probability')==='counts';
  if(Object.hasOwn(extraModes,mode)){buildExtra(mode,extraContext());return;}
  switch(mode){
    case 'split': {
      select('Operation','operation',[['split','Split A / B'],['sample','Random sample'],['shuffle','Shuffle']], 'split',root(),rebuild);
      if(val('operation','split')!=='shuffle')range(val('operation','split')==='sample'?'Sample %':'Dataset A %','ratio',70,0,100);
      const r=row();input('Seed','seed','42',{type:'text',parent:r});action('Reseed',reseed,r);
      if(val('operation','split')!=='shuffle')select('Stratify by','strata',[[-1,'None'],...columns()],-1);
      break;
    }
    case 'rank': {
      col('Option label','label',0,data,root(),rebuild);
      select('Scale','scale',[['normalized','Normalize each criterion (0–1)'],['raw','Raw weighted score']],'normalized');
      const others=columns().filter(([i])=>i!==idx('label'));if(others.length>20)throw Error('Ranking supports up to 20 criteria.');
      for(const [i,c] of others){const r=el('div',undefined,'al-weight');root().append(r);
        const isNumeric=data.rows.every(x=>x[i]!==null&&String(x[i]).trim()!==''&&Number.isFinite(Number(x[i])));
        range(c,'weight'+i,isNumeric?50:0,0,100,1,r);select('Direction','direction'+i,[['max','Higher is better'],['min','Lower is better']],'max',r);
      }break;
    }
    case 'fuzzy':col('List A column','a',0);col('List B column','b',0,other);range('Minimum similarity %','threshold',75,0,100);break;
    case 'pref':{
      if(data.columns.length<2||data.rows.length>100||data.columns.length>31)throw Error('Use person + ordered choices, up to 100 people and 30 preference columns.');
      const opts=uniqueChoices();if(opts.length>30)throw Error('Limit: 30 distinct choices.');
      root().append(el('h3','Capacity per choice'));
      const grid=el('div',undefined,'al-grid');root().append(grid);
      for(const c of opts)input(c,'capacity:'+c,Math.ceil(data.rows.length/Math.max(1,opts.length)),{min:0,max:100,step:1,parent:grid});
      break;
    }
    case 'budget':{
      col('Item','label',0,data,root(),rebuild);const r=row();col('Cost','cost',1,data,r,rebuild);col('Value','value',2,data,r);
      const costs=data.rows.map(x=>Number(x[idx('cost',1)]));const max=Math.min(1e9,Math.max(1,Math.ceil(costs.reduce((s,c)=>s+(Number.isFinite(c)&&c>0?c:0),0))));
      const n=input('Budget','budget',Math.round(max*.5*100)/100,{min:0,max:1e9,step:.01});const slider=el('input');slider.type='range';slider.min=0;slider.max=Math.max(max,Number(n.value)||0);slider.step=.01;slider.value=n.value;slider.setAttribute('aria-label','Adjust budget');n.addEventListener('input',()=>{slider.max=Math.max(max,Number(n.value)||0);slider.value=n.value;});slider.oninput=()=>{n.value=slider.value;set('budget',slider.value);};root().append(slider);
      const details=el('details',undefined,'al-details');details.append(el('summary','Require / exclude items'));root().append(details);
      details.open=Boolean(val('locksOpen',false));details.ontoggle=()=>set('locksOpen',details.open,false);
      const list=el('div',undefined,'al-item-list');details.append(list);
      data.rows.forEach((r,i)=>{const line=el('div',undefined,'al-item'),label=el('span',text(r[idx('label')]));line.append(label);
        const s=el('select');s.setAttribute('aria-label','Selection for '+text(r[idx('label')]));for(const [v,t] of [['auto','Auto'],['include','Require'],['exclude','Exclude']])s.add(new Option(t,v));s.value=val('item:'+i,'auto');s.onchange=()=>set('item:'+i,s.value);line.append(s);list.append(line);});
      break;
    }
    case 'groups':{
      col('Participant','label',0);select('Method','method',[['balanced','Balance numeric scores'],['random','Random equal-size groups']],'balanced',root(),rebuild);
      if(val('method','balanced')==='balanced')col('Score','score',1);
      range('Number of groups','count',3,2,Math.max(2,Math.min(20,data.rows.length)));const r=row();input('Seed','seed','42',{type:'text',parent:r});action('Reseed',reseed,r);break;
    }
    case 'eval':{
      select('Input type','kind',[['probability','Labels + probabilities'],['labels','Actual + predicted labels'],['counts','Manual TP / FP / FN / TN']],'probability',root(),()=>{signature='';load();});
      if(val('kind','probability')==='counts'){
        const grid=el('div',undefined,'al-grid');root().append(grid);
        for(const [key,n,v] of [['tp','True positive',85],['fn','False negative',10],['fp','False positive',15],['tn','True negative',90]])input(n,key,v,{min:0,max:1e9,step:1,parent:grid});
      }else{
        col('Actual label','actual',0,data,root(),()=>{delete settings().positive;rebuild();});
        col(val('kind','probability')==='labels'?'Predicted label':'Probability of positive','predicted',1,data,root(),val('kind','probability')==='labels'?rebuild:render);
        const labels=labelValues();
        if(labels.length>2)root().append(el('p','Choose columns containing binary labels.','muted'));
        if(labels.length&&labels.length<=2)select('Positive label','positive',labels.map(x=>[x,x]),labels.includes('1')?'1':labels[0]);
        if(val('kind','probability')==='probability')range('Threshold %','threshold',50,0,100);
      }break;
    }
  }
}
function statGrid(entries,parent=result()){
  const g=el('div',undefined,'al-grid al-stats');for(const [name,value] of entries){const tile=el('div',undefined,'al-tile');tile.append(el('span',name,'muted'),el('strong',String(value)));g.append(tile);}parent.append(g);return g;
}
function bar(label,value,max,display,parent=result(),tone=''){
  const r=el('div',undefined,'al-bar '+tone),h=el('div',undefined,'al-range-label'),p=el('progress');
  h.append(el('span',label),el('strong',display));p.max=Math.max(max,1e-12);p.value=Math.max(0,Math.min(p.max,value));p.setAttribute('aria-label',label);r.append(h,p);parent.append(r);
}
function section(label,cols,rows,name='results',parent=result(),preview=true){
  const h=el('div',undefined,'panel-head'),heading=el('h3',label),actions=el('div',undefined,'actions tight');
  h.append(heading,actions);parent.append(h);
  const csv=()=>toCSV([cols,...rows.map(r=>r.map(v=>v!==null&&typeof v==='object'?JSON.stringify(v):v))]);
  action('Copy CSV',()=>copyWithFeedback(actions.firstElementChild,csv()),actions);
  action('Download',()=>download(name+'.csv','\uFEFF'+csv(),'text/csv;charset=utf-8'),actions);
  if(!preview)return;
  const wrap=el('div',undefined,'table-wrap');wrap.append(table(cols,rows.slice(0,100).map(r=>r.map(v=>{const t=text(v);return t.length>300?t.slice(0,300)+'…':t;}))));parent.append(wrap);
  if(rows.length>100)parent.append(el('p','Showing 100 of '+rows.length+' rows · exports include all.','muted'));
  outputs.push({name,cols,rows});
}
function probabilityChart(scores,actual,threshold){
  const wrap=el('div',undefined,'al-chart'),header=el('div',undefined,'panel-head');header.append(el('h3','Probability distribution'),el('span','Threshold '+pct(threshold),'muted'));wrap.append(header);
  const svg=(tag,attrs)=>{const n=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))n.setAttribute(k,String(v));return n;};
  const chart=svg('svg',{viewBox:'0 0 320 112',role:'img','aria-label':'Histogram of actual positive and negative probabilities, threshold '+pct(threshold)});
  const bins=Array.from({length:10},()=>[0,0]);scores.forEach((p,i)=>bins[Math.min(9,Math.floor(p*10))][actual[i]]++);
  const max=Math.max(1,...bins.flat());for(const [i,b] of bins.entries()){for(let j=0;j<2;j++){const h=72*b[j]/max;chart.append(svg('rect',{x:12+i*29+j*13,y:83-h,width:11,height:h,rx:2,fill:j?'#8fb5a0':'#e8946b'}));}}
  chart.append(svg('line',{x1:12+290*threshold,x2:12+290*threshold,y1:5,y2:87,stroke:'#f0c419','stroke-width':2,'stroke-dasharray':'3 3'}));
  for(const [x,t] of [[12,'0%'],[157,'50%'],[302,'100%']]){const label=svg('text',{x,y:102,'text-anchor':x===12?'start':x===302?'end':'middle',fill:'currentColor','font-size':10});label.textContent=t;chart.append(label);}
  const legend=el('div',undefined,'al-chart-legend');legend.append(el('span','● Actual positive','positive'),el('span','● Actual negative','negative'),el('span','┆ Threshold','threshold'));wrap.append(chart,legend);return wrap;
}
function render(){
  result().replaceChildren();outputs=[];if(!data)return;
  try{
    const rows=data.rows,cols=data.columns;if(!rows.length&&!(mode==='eval'&&val('kind','probability')==='counts'))throw Error('Add at least one data row.');
    if(Object.hasOwn(extraModes,mode))renderExtra(mode,extraContext());
    else switch(mode){
      case 'split':{
        const op=val('operation','split'),ratio=val('ratio',70),seed=val('seed','42'),strata=idx('strata',-1);
        const [a,b]=op==='shuffle'?[shuffle(rows,seed),[]]:splitRows(rows,ratio,seed,strata);
        statGrid([[op==='split'?'Dataset A':'Output',a.length],[op==='split'?'Dataset B':'Remaining',op==='shuffle'?0:b.length],['Input rows',rows.length]]);
        bar(op==='split'?'A / total':'Output / total',a.length,rows.length,pct(a.length/rows.length));
        if(strata>=0&&op!=='shuffle'){
          const counts=new Map();for(const r of rows){const k=string(r[strata]);if(!counts.has(k))counts.set(k,[0,0]);}
          for(const r of a)counts.get(string(r[strata]))[0]++;for(const r of b)counts.get(string(r[strata]))[1]++;
          const details=el('details',undefined,'al-details');details.append(el('summary','Class distribution'));result().append(details);
          const wrap=el('div',undefined,'table-wrap');wrap.append(table([cols[strata],'A','B'],[...counts].slice(0,100).map(([k,v])=>[k,...v])));details.append(wrap);
        }
        section(op==='split'?'Dataset A':'Output',cols,a,'dataset-a');if(op==='split')section('Dataset B',cols,b,'dataset-b');break;
      }
      case 'rank':{
        const criteria=columns().filter(([i])=>i!==idx('label')&&Number(val('weight'+i,0))>0).map(([i])=>({index:i,weight:Number(val('weight'+i,0)),minimize:val('direction'+i,'max')==='min'}));
        const normalized=val('scale','normalized')==='normalized',ranked=rankRows(rows,criteria,normalized);
        statGrid([['Top option',text(ranked[0].row[idx('label')])],['Score',normalized?pct(ranked[0].score):fmt(ranked[0].score)]]);
        const min=normalized?0:ranked.reduce((s,r)=>Math.min(s,r.score),0),max=normalized?1:ranked.reduce((s,r)=>Math.max(s,r.score),0);
        for(const r of ranked.slice(0,10))bar(text(r.row[idx('label')]),r.score-min,max-min,normalized?pct(r.score):fmt(r.score));
        section('Ranking',['Rank','Score',...cols],ranked.map((r,i)=>[i+1,r.score,...r.row]),'ranking');break;
      }
      case 'fuzzy':{
        const a=rows.map(r=>string(r[idx('a')])),b=other.rows.map(r=>string(r[idx('b')]));if(a.some(x=>!x.trim()))throw Error('List A contains blank values.');
        const key=JSON.stringify([a,b]);if(fuzzyCache?.key!==key)fuzzyCache={key,rows:fuzzyBest(a,b)};
        const threshold=val('threshold',75)/100,r=fuzzyCache.rows,accepted=r.filter(x=>x.score!==null&&x.score>=threshold);
        statGrid([['Matched',accepted.length],['Unmatched',r.length-accepted.length]]);bar('Coverage',accepted.length,r.length,pct(accepted.length/r.length));
        section('Best matches',['Original','Best match','Similarity','Accepted'],r.map(x=>[x.original,x.match,x.score,x.score!==null&&x.score>=threshold?'Yes':'No']),'matches');
        result().append(el('p','Independent best matches; multiple rows may match the same target.','muted'));break;
      }
      case 'pref':{
        const choices=uniqueChoices(),caps=new Map(choices.map(c=>[c,val('capacity:'+c,0)]));
        const p=rows.map(r=>r.slice(1).map(v=>v===null?'':string(v))),a=allocate(p,caps),assigned=a.filter(x=>x.rank!==null).length,first=a.filter(x=>x.rank===1).length;
        statGrid([['Assigned',assigned+'/'+rows.length],['First choice',first],['Unassigned',rows.length-assigned]]);
        for(const c of choices){const used=a.filter(x=>x.choice===c).length;bar(c,used,Number(caps.get(c)),used+' / '+caps.get(c));}
        section('Assignments',[...cols,'Assigned option','Preference rank'],rows.map((r,i)=>[...r,a[i].choice,a[i].rank]),'allocation');
        result().append(el('p','Exact maximum coverage, then minimum total preference rank. Ties use input order.','muted'));break;
      }
      case 'budget':{
        const budget=numeric(val('budget',0),'Budget'),items=rows.map((r,i)=>({cost:r[idx('cost',1)],value:r[idx('value',2)],mode:val('item:'+i,'auto')})),o=optimize(items,budget);
        statGrid([['Used',fmt(o.cost)],['Remaining',fmt(budget-o.cost)],['Total value',fmt(o.value)]]);bar('Budget used',o.cost,budget,budget?pct(o.cost/budget):'0%');
        section('Selected items',cols,rows.filter((_,i)=>o.chosen.has(i)),'selection');break;
      }
      case 'groups':{
        const balanced=val('method','balanced')==='balanced',scores=rows.map(r=>balanced?r[idx('score',1)]:0),g=balance(rows,scores,val('count',3),val('seed','42'),balanced);
        const spread=Math.max(...g.map(x=>x.total))-Math.min(...g.map(x=>x.total));
        statGrid([['Participants',rows.length],['Groups',g.length],...(balanced?[['Score spread',fmt(spread)]]:[])]);
        const max=balanced?Math.max(...g.map(x=>Math.abs(x.total)),1):Math.max(...g.map(x=>x.members.length));
        g.forEach((x,i)=>{const box=el('div',undefined,'al-group');result().append(box);bar('Group '+(i+1),balanced?Math.abs(x.total):x.members.length,max,x.members.length+' people'+(balanced?' · '+fmt(x.total):''),box);const names=el('div',undefined,'al-chips');for(const r of x.members.slice(0,30))names.append(el('span',text(r[idx('label')])));if(x.members.length>30)names.append(el('span','+'+(x.members.length-30)));box.append(names);});
        section('Groups',['Group',...cols],g.flatMap((x,i)=>x.members.map(r=>[i+1,...r])),'groups');
        if(balanced)result().append(el('p','Equal-size greedy heuristic; not guaranteed globally optimal.','muted'));break;
      }
      case 'eval':{
        const kind=val('kind','probability');let m,chart=null;
        if(kind==='counts')m=metrics(...['tp','fp','fn','tn'].map(k=>val(k,{tp:85,fp:15,fn:10,tn:90}[k])));
        else{
          const positive=val('positive','1'),actual=rows.map(r=>string(r[idx('actual')])===positive?1:0),threshold=val('threshold',50)/100;
          const labels=new Set(rows.map(r=>string(r[idx('actual')])));if(labels.size>2||[...labels].some(x=>!x.trim()||x==='null'))throw Error('Actual labels must be nonempty and binary.');
          if(kind==='labels'){const predicted=rows.map(r=>string(r[idx('predicted',1)]));const all=new Set([...labels,...predicted]);if(all.size>2||[...all].some(x=>!x.trim()||x==='null'))throw Error('Actual and predicted labels must share the same binary vocabulary.');m=confusion(actual,predicted.map(x=>x===positive?1:0),.5);}
          else{
            const scores=rows.map(r=>numeric(r[idx('predicted',1)],'Probability'));m=confusion(actual,scores,threshold);
            chart=probabilityChart(scores,actual,threshold);
          }
        }
        const matrix=el('table',undefined,'al-matrix');matrix.append(table(['Actual ↓ / predicted →','Positive','Negative'],[['Positive',m.tp,m.fn],['Negative',m.fp,m.tn]]).tHead);const body=el('tbody');for(const [i,vals] of [['Positive',m.tp,m.fn],['Negative',m.fp,m.tn]].entries()){const tr=el('tr');for(const [j,v] of vals.entries()){const cell=el(j===0?'th':'td',String(v));if(j===1||j===2)cell.className=j===i+1?'positive':'negative';tr.append(cell);}body.append(tr);}matrix.append(body);result().append(matrix);
        const measures=[['Accuracy',m.accuracy],['Precision',m.precision],['Recall',m.recall],['F1',m.f1],['Specificity',m.specificity],['Balanced accuracy',m.balancedAccuracy]];
        statGrid(measures.map(([k,v])=>[k,pct(v)]));
        if(chart)result().append(chart);
        section('Export metrics',['Metric','Value'],[['TP',m.tp],['FP',m.fp],['FN',m.fn],['TN',m.tn],...measures],'classification',result(),false);break;
      }
    }
    status('al-status',mode==='eval'&&val('kind','probability')==='counts'?'Manual counts · live':rows.length.toLocaleString()+' input rows · live');
  }catch(e){result().replaceChildren();outputs=[];status('al-status',e.message,true);}
}
function load(){
  clearTimeout(timer);result().replaceChildren();outputs=[];
  try{
    data=mode==='eval'&&val('kind','probability')==='counts'?{columns:['Actual','Probability'],rows:[]}:dataRows($('al-input').value);other=mode==='fuzzy'?dataRows($('al-other').value):null;
    if(mode==='budget'&&data.rows.length>24)throw Error('Budget limit: 24 items.');
    if(mode==='rank'&&data.rows.length>1000)throw Error('Ranking limit: 1,000 rows.');
    if(mode==='groups'&&data.rows.length>1000)throw Error('Groups limit: 1,000 participants.');
    const s=JSON.stringify([mode,data.columns,other?.columns,mode==='pref'?uniqueChoices():null,mode==='budget'?data.rows:mode==='groups'?data.rows.length:null,mode==='eval'?labelValues():null,Object.hasOwn(extraModes,mode)?data.rows:null]);
    if(s!==signature){signature=s;buildControls();}
    render();
  }catch(e){data=null;signature='';root().replaceChildren();status('al-status',e.message,true);}
}
function changed(){
  fileGeneration++;state[mode].raw=$('al-input').value;state[mode].other=$('al-other').value;
  if(mode==='budget')for(const k of Object.keys(settings()))if(k.startsWith('item:'))delete settings()[k];
  clearTimeout(timer);result().replaceChildren();data=null;outputs=[];status('al-status','Updating…');timer=setTimeout(load,180);
}
function choose(next,reset=false){
  clearTimeout(timer);fileGeneration++;mode=next;data=null;signature='';fuzzyCache=null;
  if(reset||!state[mode])state[mode]={raw:samples[mode],other:fuzzySample,settings:{}};
  $('al-input').value=state[mode].raw;$('al-other').value=state[mode].other;
  $('al-source').hidden=false;$('al-other-box').hidden=mode!=='fuzzy';$('al-description').textContent=descriptions[mode];load();
}
export function init(){
  initGallery();
  $('al-example').onclick=()=>choose(mode,true);
  $('al-clear').onclick=()=>{$('al-input').value='';$('al-other').value='';changed();};
  $('al-input').oninput=changed;$('al-other').oninput=changed;
  bindScratchSelect($('al-from'),b=>{$('al-input').value=b.body;changed();status('al-status','Loaded '+b.label+' from Scratchpad');});
  $('al-file').onchange=async e=>{const file=e.target.files[0];e.target.value='';if(!file)return;const gen=++fileGeneration;if(file.size>1024*1024){status('al-status','File exceeds 1 MiB.',true);return;}try{const raw=await file.text();if(gen!==fileGeneration)return;$('al-input').value=raw;changed();}catch(err){if(gen===fileGeneration)status('al-status',err.message,true);}};
}

