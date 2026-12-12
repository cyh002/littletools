export const roles=['background','surface','text','muted','accent','border'];
export const defaults=()=>({light:{background:'#F7F7F5',surface:'#FFFFFF',text:'#202124',muted:'#666666',accent:'#A07800',border:'#DADAD5'},dark:{background:'#121212',surface:'#181818',text:'#ECE6D6',muted:'#A49B89',accent:'#D4A600',border:'#39342A'}});
export function normalize(value){
  const x=String(value).trim().replace(/^#/,'');
  if(/^[\da-f]{3}$/i.test(x))return '#'+[...x].map(c=>c+c).join('').toUpperCase();
  if(/^[\da-f]{6}$/i.test(x))return '#'+x.toUpperCase();
  throw Error('Enter a 3- or 6-digit HEX color.');
}
export const rgb=x=>normalize(x).slice(1).match(/../g).map(v=>parseInt(v,16));
export const toHex=(r,g,b)=>'#'+[r,g,b].map(v=>Math.round(Math.max(0,Math.min(255,v))).toString(16).padStart(2,'0')).join('').toUpperCase();
export function hsv(x,previousHue=0){
  const [r,g,b]=rgb(x).map(n=>n/255),v=Math.max(r,g,b),min=Math.min(r,g,b),d=v-min;
  return [d?60*(v===r?((g-b)/d+6)%6:v===g?(b-r)/d+2:(r-g)/d+4):previousHue,v?d/v:0,v];
}
export function fromHSV(h,s,v){
  h=((h%360)+360)%360;s=Math.max(0,Math.min(1,s));v=Math.max(0,Math.min(1,v));
  const f=n=>{const k=(n+h/60)%6;return 255*(v-v*s*Math.max(0,Math.min(k,4-k,1)));};
  return toHex(f(5),f(3),f(1));
}
export function formats(x){
  const [h,s,v]=hsv(x),l=v*(1-s/2),sl=l===0||l===1?0:(v-l)/Math.min(l,1-l);
  return {hex:normalize(x),rgb:'rgb('+rgb(x).join(', ')+')',hsl:'hsl('+(Math.round(h)%360)+', '+Math.round(sl*100)+'%, '+Math.round(l*100)+'%)'};
}
export function luminance(x){return rgb(x).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);}
export function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
export const onAccent=x=>contrast(x,'#000000')>=contrast(x,'#FFFFFF')?'#000000':'#FFFFFF';
export function harmonies(x,kind){
  const [h,s,v]=hsv(x);
  if(kind==='mono')return [.35,.6,.8,1].map(n=>fromHSV(h,s,v*n));
  const offsets={analogous:[-30,0,30],complementary:[0,180],triadic:[0,120,240],split:[0,150,210],tetradic:[0,60,180,240]}[kind]||[0];
  return offsets.map(n=>fromHSV(h+n,s,v));
}
// Generate a starting point, preserving the source hue and picking a readable accent against the target background.
export function counterpart(source,target){
  if(!['light','dark'].includes(target))throw Error('Invalid theme.');
  const [h,s]=hsv(source.background),[ah,as,av]=hsv(source.accent),dark=target==='dark';
  const p={background:fromHSV(h,Math.min(s,.08),dark?.075:.97),surface:fromHSV(h,Math.min(s,.06),dark?.12:1),text:fromHSV(h,Math.min(s,.07),dark?.93:.13),muted:fromHSV(h,Math.min(s,.08),dark?.66:.36),border:fromHSV(h,Math.min(s,.12),dark?.27:.85),accent:source.accent};
  if(contrast(p.accent,p.background)<3){
    for(let i=0;i<=100;i++){const v=dark?Math.min(1,av+i/100):Math.max(0,av-i/100);p.accent=fromHSV(ah,as,v);if(contrast(p.accent,p.background)>=3)break;}
    if(contrast(p.accent,p.background)<3)p.accent=onAccent(p.background);
  }
  return p;
}
export function exportTheme(p,format){
  const tokens=Object.fromEntries(['light','dark'].map(t=>[t,{...p[t],'on-accent':onAccent(p[t].accent)}]));
  const vars=(t,indent='  ')=>Object.entries(tokens[t]).map(([k,v])=>indent+'--'+k+': '+v+';').join('\n');
  const css=':root {\n  color-scheme: light;\n'+vars('light')+'\n}\n\n@media (prefers-color-scheme: dark) {\n  :root:not([data-theme]) {\n    color-scheme: dark;\n'+vars('dark','    ')+'\n  }\n}\n\n:root[data-theme="dark"] {\n  color-scheme: dark;\n'+vars('dark')+'\n}';
  if(format==='json')return JSON.stringify(tokens,null,2);
  if(format==='ai')return 'Implement these semantic color tokens in light and dark modes. Default to the system preference, allow manual overrides, use on-accent for button text, and verify WCAG contrast for actual components.\n\n'+JSON.stringify(tokens,null,2);
  if(format==='tailwind')return '@import "tailwindcss";\n\n@theme inline {\n'+Object.keys(tokens.light).map(k=>'  --color-'+k+': var(--'+k+');').join('\n')+'\n}\n\n'+css;
  return css;
}
// Import only the documented semantic HEX tokens, never execute pasted CSS.
export function importTheme(text){
  if(text.length>20000)throw Error('Import is limited to 20,000 characters.');
  let raw;
  if(text.trim().startsWith('{'))raw=JSON.parse(text);
  else {
    raw={};
    const clean=text.replace(/\/\*[\s\S]*?\*\//g,'');
    for(const m of clean.matchAll(/(:root(?:\[data-theme\s*=\s*["']?(light|dark)["']?\])?)\s*\{([^{}]*)\}/g)){
      const t=m[2]||'light';raw[t]={...(raw[t]||{})};
      for(const match of m[3].matchAll(/--([\w-]+)\s*:\s*([^;{}]+);/g))if(roles.includes(match[1]))raw[t][match[1]]=match[2].trim();
    }
  }
  const p={};
  for(const t of ['light','dark']){
    if(!raw?.[t]||typeof raw[t]!=='object')throw Error('Provide both light and dark themes.');
    p[t]={};
    for(const r of roles){if(!Object.hasOwn(raw[t],r))throw Error('Missing '+t+' '+r+' token.');p[t][r]=normalize(raw[t][r]);}
  }
  return p;
}

// Illustrative personal-color palettes, not a diagnostic or universal standard.
export const seasonalPalettes={
  Spring:{
    'Light':['#FFF1CE','#FBE5B5','#F9B9A7','#EACF87','#BBD7A1','#A9DBD2','#F6D2B7','#B9DCE9','#D8C8A6','#D8E8AC'],
    'True':['#FFF0B2','#F9CE57','#F58A67','#A8C64A','#50B8A6','#EEAB51','#F4AC96','#E8CB73','#79C2D0','#E0AD72'],
    'Bright':['#FFF4A1','#FFCF36','#FF6D68','#91CB45','#00B9AD','#F44F83','#FF8B36','#38C8E5','#B6DA3D','#EF5350']
  },
  Summer:{
    'Light':['#F1D9E4','#C6D8ED','#D4C7E5','#B6D9CF','#E4E6ED','#F4E5EE','#B8C4DA','#C8D6E0','#D7B6C8','#AFCBC8'],
    'True':['#BA789A','#8196C0','#A994BC','#739CA4','#677F9F','#C1A4BF','#D4B1C3','#8C99AF','#7D91B5','#B5C7D9'],
    'Soft':['#B99AA5','#9DA9BB','#A3A0B3','#93AAA5','#797E91','#C5B6C1','#B8BAC5','#A5B3B5','#9E8598','#C8C4D0']
  },
  Autumn:{
    'Soft':['#D4C3A3','#B68C79','#A5A17B','#8C9A81','#AD8C67','#BDB49B','#A8B0A0','#BEA38F','#B8A27E','#8A9280'],
    'True':['#CD9B42','#B86236','#7C873D','#A58043','#8F5136','#D9B978','#B99465','#B76F45','#6D7941','#A56C3E'],
    'Deep':['#84542E','#783D32','#515B30','#245C56','#52352C','#99682E','#714A38','#665A32','#414D3A','#703D41']
  },
  Winter:{
    'Deep':['#28283F','#68233F','#173F5F','#15534F','#812F4E','#3D315C','#3A5275','#552A50','#214B48','#D8E0E9'],
    'True':['#234CB5','#B71958','#008579','#6C389D','#E5EAF5','#294B83','#B82043','#216E91','#515B9B','#F5F7FF'],
    'Bright':['#004DF0','#ED087C','#00BAAF','#9525CF','#D6F5FF','#ED204C','#1377FF','#00B86B','#BD1DE0','#F8F9FF']
  }
};
// Small hue, saturation and value perturbations of each curated anchor keep the
// family recognizable; the ranges are illustrative rather than personal-color science.
export function seasonalVariation(season,tone,random=Math.random){
  const base=seasonalPalettes[season]?.[tone];if(!base)throw Error('Unknown seasonal palette.');
  return base.map(x=>{const [h,s,v]=hsv(x);return fromHSV(h+(random()-.5)*10,s*(.88+random()*.24),v*(.94+random()*.12));});
}
