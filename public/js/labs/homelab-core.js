const clean = (v,max=250) => String(v??'').trim().slice(0,max);
export const shellQuote = v => "'" + String(v).replace(/'/g,"'\\''") + "'";
export function port(v) {
  if (!/^\d+$/.test(String(v)) || +v<1 || +v>65535) throw Error('Port must be 1–65535.');
  return +v;
}
export function address(v) {
  v=clean(v);
  if (!v || !/^[a-zA-Z0-9][a-zA-Z0-9.:-]*$/.test(v) && !/^::[a-fA-F0-9:]+$/.test(v)) throw Error('Enter an IP address or hostname, without a scheme or port.');
  if(v.includes(':')) { try { new URL('http://['+v+']/'); } catch { throw Error('Invalid IPv6 address.'); } }
  else if (/^[\d.]+$/.test(v) && (!/^\d+\.\d+\.\d+\.\d+$/.test(v)||v.split('.').some(x=>+x>255))) throw Error('Invalid IPv4 address.');
  return v;
}
export function machine(raw) {
  const name=clean(raw.name,80),user=clean(raw.user,64);
  if(!name) throw Error('Machine name is required.');
  if(!/^[a-zA-Z_][a-zA-Z0-9_.-]*$/.test(user)) throw Error('Enter a valid SSH username.');
  const addresses=(Array.isArray(raw.addresses)?raw.addresses: String(raw.addresses??'').split(/[\n,]/)).map(x=>String(x).trim()).filter(Boolean).map(address);
  if(!addresses.length||addresses.length>12) throw Error('Enter 1–12 IP addresses or hostnames.');
  const services=(Array.isArray(raw.services)?raw.services:String(raw.services??'').split('\n').filter(x=>x.trim()).map(line=>{const m=line.trim().match(/^(\d+)(?:\/(tcp|udp))?(?:\s+(.+))?$/i);if(!m)throw Error('Service format: 8080/tcp API (one per line).');return {port:m[1],protocol:(m[2]||'tcp').toLowerCase(),name:m[3]||''};})).map(s=>{if(!['tcp','udp'].includes(s.protocol))throw Error('Choose TCP or UDP.');return {port:port(s.port),protocol:s.protocol,name:clean(s.name,80)};});
  if(services.length>100)throw Error('Maximum 100 services per machine.');
  return {id:clean(raw.id,80),name,user,addresses:[...new Set(addresses)],sshPort:port(raw.sshPort),description:clean(raw.description,300),services,firewall:raw.firewall==='ufw'?'ufw':'unknown'};
}
export const actions=[
 ['ssh','Connect','SSH'],['trust','Set up passwordless SSH','SSH key'],['scp','Copy files','SCP'],['sync','Sync folders','rsync'],['preview','Preview sync','rsync dry-run'],['ping','Check host reachability','ping'],['tcp','Test TCP port','netcat'],['http','Test web service','curl'],['allow','Allow traffic','UFW'],['deny','Block traffic','UFW'],['undo','Remove allow rule','UFW'],['tunnel','Access remote service locally','SSH tunnel'],['route','Trace network path','traceroute'],['listen','Find listening ports','ss'],['speed','Measure throughput','iperf3'],['dns','Resolve hostname','getent'],['auth','Test key authentication','SSH'],['config','Create SSH alias','SSH config']
];
const ipForScp=h=>h.includes(':')?'['+h+']':h;
const filePath=v=>{v=String(v??'');if(!v||/[\r\n\0]/.test(v)||v.startsWith('-'))throw Error('Enter a file path (use ./ for relative paths).');return v;};
export function commands({action,source,dest,sourceAddress,destAddress,servicePort=22,protocol='tcp',localPort=9090,fromPath='./',toPath='/tmp/',alias='server',keyName='id_ed25519'}) {
  if(!dest)throw Error('Select a destination machine.');
  if(!source&&action!=='listen')throw Error('Select a source machine.');
  if(source?.id===dest.id&&action!=='listen'&&action!=='config')throw Error('Select different machines.');
  const host=address(destAddress||dest.addresses[0]),p=port(dest.sshPort),target=dest.user+'@'+host,remote=dest.user+'@'+ipForScp(host),ssh='ssh -p '+p+' '+shellQuote(target);
  const run=(where,command,note='')=>({where:where.name,command,note});
  const atSource=(c,n)=>[run(source,c,n)], atDest=(c,n)=>[run(dest,c,n)];
  switch(action){
    case 'ssh':return atSource(ssh);
    case 'trust':case 'auth': {
      if(!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,79}$/.test(keyName))throw Error('Use a simple SSH key filename.');
      const key='"$HOME/.ssh/'+keyName+'"';
      const test='ssh -o BatchMode=yes -o IdentitiesOnly=yes -i '+key+' -p '+p+' '+shellQuote(target)+' true';
      if(action==='auth')return atSource(test,'Exit 0 means key authentication succeeded.');
      return atSource('mkdir -p "$HOME/.ssh" && chmod 700 "$HOME/.ssh"\nif [ ! -f '+key+' ] && [ ! -f '+key+'.pub ]; then ssh-keygen -t ed25519 -f '+key+'; fi\nssh-copy-id -i '+key+'.pub -p '+p+' '+shellQuote(target)+'\n'+test,'Reuse an existing key or generate one without overwriting it. Initial login may require a password; use ssh-agent for a passphrase.');
    }
    case 'scp':return atSource('scp -r -P '+p+' -- '+shellQuote(filePath(fromPath))+' '+shellQuote(remote+':'+filePath(toPath)));
    case 'sync':case 'preview':return atSource('rsync -avh --progress '+(action==='preview'?'--dry-run ':'')+'-e '+shellQuote('ssh -p '+p)+' -- '+shellQuote(filePath(fromPath))+' '+shellQuote(remote+':'+filePath(toPath)),'Trailing slash copies the contents of a folder. No deletion.');
    case 'ping':return atSource('ping -c 4 '+shellQuote(host));
    case 'tcp':return atSource('nc -vz -w 5 '+shellQuote(host)+' '+port(servicePort));
    case 'http':return atSource('curl -v --max-time 10 '+shellQuote((+servicePort===443?'https':'http')+'://'+ipForScp(host)+':'+port(servicePort)+'/'));
    case 'allow':case 'deny':case 'undo':{
      if(dest.firewall!=='ufw')throw Error('Set destination firewall to UFW to generate this rule.');
      const src=address(sourceAddress||source.addresses[0]);
      if(!src.includes(':')&&!/^\d+\.\d+\.\d+\.\d+$/.test(src))throw Error('Firewall source must be an IP address, not a hostname.');
      if(!['tcp','udp'].includes(protocol))throw Error('Choose TCP or UDP.');
      return atDest('sudo ufw status numbered\nsudo ufw '+({allow:'allow',deny:'deny',undo:'delete allow'}[action])+' from '+shellQuote(src)+' to any port '+port(servicePort)+' proto '+protocol,'Review existing rule order and preserve SSH management access. This does not enable UFW.');
    }
    case 'tunnel':return atSource('ssh -N -L 127.0.0.1:'+port(localPort)+':127.0.0.1:'+port(servicePort)+' -p '+p+' '+shellQuote(target),'Open localhost:'+port(localPort)+' on the source. Destination service must accept loopback connections.');
    case 'route':return atSource('traceroute '+shellQuote(host));
    case 'listen':return atDest('ss -lntup','Listening does not imply reachable through a firewall.');
    case 'speed':return [run(dest,'iperf3 -s -1 -p '+port(servicePort),'Start first; exits after one test.'),run(source,'iperf3 -c '+shellQuote(host)+' -p '+port(servicePort),'Run second; allow this port if necessary.')];
    case 'dns':return atSource('getent ahosts '+shellQuote(host));
    case 'config':if(!/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(alias))throw Error('Enter a simple alias.');return atSource('Host '+alias+'\n  HostName '+host+'\n  User '+dest.user+'\n  Port '+p,'Add to ~/.ssh/config on the source (not a shell command). Then run ssh '+alias+'.');
    default:throw Error('Select an action.');
  }
}
