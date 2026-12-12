import {parseLogs} from './labs/log-core.js?v=1';
self.onmessage=({data})=>{try{self.postMessage({events:parseLogs(data.text,data.format)});}catch(e){self.postMessage({error:e.message});}};
