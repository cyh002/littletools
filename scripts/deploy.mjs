// One command for the owner: test, build, then deploy Pages and every public Worker at the same commit.
// Usage: npm run deploy            (everything)
//        npm run deploy -- mock    (only the named parts: pages, paste, hooks, mock)
import {execSync} from 'node:child_process';
import {writeFileSync,unlinkSync} from 'node:fs';
const run=(cmd,env={})=>{console.log('\n$ '+cmd);execSync(cmd,{stdio:'inherit',env:{...process.env,...env}});};
const sha=execSync('git rev-parse HEAD').toString().trim();
if(execSync('git status --porcelain').toString().trim())throw Error('Commit or stash changes first, so production matches a real commit.');
const parts={
  python:()=>{run('npm run build:python');const file="workers/python/assets/version.json";writeFileSync(file,JSON.stringify({sha}));try{run("npx wrangler deploy --config workers/python/wrangler.toml");}finally{unlinkSync(file);}},
  pages:()=>{run('npm run build',{BUILD_SHA:sha});run('npx wrangler pages deploy public --project-name littletools --branch main --commit-hash '+sha);},
  paste:()=>run('npx wrangler deploy --config workers/paste/wrangler.toml --var BUILD_SHA:'+sha),
  hooks:()=>run('npx wrangler deploy --config workers/live-webhook/wrangler.toml --var BUILD_SHA:'+sha),
  ports:()=>run('npx wrangler deploy --config workers/ip-ports/wrangler.toml --var BUILD_SHA:'+sha),
  mcp:()=>run('npx wrangler deploy --config workers/mcp/wrangler.toml --var BUILD_SHA:'+sha),
  mock:()=>run('npx wrangler deploy --config workers/mock/wrangler.toml --var BUILD_SHA:'+sha),
};
const wanted=process.argv.slice(2).length?process.argv.slice(2):Object.keys(parts);
for(const w of wanted)if(!parts[w])throw Error('Unknown part '+w+'; use '+Object.keys(parts).join(', '));
run('npm test');
// Workers first, so Pages never embeds a frame that is not live yet.
for(const w of ['paste','hooks','mock','mcp','ports','python','pages'])if(wanted.includes(w))parts[w]();
console.log('\nDeployed '+sha.slice(0,7)+'. Check with: npm run verify');
