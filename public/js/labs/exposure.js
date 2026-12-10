// "What this site can see": collects what any website can read about this visit and explains it.
// The request half comes from the IP & Ports Worker; the browser half is measured here. Nothing is stored or uploaded.
import { el, copyWithFeedback } from '../ui.js?v=3';
import { jsonPre } from '../pretty-json.js?v=2';
import { FONTS, consistency, uniqueness, summary, parseCandidates, formatBytes, shortHash, shortGpu, browserFromUserAgent, osFromUserAgent, vpnComparison, sameAddress } from './exposure-core.js?v=2';

const $ = id => document.getElementById('ex-' + id);
let server = null, client = null, baseline = null, generation = 0;

const safe = async (fn, fallback) => { try { return await fn(); } catch { return fallback; } };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---------- Collecting ----------

function drawCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = 280; canvas.height = 60;
  const ctx = canvas.getContext('2d');
  ctx.textBaseline = 'top';
  ctx.font = '16px "Arial", sans-serif';
  ctx.fillStyle = '#f60'; ctx.fillRect(120, 4, 70, 22);
  ctx.fillStyle = '#069'; ctx.fillText('LittleTools \u{1F50D} 0.1,Wq', 4, 8);
  ctx.fillStyle = 'rgba(102, 204, 0, 0.7)'; ctx.font = 'italic 18px serif'; ctx.fillText('What sites see', 8, 30);
  ctx.globalCompositeOperation = 'multiply';
  ctx.fillStyle = 'rgb(255,0,255)'; ctx.beginPath(); ctx.arc(230, 30, 22, 0, Math.PI * 2); ctx.fill();
  return canvas.toDataURL();
}

async function canvasPrint() {
  const a = drawCanvas(), b = drawCanvas();
  return { hash: await shortHash(a), randomized: a !== b };
}

async function audioOnce() {
  const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const ctx = new Offline(1, 5000, 44100);
  const osc = ctx.createOscillator();
  osc.type = 'triangle'; osc.frequency.value = 10000;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -50; comp.knee.value = 40; comp.ratio.value = 12; comp.attack.value = 0; comp.release.value = 0.25;
  osc.connect(comp); comp.connect(ctx.destination); osc.start(0);
  const buffer = await ctx.startRendering();
  const data = buffer.getChannelData(0);
  let sum = 0;
  for (let i = 4500; i < 5000; i++) sum += Math.abs(data[i]);
  return sum.toString();
}

async function audioPrint() {
  const a = await audioOnce(), b = await audioOnce();
  return { hash: await shortHash(a), randomized: a !== b };
}

function gpuInfo() {
  const gl = document.createElement('canvas').getContext('webgl') || document.createElement('canvas').getContext('experimental-webgl');
  if (!gl) return null;
  const debug = gl.getExtension('WEBGL_debug_renderer_info');
  return {
    vendor: debug ? gl.getParameter(debug.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
    renderer: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    extensions: (gl.getSupportedExtensions() || []).length,
  };
}

function fontsPresent() {
  const ctx = document.createElement('canvas').getContext('2d');
  const sample = 'mmmmmmmmmmlli1WQ@#é中';
  const width = font => { ctx.font = '72px ' + font; return ctx.measureText(sample).width; };
  const bases = ['monospace', 'serif', 'sans-serif'];
  const base = bases.map(width);
  return FONTS.filter(name => bases.some((b, i) => width('"' + name + '", ' + b) !== base[i]));
}

async function mediaCounts() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const count = kind => devices.filter(d => d.kind === kind).length;
  return { cameras: count('videoinput'), microphones: count('audioinput'), speakers: count('audiooutput') };
}

async function permissionStates() {
  const out = {};
  for (const name of ['geolocation', 'notifications', 'camera', 'microphone']) {
    out[name] = await safe(async () => (await navigator.permissions.query({ name })).state, 'unknown');
  }
  return out;
}

async function adBlocked() {
  const bait = el('div', ' ', 'adsbox ad-banner pub_300x250 textads banner-ads ex-bait');
  bait.id = 'ad_banner';
  document.body.append(bait);
  await wait(150);
  const style = getComputedStyle(bait);
  const blocked = !bait.isConnected || bait.offsetHeight === 0 || style.display === 'none' || style.visibility === 'hidden';
  bait.remove();
  return blocked;
}

function storageWorks() {
  try { const k = 'littletools-probe'; localStorage.setItem(k, '1'); localStorage.removeItem(k); return true; } catch { return false; }
}

async function collect() {
  const n = navigator, media = q => matchMedia(q).matches;
  const options = Intl.DateTimeFormat().resolvedOptions();
  const c = {
    userAgent: n.userAgent,
    timezone: options.timeZone, locale: options.locale, languages: [...(n.languages || [n.language])],
    cores: n.hardwareConcurrency || undefined, memoryGb: n.deviceMemory || undefined, touchPoints: n.maxTouchPoints ?? 0,
    screen: { width: screen.width, height: screen.height, availWidth: screen.availWidth, availHeight: screen.availHeight, colorDepth: screen.colorDepth, pixelRatio: Math.round(devicePixelRatio * 100) / 100, window: innerWidth + '×' + innerHeight },
    prefers: { colorScheme: media('(prefers-color-scheme: dark)') ? 'dark' : 'light', reducedMotion: media('(prefers-reduced-motion: reduce)'), moreContrast: media('(prefers-contrast: more)'), forcedColors: media('(forced-colors: active)') },
    doNotTrack: n.doNotTrack === '1' || window.doNotTrack === '1', gpc: n.globalPrivacyControl === true,
    cookies: n.cookieEnabled, localStorage: storageWorks(), pdfViewer: n.pdfViewerEnabled, webdriver: n.webdriver === true,
    connection: n.connection ? { type: n.connection.effectiveType, downlinkMbps: n.connection.downlink, rttMs: n.connection.rtt, saveData: n.connection.saveData } : undefined,
  };
  const [uaData, canvas, audio, media2, storage, permissions, adBlock] = await Promise.all([
    safe(async () => n.userAgentData ? { ...await n.userAgentData.getHighEntropyValues(['architecture', 'bitness', 'model', 'platformVersion', 'uaFullVersion']), brands: n.userAgentData.brands.filter(b => !/Not.?A.?Brand/i.test(b.brand)).map(b => b.brand + ' ' + b.version).join(', '), mobile: n.userAgentData.mobile, platform: n.userAgentData.platform } : undefined),
    safe(canvasPrint), safe(audioPrint), safe(mediaCounts), safe(() => navigator.storage.estimate()), safe(permissionStates), safe(adBlocked),
  ]);
  Object.assign(c, { uaData, canvas, audio, media: media2, permissions, adBlock, gpu: await safe(gpuInfo), fonts: await safe(fontsPresent) });
  if (storage) c.storage = { quota: storage.quota, usage: storage.usage };
  return c;
}

async function webrtc() {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: 'stun:stun.cloudflare.com:3478' }] });
  const lines = [];
  try {
  pc.onicecandidate = e => { if (e.candidate?.candidate) lines.push(e.candidate.candidate); };
  pc.createDataChannel('probe');
  await pc.setLocalDescription(await pc.createOffer());
  await Promise.race([
    new Promise(resolve => { pc.onicegatheringstatechange = () => pc.iceGatheringState === 'complete' && resolve(); }),
    wait(4000),
  ]);
  return parseCandidates(lines);
  } finally { pc.close(); }
}

// ---------- Rendering ----------

const yesNo = v => v === undefined ? undefined : v ? 'Yes' : 'No';
const NA = 'Not available';

function rows(list) {
  const box = el('div', '', 'ex-rows');
  for (const [label, value, note] of list) {
    if (value === undefined || value === null || value === '') continue;
    const dt = el('div', label, 'ex-label');
    const dd = el('div', '', 'ex-value');
    dd.append(el('code', String(value)));
    if (note) dd.append(el('span', note, 'muted'));
    box.append(dt, dd);
  }
  if (!box.childElementCount) box.append(el('p', NA, 'muted'));
  return box;
}

function group(title, origin, list, open = false) {
  const d = el('details', '', 'ex-group');
  d.open = open;
  const s = el('summary');
  s.append(el('span', title), el('span', origin, 'tag ' + (origin === 'in browser' ? 'local' : 'remote')));
  d.append(s, rows(list));
  return d;
}

function render() {
  const s = server?.request || {};
  const sv = { ...s, ip: server?.ip };
  const p = s.place || {}, net = s.network || {}, edge = s.edge || {}, h = s.headers || {};
  const c = client || {};

  $('summary').textContent = summary(sv, c) || 'Measuring…';

  const u = uniqueness(sv, c);
  $('bits').textContent = u.bits;
  $('meter').style.setProperty('--level', Math.min(100, u.bits / 40 * 100) + '%');
  $('verdict').textContent = u.verdict;
  $('parts').textContent = u.parts.map(([label, bits]) => label + ' ' + bits).join(' · ');

  const checks = $('checks');
  const findings=consistency(sv,c),vpn=[],other=[];
  for(const f of findings)(/^(Time zone|Datacenter or VPN|No known hosting|WebRTC|No WebRTC|No additional WebRTC)/.test(f.title)?vpn:other).push(f);
  if(!c.webrtc)vpn.push({level:'info',title:'WebRTC not tested',detail:'Run the WebRTC test to compare observed candidate addresses.'});
  if(baseline&&server?.ip&&c.webrtc?.public.some(a=>sameAddress(a,baseline.ip))&&!sameAddress(baseline.ip,server.ip))vpn.push({level:'warn',title:'WebRTC exposes baseline IP',detail:'A candidate matches the address saved before switching networks. Investigate a possible VPN bypass.'});
  const finding=f=>{
    const li = el('li', '', 'ex-check ' + f.level);
    li.append(el('b', (f.level === 'ok' ? '✓ ' : f.level === 'warn' ? '! ' : 'i ') + f.title), el('span', f.detail, 'muted'));
    return li;
  };
  $('vpn-checks').replaceChildren(...[vpnComparison(baseline,server),...vpn].map(finding));
  $('baseline').disabled=!server?.ip;
  $('baseline').textContent=baseline?'Replace baseline':'Set baseline';
  $('baseline-clear').hidden=!baseline;
  checks.replaceChildren(...other.map(finding));

  const coords = Number.isFinite(p.latitude) ? p.latitude + ', ' + p.longitude : undefined;
  const tls = [edge.ja4 && 'JA4 ' + edge.ja4, edge.ja3 && 'JA3 ' + edge.ja3, edge.tlsExtensionsSha1 && 'extensions ' + edge.tlsExtensionsSha1.slice(0, 12), edge.tlsCiphersSha1 && 'ciphers ' + edge.tlsCiphersSha1.slice(0, 12), edge.tlsHelloLength && 'hello ' + edge.tlsHelloLength + ' bytes'].filter(Boolean).join(' · ');
  const ua = h['user-agent'] || c.userAgent || '';
  const fonts = c.fonts;
  const media = c.media;
  const perms = c.permissions && Object.entries(c.permissions).map(([k, v]) => k + ' ' + v).join(', ');

  $('groups').replaceChildren(
    group('Network and location', 'from your request', [
      ['Public IP', server?.ip, 'Every site and every server you connect to sees this.'],
      ['Network (ISP)', net.organization && net.organization + (net.asn ? ' · AS' + net.asn : ''), 'Who you get internet from. A VPN or cloud provider shows up here.'],
      ['City / region', [p.city, p.region].filter(Boolean).join(', '), 'Guessed from the IP; usually right to the city.'],
      ['Postal code', p.postalCode, 'Can be close to where you are, or just your ISP’s nearest exchange.'],
      ['Country', [p.country, p.continent, p.eu && 'EU'].filter(Boolean).join(' · ')],
      ['Coordinates', coords, 'Centre of the IP’s estimated area, often a few km off.'],
      ['Time zone (IP)', p.timezone],
    ], true),
    group('Connection', 'from your request', [
      ['Cloudflare datacenter', edge.colo, 'Airport code of the Cloudflare site that answered.'],
      ['Network round trip', Number.isFinite(edge.rttMs) ? edge.rttMs + ' ms' : undefined, 'Low means you are near that datacenter; it also hints at the connection type.'],
      ['HTTP version', edge.httpProtocol],
      ['TLS', [edge.tlsVersion, edge.tlsCipher].filter(Boolean).join(' · ')],
      ['TLS fingerprint', tls || undefined, 'How your browser opens encrypted connections. It identifies the browser family even with JavaScript off.'],
    ]),
    group('Headers your browser sends', 'from your request', [
      ...Object.entries(h).map(([name, value]) => [name, value]),
      ['Note', 'These are the headers of a script request; a normal page load sends a few more (e.g. Accept for HTML).'],
    ]),
    group('Device and browser', 'in browser', [
      ['Browser', [browserFromUserAgent(ua), osFromUserAgent(ua)].filter(Boolean).join(' on ')],
      ['Client hints', c.uaData && [c.uaData.brands, c.uaData.platform, c.uaData.platformVersion, c.uaData.architecture && c.uaData.architecture + (c.uaData.bitness ? '-' + c.uaData.bitness : ''), c.uaData.model].filter(Boolean).join(' · '), 'Detailed version info Chromium browsers hand to scripts that ask.'],
      ['Screen', c.screen && c.screen.width + '×' + c.screen.height + ' (usable ' + c.screen.availWidth + '×' + c.screen.availHeight + ')', 'Taskbar or dock size shows in the usable area.'],
      ['Window', c.screen?.window],
      ['Pixel ratio / colour depth', c.screen && c.screen.pixelRatio + 'x · ' + c.screen.colorDepth + '-bit', 'Pixel ratio reveals display scaling (e.g. 1.5x on many laptops).'],
      ['Appearance', c.prefers && [c.prefers.colorScheme + ' mode', c.prefers.reducedMotion && 'reduced motion', c.prefers.moreContrast && 'more contrast', c.prefers.forcedColors && 'forced colours'].filter(Boolean).join(' · ')],
      ['Time zone (device)', c.timezone && c.timezone + ' · locale ' + c.locale],
      ['Languages', c.languages?.join(', ')],
      ['CPU cores', c.cores],
      ['Memory', c.memoryGb && 'about ' + c.memoryGb + ' GB', 'Rounded and capped (usually at 8) by the browser.'],
      ['Touch points', c.touchPoints, '0 means no touch screen.'],
      ['Network type', c.connection && [c.connection.type, c.connection.downlinkMbps && c.connection.downlinkMbps + ' Mbps', c.connection.rttMs && c.connection.rttMs + ' ms', c.connection.saveData && 'data saver'].filter(Boolean).join(' · ')],
    ]),
    group('Fingerprints', 'in browser', [
      ['Graphics card', c.gpu?.renderer && shortGpu(c.gpu.renderer), c.gpu ? (c.gpu.vendor || '') + ' · ' + c.gpu.extensions + ' WebGL extensions' : undefined],
      ['Canvas ID', c.canvas && c.canvas.hash + (c.canvas.randomized ? ' (changes every read)' : ''), 'Your GPU, drivers and fonts draw the same picture slightly differently. A stable ID across sites, no cookies needed.'],
      ['Audio ID', c.audio && c.audio.hash + (c.audio.randomized ? ' (changes every read)' : ''), 'Same idea using sound processing; nothing is played or recorded.'],
      ['Fonts found', fonts && fonts.length + ' of ' + FONTS.length + ' checked' + (fonts.length ? ': ' + fonts.join(', ') : ''), 'Installed fonts reveal the system and software you have (Office, Adobe, coding fonts).'],
      ['Cameras / mics / speakers', media && media.cameras + ' / ' + media.microphones + ' / ' + media.speakers, 'Counts only; names stay hidden until you allow camera or mic.'],
      ['Storage quota', c.storage && formatBytes(c.storage.quota), c.storage && c.storage.quota < 1024 ** 3 ? 'Small quota: often a private window or a nearly full disk.' : 'Roughly tracks free disk space.'],
    ]),
    group('Privacy and blocking', 'in browser', [
      ['Do Not Track', yesNo(c.doNotTrack), 'Most sites ignore it, and turning it on makes you slightly more unique.'],
      ['Global Privacy Control', yesNo(c.gpc), 'A legal opt-out signal in some places (e.g. California).'],
      ['Cookies / localStorage', c.cookies !== undefined && (c.cookies ? 'cookies on' : 'cookies off') + ' · ' + (c.localStorage ? 'storage on' : 'storage blocked'), 'Tested with a throwaway key that is removed at once.'],
      ['Ad blocker', c.adBlock === undefined ? undefined : c.adBlock ? 'Likely on' : 'Not detected', 'Checked with a hidden bait element that ad blockers hide.'],
      ['Built-in PDF viewer', yesNo(c.pdfViewer)],
      ['Automation flag', yesNo(c.webdriver)],
      ['Permissions', perms],
      ['WebRTC', c.webrtc ? (c.webrtc.public.join(', ') || 'no public address') + (c.webrtc.local.length ? ' · local ' + c.webrtc.local.join(', ') : '') + (c.webrtc.mdns ? ' · local address hidden' : '') : 'Not tested yet', 'Use Test WebRTC above.'],
    ]),
  );
  $('raw').replaceChildren(jsonPre(JSON.stringify(report(), null, 2)));
}

const report = () => ({ ip: server?.ip, request: server?.request, browser: client, baseline: baseline||undefined });

// A refresh invalidates pending ICE/collection results so they cannot be attributed to a new IP.
export function reset(){
  generation++;server=null;client=null;
  $('panel').hidden=true;$('webrtc').disabled=true;$('webrtc-status').textContent='';
}
export async function start(connection){
  const token=++generation;server=connection;client=null;
  $('panel').hidden=false;$('webrtc').disabled=true;$('webrtc-status').textContent='';
  render();
  const measured=await safe(collect,{});
  if(token!==generation)return;
  client=measured;
  render();$('webrtc').disabled=false;
}
export function init(){
  $('copy').onclick=()=>copyWithFeedback($('copy'),JSON.stringify(report(),null,2));
  $('baseline').onclick=()=>{if(!server?.ip)return;baseline={ip:server.ip,network:server.request?.network,place:server.request?.place,checkedAt:new Date().toISOString()};render();};
  $('baseline-clear').onclick=()=>{baseline=null;render();};
  $('webrtc').onclick=async()=>{
    if(!server?.ip||$('webrtc').disabled)return;
    const token=generation;
    $('webrtc').disabled=true;$('webrtc-status').textContent='Asking Cloudflare’s STUN server what address you appear from…';
    try{
      if(!window.RTCPeerConnection)throw Error('WebRTC is disabled or unavailable in this browser.');
      const result=await webrtc();if(token!==generation)return;
      client={...(client||{}),webrtc:result};$('webrtc-status').textContent='WebRTC tested.';render();
    }catch(error){if(token===generation)$('webrtc-status').textContent=error.message||'WebRTC test failed.';}
    finally{if(token===generation)$('webrtc').disabled=false;}
  };
}
