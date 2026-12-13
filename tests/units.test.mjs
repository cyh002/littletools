import test from 'node:test';
import assert from 'node:assert/strict';
import {convertUnit} from '../public/js/labs/units.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} differs from ${b}`);
test('converts length, volume, speed and data sizes',()=>{
  near(convertUnit('Length',1,'in','cm'),2.54);
  near(convertUnit('Volume',1,'US gal','L'),3.785411784);
  near(convertUnit('Volume',1,'UK gal','L'),4.54609);
  near(convertUnit('Speed',36,'km/h','m/s'),10);
  near(convertUnit('Data',1,'GiB','GB'),1.073741824);
});
test('affine temperatures and invalid values',()=>{
  near(convertUnit('Temperature',100,'°C','°F'),212);
  near(convertUnit('Temperature',32,'°F','K'),273.15);
  near(convertUnit('Temperature',0,'K','°C'),-273.15);
  assert.ok(Number.isNaN(convertUnit('Temperature',-1,'K','°F')));
  assert.ok(Number.isNaN(convertUnit('Length',1,'kg','m')));
  assert.ok(Number.isNaN(convertUnit('Length',Infinity,'m','cm')));
});
