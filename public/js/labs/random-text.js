// Small original word banks and grammar templates; no model or external corpus.
const bank={
  imperative:'Listen Wait Imagine Explore Look Observe Begin Continue'.split(' '),
  subject:'Birds Artists Travelers Friends Students Gardeners Readers Neighbors Musicians Hikers Children Writers'.toLowerCase().split(' '),
  intransitive:'wander gather rest listen laugh pause travel return sing wait explore'.split(' '),
  transitive:'discover admire collect explore notice sketch remember photograph observe visit'.split(' '),
  adjective:'quiet bright distant gentle colorful curious peaceful hidden tiny familiar golden ancient breezy green'.split(' '),
  object:'gardens rivers forests streets mountains villages flowers stars islands markets paintings clouds trails'.split(' '),
  adverb:'quietly slowly often sometimes happily eagerly carefully'.split(' '),
  place:'nearby outdoors together here outside'.split(' '),
  time:'today tomorrow tonight'.split(' ')
};
const patterns={
  1:['imperative'],
  2:['subject','intransitive'],
  3:['subject','adverb','intransitive'],
  4:['subject','transitive','adjective','object'],
  5:['subject','adverb','transitive','adjective','object'],
  6:['adjective','subject','adverb','transitive','adjective','object'],
  7:['the','adjective','subject','adverb','transitive','adjective','object'],
  8:['the','adjective','subject','adverb','transitive','the','adjective','object'],
  9:['the','adjective','subject','adverb','transitive','the','adjective','object','time'],
  10:['the','adjective','subject','adverb','transitive','the','adjective','object','place','time'],
  11:['the','adjective','subject','adverb','transitive','the','adjective','object','and','intransitive','place'],
  12:['the','adjective','subject','adverb','transitive','the','adjective','object','and','intransitive','place','time']
};
export const textAlphabets={lower:'abcdefghijklmnopqrstuvwxyz',upper:'ABCDEFGHIJKLMNOPQRSTUVWXYZ',digits:'0123456789',symbols:'!@#$%^&*()-_=+[]{}:,.?'};
export const MAX_TEXT_WORDS=10000,MAX_BATCH_WORDS=100000;
export function validateTextBatch(words,quantity){count(words,MAX_TEXT_WORDS,'Words');count(quantity,100,'Quantity');if(words*quantity>MAX_BATCH_WORDS)throw new RangeError('Batch limit: 100,000 words. Reduce words or quantity.');return words*quantity;}
// Buffered unbiased draws: avoid calling Web Crypto once per word on large batches.
export function bufferedRandom(fill=bytes=>crypto.getRandomValues(bytes)){
  const pool=new Uint32Array(2048);let index=pool.length;
  return n=>{if(!Number.isInteger(n)||n<1||n>4294967296)throw new RangeError('Invalid random range.');const limit=Math.floor(4294967296/n)*n;let x;do{if(index===pool.length){fill(pool);index=0;}x=pool[index++];}while(x>=limit);return x%n;};
}
const count=(n,max,name)=>{if(!Number.isInteger(n)||n<1||n>max)throw new RangeError(name+' must be 1–'+max+'.');return n;};
const pick=(list,random)=>list[random(list.length)];
export function randomText({words=12,punctuation=true,letters=false,digits=false,symbols=false}={},random){
  count(words,MAX_TEXT_WORDS,'Words');let remaining=words;const sentences=[];
  while(remaining){
    const n=remaining<=12?remaining:6+random(6);
    const tokens=patterns[n].map(slot=>bank[slot]?pick(bank[slot],random):slot);
    tokens[0]=tokens[0][0].toUpperCase()+tokens[0].slice(1);
    if(remaining===n){
      const extras=(letters?pick(textAlphabets.upper,random):'')+(digits?pick(textAlphabets.digits,random):'')+(symbols?pick(textAlphabets.symbols,random):'');
      tokens[n-1]+=extras;
    }
    sentences.push(tokens.join(' ')+(punctuation?'.':''));remaining-=n;
  }
  return sentences.join(' ');
}
export function randomString({length=32,lower=true,upper=true,digits=true,symbols=false}={},random){
  count(length,1000,'Characters');const groups=Object.entries({lower,upper,digits,symbols}).filter(([,on])=>on).map(([k])=>textAlphabets[k]);
  if(!groups.length)throw new RangeError('Choose at least one character set.');
  if(length<groups.length)throw new RangeError('Length must be at least the number of selected character sets.');
  const all=groups.join(''),out=groups.map(g=>pick(g,random));while(out.length<length)out.push(pick(all,random));
  for(let i=out.length-1;i>0;i--){const j=random(i+1);[out[i],out[j]]=[out[j],out[i]];}
  return out.join('');
}
