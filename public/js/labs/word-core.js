export const LIMIT=50000;
const stop=new Set('a an the to of in on at for from with by and or is am are was were be been being it its this these those that as i me my we our you your he she they their them'.split(' '));
const logic=new Set('not never no unless except must should only without if because therefore however but cannot'.split(' '));
const filler='you know|i mean|kind of|sort of|in terms of|what i am trying to understand is|basically|actually|essentially|literally|um|uh|erm|uhm|right|like|so|okay|i think'.split('|');
const ai="it’s important to note|it's important to note|in today's landscape|in today’s landscape|delve into|a testament to|furthermore|moreover|unlock|seamless|leverage|ultimately|let’s dive in|let's dive in".split('|');
export const normalize=s=>s.toLowerCase().replace(/’/g,"'");
export function tokenize(s){return Array.from(s.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu),m=>({text:m[0],key:normalize(m[0]),start:m.index,end:m.index+m[0].length}));}
function dictionary(phrases){const d=new Map();for(const phrase of phrases){const a=tokenize(phrase).map(t=>t.key);if(!a.length||a.length>12)continue;const list=d.get(a[0])||[];list.push(a);d.set(a[0],list);}for(const a of d.values())a.sort((x,y)=>y.length-x.length);return d;}
function hits(s,tokens,phrases){const dict=dictionary(phrases),out=[];for(let i=0;i<tokens.length;i++){for(const p of dict.get(tokens[i].key)||[]){if(p.every((w,j)=>tokens[i+j]?.key===w&&(j===0||/^\s+$/.test(s.slice(tokens[i+j-1].end,tokens[i+j].start))))){out.push({start:tokens[i].start,end:tokens[i+p.length-1].end,key:p.join(' '),first:i,length:p.length});i+=p.length-1;break;}}}return out;}
const rank=m=>[...m].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0]));
function count(items){const m=new Map();for(const x of items)m.set(x,(m.get(x)||0)+1);return rank(m);}
export function analyze(s,custom=[]){if(s.length>LIMIT)throw Error('Text exceeds 50,000 UTF-16 units.');const tokens=tokenize(s),fillers=hits(s,tokens,[...filler,...custom]),aiHits=hits(s,tokens,ai);
const words=tokens.length,frequency=count(tokens.filter(t=>!stop.has(t.key)).map(t=>t.key)),phrases=new Map();
for(let i=0;i<words;i++)for(let n=2;n<=5&&i+n<=words;n++){const a=tokens.slice(i,i+n);if(!/^\s+$/.test(s.slice(a[n-2].end,a[n-1].start)))break;if(a.every(t=>stop.has(t.key)))continue;const k=a.map(t=>t.key).join(' ');phrases.set(k,(phrases.get(k)||0)+1);}
return {tokens,words,characters:[...s].length,unique:new Set(tokens.map(t=>t.key)).size,allFrequency:count(tokens.map(t=>t.key)),fillers,aiHits,frequency,phrases:rank(phrases).filter(x=>x[1]>1),fillerFrequency:count(fillers.map(h=>h.key)),aiFrequency:count(aiHits.map(h=>h.key))};}
export function role(t){return logic.has(t.key)?'logic':stop.has(t.key)?'muted':/^\p{N}/u.test(t.key)?'number':'content';}
export function transform(s,op,find='',replacement=''){switch(op){
case 'deai':return s.replace(/\s*—\s*/g,', ').replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/\*\*([^*\n]+)\*\*/g,'$1').replace(/\n{3,}/g,'\n\n');
case 'quotes':return s.replace(/[“”]/g,'"').replace(/[‘’]/g,"'");
case 'bold':return s.replace(/\*\*([^*\n]+)\*\*/g,'$1');
case 'blanklines':return s.replace(/\n{3,}/g,'\n\n');
case 'dashes':return s.replace(/\s*—\s*/g,', ');
case 'lower':return s.toLowerCase();case 'upper':return s.toUpperCase();
case 'title':return s.toLowerCase().replace(/\p{L}[\p{L}\p{N}'’]*/gu,w=>w[0].toUpperCase()+w.slice(1));
case 'sentence':return s.toLowerCase().replace(/(^|[.!?]\s+|\n)\p{L}/gu,x=>x.toUpperCase());
case 'invert':return [...s].map(c=>c===c.toUpperCase()?c.toLowerCase():c.toUpperCase()).join('');
case 'snake':case 'kebab':case 'camel':case 'pascal':case 'constant':{const a=tokenize(s).map(t=>t.key);const cap=x=>x[0].toUpperCase()+x.slice(1);return op==='snake'?a.join('_'):op==='kebab'?a.join('-'):op==='constant'?a.join('_').toUpperCase():a.map((x,i)=>op==='camel'&&!i?x:cap(x)).join('');}
case 'spaces':return s.replace(/[ \t]+/g,' ').replace(/^ +| +$/gm,'').replace(/\n{3,}/g,'\n\n').trim();
case 'punctuation':return s.replace(/\p{P}/gu,'');
case 'hesitation':return s.replace(/(?<![\p{L}\p{N}])(?:um|uh|erm|uhm)(?![\p{L}\p{N}])[ \t]*,?[ \t]*/giu,'');
case 'timestamps':return s.replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d{3})?\s*(?:-->[^\n]*)?\s*$/gm,'').replace(/^\s*\d{1,2}:\d{2}(?::\d{2})?\s+/gm,'');
case 'sort':return s.split('\n').sort((a,b)=>a.localeCompare(b)).join('\n');
case 'dedupe':return [...new Set(s.split('\n'))].join('\n');
case 'replace':return find?s.split(find).join(replacement):s;
default:return s;}}

export function frequencyGroup(t,n){return role(t)==='muted'?0:n<=1?1:n===2?2:n<=4?3:n<=7?4:n<=12?5:6;}
export function phraseMatches(s,tokens,phrase){return hits(s,tokens,[phrase]);}
export function previewDiff(before,after){
 const a=[...before],b=[...after],d=Array.from({length:a.length+1},()=>Array(b.length+1).fill(0));
 for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)d[i][j]=a[i]===b[j]?1+d[i+1][j+1]:Math.max(d[i+1][j],d[i][j+1]);
 const left=a.map(text=>({text,changed:true})),right=b.map(text=>({text,changed:true}));let i=0,j=0;
 while(i<a.length&&j<b.length){if(a[i]===b[j]){left[i++].changed=false;right[j++].changed=false;}else if(d[i+1][j]>=d[i][j+1])i++;else j++;}
 return [left,right];
}
