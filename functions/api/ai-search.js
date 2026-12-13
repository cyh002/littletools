// Fixed upstreams only; no arbitrary URLs, redirects, cookies or stored credentials.
// Anonymous MCP calls intentionally stay in the browser, not on this relay.
const json=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function readJSON(request,max){
 const reader=request.body?.getReader();if(!reader)throw Error('Empty body.');
 const decoder=new TextDecoder();let text='',size=0;
 try{while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max)throw Error('Body too large.');text+=decoder.decode(value,{stream:true});}return JSON.parse(text+decoder.decode());}
 finally{await reader.cancel().catch(()=>{});}
}
export function upstream(provider,key,query){
 const headers={'Accept':'application/json','Content-Type':'application/json'};
 if(provider==='exa')return {url:'https://api.exa.ai/search',method:'POST',headers:{...headers,'x-api-key':key},body:JSON.stringify({query,numResults:5,contents:{highlights:true}})};
 if(provider==='tavily')return {url:'https://api.tavily.com/search',method:'POST',headers:{...headers,Authorization:'Bearer '+key},body:JSON.stringify({query,search_depth:'basic',max_results:5,include_answer:false,include_raw_content:false})};
 if(provider==='brave'){const url=new URL('https://api.search.brave.com/res/v1/web/search');url.searchParams.set('q',query);url.searchParams.set('count','5');return {url:url.href,method:'GET',headers:{Accept:'application/json','X-Subscription-Token':key}};}
 throw Error('Unsupported provider.');
}
const text=(x,n)=>typeof x==='string'?x.slice(0,n):'';
export function normalize(provider,data){
 const items=provider==='brave'?data?.web?.results:data?.results;
 return (Array.isArray(items)?items:[]).slice(0,5).flatMap(item=>{
  if(!item||typeof item.url!=='string')return [];
  try{const u=new URL(item.url);if(!['https:','http:'].includes(u.protocol)||u.username||u.password)return [];
   return [{title:text(item.title,300),url:text(u.href,2000),content:text(provider==='exa'?(Array.isArray(item.highlights)?item.highlights.join('\n'):item.text):provider==='brave'?item.description:item.content,2500)}];
  }catch{return [];}
 });
}
export async function onRequest({request}){
 if(request.method!=='POST')return json({error:'Method not allowed'},405);
 if(request.headers.get('Origin')!==new URL(request.url).origin||!request.headers.get('Content-Type')?.startsWith('application/json'))return json({error:'Invalid origin or content type'},403);
 let provider,key,query;
 try{({provider,key,query}=await readJSON(request,10000));
  if(!['exa','brave','tavily'].includes(provider)||typeof key!=='string'||!key.trim()||key.length>512||/[^\x21-\x7e]/.test(key)||typeof query!=='string'||!query.trim()||query.length>1500)throw Error('Invalid input.');
 }catch{return json({error:'Invalid search request'},400);}
 try{
  const {url,...init}=upstream(provider,key,query.trim());
  const response=await fetch(url,{...init,redirect:'error',cache:'no-store',signal:AbortSignal.timeout(12000)});
  if(!response.ok)return json({error:'Search provider rejected request'},[400,401,403,429].includes(response.status)?response.status:502);
  const results=normalize(provider,await readJSON(response,500000));
  // Never echo the submitted key, even if an upstream response contains it.
  const safe=JSON.stringify({results:results.map(item=>Object.fromEntries(Object.entries(item).map(([name,value])=>[name,value.split(key).join('[credential omitted]')])))});
  return new Response(safe,{headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
 }catch{return json({error:'Search provider unavailable'},502);}
}
