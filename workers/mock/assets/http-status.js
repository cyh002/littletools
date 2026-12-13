// Shared diagnostic reference. Mirrored into the two isolated Worker asset roots.
export const families = [
  ['1','Informational','Still processing'],
  ['2','Success','Request worked'],
  ['3','Redirection','Follow another URL or use cache'],
  ['4','Client error','Check request, identity or permissions'],
  ['5','Server error','Check receiver or upstream']
];
export const codes = [
  [100,'Continue','Continue sending the request.'],
  [101,'Switching Protocols','Connection is upgrading to another protocol, e.g. WebSocket.'],
  [102,'Processing (legacy)','WebDAV processing has not finished.'],
  [103,'Early Hints','Preload resources before the final response.'],
  [104,'Upload Resumption Supported (experimental)','Temporary resumable upload registration; check the IANA registry for current status.'],
  [200,'OK','Request succeeded.'],
  [201,'Created','Resource creation acknowledged.'],
  [202,'Accepted','Accepted, but processing is not finished.'],
  [203,'Non-Authoritative Information','An intermediary modified the response.'],
  [204,'No Content','Succeeded; no response body.'],
  [205,'Reset Content','Reset the document or form.'],
  [206,'Partial Content','Received a requested byte range.'],
  [207,'Multi-Status','Inspect the individual operation results.'],
  [208,'Already Reported','Resource already included in the report.'],
  [226,'IM Used','Delta-encoded response.'],
  [300,'Multiple Choices','Choose an available representation.'],
  [301,'Moved Permanently','Update the URL; some clients change POST to GET.'],
  [302,'Found','Temporary URL; some clients change POST to GET.'],
  [303,'See Other','Retrieve the result using GET or HEAD at Location.'],
  [304,'Not Modified','Reuse cached content; no response body.'],
  [305,'Use Proxy (deprecated)','Legacy proxy instruction.'],
  [306,'Unused (reserved)','No current standard meaning.'],
  [307,'Temporary Redirect','Follow Location preserving method and body.'],
  [308,'Permanent Redirect','Update URL preserving method and body.'],
  [400,'Bad Request','Check JSON syntax, headers and parameters.'],
  [401,'Unauthorized','Authentication missing, expired or invalid. Check the token and WWW-Authenticate.'],
  [402,'Payment Required','Reserved; check provider-specific billing rules.'],
  [403,'Forbidden','Access refused. Check roles, API key scopes, policy or IP allowlist; repeating authentication may not help.'],
  [404,'Not Found','Check URL or resource ID; access may also be deliberately concealed.'],
  [405,'Method Not Allowed','Check the HTTP method and Allow header.'],
  [406,'Not Acceptable','Check Accept headers and available representations.'],
  [407,'Proxy Authentication Required','Authenticate with the proxy.'],
  [408,'Request Timeout','Server timed out receiving the request.'],
  [409,'Conflict','Check duplicate IDs, resource state or versions.'],
  [410,'Gone','Resource intentionally no longer available.'],
  [411,'Length Required','Check required Content-Length.'],
  [412,'Precondition Failed','Check conditional request headers.'],
  [413,'Content Too Large','Reduce request body size.'],
  [414,'URI Too Long','Shorten URL or query string.'],
  [415,'Unsupported Media Type','Check Content-Type and body encoding.'],
  [416,'Range Not Satisfiable','Check requested byte range.'],
  [417,'Expectation Failed','Check Expect header.'],
  [418,"Unused / I'm a teapot (historical)",'Not a standard operational error; check application-specific meaning.'],
  [421,'Misdirected Request','Check the target host or connection.'],
  [422,'Unprocessable Content','Valid syntax, but invalid semantics or schema.'],
  [423,'Locked','Resource is locked.'],
  [424,'Failed Dependency','A required operation failed.'],
  [425,'Too Early','Server refuses a replay-risk request.'],
  [426,'Upgrade Required','Check required protocol upgrade.'],
  [428,'Precondition Required','Supply required conditional headers.'],
  [429,'Too Many Requests','Rate limited. Respect Retry-After; use bounded backoff.'],
  [431,'Request Header Fields Too Large','Reduce headers or cookies.'],
  [451,'Unavailable For Legal Reasons','Access restricted for legal reasons.'],
  [500,'Internal Server Error','Inspect application logs or contact service owner.'],
  [501,'Not Implemented','Server does not support this functionality.'],
  [502,'Bad Gateway','Gateway received an invalid upstream response.'],
  [503,'Service Unavailable','Service overloaded or offline. Respect Retry-After.'],
  [504,'Gateway Timeout','Upstream service did not respond in time.'],
  [505,'HTTP Version Not Supported','Check HTTP version compatibility.'],
  [506,'Variant Also Negotiates','Server content negotiation configuration error.'],
  [507,'Insufficient Storage','Server cannot store the required data.'],
  [508,'Loop Detected','Server detected a processing loop.'],
  [510,'Not Extended (obsolete)','Legacy HTTP extension mechanism.'],
  [511,'Network Authentication Required','Authenticate with the network, e.g. captive portal.']
];
export const noResponse = [
  ['DNS','Check hostname resolution.'],['Connection refused','Check host, port and listening service.'],
  ['TLS','Check certificate, hostname and trust chain.'],['Connect timeout','Check network, routing and firewall.'],
  ['Read timeout','Check server latency or upstream dependencies.'],['CORS','Browser may block access to the response; compare with curl or HTTPX.']
];
export function lookup(value) {return codes.find(c=>c[0]===Number(value));}
export function matches(query='',family='all') {
  const q=query.trim().toLowerCase();
  return codes.filter(c=>(q||family==='all'||String(c[0])[0]===family)&&c.join(' ').toLowerCase().includes(q));
}
const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
let panel,search,rows,tabs,context,guide,anchor,pinned=false,closeTimer,category='all';
function cancelClose(){clearTimeout(closeTimer);}
function close(restore=false){
  cancelClose();if(!panel?.matches(':popover-open'))return;
  panel.hidePopover();anchor?.setAttribute('aria-expanded','false');
  const previous=anchor;anchor=null;pinned=false;if(restore)previous?.focus();
}
function delayClose(){cancelClose();if(!pinned)closeTimer=setTimeout(()=>close(),500);}
function paint(){
  const q=search.value;
  for(const b of tabs.children)b.setAttribute('aria-pressed',String(!q&&b.dataset.family===category));
  guide.textContent=q?'Matching all categories':category==='network'?'No readable HTTP response: check transport or browser policy.':families.find(f=>f[0]===category)?.[2]??'Choose a status family or search for a code.';
  rows.replaceChildren();
  const list=matches(q,category);
  for(const [code,name,hint] of list){
    const row=node('div',undefined,'hs-row hs-'+String(code)[0]);
    const number=node('strong',String(code),'hs-number');
    const body=node('div');body.append(node('strong',name),node('p',hint));
    row.append(number,body);rows.append(row);
  }
  if(category==='network'&&!q||q&&noResponse.some(c=>c.join(' ').toLowerCase().includes(q.toLowerCase()))){
    for(const [name,hint] of noResponse.filter(c=>!q||c.join(' ').toLowerCase().includes(q.toLowerCase()))){
      const row=node('div',undefined,'hs-row hs-network');const body=node('div');body.append(node('strong',name),node('p',hint));row.append(node('strong','—','hs-number'),body);rows.append(row);
    }
  }
  if(!rows.children.length)rows.append(node('p','No matching codes or network errors.'));
}
function setup(){
  if(panel)return;
  panel=node('div',undefined,'hs-panel');panel.id='http-status-reference';panel.setAttribute('popover','manual');panel.setAttribute('role','dialog');panel.setAttribute('aria-label','HTTP status reference');
  const head=node('div',undefined,'hs-head'), x=node('button','×','hs-close');x.type='button';x.setAttribute('aria-label','Close HTTP status reference');x.onclick=()=>close(true);
  head.append(node('strong','HTTP status reference'),x);
  context=node('div',undefined,'hs-context');context.hidden=true;
  search=node('input');search.type='search';search.placeholder='Search 401, authentication, timeout…';search.setAttribute('aria-label','Search HTTP status codes');search.oninput=paint;
  tabs=node('div',undefined,'hs-tabs');tabs.setAttribute('role','group');tabs.setAttribute('aria-label','Status categories');
  for(const [id,name,hint] of [['all','All','All registered/common codes'],...families,['network','No response','Network or browser error']]){
    const b=node('button',id==='all'||id==='network'?name:id+'xx '+name,'hs-'+id);b.type='button';b.dataset.family=id;b.title=hint;b.onclick=()=>{category=id;search.value='';paint();};tabs.append(b);
  }
  guide=node('p',undefined,'hs-guide');
  rows=node('div',undefined,'hs-rows');rows.tabIndex=0;rows.setAttribute('aria-label','Status explanations');
  const foot=node('p','Start here, not a blame assignment. A 4xx can be caused by server policy; a 5xx can be triggered by a request. Retry only when safe.','hs-foot');
  const ref=node('a','IANA status registry');ref.href='https://www.iana.org/assignments/http-status-codes/http-status-codes.xhtml';ref.target='_blank';ref.rel='noopener noreferrer';foot.append(' · ',ref);
  panel.append(head,context,search,tabs,guide,rows,foot);document.body.append(panel);
  panel.addEventListener('pointerenter',cancelClose);panel.addEventListener('pointerleave',delayClose);
  panel.addEventListener('focusin',cancelClose);
  panel.addEventListener('pointerdown',()=>{pinned=true;cancelClose();});
  window.addEventListener('resize',positionPanel);
  window.addEventListener('scroll',positionPanel,{capture:true,passive:true});
  window.addEventListener('hashchange',()=>close());
  document.addEventListener('pointerdown',e=>{if(panel.matches(':popover-open')&&!panel.contains(e.target)&&!e.target.closest('.hs-trigger'))close();});
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&panel.matches(':popover-open')){e.preventDefault();close(true);}});
}
function positionPanel(){
  if(!anchor?.isConnected){if(anchor)close();return;}
  if(!panel?.matches(':popover-open'))return;
  const r=anchor.getBoundingClientRect(), width=Math.min(460,innerWidth-24);
  const below=innerHeight-r.bottom-12, above=r.top-12;
  const down=below>=Math.min(320,above)||below>=above;
  panel.style.left=Math.max(12,Math.min(r.left,innerWidth-width-12))+'px';
  panel.style.right='auto';
  panel.style.maxHeight=Math.max(80,Math.min(480,down?below:above))+'px';
  panel.style.top=down?Math.max(12,r.bottom+4)+'px':'auto';
  panel.style.bottom=down?'auto':Math.max(12,innerHeight-r.top+4)+'px';
}
function open(b,value,pin){
  setup();cancelClose();if(anchor&&anchor!==b)anchor.setAttribute('aria-expanded','false');
  anchor=b;pinned=pin;anchor.setAttribute('aria-expanded','true');search.value='';
  const code=lookup(value), family=String(value??'')[0];
  category=value==='network'?'network':families.some(f=>f[0]===family)?family:'all';
  context.hidden=value==null;
  context.className='hs-context hs-'+(value==='network'?'network':family);
  context.textContent=value==='network'?'No readable HTTP response — investigate network or browser policy.':code?code[0]+' '+code[1]+' — '+code[2]:value!=null?'HTTP '+value+' — unassigned or provider-specific; inspect the response.':'';
  const previous=document.activeElement;paint();if(!panel.matches(':popover-open'))panel.showPopover();positionPanel();
  if(pin)search.focus({preventScroll:true});else if(panel.contains(document.activeElement))previous?.focus({preventScroll:true});
}
export function statusHelp(value=null,label='ⓘ'){
  const b=node('button',label,'hs-trigger');b.type='button';b.setAttribute('aria-label',value==null?'HTTP status reference':value==='network'?'Explain no HTTP response':'Explain HTTP '+value);b.setAttribute('aria-haspopup','dialog');b.setAttribute('aria-expanded','false');b.setAttribute('aria-controls','http-status-reference');
  const code=lookup(value);b.title=code?code[0]+' '+code[1]:'HTTP status reference';
  if(value!=null)b.classList.add('hs-'+(value==='network'?'network':String(value)[0]));
  b.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'&&!pinned)open(b,value,false);});
  b.addEventListener('pointerleave',delayClose);
  b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();if(anchor===b&&pinned)close(true);else open(b,value,true);});
  return b;
}
