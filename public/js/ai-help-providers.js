// Presets specify request format, not a guarantee of model access, pricing or browser CORS.
export const PROVIDERS=Object.freeze({
 gemini:{endpoint:'https://generativelanguage.googleapis.com/v1beta',model:'gemini-4-hydrogen',protocol:'gemini',keyURL:'https://aistudio.google.com/apikey'},
 openai:{endpoint:'https://api.openai.com/v1',model:'gpt-4.1-mini',protocol:'openai',keyURL:'https://platform.openai.com/api-keys'},
 openrouter:{endpoint:'https://openrouter.ai/api/v1',model:'openrouter/free',protocol:'openai',keyURL:'https://openrouter.ai/keys'},
 groq:{endpoint:'https://api.groq.com/openai/v1',model:'',protocol:'openai',keyURL:'https://console.groq.com/keys'},
 deepseek:{endpoint:'https://api.deepseek.com',model:'deepseek-flash',protocol:'openai',keyURL:'https://platform.deepseek.com/api_keys'},
 custom:{endpoint:'',model:'',protocol:'openai'}
});
export const DEFAULT_PROVIDER='gemini';
export const DEFAULT_ENDPOINT=PROVIDERS[DEFAULT_PROVIDER].endpoint;
export const DEFAULT_MODEL=PROVIDERS[DEFAULT_PROVIDER].model;
export function baseURL(raw){
 const u=new URL(raw.trim());
 if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)throw Error('Use an HTTPS base URL without credentials, query or fragment.');
 u.pathname=u.pathname.replace(/\/+$/,'');
 return u;
}
export function completionURL(raw){
 const u=baseURL(raw);
 if(!u.pathname.endsWith('/chat/completions'))u.pathname=u.pathname.replace(/\/+$/,'')+'/chat/completions';
 return u.href;
}
export function inferProvider(endpoint){
 const normalized=baseURL(endpoint).href.replace(/\/$/,'');
 return Object.keys(PROVIDERS).find(p=>PROVIDERS[p].endpoint===normalized)||'custom';
}
export function initialConfig(saved){
 if(saved&&typeof saved.endpoint==='string'&&typeof saved.model==='string'&&saved.model.trim()){
  try{
   const provider=Object.hasOwn(PROVIDERS,saved.provider)?saved.provider:inferProvider(saved.endpoint);
   // Legacy Gemini native URL was not supported by the old OpenAI-only transport.
   requestPlan({provider,endpoint:saved.endpoint,model:saved.model},'', '',[],{role:'user',content:''});
   return {provider,endpoint:saved.endpoint,model:saved.model};
  }catch{}
 }
 return {provider:DEFAULT_PROVIDER,endpoint:DEFAULT_ENDPOINT,model:DEFAULT_MODEL};
}
export function requestPlan(config,key,system,history,user){
 const preset=Object.hasOwn(PROVIDERS,config.provider)?PROVIDERS[config.provider]:null;
 if(!preset||typeof config.model!=='string'||!config.model.trim())throw Error('Select a provider and enter a model ID.');
 if(preset.protocol==='gemini'){
  const u=baseURL(config.endpoint),model=config.model.trim().replace(/^models\//,'');
  if(!/^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$/.test(model)||/\/(?:models|chat\/completions|openai)(?:\/|$)|:/.test(u.pathname))throw Error('Gemini needs an API base URL and a valid model ID, not a full generation URL.');
  u.pathname=u.pathname.replace(/\/+$/,'')+'/models/'+encodeURIComponent(model)+':streamGenerateContent';
  u.searchParams.set('alt','sse');
  const contents=[...history,user].map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]}));
  return {protocol:'gemini',url:u.href,headers:{'Content-Type':'application/json','x-goog-api-key':key},body:{systemInstruction:{parts:[{text:system}]},contents,generationConfig:{maxOutputTokens:4096,...(model==='gemini-4-hydrogen'?{thinkingConfig:{thinkingLevel:'LOW'}}:{})}}};
 }
 return {protocol:'openai',url:completionURL(config.endpoint),headers:{'Content-Type':'application/json','Authorization':'Bearer '+key},body:{model:config.model,messages:[{role:'system',content:system},...history,user],stream:true,max_tokens:2048}};
}
export function responseText(data,protocol,streaming=false){
 if(protocol==='gemini'){
  return (data?.candidates?.[0]?.content?.parts||[]).filter(p=>!p?.thought&&typeof p?.text==='string').map(p=>p.text).join('');
 }
 return streaming?data?.choices?.[0]?.delta?.content:data?.choices?.[0]?.message?.content;
}
