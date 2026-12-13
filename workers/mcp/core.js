// A deliberately small, inspectable 2025-era Streamable HTTP fixture, not a full MCP SDK.
import {size} from '../shared/limits.js';
export const TTL=86400000, MAX_CALLS=100, MAX_CONFIG=32768, MAX_BODY=8192, MAX_EDITS=30;
const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x);
const own=(o,k)=>Object.hasOwn(o,k);
export function config(c){
 if(!object(c)||size(JSON.stringify(c))>MAX_CONFIG)throw Error('Configuration too large or invalid');
 if(!['none','bearer','header'].includes(c.auth)||!['normal','experimental'].includes(c.mode))throw Error('Invalid mode or auth');
 if(!Array.isArray(c.tools)||c.tools.length>20)throw Error('At most 20 tools');
 const names=new Set();
 for(const t of c.tools){
  if(!object(t)||!object(t.definition)||!object(t.result))throw Error('Each tool needs definition and result objects');
  const d=t.definition;
  if(typeof d.name!=='string'||!/^[A-Za-z0-9_.-]{1,64}$/.test(d.name)||names.has(d.name))throw Error('Tool names must be unique and simple');
  names.add(d.name);
  if(c.mode==='normal'&&(!object(d.inputSchema)||d.inputSchema.type!=='object'||!Array.isArray(t.result.content)))throw Error('Normal mode needs an object inputSchema and content array');
 }
 const overrides=c.overrides??{};
 if(!object(overrides)||Object.keys(overrides).length>20)throw Error('Invalid overrides');
 for(const [k,v] of Object.entries(overrides)){
  if(!/^[A-Za-z0-9_./-]{1,80}$/.test(k)||!object(v)||(!own(v,'result')&&!own(v,'error')&&!own(v,'raw')))throw Error('Invalid method override');
  if(own(v,'raw')&&typeof v.raw!=='string')throw Error('Raw must be text');
 }
 const delay=c.delay??0,status=c.status??200;
 if(!Number.isInteger(delay)||delay<0||delay>2000||![200,400,401,403,404,429,500,503,504].includes(status))throw Error('Invalid delay or HTTP status');
 if(c.mode==='normal'&&(Object.keys(overrides).length||status!==200))throw Error('Select experimental mode for overrides and HTTP faults');
 return {mode:c.mode,auth:c.auth,tools:c.tools,overrides,delay,status,sse:c.sse===true};
}
const versions=['2025-11-25','2025-06-18','2025-03-26'];
export function rpc(c,msg){
 const id=object(msg)&&own(msg,'id')&&(typeof msg.id==='string'||typeof msg.id==='number')?msg.id:null;
 const error=(code,message,status=200)=>({status,body:{jsonrpc:'2.0',id,error:{code,message}}});
 const result=value=>({status:200,body:{jsonrpc:'2.0',id,result:value}});
 if(!object(msg)||msg.jsonrpc!=='2.0'||typeof msg.method!=='string'||(own(msg,'id')&&id===null))return error(-32600,'Invalid Request',400);
 if(!own(msg,'id'))return {status:202,body:null};
 if(c.status!==200)return {status:c.status,body:{error:'Synthetic HTTP fault'}};
 const method=msg.method,p=object(msg.params)?msg.params:{};
 if(c.mode==='experimental'&&own(c.overrides,method)){
  const o=c.overrides[method];
  if(own(o,'raw'))return {status:200,raw:o.raw,body:null};
  if(own(o,'error'))return {status:200,body:{jsonrpc:'2.0',id,error:o.error}};
  return result(o.result);
 }
 switch(method){
 case 'initialize': return result({protocolVersion:versions.includes(p.protocolVersion)?p.protocolVersion:versions[0],capabilities:{tools:{},resources:{},prompts:{}},serverInfo:{name:'littletools-mock-mcp',version:'0.1.0'}});
 case 'ping': return result({});
 case 'tools/list': return result({tools:c.tools.map(t=>t.definition)});
 case 'tools/call': {
  const t=c.tools.find(t=>t.definition.name===p.name);
  return t?result(t.result):error(-32602,'Unknown tool');
 }
 case 'resources/list': return result({resources:[]});
 case 'resources/templates/list':return result({resourceTemplates:[]});
 case 'prompts/list':return result({prompts:[]});
 case 'resources/read':case 'prompts/get':return error(-32602,'Not configured');
 default:return error(-32601,'Method not found');
 }
}
// Only a small allowlist of headers is displayed; values of all other headers are omitted.
export function metadata(headers){
 const out={};
 for(const k of ['content-type','accept','mcp-protocol-version','mcp-method','mcp-name','user-agent']){
  if(headers.has(k))out[k]=headers.get(k).slice(0,512);
 }
 out.authorization=headers.has('authorization')?'[present; redacted]':'[absent]';
 out.customToken=headers.has('x-lab-token')?'[present; redacted]':'[absent]';
 return out;
}
export function redact(v,depth=0){
 if(depth>12)return '[depth limit]';
 if(Array.isArray(v))return v.map(x=>redact(x,depth+1));
 if(object(v))return Object.fromEntries(Object.entries(v).map(([k,x])=>[k,/token|secret|password|authorization|cookie|api.?key|credential/i.test(k)?'[redacted]':redact(x,depth+1)]));
 return v;
}
