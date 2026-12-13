// Real browser test against the static Pages build, with the production CSP.
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const require=createRequire(import.meta.url);
const {chromium,firefox}=require(process.env.PLAYWRIGHT_PATH||'playwright');
const csp=(await readFile('public/_headers','utf8')).match(/Content-Security-Policy: (.*)/)[1];
const root=resolve('public');
const server=createServer(async(req,res)=>{try{const p=resolve(root,'.'+new URL(req.url,'http://localhost').pathname.replace(/\/$/,'/index.html'));if(!p.startsWith(root+'/'))throw Error('path');const b=await readFile(p);res.writeHead(200,{'Content-Security-Policy':csp,'Content-Type':({'.html':'text/html','.css':'text/css','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.svg':'image/svg+xml','.wasm':'application/wasm'})[extname(p)]||'application/octet-stream'});res.end(b);}catch{res.writeHead(404);res.end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const url='http://127.0.0.1:'+server.address().port+'/#dimensions';
const obj=Buffer.from('v 0 0 0\nv 2 0 0\nv 0 3 0\nv 0 0 4\nf 1 2 3\nf 1 3 4\nf 1 4 2\nf 2 4 3');
function glb(){
 const verts=Buffer.alloc(48);[0,0,0,2,0,0,0,3,0,0,0,4].forEach((v,i)=>verts.writeFloatLE(v,i*4));
 const ix=Buffer.alloc(24);[0,1,2,0,2,3,0,3,1,1,3,2].forEach((v,i)=>ix.writeUInt16LE(v,i*2));
 const data=Buffer.from(JSON.stringify({asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0,scale:[.01,.01,.01]}],meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],buffers:[{byteLength:72}],bufferViews:[{buffer:0,byteOffset:0,byteLength:48},{buffer:0,byteOffset:48,byteLength:24}],accessors:[{bufferView:0,componentType:5126,count:4,type:'VEC3',min:[0,0,0],max:[2,3,4]},{bufferView:1,componentType:5123,count:12,type:'SCALAR'}]}));
 const n=Math.ceil(data.length/4)*4,b=Buffer.alloc(20+n+8+72,0);b.writeUInt32LE(0x46546c67,0);b.writeUInt32LE(2,4);b.writeUInt32LE(b.length,8);b.writeUInt32LE(n,12);b.writeUInt32LE(0x4e4f534a,16);b.fill(32,20,20+n);data.copy(b,20);b.writeUInt32LE(72,20+n);b.writeUInt32LE(0x004e4942,24+n);verts.copy(b,28+n);ix.copy(b,76+n);return b;
}
try{
 for(const [name,engine] of [['chromium',chromium],['firefox',firefox]]){
  const browser=await engine.launch({headless:true});
  try{
   const page=await browser.newPage({viewport:{width:1280,height:900},acceptDownloads:true});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(url);await page.locator('#dimensions').waitFor();await page.locator('.dim-object').first().waitFor();
   assert.equal(await page.locator('.dim-object').count(),3);
   await page.locator('#dim-quick').fill('21 x 48 x 45 cm');await page.locator('#dim-quick-add').click();assert.equal(await page.locator('.dim-object').count(),4);
   assert.equal(await page.getByLabel('Box 4 W',{exact:true}).inputValue(),'210');
   await page.getByLabel('Box 4 W',{exact:true}).fill('220');await page.getByLabel('Box 4 W',{exact:true}).press('Tab');assert.match(await page.locator('#dim-stats').innerText(),/47.52/);
   await page.locator('#dim-undo').click();assert.equal(await page.getByLabel('Box 4 W',{exact:true}).inputValue(),'210');
   await page.locator('#dim-redo').click();assert.equal(await page.getByLabel('Box 4 W',{exact:true}).inputValue(),'220');
   await page.locator('[data-mode=fit]').click();assert.match(await page.locator('#dim-fit-result').innerText(),/^Fits/);
   await page.locator('#dim-item').selectOption('3');assert.match(await page.locator('#dim-fit-result').innerText(),/^Does not fit/);
   await page.locator('[data-mode=overlay]').click();await page.locator('[data-view=front]').click();
   await page.locator('[data-mode=arrange]').click();assert.equal(await page.locator('[data-view=top]').getAttribute('aria-pressed'),'true');
   await page.locator('#dim-model').setInputFiles({name:'test.obj',mimeType:'text/plain',buffer:obj});await page.getByLabel('test.obj W',{exact:true}).waitFor();assert.equal(await page.getByLabel('test.obj L',{exact:true}).inputValue(),'4');
   await page.locator('#dim-model').setInputFiles({name:'test.glb',mimeType:'model/gltf-binary',buffer:glb()});await page.getByLabel('test.glb W',{exact:true}).waitFor({timeout:10000});assert.equal(Number(await page.getByLabel('test.glb W',{exact:true}).inputValue()),20);
   const stl=Buffer.alloc(134);stl.writeUInt32LE(1,80);[0,0,0,3,0,0,0,2,4].forEach((v,i)=>stl.writeFloatLE(v,96+i*4));await page.locator('#dim-model').setInputFiles({name:'test.stl',mimeType:'application/octet-stream',buffer:stl});await page.getByLabel('test.stl H',{exact:true}).waitFor();assert.equal(await page.getByLabel('test.stl H',{exact:true}).inputValue(),'2');
   await page.locator('#dim-model').setInputFiles({name:'bad.obj',mimeType:'text/plain',buffer:Buffer.from('bad')});await page.waitForFunction(()=>document.querySelector('#dim-status').textContent.includes('No valid'));
   await page.locator('[data-mode=compare]').click();await page.locator('[data-view="3d"]').click();
   const [dl]=await Promise.all([page.waitForEvent('download'),page.locator('#dim-save').click()]);const scene=await readFile(await dl.path());assert.equal(JSON.parse(scene).objects.length,7);
   const [png]=await Promise.all([page.waitForEvent('download'),page.locator('#dim-png').click()]);const bytes=await readFile(await png.path());assert.equal(bytes.subarray(1,4).toString(),'PNG');assert.ok(bytes.length>1000);
   await page.reload();await page.locator('.dim-object').first().waitFor();assert.equal(await page.locator('.dim-object').count(),7);
   await page.locator('#dim-clear').click();assert.equal(await page.locator('.dim-object').count(),0);
   await page.locator('#dim-open').setInputFiles({name:'scene.json',mimeType:'application/json',buffer:scene});await page.locator('.dim-object').first().waitFor();assert.equal(await page.locator('.dim-object').count(),7);
   await page.screenshot({path:'/tmp/lt-dim-'+name+'-desktop.png',fullPage:true});
   await page.setViewportSize({width:390,height:844});await page.waitForTimeout(200);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'phone overflow');
   await page.screenshot({path:'/tmp/lt-dim-'+name+'-mobile.png',fullPage:true});
   assert.deepEqual(errors,[]);console.log(name+': desktop and mobile, inputs, fit, views, OBJ/GLB/STL, invalid import, PNG and JSON download, reload and scene import passed');
  }finally{await browser.close();}
 }
}finally{server.close();}
