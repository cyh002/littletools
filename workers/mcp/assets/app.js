import {renderConsole} from './console.js';
const $=id=>document.getElementById(id);
const tool=(name,description,inputSchema,result,outputSchema)=>({definition:{name,description,inputSchema,...(outputSchema?{outputSchema}:{})},result});
const textResult=text=>({content:[{type:'text',text}]});
const obj=(properties={},required=[])=>({type:'object',properties,required});
const normal=(tools)=>({mode:'normal',auth:'none',tools,overrides:{},status:200,delay:0,sse:false});
const echo=tool('echo','Return a fixed synthetic message',obj({message:{type:'string'}},['message']),textResult('Synthetic echo response'));
const examples={
 '01 · Discovery and invocation':{lesson:'Connect a client, find initialize and tools/list, then ask it to call echo. What ID connects the request to the response?',c:normal([echo])},
 '02 · Structured output':{lesson:'Compare content with structuredContent. Change outputSchema and ask the client to call the tool again.',c:normal([tool('get_customer','Return a synthetic customer',obj({id:{type:'integer'}},['id']),{...textResult('{"name":"Alice","active":true}'),structuredContent:{name:'Alice',active:true}},obj({name:{type:'string'},active:{type:'boolean'}},['name','active']))])},
 '03 · Nested schema':{lesson:'Inspect how the agent builds arrays, enums and nested objects. Change a required field and reconnect.',c:normal([tool('create_order','Synthetic order only',obj({items:{type:'array',items:obj({sku:{type:'string'},qty:{type:'integer',minimum:1}},['sku','qty'])},priority:{type:'string',enum:['low','high']}},['items']),textResult('Synthetic order accepted'))])},
 '04 · Tool-level error':{lesson:'HTTP 200 can still indicate a failed tool. Observe isError and compare with an HTTP 429.',c:normal([tool('get_record','Look up synthetic record',obj({id:{type:'string'}},['id']),{...textResult('Record not found'),isError:true})])},
 '05 · Bearer authentication':{lesson:'Try without the generated token, then with it. Does the gateway forward Authorization?',c:{...normal([echo]),auth:'bearer'}},
 '06 · Custom header':{lesson:'Set X-Lab-Token to the generated token. Look for header presence in the trace.',c:{...normal([echo]),auth:'header'}},
 '07 · SSE response':{lesson:'Compare application/json with a single text/event-stream response. This is not the original HTTP+SSE transport.',c:{...normal([echo]),sse:true}},
 '08 · HTTP failure':{lesson:'Start normal, connect, then apply this preset as a live edit to see how a client retries a 429.',c:{...normal([echo]),mode:'experimental',status:429}},
 '09 · Resources and prompts':{lesson:'Inspect resources/list and prompts/list. These fixed responses simulate resources/read and prompts/get; no real files or prompts are accessed.',c:{...normal([echo]),mode:'experimental',overrides:{'resources/list':{result:{resources:[{uri:'lab://sample',name:'Sample document',mimeType:'text/plain'}]}},'resources/read':{result:{contents:[{uri:'lab://sample',mimeType:'text/plain',text:'Synthetic document'}]}},'prompts/list':{result:{prompts:[{name:'summarize',description:'Synthetic prompt'}]}},'prompts/get':{result:{messages:[{role:'user',content:{type:'text',text:'Summarize the synthetic document'}}]}}}}},
 '10 · Raw protocol experiment':{lesson:'Override tools/list with deliberately malformed JSON. Compare transport and protocol failure. Edit the method key to test another operation.',c:{...normal([echo]),mode:'experimental',overrides:{'tools/list':{raw:'not valid JSON'}}}},
 '11 · Delay and caching':{lesson:'Observe a two-second server delay. Apply a new tool description while connected and see whether the client refreshes its tool cache.',c:{...normal([echo]),delay:2000}},
 '12 · Troubleshooting challenge':{lesson:'Connect a client, try calling the advertised tool, then inspect its response and explain the difference between discovery and execution.',c:{...normal([echo]),mode:'experimental',overrides:{'tools/call':{error:{code:-32602,message:'Synthetic invalid parameters'}}}}}
};
let session=null,socket=null,widget=null,challenge='',traces=[],enabled=false,busy=false,ready=false;
let draft=structuredClone(normal([echo])),activeTab='tools',selectedTool=0,invalid=false;
const status=t=>$('status').textContent=t;
const pretty=v=>JSON.stringify(v,null,2);
const objValue=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function check(c){
 if(!objValue(c)||!Array.isArray(c.tools)||c.tools.length>20||!c.tools.every(t=>objValue(t)&&objValue(t.definition)&&objValue(t.result)))throw Error('Expected up to 20 tools, each with definition and result objects.');
 if(!['none','bearer','header'].includes(c.auth)||!['normal','experimental'].includes(c.mode))throw Error('Invalid auth or mode.');
 if(![200,400,401,403,404,429,500,503,504].includes(c.status??200)||!Number.isInteger(c.delay??0)||(c.delay??0)<0||(c.delay??0)>2000)throw Error('Invalid HTTP status or delay (0–2000 ms).');
 if(!objValue(c.overrides??{}))throw Error('Method overrides must be an object.');
 return c;
}
function paint(node,text){
 const re=/"(?:\\.|[^"\\])*"(?=\s*:)|"(?:\\.|[^"\\])*"|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|\b(?:true|false|null)\b|[{}\[\]:,]/g;
 const frag=document.createDocumentFragment();let last=0;
 for(const m of text.matchAll(re)){
  if(m.index>last)frag.append(document.createTextNode(text.slice(last,m.index)));
  const span=document.createElement('span'),v=m[0];
  span.className='json-'+(v[0]==='"'?(/^\s*:/.test(text.slice(m.index+v.length))?'key':'string'):v==='null'?'null':v==='true'||v==='false'?'boolean':/^[{}\[\]:,]$/.test(v)?'punct':'number');
  span.textContent=v;frag.append(span);last=m.index+v.length;
 }
 frag.append(document.createTextNode(text.slice(last)));node.replaceChildren(frag);
}
const editors=['cfg','definition','result','overrides'];
const layers=new Map();
for(const id of editors){
 const ta=$(id),wrap=document.createElement('div'),pre=document.createElement('pre');
 wrap.className='json-editor';pre.className='json-layer';pre.setAttribute('aria-hidden','true');
 ta.setAttribute('wrap','off');ta.parentNode.insertBefore(wrap,ta);wrap.append(pre,ta);layers.set(id,pre);
 ta.addEventListener('scroll',()=>{pre.scrollTop=ta.scrollTop;pre.scrollLeft=ta.scrollLeft;});
}
function highlight(id){const ta=$(id),pre=layers.get(id);paint(pre,ta.value+'\n');pre.scrollTop=ta.scrollTop;pre.scrollLeft=ta.scrollLeft;}
function put(id,v){$(id).value=v;highlight(id);}
function sync(){
 $('start').disabled=busy||!!session||!enabled||!challenge||invalid;
 $('apply').disabled=busy||!session||!ready||invalid;
 $('stop').disabled=busy||!session;
 $('probe').disabled=!ready;
 $('state').textContent=ready?'Live':session?'Disconnected / connecting':'Stopped';
 $('state').dataset.state=ready?'live':session?'waiting':'idle';
}
function hint(){
 $('auth-hint').textContent=draft.auth==='none'?'No credentials required; anyone with the temporary URL can call it.':draft.auth==='bearer'?'A temporary Bearer token is generated on spin up.':'A temporary X-Lab-Token value is generated on spin up.';
}
function setValidity(ok,msg=''){
 invalid=!ok;$('config-status').textContent=msg||(!ok?'Invalid JSON':'');
 $('config-status').classList.toggle('invalid',!ok);sync();
}
function fillTool(){
 selectedTool=Math.min(selectedTool,Math.max(0,draft.tools.length-1));
 const sel=$('tool-select');sel.replaceChildren();
 draft.tools.forEach((t,i)=>sel.add(new Option(typeof t.definition.name==='string'?t.definition.name:'Tool '+(i+1),String(i))));
 sel.value=String(selectedTool);const t=draft.tools[selectedTool];
 put('definition',t?pretty(t.definition):'');put('result',t?pretty(t.result):'');
 $('definition').disabled=$('result').disabled=$('remove-tool').disabled=!t;
 $('add-tool').disabled=draft.tools.length>=20;
}
function render(){
 $('auth-mode').value=draft.auth;$('transport').value=draft.sse?'sse':'json';$('delay').value=draft.delay??0;
 $('mode').value=draft.mode;$('http-status').value=String(draft.status??200);put('overrides',pretty(draft.overrides??{}));
 put('cfg',pretty(draft));fillTool();hint();setValidity(true,session?'Draft configuration · Apply changes to update running server.':'Configuration ready.');
}
function readActive(){
 let c=structuredClone(draft);
 if(activeTab==='raw')c=JSON.parse($('cfg').value);
 else if(activeTab==='tools'&&c.tools[selectedTool]){
  c.tools[selectedTool]={...c.tools[selectedTool],definition:JSON.parse($('definition').value),result:JSON.parse($('result').value)};
 }else if(activeTab==='faults'){
  c.mode=$('mode').value;c.status=Number($('http-status').value);c.overrides=JSON.parse($('overrides').value);
 }
 return check(c);
}
function commitActive(){
 try{draft=readActive();setValidity(true,session?'Draft configuration · Apply changes to update running server.':'Configuration ready.');return true;}
 catch(e){setValidity(false,e.message);return false;}
}
const parse=()=>{if(!commitActive())throw Error('Fix configuration errors first.');return structuredClone(draft);};
function switchTab(tab){
 if(tab===activeTab)return;
 if(!commitActive())return;
 activeTab=tab;render();
 for(const t of ['tools','raw','faults']){$('tab-'+t).setAttribute('aria-selected',String(t===tab));$(t+'-panel').hidden=t!==tab;}
}
for(const t of ['tools','raw','faults'])$('tab-'+t).onclick=()=>switchTab(t);
for(const id of editors)$(id).addEventListener('input',()=>{highlight(id);if(commitActive()&&id==='cfg'){
 $('auth-mode').value=draft.auth;$('transport').value=draft.sse?'sse':'json';$('delay').value=draft.delay??0;hint();
 }});
function changeConnection(){
 const next={auth:$('auth-mode').value,sse:$('transport').value==='sse',delay:Number($('delay').value)};
 if(!commitActive()){ $('auth-mode').value=draft.auth;$('transport').value=draft.sse?'sse':'json';$('delay').value=draft.delay??0;return;}
 try{draft=check({...draft,...next});render();}catch(e){render();status(e.message);}
}
for(const id of ['auth-mode','transport','delay'])$(id).addEventListener('change',changeConnection);
for(const id of ['mode','http-status'])$(id).addEventListener('change',()=>{commitActive();});
$('tool-select').onchange=()=>{const n=Number($('tool-select').value);if(!commitActive()){$('tool-select').value=String(selectedTool);return;}selectedTool=n;fillTool();};
$('add-tool').onclick=()=>{if(!commitActive()||draft.tools.length>=20)return;let n=1;while(draft.tools.some(t=>t.definition.name==='test_'+n))n++;draft.tools.push(tool('test_'+n,'Synthetic test tool',obj(),textResult('Synthetic response')));selectedTool=draft.tools.length-1;render();};
$('remove-tool').onclick=()=>{if(!commitActive())return;draft.tools.splice(selectedTool,1);render();};
function replaceDraft(c){draft=check(structuredClone(c));selectedTool=0;render();}
for(const name of Object.keys(examples))$('preset').add(new Option(name,name));
function lesson(){$('lesson').textContent=examples[$('preset').value].lesson;}
$('preset').onchange=lesson;lesson();
$('load-example').onclick=()=>{if(!confirm('Replace the current draft with this example? The running server is unchanged until you apply.'))return;replaceDraft(examples[$('preset').value].c);};
$('reset').onclick=()=>{if(confirm('Reset the draft to the basic MCP configuration?'))replaceDraft(normal([echo]));};
$('format').onclick=()=>{if(commitActive())put('cfg',pretty(draft));};
render();
function saveFile(name,data){const a=document.createElement('a');const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}
$('export').onclick=()=>{try{saveFile('mcp-experiment.json',parse());}catch(e){status(e.message);}};
$('local').onclick=()=>{try{localStorage.setItem('mock-mcp-config',JSON.stringify(parse()));status('Synthetic configuration saved in this browser');}catch(e){status('Cannot save: '+e.message);}};
$('restore').onclick=()=>{try{const c=localStorage.getItem('mock-mcp-config');if(!c)throw Error('No saved experiment');replaceDraft(JSON.parse(c));}catch(e){status(e.message);}};
function authView(){
 const mode=session.config.auth;$('auth').textContent=mode==='none'?'No authentication (unguessable URL)':'Set '+(mode==='bearer'?'Authorization: Bearer ':'X-Lab-Token: ')+session.client;
 $('copy-auth').hidden=mode==='none';
}
$('copy-auth').onclick=()=>{if(session&&session.config.auth!=='none')navigator.clipboard.writeText((session.config.auth==='bearer'?'Authorization: Bearer ':'X-Lab-Token: ')+session.client).catch(()=>status('Select and copy the displayed header.'));};
function isError(t){return t.status>=400||!!t.response?.error||t.response?.result?.isError===true;}
function renderTraces(){
 const root=$('traces'),filter=$('filter').value;
 const shown=traces.filter(t=>filter==='all'||(filter==='errors'?isError(t):filter==='other'?!['initialize','tools/list','tools/call'].includes(t.request?.method):t.request?.method===filter));
 const existing=new Map([...root.children].map(d=>[d.dataset.count,d]));
 const nodes=shown.slice().reverse().map(t=>{
  if(existing.has(String(t.count)))return existing.get(String(t.count));
  const d=document.createElement('details'),s=document.createElement('summary');d.dataset.count=t.count;
  const badge=document.createElement('span');badge.className='http-status '+(isError(t)?'error':'ok');badge.textContent=t.status;
  s.append(badge,document.createTextNode(' '+t.method+' '+(t.request?.method||'transport')+' · '+t.ms+' ms'));
  d.append(s);
  for(const [label,value] of [['Request headers',t.headers],['Request body',t.request],['Response body',t.response],['Metadata',{at:t.at,count:t.count,responseType:t.responseType,ms:t.ms}]]){
   const h=document.createElement('h3'),pre=document.createElement('div');h.textContent=label;pre.className='json-output structured-output';pre.tabIndex=0;const text=pretty(value??null);pre.textContent=text;d.append(h,pre);d.addEventListener('toggle',()=>{if(d.open)renderConsole(pre,text,false,label);});
  }return d;
 });
 root.replaceChildren(...nodes);
 $('trace-empty').hidden=shown.length>0;$('trace-empty').textContent=traces.length?'No matching traffic.':'No traffic yet. Spin up a server and connect your MCP client.';
 $('trace-count').textContent=traces.length+' requests';
}
function addTrace(t){traces.push(t);if(traces.length>100)traces.shift();renderTraces();}
$('filter').onchange=renderTraces;
$('clear').onclick=()=>{traces=[];renderTraces();};
$('download').onclick=()=>saveFile('mcp-traces.json',traces);
async function request(path,method,data,owner){const r=await fetch(path,{method,headers:{...(data?{'Content-Type':'application/json'}:{}),...(owner?{Authorization:'Bearer '+owner}:{})},...(data?{body:JSON.stringify(data)}:{})});const v=r.status===204?{}:await r.json();if(!r.ok)throw Error(v.error||'HTTP '+r.status);return v;}
$('start').onclick=async()=>{if(busy)return;busy=true;sync();try{const c=parse();session={...await request('/api/create','POST',{config:c,challenge}),config:c};const url=location.origin+'/s/'+session.id+'/mcp';$('url').value=url;authView();$('connection').hidden=false;$('expiry').textContent='Expires '+new Date(session.expires).toLocaleString();socket=new WebSocket(location.origin.replace(/^http/,'ws')+'/listen/'+session.id,['littletools-v1','lt.'+session.owner]);socket.onmessage=e=>{const t=JSON.parse(e.data);if(t.type==='ready'){ready=true;sync();status('Ready. Connect your client.');}else if(t.type==='trace')addTrace(t);};socket.onclose=()=>{ready=false;sync();status('Inspector disconnected; spin down and create a new session.');};status('Connecting live inspector…');}catch(e){status(e.message);}finally{busy=false;challenge='';if(widget!==null)window.turnstile?.reset(widget);sync();}};
$('apply').onclick=async()=>{if(!session||!ready||busy)return;busy=true;sync();try{const c=parse();await request('/api/session/'+session.id,'PUT',c,session.owner);session.config=c;authView();status('Applied. Some clients cache discovery; reconnect if needed.');}catch(e){status(e.message);}finally{busy=false;sync();}};
$('stop').onclick=async()=>{if(!session||busy)return;busy=true;sync();try{await request('/api/session/'+session.id,'DELETE',null,session.owner);if(socket){socket.onclose=null;socket.close();}session=null;ready=false;$('connection').hidden=true;$('url').value='';$('auth').textContent='';$('clear').click();status('Session destroyed.');}catch(e){status(e.message);}finally{busy=false;sync();}};
$('copy').onclick=()=>navigator.clipboard.writeText($('url').value).catch(()=>{$('url').select();});
const rpc={jsonrpc:'2.0',id:1,method:'tools/list'};
$('probe').onclick=async()=>{if(!session||!ready)return;try{const headers={'Content-Type':'application/json',Accept:'application/json, text/event-stream','MCP-Protocol-Version':'2025-11-25'};if(session.config.auth==='bearer')headers.Authorization='Bearer '+session.client;if(session.config.auth==='header')headers['X-Lab-Token']=session.client;const r=await fetch($('url').value,{method:'POST',headers,body:JSON.stringify(rpc)});status('Probe HTTP '+r.status+'; see trace.');await r.text();}catch(e){status(e.message);}};
const endpoint=()=>$('url').value||'https://mcp.example/s/SESSION/mcp';
$('curl').onclick=()=>{$('code').textContent="curl -i '"+endpoint()+"' \\\n  -H 'Content-Type: application/json' \\\n  -H 'Accept: application/json, text/event-stream' \\\n  -H 'MCP-Protocol-Version: 2025-11-25' \\\n  -d '"+JSON.stringify(rpc)+"'\n# Add your generated diagnostic auth header if required.";};
$('python').onclick=()=>{$('code').textContent='import httpx\n\nurl = '+JSON.stringify(endpoint())+'\nheaders = {"Accept": "application/json, text/event-stream", "MCP-Protocol-Version": "2025-11-25"}\n# Add the diagnostic auth header if needed.\nwith httpx.Client(timeout=10) as client:\n    response = client.post(url, headers=headers, json={"jsonrpc":"2.0","id":1,"method":"tools/list"})\n    print(response.status_code, response.text)';};
$('sdk').onclick=()=>{try{const t=parse().tools[0];if(!t)throw Error('Add a tool first');const name=t.definition.name;if(!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(name))throw Error('Choose a Python identifier for this example');$('code').textContent='# pip install mcp\n# Illustrative stdio server: add typed parameters to match your schema.\nfrom mcp.server.fastmcp import FastMCP\nimport json\n\nmcp = FastMCP("learning-lab")\n\n@mcp.tool()\ndef '+name+'() -> str:\n    """Synthetic test tool."""\n    return json.dumps(json.loads('+JSON.stringify(JSON.stringify(t.result))+'))\n\nif __name__ == "__main__":\n    mcp.run()';}catch(e){status(e.message);}};
$('ts').onclick=()=>{$('code').textContent='// Illustrative local stdio tool, SDK v1; npm install @modelcontextprotocol/sdk@1 zod\nimport { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";\nimport { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";\nimport { z } from "zod";\nconst server = new McpServer({name:"learning-lab",version:"1.0.0"});\nserver.registerTool("echo", {description:"Synthetic example",inputSchema:{message:z.string()}}, async ({message}) => ({content:[{type:"text",text:message}]}));\nawait server.connect(new StdioServerTransport());';};
new ResizeObserver(()=>{if(window.parent!==window)window.parent.postMessage({type:'littletools:height',height:document.documentElement.scrollHeight},'https://tools.chriscyanya.com');}).observe(document.body);
(async()=>{try{const r=await fetch('/config'),c=await r.json();enabled=c.enabled;if(!enabled){status('Owner has not enabled this Worker. You can still edit and export experiments.');return;}const s=document.createElement('script');s.src='https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';s.onload=()=>{widget=window.turnstile.render('#challenge',{sitekey:c.siteKey,action:'create_mcp',callback:t=>{challenge=t;sync();},'expired-callback':()=>{challenge='';sync();},'error-callback':()=>{challenge='';sync();status('Verification failed; reload to retry.');}});};s.onerror=()=>status('Verification could not load');document.head.append(s);status('Complete verification to spin up.');}catch(e){status('Unavailable: '+e.message);}})();

// Explicit read-only page context for the trusted parent. No session credentials or raw request data.
window.addEventListener('message',e=>{
 if(window===parent||e.source!==parent||e.origin!=='https://tools.chriscyanya.com'||e.data?.type!=='littletools:context-request'||typeof e.data.id!=='string'||!/^[a-f0-9-]{36}$/i.test(e.data.id))return;
 const fields=(()=>{return {toolCount:draft.tools.length,traceCount:traces.length,httpStatuses:traces.slice(-20).map(t=>t.status).filter(n=>Number.isInteger(n)&&n>=100&&n<=599).join(', '),mode:draft.mode==='normal'?'normal':'experimental',active:!!session};})();
 parent.postMessage({type:'littletools:context-response',id:e.data.id,fields},e.origin);
});
