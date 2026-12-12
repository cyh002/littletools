// Compares what is live with a commit (default: origin/main). Exit code 1 on any mismatch.
import {execSync} from 'node:child_process';
const ref=process.argv[2]||'origin/main';
try{execSync('git fetch -q origin',{stdio:'ignore'});}catch{}
const want=execSync('git rev-parse '+ref).toString().trim();
const targets={python:'https://python.chriscyanya.com/version.json',ports:'https://tools.chriscyanya.com/api/ip-ports/version',pages:'https://tools.chriscyanya.com/version.json',paste:'https://paste.chriscyanya.com/version',hooks:'https://hooks.chriscyanya.com/version',mock:'https://mock.chriscyanya.com/version',mcp:'https://mcp.chriscyanya.com/version'};
let bad=0;
for(const [name,url] of Object.entries(targets)){
  let got='unreachable';
  try{const r=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(10000)});got=r.ok?(await r.json()).sha||'unknown':'HTTP '+r.status;}catch{}
  const ok=got===want;if(!ok)bad++;
  console.log((ok?'ok      ':'MISMATCH')+'  '+name.padEnd(6)+' '+String(got).slice(0,12)+(ok?'':'  (want '+want.slice(0,7)+')'));
}
process.exit(bad?1:0);
