import {basicSetup} from 'codemirror';
import {EditorView, keymap, Decoration} from '@codemirror/view';
import {EditorState, StateEffect, StateField, Prec} from '@codemirror/state';
import {indentWithTab} from '@codemirror/commands';
import {indentUnit, syntaxHighlighting, HighlightStyle} from '@codemirror/language';
import {python} from '@codemirror/lang-python';
import {tags} from '@lezer/highlight';

const markError = StateEffect.define();
const errorLine = StateField.define({
  create: () => Decoration.none,
  update(value, tr) {
    value = tr.docChanged ? Decoration.none : value;
    for (const effect of tr.effects) if (effect.is(markError)) {
      const line = effect.value;
      value = line && line <= tr.state.doc.lines
        ? Decoration.set([Decoration.line({class:'cm-python-error'}).range(tr.state.doc.line(line).from)])
        : Decoration.none;
    }
    return value;
  },
  provide: f => EditorView.decorations.from(f)
});
const colors = HighlightStyle.define([
  {tag:[tags.keyword,tags.controlKeyword,tags.operatorKeyword],color:'var(--syntax-keyword)'},
  {tag:[tags.string,tags.special(tags.string)],color:'var(--syntax-string)'},
  {tag:[tags.number,tags.bool,tags.null],color:'var(--syntax-number)'},
  {tag:[tags.comment],color:'var(--syntax-comment)',fontStyle:'italic'},
  {tag:[tags.function(tags.variableName),tags.definition(tags.variableName),tags.className],color:'var(--syntax-function)'},
]);
export function createEditor(parent, initial, actions) {
  const view = new EditorView({parent,state:EditorState.create({doc:initial,extensions:[
    basicSetup, python(), indentUnit.of('    '), EditorState.tabSize.of(4),
    syntaxHighlighting(colors), errorLine,
    EditorView.contentAttributes.of({'aria-label':'Python code','spellcheck':'false','autocapitalize':'off','autocomplete':'off'}),
    Prec.highest(keymap.of([
      {key:'Mod-Enter',run:()=>{actions.run(false);return true;}},
      {key:'Shift-Enter',run:()=>{actions.run(true);return true;}},
      {key:'Shift-Alt-f',run:()=>{actions.format();return true;}},
      indentWithTab
    ])),
    EditorView.theme({
      '&':{backgroundColor:'var(--panel)',color:'var(--fg)',fontSize:'14px',height:'100%'},
      '.cm-scroller':{fontFamily:'ui-monospace, monospace',lineHeight:'1.55'},
      '.cm-gutters':{backgroundColor:'var(--panel)',color:'var(--muted)',borderRight:'1px solid var(--border)'},
      '.cm-activeLine,.cm-activeLineGutter':{backgroundColor:'var(--active-line)'},
      '.cm-content':{caretColor:'var(--fg)',padding:'10px 0'},
      '&.cm-focused':{outline:'none'},
      '.cm-python-error':{backgroundColor:'var(--error-line)'},
      '.cm-panels':{backgroundColor:'var(--panel)',color:'var(--fg)'},
      '.cm-tooltip':{backgroundColor:'var(--panel)',color:'var(--fg)'}
    }),
    EditorView.updateListener.of(u=>{
      if(u.docChanged||u.selectionSet){
        const pos=u.state.selection.main.head, line=u.state.doc.lineAt(pos);
        actions.cursor(line.number,pos-line.from+1);
      }
    })
  ]})});
  return {
    get value(){return view.state.doc.toString();},
    set value(text){view.dispatch({changes:{from:0,to:view.state.doc.length,insert:text}});},
    selection(){const s=view.state.selection.main;return {text:view.state.sliceDoc(s.from,s.to),line:view.state.doc.lineAt(s.from).number};},
    focus(){view.focus();},
    error(line){view.dispatch({effects:markError.of(line)});},
    goto(line){if(line<1||line>view.state.doc.lines)return;view.dispatch({selection:{anchor:view.state.doc.line(line).from},scrollIntoView:true});view.focus();}
  };
}
