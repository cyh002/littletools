import {renderConsole} from './console.js';
export function jsonView(text,label){
 const root=document.createElement('div');root.className='structured-output';root.tabIndex=0;renderConsole(root,text,false,label);return root;
}
