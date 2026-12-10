import {$,el,copyWithFeedback,status} from './ui.js?v=2';
const KEY='littletools.scratchpad.v1',MAX_NOTES=20000,MAX_TASKS=100,MAX_TASK=300;
const empty=()=>({notes:'',tasks:[]});
export function validateScratch(raw){
  if(!raw||typeof raw!=='object')return empty();
  return {notes:typeof raw.notes==='string'?raw.notes.slice(0,MAX_NOTES):'',tasks:Array.isArray(raw.tasks)?raw.tasks.filter(x=>x&&typeof x.text==='string'&&x.text.trim()).slice(0,MAX_TASKS).map(x=>({text:x.text.slice(0,MAX_TASK),done:x.done===true})):[]};
}
export function scratchText(state){return [state.notes,state.tasks.map(t=>'- ['+(t.done?'x':' ')+'] '+t.text).join('\n')].filter(Boolean).join('\n\n');}
export function init(){
  const panel=$('scratch-panel'),toggle=$('scratch-toggle'),notes=$('scratch-notes'),remember=$('scratch-remember'),list=$('scratch-list'),entry=$('scratch-new');
  let state=empty(),stored=false;
  try{const raw=localStorage.getItem(KEY);if(raw!==null){state=validateScratch(JSON.parse(raw));stored=true;}}catch{}
  notes.value=state.notes;remember.checked=stored;
  const message=(s,error=false)=>status('scratch-status',s,error);
  function persist(){
    try{
      if(remember.checked){localStorage.setItem(KEY,JSON.stringify(state));message('Saved on this browser · not encrypted');}
      else{localStorage.removeItem(KEY);message('Tab only · not saved');}
    }catch{message('Browser storage unavailable; changes remain in this tab.',true);}
  }
  function counts(){
    const remaining=state.tasks.filter(t=>!t.done).length;
    $('scratch-count').textContent=remaining?String(remaining):'';
    $('scratch-count').hidden=!remaining;
    $('scratch-progress').textContent=state.tasks.length?remaining+' open / '+state.tasks.length+' tasks':'No tasks';
    $('scratch-add').disabled=state.tasks.length>=MAX_TASKS||!entry.value.trim();
    $('scratch-clear-done').disabled=!state.tasks.some(t=>t.done);
    $('scratch-copy').disabled=!scratchText(state);
  }
  function render(focusIndex=-1,focusType='check'){
    list.replaceChildren();
    state.tasks.forEach((t,i)=>{
      const item=el('li',undefined,t.done?'scratch-task done':'scratch-task'),check=el('input'),edit=el('input'),remove=el('button','×','secondary small');
      check.type='checkbox';check.checked=t.done;check.setAttribute('aria-label','Complete task '+(i+1));check.dataset.taskCheck='';
      check.onchange=()=>{t.done=check.checked;item.classList.toggle('done',t.done);counts();persist();};
      edit.type='text';edit.value=t.text;edit.maxLength=MAX_TASK;edit.setAttribute('aria-label','Task '+(i+1));edit.dataset.taskEdit='';
      edit.oninput=()=>{if(edit.value.trim()){t.text=edit.value;counts();persist();}};edit.onblur=()=>{if(!edit.value.trim())edit.value=t.text;};
      remove.type='button';remove.setAttribute('aria-label','Delete task '+(i+1));remove.onclick=()=>{state.tasks.splice(i,1);render(Math.min(i,state.tasks.length-1),'check');persist();if(!state.tasks.length)entry.focus();};
      item.append(check,edit,remove);list.append(item);
    });
    counts();if(focusIndex>=0)list.children[focusIndex]?.querySelector(focusType==='edit'?'[data-task-edit]':'[data-task-check]')?.focus();
  }
  function open(on){
    panel.hidden=!on;toggle.setAttribute('aria-expanded',String(on));
    if(on){($('scratch-notes-view').hidden?entry:notes).focus();}else toggle.focus();
  }
  toggle.onclick=()=>open(panel.hidden);$('scratch-close').onclick=()=>open(false);
  panel.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();open(false);}});
  // Keep panel open while navigating: it is outside the lab router.
  $('scratch-tabs').addEventListener('click',e=>{
    const b=e.target.closest('button[data-scratch-view]');if(!b)return;
    const isNotes=b.dataset.scratchView==='notes';
    $('scratch-notes-view').hidden=!isNotes;$('scratch-todo-view').hidden=isNotes;
    for(const button of $('scratch-tabs').querySelectorAll('button'))button.setAttribute('aria-pressed',String(button===b));
    (isNotes?notes:entry).focus();
  });
  notes.oninput=()=>{state.notes=notes.value;counts();persist();};
  entry.oninput=counts;
  $('scratch-form').onsubmit=e=>{e.preventDefault();const text=entry.value.trim();if(!text||state.tasks.length>=MAX_TASKS)return;state.tasks.push({text,done:false});entry.value='';render();persist();entry.focus();};
  $('scratch-clear-done').onclick=()=>{state.tasks=state.tasks.filter(t=>!t.done);render();persist();entry.focus();};
  $('scratch-copy').onclick=()=>copyWithFeedback($('scratch-copy'),scratchText(state));
  remember.onchange=persist;
  $('scratch-clear').onclick=()=>{if(!confirm('Clear all scratchpad notes and tasks?'))return;state=empty();notes.value='';entry.value='';render();persist();};
  render();message(stored?'Saved on this browser · not encrypted':'Tab only · not saved');
}
