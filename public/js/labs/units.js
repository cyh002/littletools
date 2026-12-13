// Physical units only: no external APIs, currency rates, or data storage.
import { $, copyWithFeedback } from '../ui.js?v=4';
export const units = {
  Length: {mm:[.001,0],cm:[.01,0],m:[1,0],km:[1000,0],in:[.0254,0],ft:[.3048,0],yd:[.9144,0],mi:[1609.344,0]},
  Mass: {mg:[.000001,0],g:[.001,0],kg:[1,0],oz:[.028349523125,0],lb:[.45359237,0],t:[1000,0]},
  Volume: {mL:[.001,0],L:[1,0],'US fl oz':[.0295735295625,0],'US cup':[.2365882365,0],'US gal':[3.785411784,0],'UK gal':[4.54609,0]},
  Temperature: {'°C':[1,0],'°F':[5/9,-32*5/9],K:[1,-273.15]},
  Area: {'cm²':[.0001,0],'m²':[1,0],'km²':[1000000,0],'ft²':[.09290304,0],acre:[4046.8564224,0],ha:[10000,0]},
  Speed: {'m/s':[1,0],'km/h':[1/3.6,0],mph:[.44704,0],knot:[1852/3600,0]},
  Time: {ms:[.001,0],s:[1,0],min:[60,0],h:[3600,0],day:[86400,0],week:[604800,0]},
  Data: {B:[1,0],kB:[1000,0],MB:[1000000,0],GB:[1000000000,0],TB:[1000000000000,0],KiB:[1024,0],MiB:[1048576,0],GiB:[1073741824,0],TiB:[1099511627776,0]}
};
export function convertUnit(category, value, from, to) {
  const group=units[category];
  if (!group || !Object.hasOwn(group,from) || !Object.hasOwn(group,to) || !Number.isFinite(value)) return NaN;
  const [a,b]=group[from], [c,d]=group[to];
  const base=value*a+b;
  if (category==='Temperature' && base < -273.15-1e-10) return NaN;
  return (base-d)/c;
}
export function init() {
  const category=$('unit-category'), from=$('unit-from'), to=$('unit-to'), amount=$('unit-amount'), result=$('unit-result'), copy=$('unit-copy');
  let value='';
  const options=(select,keys)=>select.replaceChildren(...keys.map(key=>new Option(key,key)));
  options(category,Object.keys(units));
  const render=()=>{
    const n=amount.value.trim()===''?NaN:convertUnit(category.value,Number(amount.value),from.value,to.value);
    value=Number.isFinite(n)?String(Number(n.toPrecision(12))):'';
    result.textContent=value?value+' '+to.value:'Enter a valid value';
    copy.disabled=!value;
  };
  const change=()=>{const keys=Object.keys(units[category.value]);options(from,keys);options(to,keys);from.selectedIndex=keys.length>1?1:0;to.selectedIndex=0;render();};
  category.onchange=change;from.onchange=to.onchange=amount.oninput=render;
  $('unit-swap').onclick=()=>{const old=from.value;from.value=to.value;to.value=old;render();};
  copy.onclick=e=>copyWithFeedback(e.currentTarget,value+' '+to.value);
  change();
}
