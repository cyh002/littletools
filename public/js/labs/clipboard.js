import {recordCopy} from '../ui.js?v=4';

// Scoped fallback for the Color and Tree labs. A copy attempt is recorded exactly once.
export async function copyWithFallback(btn,text,{fallback}){
  const label=btn.dataset.copyLabel ||= btn.textContent;
  recordCopy(text,btn);
  clearTimeout(btn._copyTimer);
  fallback.hidden=true;
  let ok=false;
  try{await navigator.clipboard.writeText(text);ok=true;}catch{
    fallback.value=String(text);fallback.hidden=false;fallback.focus();fallback.select();
    try{ok=document.execCommand('copy');}catch{ /* leave exact text selected for manual copy */ }
    if(ok){fallback.hidden=true;btn.focus();}
  }
  btn.textContent=ok?'Copied ✓':'Copy manually';
  btn._copyTimer=setTimeout(()=>{btn.textContent=label;},1200);
}
