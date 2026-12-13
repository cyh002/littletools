import {UNITS,COLORS,MAX_OBJECTS,validDim,parseDimensions,volume,footprint,fit,parseMesh} from './dimensions-core.js?v=1';
const $=id=>document.getElementById(id), key='littletools.dimensions.v1';
const preset=[['PC case',210,480,450],['Mini-ITX case',165,300,400],['Mini PC',160,125,160],['A4 paper',210,297,0.1],['Credit card',85.6,53.98,0.76],['Human reference',450,1700,250],['ATX motherboard',305,244,2],['Mini-ITX motherboard',170,170,2],['3.5-inch HDD',101.6,26.1,147],['Cabin luggage example',350,550,230],['Single mattress example',900,190,1900]];
let serial=0, objects=[], selected=0, mode='compare', view='3d', unit='mm', yaw=.62,pitch=.38,zoom=1, container=0,item=1,history=[],future=[],layout=[],projection=null,drag=null;
const make=(name,w,h,l)=>({id:++serial,name,w,h,l,x:0,z:0,color:COLORS[(serial-1)%COLORS.length]});
const snapshot=()=>JSON.stringify(objects);
const tell=s=>$('dim-status').textContent=s;
const clone=v=>JSON.parse(JSON.stringify(v));
function validateScene(data){
 if(!Array.isArray(data)||data.length>MAX_OBJECTS)throw Error('Invalid scene or more than 20 objects.');
 return data.map(o=>{
  if(!o||typeof o.name!=='string'||![o.w,o.h,o.l].every(validDim))throw Error('Invalid object dimensions.');
  const result={...make(o.name.slice(0,100),o.w,o.h,o.l),color:/^#[0-9a-f]{6}$/i.test(o.color)?o.color:COLORS[0],x:Number.isFinite(o.x)?Math.max(-1e7,Math.min(1e7,o.x)):0,z:Number.isFinite(o.z)?Math.max(-1e7,Math.min(1e7,o.z)):0};
  if(o.faces!==undefined){if(!Array.isArray(o.faces)||o.faces.length>1800||!o.faces.every(t=>Array.isArray(t)&&t.length===3&&t.every(p=>Array.isArray(p)&&p.length===3&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1))))throw Error('Invalid model geometry.');result.faces=o.faces;}
  return result;
 });
}
function persist(){try{localStorage.setItem(key,snapshot());}catch{tell('Browser storage is full or unavailable. Export the scene to keep it.');}}
function record(){history.push(snapshot());if(history.length>20)history.shift();future=[];}
function commit(){persist();render();}
function mutate(fn){record();fn();commit();}
function restore(raw){objects=JSON.parse(raw);selected=Math.min(selected,objects.length-1);commit();}
function add(o){if(objects.length>=MAX_OBJECTS){tell('Maximum 20 objects.');return;}mutate(()=>{o.x=objects.reduce((m,p)=>Math.max(m,p.x+p.w),0)+Math.max(10,o.w*.1);objects.push(o);selected=objects.length-1;});}
const num=n=>Number(n.toPrecision(5)).toLocaleString('en-US',{maximumFractionDigits:6});
const shown=n=>num(n/UNITS[unit])+' '+unit;
function node(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function button(text,title,fn){const b=node('button',text,'secondary small');b.type='button';b.title=title;b.setAttribute('aria-label',title);b.onclick=fn;return b;}
function selectIndex(i){selected=i;document.querySelectorAll('.dim-object').forEach((r,j)=>r.classList.toggle('selected',i===j));draw();stats();}
function renderObjects(){
 const host=$('dim-objects');host.replaceChildren();
 objects.forEach((o,i)=>{
  const row=node('div',undefined,'dim-object'+(i===selected?' selected':''));row.addEventListener('focusin',()=>selectIndex(i));
  const label=node('label','Object'), nameWrap=node('span',undefined,'dim-name'),name=node('input'),color=node('input');
  name.type='text';name.value=o.name;name.maxLength=100;name.setAttribute('aria-label','Object '+(i+1)+' name');name.onchange=()=>mutate(()=>o.name=name.value.trim()||'Object');
  color.type='color';color.value=o.color;color.setAttribute('aria-label','Object '+(i+1)+' color');color.onchange=()=>mutate(()=>o.color=color.value);
  nameWrap.append(color,name);label.append(nameWrap);row.append(label);
  for(const [k,t] of [['w','W'],['h','H'],['l','L']]){
   const lab=node('label',t+' ('+unit+')'),input=node('input');input.type='number';input.min='0';input.step='any';input.value=String(Number((o[k]/UNITS[unit]).toPrecision(10)));input.setAttribute('aria-label',o.name+' '+t);
   input.addEventListener('focus',()=>{input.dataset.before=snapshot();});
   input.addEventListener('input',()=>{const v=Number(input.value)*UNITS[unit];if(!validDim(v)){input.setCustomValidity('Enter a positive dimension up to 1 km.');return;}input.setCustomValidity('');o[k]=v;draw();stats();persist();});
   input.addEventListener('change',()=>{if(!input.checkValidity()||!validDim(Number(input.value)*UNITS[unit])){input.value=String(o[k]/UNITS[unit]);input.setCustomValidity('');tell('Invalid dimension; kept the last valid value.');}if(input.dataset.before&&input.dataset.before!==snapshot()){history.push(input.dataset.before);if(history.length>20)history.shift();future=[];}input.dataset.before=snapshot();updateUndo();});
   lab.append(input);row.append(lab);
  }
  const acts=node('div',undefined,'dim-object-actions');
  acts.append(button('↻','Rotate '+o.name+' 90° around height',()=>mutate(()=>{[o.w,o.l]=[o.l,o.w];if(o.faces)o.faces=o.faces.map(t=>t.map(([x,y,z])=>[z,y,1-x]));})),button('Duplicate','Duplicate '+o.name,()=>add({...clone(o),id:++serial,name:o.name+' copy'})),button('×','Delete '+o.name,()=>mutate(()=>{objects.splice(i,1);selected=Math.min(selected,objects.length-1);})));
  row.append(acts);host.append(row);
 });
 if(!objects.length)host.append(node('p','Add a box, reference or model to start.','muted'));
}
function updateUndo(){$('dim-undo').disabled=!history.length;$('dim-redo').disabled=!future.length;}
function syncFit(){
 container=Math.max(0,Math.min(container,objects.length-1));item=Math.max(0,Math.min(item,objects.length-1));if(container===item&&objects.length>1)item=(container+1)%objects.length;
 for(const [id,index] of [['dim-container',container],['dim-item',item]]){const select=$(id);select.replaceChildren(...objects.map((o,i)=>{const opt=node('option',o.name);opt.value=i;return opt;}));select.value=String(index);}
}
function fitResult(){return objects.length>1?fit(objects[item],objects[container],$('dim-auto-rotate').checked):null;}
function stats(){
 const o=objects[selected],ref=objects[0],out=$('dim-stats');out.replaceChildren();
 if(o){for(const [label,value] of [['Bounding volume',num(volume(o))+' L'],['Footprint',num(footprint(o))+' cm²'],['Volume vs '+ref.name,num(volume(o)/volume(ref))+'×']]){const el=node('span');el.append(node('small',label+': '),node('b',value));out.append(el);}}
 const f=fitResult();$('dim-fit-result').textContent=f?(f.ok?'Fits':'Does not fit')+' — W '+shown(f.gaps[0])+', H '+shown(f.gaps[1])+', L '+shown(f.gaps[2])+' remaining. Bounding boxes only; exclude cables and access.':'Add two objects to check fit.';
 $('dim-fit-result').style.color=f?.ok?'#16a34a':f?'#ef4444':'';
}
function render(){
 renderObjects();syncFit();updateUndo();stats();draw();
 $('dim-fit').hidden=mode!=='fit';
 for(const b of $('dim-mode').querySelectorAll('button')){b.classList.toggle('secondary',b.dataset.mode!==mode);b.setAttribute('aria-pressed',String(b.dataset.mode===mode));}
 for(const b of $('dim-view').querySelectorAll('button')){b.classList.toggle('secondary',b.dataset.view!==view);b.setAttribute('aria-pressed',String(b.dataset.view===view));}
 $('dim-hint').textContent=mode==='arrange'?'Top view: drag objects to arrange. 3D: drag background to orbit.':'Drag background to orbit in 3D · Scroll or use +/− to zoom.';
}
const boxFaces=[[[0,0,0],[1,0,0],[1,1,0],[0,1,0]],[[0,0,1],[0,1,1],[1,1,1],[1,0,1]],[[0,0,0],[0,1,0],[0,1,1],[0,0,1]],[[1,0,0],[1,0,1],[1,1,1],[1,1,0]],[[0,1,0],[1,1,0],[1,1,1],[0,1,1]],[[0,0,0],[0,0,1],[1,0,1],[1,0,0]]];
function positions(){
 let x=0;const gap=Math.max(5,...objects.map(o=>Math.max(o.w,o.l)*.12));
 if(mode==='fit'&&objects.length>1){const outer=objects[container],inner=objects[item],f=fitResult();return [{...outer,idx:container,x:0,z:0,y:0,outline:true},{...inner,idx:item,w:f.dims[0],h:f.dims[1],l:f.dims[2],faces:undefined,x:0,z:0,y:0}];}
 return objects.map((o,i)=>{
  if(mode==='overlay')return {...o,idx:i,x:0,z:0,y:0};
  if(mode==='arrange')return {...o,idx:i,y:0};
  const p={...o,idx:i,x:0,z:0,y:0},xs=corners(p).map(v=>v[0]),min=Math.min(...xs),max=Math.max(...xs),offset=x-min;
  if(view==='side')p.z=offset;else if(view==='3d'){p.x=offset*Math.cos(yaw);p.z=-offset*Math.sin(yaw);}else p.x=offset;
  x+=max-min+gap;return p;
 });
}
function rawProject([x,y,z]){
 if(view==='front')return [x,-y,z];if(view==='side')return [z,-y,-x];if(view==='top')return [x,z,y];
 const u=x*Math.cos(yaw)-z*Math.sin(yaw),v=x*Math.sin(yaw)+z*Math.cos(yaw);
 return [u,-y*Math.cos(pitch)+v*Math.sin(pitch),v*Math.cos(pitch)+y*Math.sin(pitch)];
}
function corners(o){return boxFaces.flat().map(([x,y,z])=>rawProject([o.x+x*o.w,o.y+y*o.h,o.z+z*o.l]));}
function draw(){
 const c=$('dim-canvas');if(!c||!c.clientWidth)return;
 const width=c.clientWidth,height=c.clientHeight,dpr=Math.min(devicePixelRatio||1,2);c.width=Math.round(width*dpr);c.height=Math.round(height*dpr);
 const ctx=c.getContext('2d');ctx.scale(dpr,dpr);ctx.fillStyle='#111820';ctx.fillRect(0,0,width,height);
 const ps=positions(),points=ps.flatMap(corners);
 if(!points.length){ctx.fillStyle='#cbd5e1';ctx.font='14px sans-serif';ctx.fillText('Add an object to compare',24,40);layout=[];return;}
 const minX=Math.min(...points.map(p=>p[0])),maxX=Math.max(...points.map(p=>p[0])),minY=Math.min(...points.map(p=>p[1])),maxY=Math.max(...points.map(p=>p[1]));
 const frozen=drag?.idx!==undefined?drag.projection:null;const scale=frozen?.scale??Math.min((width-48)/Math.max(1,maxX-minX),(height-90)/Math.max(1,maxY-minY))*zoom;
 const centerX=frozen?.centerX??(minX+maxX)/2,centerY=frozen?.centerY??(minY+maxY)/2,offsetX=width/2,offsetY=height/2;
 const project=p=>{const [x,y,z]=rawProject(p);return [(x-centerX)*scale+offsetX,(y-centerY)*scale+offsetY,z];};
 projection={scale,centerX,centerY,offsetX,offsetY};
 const range=Math.max(maxX-minX,maxY-minY,1),grid=Math.pow(10,Math.floor(Math.log10(range/8)));
 ctx.strokeStyle='#243243';ctx.lineWidth=1;
 const pixel=grid*scale;if(pixel>=8){for(let x=offsetX%pixel;x<width;x+=pixel){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,height);ctx.stroke();}for(let y=offsetY%pixel;y<height;y+=pixel){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(width,y);ctx.stroke();}}
 let faces=[];layout=[];
 for(const o of ps){
  const vertices=boxFaces.flat().map(([x,y,z])=>project([o.x+x*o.w,o.y+y*o.h,o.z+z*o.l]));
  const xs=vertices.map(p=>p[0]),ys=vertices.map(p=>p[1]);layout.push({idx:o.idx,x:Math.min(...xs),y:Math.min(...ys),w:Math.max(...xs)-Math.min(...xs),h:Math.max(...ys)-Math.min(...ys)});
  for(const [i,face] of (o.faces||boxFaces).entries()){
   const p=face.map(([x,y,z])=>project([o.x+x*o.w,o.y+y*o.h,o.z+z*o.l]));faces.push({p,o,i,depth:p.reduce((n,v)=>n+v[2],0)/p.length});
  }
 }
 faces.sort((a,b)=>a.depth-b.depth);
 for(const {p,o,i} of faces){ctx.beginPath();p.forEach(([x,y],j)=>j?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();ctx.fillStyle=o.color;ctx.strokeStyle=o.color;ctx.lineWidth=o.idx===selected?1.5:.8;ctx.globalAlpha=o.outline?0:(mode==='overlay'?.07:o.faces?.13:[.22,.15,.16,.23,.30,.09][i%6]);ctx.fill();ctx.globalAlpha=o.outline?.7:o.faces?.45:.9;ctx.setLineDash(o.outline?[5,4]:[]);ctx.stroke();ctx.setLineDash([]);ctx.globalAlpha=1;}
 ctx.font='12px system-ui';ctx.textAlign='center';
 for(const r of layout){const o=objects[r.idx];if((mode==='overlay'||r.w<55)&&r.idx!==selected)continue;const x=Math.max(30,Math.min(width-30,r.x+r.w/2));ctx.fillStyle=o.color;ctx.fillText(o.name.slice(0,32),x,Math.max(15,r.y-8));if(mode!=='fit'){ctx.fillStyle='#cbd5e1';ctx.fillText(shown(view==='side'?o.l:o.w),x,Math.min(height-24,r.y+r.h+15));}}
 const bar=Math.pow(10,Math.floor(Math.log10(100/scale)));ctx.strokeStyle='#94a3b8';ctx.fillStyle='#cbd5e1';ctx.textAlign='left';ctx.beginPath();ctx.moveTo(12,height-13);ctx.lineTo(12+bar*scale,height-13);ctx.moveTo(12,height-17);ctx.lineTo(12,height-9);ctx.moveTo(12+bar*scale,height-17);ctx.lineTo(12+bar*scale,height-9);ctx.stroke();ctx.fillText(shown(bar),12,height-20);
}
function download(name,blob){const href=URL.createObjectURL(blob),a=node('a');a.href=href;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(href),1000);}
export function init(){
 const root=$('dimensions');if(!root)return;
 let loaded=false;try{const raw=localStorage.getItem(key);if(raw){objects=validateScene(JSON.parse(raw));loaded=true;}else objects=preset.slice(0,3).map(a=>make(...a));}catch{objects=preset.slice(0,3).map(a=>make(...a));}
 if(!loaded){let start=0;for(const o of objects){o.x=start;start+=o.w+30;}}
 for(const [i,a] of preset.entries()){const opt=node('option',a[0]);opt.value=i;$('dim-preset').append(opt);}
 $('dim-preset').onchange=e=>{if(e.target.value!=='')add(make(...preset[Number(e.target.value)]));e.target.value='';};
 $('dim-add').onclick=()=>add(make('Box '+(objects.length+1),200,200,200));
 const quick=()=>{try{const a=parseDimensions($('dim-quick').value,unit);add(make('Box '+(objects.length+1),...a));$('dim-quick').value='';tell('');}catch(e){tell(e.message);}};
 $('dim-quick-add').onclick=quick;$('dim-quick').onkeydown=e=>{if(e.key==='Enter')quick();};
 $('dim-unit').onchange=e=>{unit=e.target.value;render();};
 $('dim-mode').onclick=e=>{const b=e.target.closest('[data-mode]');if(b){mode=b.dataset.mode;if(mode==='arrange')view='top';zoom=1;render();}};
 $('dim-view').onclick=e=>{const b=e.target.closest('[data-view]');if(b){view=b.dataset.view;zoom=1;render();}};
 $('dim-container').onchange=e=>{container=Number(e.target.value);syncFit();stats();draw();};
 $('dim-item').onchange=e=>{item=Number(e.target.value);if(item===container)container=(item+1)%objects.length;syncFit();stats();draw();};
 $('dim-auto-rotate').onchange=()=>{stats();draw();};
 $('dim-undo').onclick=()=>{if(history.length){future.push(snapshot());restore(history.pop());}};
 $('dim-redo').onclick=()=>{if(future.length){history.push(snapshot());restore(future.pop());}};
 $('dim-clear').onclick=()=>mutate(()=>{objects=[];selected=0;});
 $('dim-save').onclick=()=>download('dimensions.json',new Blob([JSON.stringify({version:1,objects},null,2)],{type:'application/json'}));
 $('dim-open').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{if(f.size>12*1024*1024)throw Error('Scene must be 12 MiB or smaller.');const data=JSON.parse(await f.text());if(data.version!==1)throw Error('Unsupported scene version.');const next=validateScene(data.objects);mutate(()=>{objects=next;selected=0;});tell('Scene opened.');}catch(e){tell(e.message);}};
 $('dim-model').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;try{if(f.size>2*1024*1024)throw Error('Models must be 2 MiB or smaller.');const ext=f.name.split('.').pop().toLowerCase(),buffer=await f.arrayBuffer(),m=ext==='glb'?await (await import('/vendor/dimensions-model.mjs')).readGLB(buffer):parseMesh(buffer,ext),dims=m.dims.map(v=>v*(ext==='glb'?1:UNITS[unit]));if(!dims.every(validDim))throw Error('Model dimensions exceed supported range.');const o=make(f.name.slice(0,100),...dims);o.faces=m.faces;add(o);tell((ext==='glb'?'Imported GLB geometry in metres.':'Imported geometry; assumed source unit '+unit+'.')+' Edit dimensions to calibrate.'+(m.sampled?' Preview sampled; bounds use all vertices.':''));}catch(e){tell(e.message);}};
 const c=$('dim-canvas');$('dim-png').onclick=()=>{draw();c.toBlob(b=>{if(b)download('dimensions.png',b);},'image/png');};
 const zoomBy=n=>{zoom=Math.max(.2,Math.min(8,zoom*n));draw();};
 $('dim-zoom-in').onclick=()=>zoomBy(1.2);$('dim-zoom-out').onclick=()=>zoomBy(1/1.2);$('dim-reset-view').onclick=()=>{yaw=.62;pitch=.38;zoom=1;draw();};
 c.addEventListener('wheel',e=>{e.preventDefault();zoomBy(e.deltaY>0?.9:1.1);},{passive:false});
 c.addEventListener('pointerdown',e=>{const rect=c.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top,hit=[...layout].reverse().find(r=>x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h);if(hit)selectIndex(hit.idx);if(mode==='arrange'&&view==='top'&&hit){record();drag={x:e.clientX,y:e.clientY,idx:hit.idx,scale:projection.scale,projection:{...projection}};}else if(view==='3d')drag={x:e.clientX,y:e.clientY};if(drag)c.setPointerCapture(e.pointerId);});
 c.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;if(drag.idx!==undefined){const o=objects[drag.idx];o.x+=dx/drag.scale;o.z+=dy/drag.scale;}else{yaw+=dx*.008;pitch=Math.max(-1.45,Math.min(1.45,pitch+dy*.008));}draw();});
 const end=()=>{if(drag?.idx!==undefined){persist();updateUndo();}drag=null;draw();};c.addEventListener('pointerup',end);c.addEventListener('pointercancel',end);
 new ResizeObserver(()=>draw()).observe(c);
 render();
}
