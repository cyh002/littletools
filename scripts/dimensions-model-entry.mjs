// Build-time bundled, local-only GLB geometry import. No runtime CDN or external assets.
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {Vector3} from 'three';
export async function readGLB(buffer){
 const dv=new DataView(buffer);
 if(buffer.byteLength<20||dv.getUint32(0,true)!==0x46546c67||dv.getUint32(4,true)!==2||dv.getUint32(8,true)!==buffer.byteLength)throw Error('Invalid GLB 2.0 file.');
 const n=dv.getUint32(12,true);
 if(n>buffer.byteLength-20||dv.getUint32(16,true)!==0x4e4f534a)throw Error('Invalid GLB JSON chunk.');
 const data=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,20,n)));
 if(data.extensionsRequired?.length||data.buffers?.some(b=>b.uri!==undefined)||data.skins?.length||data.animations?.length)throw Error('Use a static, uncompressed, self-contained GLB model.');
 if((data.nodes?.length||0)>256||(data.meshes?.length||0)>256||(data.accessors?.length||0)>512||data.accessors?.some(a=>!Number.isSafeInteger(a.count)||a.count<0||a.count>300000||a.sparse)||data.buffers?.some(b=>!Number.isSafeInteger(b.byteLength)||b.byteLength<0||b.byteLength>buffer.byteLength))throw Error('GLB exceeds geometry complexity limits.');
 const seen=new Set(),active=new Set();
 function walk(i){if(!Number.isInteger(i)||i<0||i>=(data.nodes?.length||0)||active.has(i)||seen.has(i))throw Error('GLB has an invalid node hierarchy.');active.add(i);seen.add(i);for(const child of data.nodes[i].children||[])walk(child);active.delete(i);}
 for(const i of (data.scenes?.[data.scene||0]?.nodes||[]))walk(i);
 for(const n of data.nodes||[])delete n.extensions;
 // Strip all textures, materials and extension payloads before parsing. Never fetch external assets.
 delete data.images;delete data.textures;delete data.samplers;delete data.materials;delete data.extensions;delete data.extensionsUsed;
 for(const mesh of data.meshes||[])for(const primitive of mesh.primitives||[]){delete primitive.material;delete primitive.extensions;if(primitive.mode!==undefined&&primitive.mode!==4)throw Error('Only triangle meshes are supported.');}
 const json=new TextEncoder().encode(JSON.stringify(data)),padding=(4-json.length%4)%4,oldEnd=20+n;
 const bytes=new Uint8Array(20+json.length+padding+buffer.byteLength-oldEnd),head=new DataView(bytes.buffer);
 head.setUint32(0,0x46546c67,true);head.setUint32(4,2,true);head.setUint32(8,bytes.length,true);head.setUint32(12,json.length+padding,true);head.setUint32(16,0x4e4f534a,true);
 bytes.set(json,20);bytes.fill(32,20+json.length,20+json.length+padding);bytes.set(new Uint8Array(buffer,oldEnd),20+json.length+padding);
 const gltf=await new GLTFLoader().parseAsync(bytes.buffer,'');
 gltf.scene.updateMatrixWorld(true);
 const meshes=[];let count=0;const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity],v=new Vector3();
 gltf.scene.traverse(o=>{if(!o.isMesh)return;const p=o.geometry.getAttribute('position'),idx=o.geometry.index;if(!p)return;const n=idx?idx.count:p.count;if(n%3||n>300000||count+n/3>100000)throw Error('GLB triangle count exceeds 100,000.');count+=n/3;
 for(let i=0;i<p.count;i++){v.fromBufferAttribute(p,i).applyMatrix4(o.matrixWorld);for(const [k,a] of [v.x,v.y,v.z].entries()){if(!Number.isFinite(a))throw Error('Invalid geometry.');min[k]=Math.min(min[k],a);max[k]=Math.max(max[k],a);}}meshes.push({o,p,idx,n});});
 const dims=max.map((a,i)=>a-min[i]);if(!count||!dims.every(a=>Number.isFinite(a)&&a>0))throw Error('Model must have nonzero width, height and depth.');
 const step=Math.max(1,Math.ceil(count/1800)),faces=[];let t=0;
 for(const {o,p,idx,n} of meshes)for(let i=0;i<n;i+=3,t++){if(t%step)continue;faces.push([0,1,2].map(k=>{v.fromBufferAttribute(p,idx?idx.getX(i+k):i+k).applyMatrix4(o.matrixWorld);return [v.x,v.y,v.z].map((a,j)=>Math.max(0,Math.min(1,(a-min[j])/dims[j])));}));}
 return {dims:dims.map(d=>d*1000),faces,sampled:step>1};
}
