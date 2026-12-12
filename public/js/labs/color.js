import { copyWithFallback as copyWithFeedback } from './clipboard.js?v=2';
import {$,el,status} from '../ui.js?v=4';
import {roles,defaults,normalize,toHex,hsv,fromHSV,formats,contrast,onAccent,harmonies,counterpart,exportTheme,importTheme} from './color-core.js?v=1';
const cap=x=>x[0].toUpperCase()+x.slice(1);
export function init(){
  let p=defaults(),theme='dark',role='accent',h=47,s=1,v=.83;
  const cells=[],swatches=$('cl-tokens'),plane=$('cl-plane'),dot=$('cl-dot'),hex=$('cl-hex'),native=$('cl-native'),hue=$('cl-hue'),link=$('cl-link');
  const active=()=>p[theme][role];
  function copy(btn,text){return copyWithFeedback(btn,text,{fallback:$('cl-manual')});}
  for(const r of roles){
    swatches.append(el('span',cap(r),'cl-role'));
    for(const t of ['light','dark']){
      const cell=el('div',undefined,'cl-cell'),b=el('button',undefined,'secondary cl-token'),chip=el('span',undefined,'cl-chip'),value=el('code'),c=el('button','Copy','secondary small cl-copy');
      b.type=c.type='button';b.setAttribute('aria-label','Edit '+t+' '+r);c.setAttribute('aria-label','Copy '+t+' '+r);
      b.append(chip,value);cell.append(b,c);swatches.append(cell);cells.push({r,t,b,chip,value});
      b.onclick=()=>{theme=t;role=r;[h,s,v]=hsv(active(),h);status('cl-status','');render();};
      c.onclick=()=>copy(c,p[t][r]);
    }
  }
  function update(x){p[theme][role]=x;if(role==='accent'&&link.checked)p[theme==='light'?'dark':'light'].accent=x;status('cl-status','');render();}
  function set(x){[h,s,v]=hsv(x,h);update(x);}
  function render(){
    const x=active(),f=formats(x);
    $('cl-editing').textContent=cap(theme)+' · '+cap(role);hex.value=x;hex.setAttribute('aria-invalid','false');native.value=x;hue.value=Math.round(h)%360;
    plane.style.backgroundColor=fromHSV(h,1,1);dot.style.left=s*100+'%';dot.style.top=(1-v)*100+'%';
    $('cl-saturation').value=Math.round(s*100);$('cl-value').value=Math.round(v*100);
    $('cl-rgb').textContent=f.rgb;$('cl-hsl').textContent=f.hsl;
    for(const cell of cells){const x=p[cell.t][cell.r];cell.chip.style.backgroundColor=x;cell.value.textContent=x;cell.b.setAttribute('aria-pressed',String(cell.t===theme&&cell.r===role));}
    for(const t of ['light','dark']){
      const a=p[t],preview=$('cl-preview-'+t);
      for(const r of roles)preview.style.setProperty('--cl-'+r,a[r]);
      preview.style.setProperty('--cl-on-accent',onAccent(a.accent));
      const checks=[['Text / background',a.text,a.background,4.5],['Text / surface',a.text,a.surface,4.5],['Muted / background',a.muted,a.background,4.5],['Muted / surface',a.muted,a.surface,4.5],['Button text / accent',onAccent(a.accent),a.accent,4.5],['Accent / background',a.accent,a.background,3]];
      $('cl-check-'+t).replaceChildren(...checks.map(([name,fg,bg,min])=>{const line=el('div',undefined,'cl-check'),n=contrast(fg,bg),result=el('strong',n.toFixed(2)+':1 '+(n>=min?'✓':'✗'),n>=min?'cl-pass':'cl-fail');line.append(el('span',name),result);return line;}));
    }
    $('cl-output').value=exportTheme(p,$('cl-format').value);
    renderHarmony();
  }
  function renderHarmony(){
    $('cl-harmony-swatches').replaceChildren(...harmonies(active(),$('cl-harmony').value).map(x=>{
      const b=el('button',undefined,'secondary cl-harmony-color'),chip=el('span',undefined,'cl-chip');b.type='button';chip.style.backgroundColor=x;b.append(chip,el('code',x));b.setAttribute('aria-label','Use '+x);b.onclick=()=>set(x);return b;
    }));
  }
  native.oninput=()=>set(native.value.toUpperCase());
  hex.oninput=()=>{try{if(!/^#?[\da-f]{6}$/i.test(hex.value.trim()))throw Error('Enter six HEX digits, or press Enter for shorthand.');set(normalize(hex.value));}catch(e){hex.setAttribute('aria-invalid','true');status('cl-status',e.message,true);}};
  hex.onchange=()=>{try{set(normalize(hex.value));}catch(e){status('cl-status',e.message,true);}};
  hex.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();hex.blur();}};
  hue.oninput=()=>{h=Number(hue.value);update(fromHSV(h,s,v));};
  $('cl-saturation').oninput=e=>{s=Number(e.target.value)/100;update(fromHSV(h,s,v));};
  $('cl-value').oninput=e=>{v=Number(e.target.value)/100;update(fromHSV(h,s,v));};
  function point(e){const r=plane.getBoundingClientRect();s=Math.max(0,Math.min(1,(e.clientX-r.left)/r.width));v=1-Math.max(0,Math.min(1,(e.clientY-r.top)/r.height));update(fromHSV(h,s,v));}
  plane.onpointerdown=e=>{plane.setPointerCapture(e.pointerId);point(e);};plane.onpointermove=e=>{if(plane.hasPointerCapture(e.pointerId))point(e);};
  for(const f of ['hex','rgb','hsl'])$('cl-copy-'+f).onclick=()=>copy($('cl-copy-'+f),formats(active())[f]);
  link.onchange=()=>{if(link.checked){p[theme==='light'?'dark':'light'].accent=p[theme].accent;render();}};
  $('cl-other').onclick=()=>{p[theme==='light'?'dark':'light'][role]=active();render();};
  $('cl-generate').onclick=()=>{const target=theme==='light'?'dark':'light';if(!confirm('Replace '+target+' palette with a generated starting point?'))return;p[target]=counterpart(p[theme],target);if(link.checked)p[target].accent=p[theme].accent;render();};
  $('cl-reset').onclick=()=>{if(!confirm('Reset both color palettes?'))return;p=defaults();theme='dark';role='accent';link.checked=false;[h,s,v]=hsv(active());render();};
  $('cl-view').onchange=e=>{for(const t of ['light','dark'])$('cl-preview-'+t).hidden=e.target.value!=='both'&&e.target.value!==t;$('cl-previews').classList.toggle('cl-single',e.target.value!=='both');};
  $('cl-harmony').onchange=renderHarmony;
  $('cl-format').onchange=render;
  $('cl-copy-all').onclick=()=>copy($('cl-copy-all'),$('cl-output').value);
  $('cl-import').onclick=()=>{try{const next=importTheme($('cl-input').value);if(!confirm('Replace both color palettes?'))return;p=next;link.checked=false;[h,s,v]=hsv(active(),h);render();status('cl-import-status','Imported both themes.');}catch(e){status('cl-import-status',e.message,true);}};
  const canvas=$('cl-image-preview'),ctx=canvas.getContext('2d',{willReadFrequently:true});
  let imageGeneration=0;
  $('cl-image').onchange=async e=>{
    const file=e.target.files?.[0],generation=++imageGeneration;canvas.hidden=true;e.target.value='';if(!file)return;
    if(file.size>10*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)){status('cl-image-status','Choose PNG, JPEG or WebP up to 10 MiB.',true);return;}
    let bitmap;
    try{bitmap=await createImageBitmap(file);if(generation!==imageGeneration)return;
      const scale=Math.min(1,1024/Math.max(bitmap.width,bitmap.height));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));ctx.clearRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);canvas.hidden=false;status('cl-image-status','Click an opaque pixel to sample (preview resolution).');
    }catch{status('cl-image-status','Could not decode this image.',true);}finally{bitmap?.close();}
  };
  canvas.onclick=e=>{const r=canvas.getBoundingClientRect(),x=Math.min(canvas.width-1,Math.max(0,Math.floor((e.clientX-r.left)*canvas.width/r.width))),y=Math.min(canvas.height-1,Math.max(0,Math.floor((e.clientY-r.top)*canvas.height/r.height)));const [red,green,blue,a]=ctx.getImageData(x,y,1,1).data;if(a!==255){status('cl-image-status','Choose an opaque pixel.',true);return;}set(toHex(red,green,blue));status('cl-image-status','Sampled '+active());};
  if(typeof window.EyeDropper==='function'){$('cl-eyedropper').hidden=false;$('cl-eyedropper').onclick=async()=>{try{const r=await new window.EyeDropper().open();set(normalize(r.sRGBHex));}catch(e){if(e.name!=='AbortError')status('cl-status','Screen picker unavailable.',true);}};}
  [h,s,v]=hsv(active());render();
}
