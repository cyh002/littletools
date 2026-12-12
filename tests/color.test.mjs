import {test} from 'node:test';
import assert from 'node:assert/strict';
import {defaults,normalize,rgb,hsv,fromHSV,formats,contrast,onAccent,harmonies,counterpart,exportTheme,importTheme,seasonalPalettes,seasonalVariation} from '../public/js/labs/color-core.js';
test('HEX parsing and RGB / HSV / HSL conversion',()=>{
  assert.equal(normalize('#abc'),'#AABBCC');assert.throws(()=>normalize('red'));
  assert.deepEqual(rgb('#FF8000'),[255,128,0]);
  for(const x of ['#000000','#FFFFFF','#D4A600','#FF0000','#00FF00','#0000FF','#8A8170'])assert.equal(fromHSV(...hsv(x)),x);
  assert.deepEqual(formats('#FF0000'),{hex:'#FF0000',rgb:'rgb(255, 0, 0)',hsl:'hsl(0, 100%, 50%)'});
});
test('WCAG contrast and automatic readable button text',()=>{
  assert.equal(contrast('#000','#fff'),21);assert.equal(contrast('#fff','#fff'),1);
  for(let i=0;i<256;i++){const x=fromHSV(i*7,1,i/255);assert.ok(contrast(x,onAccent(x))>=4.5);}
});
test('counterpart and harmonies',()=>{
  const p=defaults();for(const target of ['dark','light']){const x=counterpart(p[target==='dark'?'light':'dark'],target);assert.ok(contrast(x.text,x.background)>=4.5);assert.ok(contrast(x.muted,x.surface)>=4.5);assert.ok(contrast(x.accent,x.background)>=3);}
  assert.deepEqual(harmonies('#FF0000','complementary'),['#FF0000','#00FFFF']);
});
test('theme CSS, Tailwind, JSON export round trips; invalid imports rejected',()=>{
  const p=defaults();
  for(const mode of ['css','tailwind','json'])assert.deepEqual(importTheme(exportTheme(p,mode)),p);
  assert.match(exportTheme(p,'css'),/prefers-color-scheme: dark/);assert.match(exportTheme(p,'css'),/data-theme="dark"/);assert.match(exportTheme(p,'ai'),/on-accent/);
  assert.throws(()=>importTheme('{}'));assert.throws(()=>importTheme('x'.repeat(20001)));assert.throws(()=>importTheme(JSON.stringify({...p,dark:{...p.dark,text:'url(evil)'}})));
});

test('12 seasonal palettes and bounded variations',()=>{
  assert.equal(Object.values(seasonalPalettes).flatMap(Object.keys).length,12);
  for(const [season,tones] of Object.entries(seasonalPalettes))for(const [tone,colors] of Object.entries(tones)){
    assert.equal(colors.length,10);
    assert.deepEqual(seasonalVariation(season,tone,()=>.5),colors);
    assert.equal(seasonalVariation(season,tone,()=>.9).length,colors.length);
    for(const x of seasonalVariation(season,tone,()=>.9))assert.equal(normalize(x),x);
  }
  assert.throws(()=>seasonalVariation('Winter','Soft'));
});
