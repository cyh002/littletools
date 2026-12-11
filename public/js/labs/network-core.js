// Pure helpers for bounded browser diagnostics.
export const PORT_PRESETS={web:'80, 443, 8080, 8443',remote:'22, 3389',database:'5432, 3306, 6379, 27017',ai:'11434, 8000, 1234',common:'22, 80, 443'};
export function latencyStats(samples){
  const valid=samples.filter(v=>typeof v==='number'&&Number.isFinite(v)&&v>=0),s=[...valid].sort((a,b)=>a-b);
  const mid=Math.floor(s.length/2),median=s.length?(s.length%2?s[mid]:(s[mid-1]+s[mid])/2):null;
  const diffs=[];for(let i=1;i<samples.length;i++)if(Number.isFinite(samples[i])&&Number.isFinite(samples[i-1]))diffs.push(Math.abs(samples[i]-samples[i-1]));
  return {median,min:s[0]??null,max:s.at(-1)??null,jitter:diffs.length?diffs.reduce((a,b)=>a+b,0)/diffs.length:null,success:s.length,failed:samples.length-s.length};
}
export const DNS_TYPES={A:1,AAAA:28,MX:15,TXT:16,CNAME:5,NS:2,SOA:6,CAA:257,SRV:33,PTR:12};
export function reverseName(input){
  const v=String(input).trim();
  if(/^\d{1,3}(?:\.\d{1,3}){3}$/.test(v)){const p=v.split('.');if(p.some(x=>+x>255||String(+x)!==x))throw Error('Invalid IPv4 address.');return p.reverse().join('.')+'.in-addr.arpa';}
  if(!/^[0-9a-f:.]+$/i.test(v)||!v.includes(':'))throw Error('Enter a valid IPv4 or IPv6 literal.');
  let ip;try{ip=new URL('http://['+v+']/').hostname.slice(1,-1);}catch{throw Error('Invalid IPv6 address.');}
  const [a,b]=ip.split('::'),left=a?a.split(':'):[],right=b?b.split(':'):[];
  const parts=b===undefined?left:[...left,...Array(8-left.length-right.length).fill('0'),...right];
  if(parts.length!==8)throw Error('Invalid IPv6 address.');
  return parts.map(x=>x.padStart(4,'0')).join('').split('').reverse().join('.')+'.ip6.arpa';
}
export function dnsQuestion(input,type){
  if(!Object.hasOwn(DNS_TYPES,type))throw Error('Unsupported record type.');
  if(type==='PTR')return reverseName(input);
  const name=String(input).trim().replace(/\.$/,'').toLowerCase();
  if(!name||name.length>253||name.split('.').some(x=>!x||x.length>63||!/^[_a-z0-9](?:[_a-z0-9-]*[_a-z0-9])?$/.test(x)))throw Error('Enter a DNS name (ASCII or punycode), not a URL.');
  return name;
}
export function dnsResult(data){
  if(!data||!Number.isInteger(data.Status))throw Error('Invalid DNS response.');
  const names={0:'NOERROR',1:'FORMERR',2:'SERVFAIL',3:'NXDOMAIN',4:'NOTIMP',5:'REFUSED'};
  const types=Object.fromEntries(Object.entries(DNS_TYPES).map(([k,v])=>[v,k]));
  const records=(Array.isArray(data.Answer)?data.Answer:[]).slice(0,100).map(r=>({name:String(r.name??''),type:types[r.type]??String(r.type),ttl:Number.isFinite(r.TTL)?r.TTL:null,value:String(r.data??'')}));
  return {status:names[data.Status]??'RCODE '+data.Status,code:data.Status,authenticated:data.AD===true,truncated:data.TC===true,records};
}
