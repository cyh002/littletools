export const UNITS={mm:1,cm:10,m:1000,in:25.4,ft:304.8};
export const COLORS=['#38bdf8','#fb923c','#4ade80','#c084fc','#facc15','#f472b6'];
export const MAX_OBJECTS=20;
export const MAX_DIM=1000000;
export const validDim=n=>Number.isFinite(n)&&n>0&&n<=MAX_DIM;
export const parseDimensions=(text,unit='mm')=>{
 const m=String(text).trim().match(/^([\d.]+)\s*[x×*]\s*([\d.]+)\s*[x×*]\s*([\d.]+)\s*(mm|cm|m|in|ft)?$/i);
 if(!m)throw Error('Enter width × height × length, e.g. 210 × 480 × 450 mm.');
 const a=m.slice(1,4).map(v=>Number(v)*UNITS[(m[4]||unit).toLowerCase()]);
 if(!a.every(validDim))throw Error('Dimensions must be positive and at most 1 km.');
 return a;
};
export const volume=o=>o.w*o.h*o.l/1e6;
export const footprint=o=>o.w*o.l/100;
export const permutations=([a,b,c])=>[[a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]];
export function fit(item,space,rotate=false){
 const outer=[space.w,space.h,space.l];
 const candidates=(rotate?permutations([item.w,item.h,item.l]):[[item.w,item.h,item.l]]).map(dims=>{
  const gaps=outer.map((v,i)=>v-dims[i]);return {dims,gaps,ok:gaps.every(v=>v>=-1e-8)};
 });
 return candidates.find(v=>v.ok)||candidates.sort((a,b)=>Math.min(...b.gaps)-Math.min(...a.gaps))[0];
}
export function meshBounds(vertices){
 const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];
 for(const p of vertices){if(p.length!==3||!p.every(Number.isFinite))throw Error('Invalid model vertex.');for(let j=0;j<3;j++){min[j]=Math.min(min[j],p[j]);max[j]=Math.max(max[j],p[j]);}}
 const dims=max.map((v,i)=>v-min[i]);if(!dims.every(v=>Number.isFinite(v)&&v>0))throw Error('Model must have nonzero width, height and depth.');
 return {min,max,dims};
}
export function parseMesh(buffer,ext){
 if(buffer.byteLength>2*1024*1024)throw Error('Models must be 2 MiB or smaller.');
 const vertices=[],triangles=[];let textCache;
 const add=p=>{vertices.push(p);return vertices.length-1;};
 const text=()=>new TextDecoder().decode(buffer);
 if(ext==='obj'){
  for(const line of text().split(/\r?\n/)){
   const a=line.trim().split(/\s+/);
   if(a[0]==='v')add(a.slice(1,4).map(Number));
   if(a[0]==='f'){const ids=a.slice(1).filter(s=>!s.startsWith('#')).map(s=>{const i=Number(s.split('/')[0]);return i<0?vertices.length+i:i-1;});for(let i=1;i+1<ids.length;i++)triangles.push([ids[0],ids[i],ids[i+1]]);}
  }
 }else if(ext==='stl'){
  const dv=new DataView(buffer);const n=buffer.byteLength>=84?dv.getUint32(80,true):0;
  if(84+50*n===buffer.byteLength){for(let i=0;i<n;i++){const base=84+i*50+12;triangles.push([0,1,2].map(j=>add([0,1,2].map(k=>dv.getFloat32(base+j*12+k*4,true)))));}}
  else {const re=/\bvertex\s+([^\s]+)\s+([^\s]+)\s+([^\s]+)/gi;let m,ids=[];while((m=re.exec(textCache??=text()))){ids.push(add(m.slice(1).map(Number)));if(ids.length===3){triangles.push(ids);ids=[];}}if(ids.length)throw Error('Incomplete STL triangle.');}
 }else throw Error('Use an STL or OBJ file.');
 if(!triangles.length||triangles.some(t=>t.some(i=>!Number.isInteger(i)||i<0||i>=vertices.length)))throw Error('No valid mesh faces found.');
 const {min,dims}=meshBounds(vertices);
 // Bound drawing work; all vertices contribute to dimensions, even when preview is sampled.
 const step=Math.max(1,Math.ceil(triangles.length/1800));
 return {dims,faces:triangles.filter((_,i)=>i%step===0).map(t=>t.map(i=>vertices[i].map((v,j)=>(v-min[j])/dims[j]))),sampled:step>1};
}
