export const art = [
['Cat','Animals',' /\\_/\\\n( o.o )\n > ^ <'],
['Owl','Animals',' ,_,\n(O,O)\n(   )\n " "'],
['Fish','Animals','><((((">'],
['Rabbit','Animals',' (\\_/)\n (o.o)\n / > <'],
['Robot','Technology','  [o_o]\n /|___|\\\n  |   |\n  /   \\'],
['Server','Technology','+----------+\n| o  ....  |\n+----------+\n| o  ....  |\n+----------+'],
['Computer','Technology',' __________\n|  C:>     |\n|__________|\n    |__|\n  /______\\'],
['Rocket','Technology','   /\\\n  /  \\n |    |\n |    |\n/|____|\\\n  /\\/\\'],
['Mountains','Nature','     /\\\n /\\ /  \\  /\\\n/  V    \\/  \\'],
['Tree','Nature','    *\n   ***\n  *****\n *******\n    |'],
['Moon','Nature','  _.._\n /  .-\x27\n|  (\n \\  \x60-.\n  \x60--\x27'],
['House','Objects','   /\\\n  /  \\n /____\\\n | [] |\n |_||_|'],
['Coffee','Objects','  )  (\n (  )\n .------.\n |      |]\n \x27------\x27'],
['Envelope','Objects','+-----------+\n|\\         /|\n| \\_______/ |\n|           |\n+-----------+'],
['Heart','Decorative',' **   **\n**** ****\n *******\n  *****\n   ***\n    *'],
['Divider','Decorative','---===[ * ]===---']
].map(([name,group,value])=>[value,name,group]);
export const kaomoji = [
['¯\\_(ツ)_/¯','Shrug indifferent','Reaction'],['(╯°□°)╯︵ ┻━┻','Table flip angry','Reaction'],['┬─┬ ノ( ゜-゜ノ)','Restore table calm','Reaction'],['(¬_¬)','Annoyed suspicious','Reaction'],['(•_•)','Neutral','Reaction'],['(ಠ_ಠ)','Disapproval','Reaction'],['(づ｡◕‿‿◕｡)づ','Hug','Happy'],['(｡♥‿♥｡)','Love','Happy'],['(ﾉ◕ヮ◕)ﾉ*:･ﾟ✧','Celebration','Happy'],['(￣▽￣)','Smile','Happy'],['(＾▽＾)','Grin','Happy'],['(⌒‿⌒)','Joy','Happy'],['(ಥ_ಥ)','Sad crying','Sad'],['(╥﹏╥)','Tears','Sad'],['(｡•́︿•̀｡)','Sad','Sad'],['(ง •̀_•́)ง','Fight','Reaction'],['ʕ•ᴥ•ʔ','Bear','Animals'],['(=^･ω･^=)','Cat','Animals'],['(・⊝・)','Bird','Animals'],['U・ᴥ・U','Dog','Animals'],['(ᵔᴥᵔ)','Bear happy','Animals'],['(－_－) zzZ','Sleep','Reaction'],['(⊙_⊙)','Surprised','Reaction'],['(๑•̀ㅂ•́)و✧','Success','Happy']
];
export const terminal = [
['✓','Success check','Status'],['✗','Failure cross','Status'],['●','Active','Status'],['○','Inactive','Status'],['◐','Pending','Status'],['[ OK ]','ASCII success','Status'],['[FAIL]','ASCII failure','Status'],
['[######----] 60%','ASCII progress','Progress'],['██████░░░░ 60%','Block progress','Progress'],['▁▂▃▄▅▆▇█','Sparkline','Progress'],['⠋ ⠙ ⠹ ⠸ ⠼ ⠴ ⠦ ⠧ ⠇ ⠏','Braille spinner','Progress'],['| / - \\','ASCII spinner','Progress'],
['┌─┬─┐\n│ │ │\n├─┼─┤\n│ │ │\n└─┴─┘','Box drawing','Frames'],['╔══╗\n║  ║\n╚══╝','Double border','Frames'],['+--+\n|  |\n+--+','ASCII frame','Frames'],['├──\n└──','Tree branches','Frames'],['→ ← ↑ ↓ ↔','Directions','Frames']
];
export const decorative = [
['𓆩♡𓆪','Heart wings','Decorative'],['⋆｡°✩','Star cluster','Decorative'],['─── ⋆⋅☆⋅⋆ ───','Star divider','Decorative'],['༺═────────═༻','Ornamental divider','Decorative'],['✧･ﾟ: *✧･ﾟ:*','Sparkle trail','Decorative'],['⟡ ── ⟡ ── ⟡','Diamond divider','Decorative']
];
export const rare = new Set(['🪬','🪩','🪭','🪮','🪆','🪔','🧿','🪅','🪤','🪪','🪫','🪦','🪼','🦤','🦣','🦥','🦫','🦦','🦭','🦡','🦔','🦨','🦚','🪿','🫠','🫥','🫨','🫡','🫣','🫢','🫤','🥸','🫰','🫶','🫳','🫴','📟','💾','📠','🧬','⚗️','🧫','🛰️']);
export const asciiOnly = s => /^[\x20-\x7e\r\n\t]*$/.test(s);
export function findItems(items,query='',group='All',ascii=false) {
 const terms=query.toLowerCase().trim().split(/\s+/).filter(Boolean);
 const matches=items.filter(row => (group==='All'||row[2]===group||(group==='Rare'&&rare.has(row[0]))) && (!ascii||asciiOnly(row[0])) && terms.every(t=>row.join(' ').toLowerCase().includes(t)||Array.from(row[0],c=>'u+'+c.codePointAt(0).toString(16)).join(' ').includes(t)));
 const normalized=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const q=normalized(query);
 if(q)matches.sort((a,b)=>Number(normalized(b[1])===q)-Number(normalized(a[1])===q));
 return matches;
}
export function frame(text, style='single'){
 const [tl,tr,bl,br,h,v] = style==='ascii'?['+','+','+','+','-','|']:style==='double'?['╔','╗','╚','╝','═','║']:['┌','┐','└','┘','─','│'];
 // Restrict framed text to printable ASCII so monospace columns stay aligned.
 if(!asciiOnly(text)||/\t/.test(text)) throw Error('Use printable ASCII text in frames.');
 const rows=text.replace(/\r\n?/g,'\n').split('\n'), width=Math.max(...rows.map(r=>r.length));
 return [tl+h.repeat(width+2)+tr,...rows.map(r=>v+' '+r.padEnd(width)+' '+v),bl+h.repeat(width+2)+br].join('\n');
}
export function ansi(text,fg,bold,language){
 const code=[bold?'1':null,fg].filter(Boolean).join(';'), raw='\x1b['+code+'m'+text+'\x1b[0m';
 if(language==='javascript')return 'console.log('+JSON.stringify(raw).replace(/\\u001b/g,'\\x1b')+');';
 if(language==='python')return 'print('+JSON.stringify(raw).replace(/\\u001b/g,'\\x1b')+')';
 // Bash printf with separate format and shell-quoted data (no expansion or format injection).
 return "printf '\\033["+code+"m%s\\033[0m\\n' '"+text.replace(/'/g,"'\\''")+"'";
}
export function rasterAscii(pixels,w,h,invert=false){
 const ramp=invert?'@%#*+=-:. ':' .:-=+*#%@';
 const lines=[];
 for(let y=0;y<h;y++){let line='';for(let x=0;x<w;x++){const i=(y*w+x)*4,a=pixels[i+3]/255;const lum=(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])*a+255*(1-a);line+=ramp[Math.round(lum/255*(ramp.length-1))];}lines.push(line);}
 return lines.join('\n');
}
