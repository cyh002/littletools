// One search per opted-in message. No arbitrary destinations or automatic retries.
export const SEARCH_PROVIDERS=Object.freeze({'exa-mcp':'Exa MCP (no key)',exa:'Exa API',brave:'Brave Search',tavily:'Tavily'});
export const needsSearchKey=provider=>provider!=='exa-mcp';
const MCP='https://mcp.exa.ai/mcp?tools=web_search_exa';
const clip=(s,n)=>typeof s==='string'?s.slice(0,n):'';
async function boundedText(response,max=250000){
 const reader=response.body?.getReader();if(!reader)throw Error('Empty search response.');
 const decoder=new TextDecoder();let result='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('Search response exceeded limit.');result+=decoder.decode(value,{stream:true});}return result+decoder.decode();}
 finally{await reader.cancel().catch(()=>{});}
}
async function mcpSearch(query,signal,fetcher){
 let session='',version='2025-03-26',id=0;
 async function call(method,params,notification=false){
  const requestId=++id;
  const response=await fetcher(MCP,{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal,
   headers:{'Content-Type':'application/json','Accept':'application/json, text/event-stream',...(session?{'Mcp-Session-Id':session}:{}),...(method!=='initialize'?{'MCP-Protocol-Version':version}:{})},
   body:JSON.stringify({jsonrpc:'2.0',...(!notification?{id:requestId}:{}),method,params})});
  if(!response.ok)throw Error('Exa MCP HTTP '+response.status);
  session=response.headers.get('Mcp-Session-Id')||session;
  if(notification)return;
  let data;
  if(response.headers.get('content-type')?.includes('text/event-stream')){
   const reader=response.body?.getReader();if(!reader)throw Error('Empty MCP response.');
   const decoder=new TextDecoder();let pending='',size=0;
   try{while(!data){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>250000)throw Error('MCP response exceeded limit.');
    pending+=decoder.decode(value,{stream:true});const events=pending.split(/\r?\n\r?\n/);pending=events.pop()||'';
    for(const event of events){const raw=event.split(/\r?\n/).filter(line=>line.startsWith('data:')).map(line=>line.slice(5).trimStart()).join('\n');if(!raw)continue;const item=JSON.parse(raw);if(item.id===requestId){data=item;break;}}
   }}finally{await reader.cancel().catch(()=>{});}
  }else data=JSON.parse(await boundedText(response));
  if(!data||data.id!==requestId||data.error||!data.result)throw Error('Exa MCP request failed.');
  return data.result;
 }
 const init=await call('initialize',{protocolVersion:version,capabilities:{},clientInfo:{name:'littletools-ai-help',version:'1.0.0'}});
 if(typeof init.protocolVersion!=='string')throw Error('Invalid MCP initialization.');
 version=init.protocolVersion;
 await call('notifications/initialized',{},true);
 const result=await call('tools/call',{name:'web_search_exa',arguments:{query,numResults:5}});
 if(result.isError)throw Error('Exa MCP search failed or is rate-limited.');
 return (result.content||[]).filter(item=>item.type==='text').map(item=>clip(item.text,18000)).join('\n').slice(0,18000);
}
export async function searchWeb(provider,key,query,signal,fetcher=fetch){
 if(!Object.hasOwn(SEARCH_PROVIDERS,provider))throw Error('Unknown search provider.');
 query=clip(query,1500).trim();if(!query)throw Error('Empty search query.');
 const timeout=AbortSignal.any([signal,AbortSignal.timeout(15000)]);
 if(provider==='exa-mcp'){const result=await mcpSearch(query,timeout,fetcher);if(!result.trim())throw Error('No web results.');return result;}
 if(!key||key.length>512)throw Error('Enter a search API key in Configuration.');
 const response=await fetcher('/api/ai-search',{method:'POST',credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',signal:timeout,headers:{'Content-Type':'application/json'},body:JSON.stringify({provider,key,query})});
 if(!response.ok)throw Error('Search failed (HTTP '+response.status+').');
 const data=JSON.parse(await boundedText(response));
 if(!Array.isArray(data.results)||!data.results.length)throw Error('No web results.');
 return JSON.stringify(data.results.slice(0,5)).slice(0,18000);
}
