// Explicit opt-in, same browser profile only. No encryption or server sync.
import {baseURL,PROVIDERS} from './ai-help-providers.js?v=1';
const PREFIX='littletools.ai-help.credential.v1:';
export function credentialScope(config){
 if(!Object.hasOwn(PROVIDERS,config.provider))throw Error('Unknown provider.');
 const url=baseURL(config.endpoint).href;
 return PREFIX+encodeURIComponent(config.provider+'|'+url);
}
export function rememberedKey(storage,config){
 try{const value=storage.getItem(credentialScope(config));return typeof value==='string'?value:'';}catch{return '';}
}
export function saveRememberedKey(storage,config,key,remember){
 const scope=credentialScope(config);
 if(remember&&typeof key==='string'&&key.trim())storage.setItem(scope,key);
 else storage.removeItem(scope);
}
