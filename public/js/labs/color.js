import { copyWithFallback as copyWithFeedback } from './clipboard.js?v=2';
import {$,el,status} from '../ui.js?v=4';
import {roles,defaults,normalize,toHex,hsv,fromHSV,formats,contrast,onAccent,harmonies,counterpart,exportTheme,importTheme,seasonalPalettes,seasonalVariation} from './color-core.js?v=2';
const cap=x=>x[0].toUpperCase()+x.slice(1);
export function init(){
  let p=defaults(),theme='light',role='accent',h=47,s=1,v=.83,tab='picker',picked='#D4A600',season='Autumn',tone='Soft',variation=null;
  const cells=[],swatches=$('cl-tokens'),plane=$('cl-plane'),dot=$('cl-dot'),hex=$('cl-hex'),native=$('cl-native'),hue=$('cl-hue'),link=$('cl-link');
  const active=()=>tab==='web'?p[theme][role]:picked;
  function copy(btn,text){return copyWithFeedback(btn,text,{fallback:$('cl-manual')});}
  for(const r of roles){
    swatches.append(el('span',cap(r),'cl-role'));
    const cell=el('div',undefined,'cl-cell'),b=el('button',undefined,'secondary cl-token'),chip=el('span',undefined,'cl-chip'),value=el('code'),c=el('button','Copy','secondary small cl-copy');
    b.type=c.type='button';b.setAttribute('aria-label','Edit '+r);c.setAttribute('aria-label','Copy '+r);
    b.append(chip,value);cell.append(b,c);swatches.append(cell);cells.push({r,b,chip,value});
    b.onclick=()=>{role=r;[h,s,v]=hsv(active(),h);status('cl-status','');render();};
    c.onclick=()=>copy(c,p[theme][r]);
  }
  function update(x){if(tab==='web'){p[theme][role]=x;if(role==='accent'&&link.checked)p[theme==='light'?'dark':'light'].accent=x;}else picked=x;status('cl-status','');render();}
  function setTheme(t){theme=t;$('cl-view').value=t;for(const k of ['light','dark'])$('cl-preview-'+k).hidden=k!==t;$('cl-previews').classList.add('cl-single');if(tab==='web')[h,s,v]=hsv(active(),h);render();}
  function showTab(next){tab=next;for(const k of ['picker','web','advanced'])$('cl-tab-'+k).hidden=k!==next;document.querySelectorAll('[data-cl-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.clTab===next)));if(next!=='advanced')$(next==='picker'?'cl-picker-home':'cl-web-home').prepend($('cl-editor'));[h,s,v]=hsv(active(),h);render();}
  document.querySelectorAll('[data-cl-tab]').forEach(b=>b.onclick=()=>showTab(b.dataset.clTab));
  function set(x){[h,s,v]=hsv(x,h);update(x);}
  function render(){
    const x=active(),f=formats(x);
    $('cl-editing').textContent=tab==='web'?cap(theme)+' · '+cap(role):'Selected color';hex.value=x;hex.setAttribute('aria-invalid','false');native.value=x;hue.value=Math.round(h)%360;
    plane.style.backgroundColor=fromHSV(h,1,1);dot.style.left=s*100+'%';dot.style.top=(1-v)*100+'%';
    $('cl-saturation').value=Math.round(s*100);$('cl-value').value=Math.round(v*100);
    $('cl-rgb').textContent=f.rgb;$('cl-hsl').textContent=f.hsl;
    for(const cell of cells){const x=p[theme][cell.r];cell.chip.style.backgroundColor=x;cell.value.textContent=x;cell.b.setAttribute('aria-pressed',String(cell.r===role));}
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
  const seasonBase=()=>seasonalPalettes[season][tone];
  const palette=()=>$('cl-palette-kind').value==='seasonal'?(variation||seasonBase()):harmonies(picked,$('cl-harmony').value);
  function strip(colors){const row=el('span',undefined,'cl-color-strip');for(const x of colors){const chip=el('span');chip.style.backgroundColor=x;row.append(chip);}return row;}
  function seasonButtons(){
    $('cl-seasons').replaceChildren(...Object.entries(seasonalPalettes).map(([name,tones])=>{const b=el('button',undefined,'secondary cl-season-btn');b.type='button';b.append(strip(tones.True),el('span',name));b.setAttribute('aria-pressed',String(name===season));b.onclick=()=>{season=name;tone=Object.hasOwn(tones,'Soft')?'Soft':'True';variation=null;seasonButtons();renderHarmony();};return b;}));
    $('cl-tones').replaceChildren(...Object.entries(seasonalPalettes[season]).map(([name,colors])=>{const b=el('button',undefined,'secondary cl-tone-btn');b.type='button';b.append(el('span',name==='Soft'?'Soft / Muted':name),strip(colors));b.setAttribute('aria-pressed',String(name===tone));b.onclick=()=>{tone=name;variation=null;seasonButtons();renderHarmony();};return b;}));
  }
  function renderHarmony(){
    const seasonal=$('cl-palette-kind').value==='seasonal';$('cl-season-panel').hidden=!seasonal;$('cl-harmony-panel').hidden=seasonal;
    $('cl-harmony-swatches').replaceChildren(...palette().map(x=>{
      const cell=el('div',undefined,'cl-palette-cell'),b=el('button',undefined,'secondary cl-harmony-color'),c=el('button',x,'secondary small cl-palette-copy');b.type=c.type='button';b.style.backgroundColor=x;b.setAttribute('aria-label','Select '+x);b.setAttribute('aria-pressed',String(x===picked));b.onclick=()=>set(x);c.setAttribute('aria-label','Copy '+x);c.onclick=()=>copy(c,x);cell.append(b,c);return cell;
    }));
  }
  seasonButtons();
  $('cl-palette-kind').onchange=renderHarmony;
  $('cl-season-generate').onclick=()=>{variation=seasonalVariation(season,tone);renderHarmony();};
  $('cl-season-reset').onclick=()=>{variation=null;renderHarmony();};
  $('cl-palette-copy').onclick=()=>copy($('cl-palette-copy'),palette().join(', '));
  $('cl-use-picked').onclick=()=>set(picked);
  $('cl-apply-palette').onclick=()=>{const colors=palette(),source={...p[theme],background:colors[0],accent:colors[Math.floor(colors.length/2)]};p[theme]=counterpart(source,theme);if(link.checked)p[theme==='light'?'dark':'light'].accent=p[theme].accent;[h,s,v]=hsv(active(),h);render();};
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
  $('cl-reset').onclick=()=>{if(!confirm('Reset both color palettes?'))return;p=defaults();role='accent';link.checked=false;setTheme('light');};
  $('cl-view').onchange=e=>setTheme(e.target.value);
  $('cl-harmony').onchange=renderHarmony;
  $('cl-format').onchange=render;
  $('cl-copy-all').onclick=()=>copy($('cl-copy-all'),$('cl-output').value);
  $('cl-import').onclick=()=>{try{const next=importTheme($('cl-input').value);if(!confirm('Replace both color palettes?'))return;p=next;link.checked=false;[h,s,v]=hsv(active(),h);render();status('cl-import-status','Imported both themes.');}catch(e){status('cl-import-status',e.message,true);}};
  const canvas=$('cl-image-preview'),ctx=canvas.getContext('2d',{willReadFrequently:true});
  let imageGeneration=0,sampled=null;
  function clearPhoto(){imageGeneration++;canvas.hidden=true;canvas.width=canvas.height=1;sampled=null;$('cl-image-clear').hidden=true;$('cl-photo-result').hidden=true;}
  $('cl-image-clear').onclick=()=>{clearPhoto();status('cl-image-status','PNG, JPEG or WebP · processed locally.');};
  $('cl-image').onchange=async e=>{
    const file=e.target.files?.[0];e.target.value='';if(!file)return;clearPhoto();const generation=imageGeneration;
    if(file.size>10*1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type)){status('cl-image-status','Choose PNG, JPEG or WebP up to 10 MiB.',true);return;}
    let bitmap;
    try{bitmap=await createImageBitmap(file);if(generation!==imageGeneration)return;
      const scale=Math.min(1,4096/Math.max(bitmap.width,bitmap.height),Math.sqrt(12000000/(bitmap.width*bitmap.height)));canvas.width=Math.max(1,Math.round(bitmap.width*scale));canvas.height=Math.max(1,Math.round(bitmap.height*scale));ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);canvas.hidden=false;$('cl-image-clear').hidden=false;status('cl-image-status','Click or tap a pixel to sample.'+(scale<1?' Large photo resized for sampling.':''));
    }catch{if(generation===imageGeneration)status('cl-image-status','Could not decode this image.',true);}finally{bitmap?.close();}
  };
  canvas.onclick=e=>{const r=canvas.getBoundingClientRect(),x=Math.min(canvas.width-1,Math.max(0,Math.floor((e.clientX-r.left)*canvas.width/r.width))),y=Math.min(canvas.height-1,Math.max(0,Math.floor((e.clientY-r.top)*canvas.height/r.height)));const [red,green,blue,a]=ctx.getImageData(x,y,1,1).data;if(a!==255){status('cl-image-status','Choose an opaque pixel.',true);return;}sampled=toHex(red,green,blue);set(sampled);$('cl-photo-chip').style.backgroundColor=sampled;$('cl-photo-hex').textContent=sampled;$('cl-photo-result').hidden=false;status('cl-image-status','Sampled '+sampled);};
  $('cl-photo-copy').onclick=()=>{if(sampled)copy($('cl-photo-copy'),sampled);};
  if(typeof window.EyeDropper==='function'){$('cl-eyedropper').hidden=false;$('cl-eyedropper').onclick=async()=>{try{const r=await new window.EyeDropper().open();set(normalize(r.sRGBHex));}catch(e){if(e.name!=='AbortError')status('cl-status','Screen picker unavailable.',true);}};}
  [h,s,v]=hsv(active());setTheme('light');showTab('picker');
}
