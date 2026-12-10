// "What this site can see": pure helpers for the IP & Ports exposure report. No DOM, so Node tests can run them.
// Nothing here stores or sends anything; the report is built in the tab from what the request and browser reveal.

/** Fonts that are only present on some systems; their presence or absence narrows down the machine. */
export const FONTS = [
  'Arial Narrow', 'Bahnschrift', 'Calibri', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel', 'Franklin Gothic Medium', 'Gabriola',
  'Ink Free', 'Leelawadee UI', 'Lucida Console', 'Malgun Gothic', 'Microsoft YaHei', 'MS Gothic', 'Segoe Print', 'Segoe UI Emoji', 'SimSun', 'Sitka Text',
  'Avenir', 'Avenir Next', 'Futura', 'Geneva', 'Gill Sans', 'Helvetica Neue', 'Hoefler Text', 'Menlo', 'Monaco', 'Optima', 'PingFang SC', 'SF Pro Text', 'Skia',
  'Cantarell', 'DejaVu Sans', 'Droid Sans', 'Liberation Sans', 'Noto Color Emoji', 'Noto Sans CJK SC', 'Ubuntu', 'Roboto',
  'Source Code Pro', 'Fira Code', 'JetBrains Mono', 'Cascadia Code', 'Inter', 'Open Sans', 'Lato', 'Montserrat', 'Adobe Garamond Pro', 'Myriad Pro',
];

const HOSTING = /amazon|aws|google cloud|google llc|microsoft|azure|digitalocean|linode|akamai|ovh|hetzner|vultr|oracle|alibaba|tencent|choopa|m247|datacamp|leaseweb|contabo|scaleway|hosting|host|server|cloud|vpn|proton|mullvad|nord|express|surfshark|private internet|cdn77|zscaler|cloudflare/i;

/** Does the network name look like a datacenter, VPN or proxy rather than a home or mobile ISP? */
export const looksLikeDatacenter = (organization = '') => HOSTING.test(organization);

/** Current UTC offset in minutes for an IANA time zone, or null if the browser does not know it. */
export function offsetMinutes(timeZone, date = new Date()) {
  try {
    const part = new Intl.DateTimeFormat('en-US', { timeZone, timeZoneName: 'shortOffset' }).formatToParts(date).find(p => p.type === 'timeZoneName')?.value || '';
    const m = part.match(/^GMT(?:([+-])(\d{1,2})(?::(\d{2}))?)?$/);
    if (!m) return null;
    return m[1] ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : 0;
  } catch { return null; }
}

/** Rough operating system from a User-Agent string. */
export function osFromUserAgent(ua = '') {
  if (/Windows NT/.test(ua)) return 'Windows';
  if (/iPhone|iPad|iPod/.test(ua)) return 'iOS';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac OS X|Macintosh/.test(ua)) return 'macOS';
  if (/CrOS/.test(ua)) return 'ChromeOS';
  if (/Linux/.test(ua)) return 'Linux';
  return '';
}

/** Rough browser name and major version from a User-Agent string. */
export function browserFromUserAgent(ua = '') {
  const pick = (name, re) => { const m = ua.match(re); return m ? name + ' ' + m[1] : ''; };
  return pick('Edge', /Edg\/(\d+)/) || pick('Opera', /OPR\/(\d+)/) || pick('Samsung Internet', /SamsungBrowser\/(\d+)/) || pick('Firefox', /Firefox\/(\d+)/)
    || pick('Chrome', /Chrome\/(\d+)/) || pick('Safari', /Version\/(\d+).*Safari/) || '';
}

/** Which operating system a GPU renderer string points to, when it is distinctive. */
export function osFromGpu(renderer = '') {
  if (/Direct3D|D3D11|D3D9/i.test(renderer)) return 'Windows';
  if (/Apple M\d|Apple GPU|Metal/i.test(renderer)) return 'Apple';
  if (/Mali|Adreno|PowerVR/i.test(renderer)) return 'Android';
  if (/Mesa|llvmpipe|X11/i.test(renderer)) return 'Linux';
  return '';
}

/** Split WebRTC ICE candidate lines into public and local addresses. */
export function parseCandidates(lines = []) {
  const out = { public: new Set(), local: new Set(), mdns: false };
  for (const line of lines) {
    const m = String(line).match(/candidate:\S+ \d+ \S+ \d+ (\S+) \d+ typ (\w+)(?: raddr (\S+))?/);
    if (!m) continue;
    const [, address, type] = m;
    if (address.endsWith('.local')) { out.mdns = true; continue; }
    if (type === 'srflx' || type === 'prflx' || type === 'relay') out.public.add(address);
    else if (type === 'host') (isPrivate(address) ? out.local : out.public).add(address);
  }
  return { public: [...out.public], local: [...out.local], mdns: out.mdns };
}

/** Private, loopback or link-local address (enough for WebRTC candidates). */
export function isPrivate(address = '') {
  const a = address.toLowerCase();
  if (a.includes(':')) return a === '::1' || /^f[cd]/.test(a) || /^fe[89ab]/.test(a);
  const [x, y] = a.split('.').map(Number);
  return x === 10 || x === 127 || (x === 172 && y >= 16 && y <= 31) || (x === 192 && y === 168) || (x === 169 && y === 254) || (x === 100 && y >= 64 && y <= 127);
}

/** Same address, ignoring IPv6 case and IPv4-mapped prefixes. */
export function sameAddress(a='',b=''){
  function normalize(v){
    v=v.toLowerCase().replace(/^::ffff:(?=\d+\.)/,'');
    if(!v.includes(':'))return v;
    try {const h=new URL('http://['+v+']/').hostname.slice(1,-1);const mapped=/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(h);if(mapped){const x=parseInt(mapped[1],16),y=parseInt(mapped[2],16);return [x>>8,x&255,y>>8,y&255].join('.');}return h;}catch{return v;}
  }
  return normalize(a)===normalize(b);
}
export function vpnComparison(baseline,current){
  if(!baseline?.ip||!current?.ip)return {level:'info',title:'No baseline comparison',detail:'With VPN off, set a baseline. Turn it on, then Refresh.'};
  const changed=!sameAddress(baseline.ip,current.ip);
  return {level:changed?'ok':'warn',title:changed?'Public IP changed':'Public IP unchanged',detail:baseline.ip+' → '+current.ip+(changed?' · browser egress changed; not proof of a VPN.':' · no address change observed; check VPN or split tunneling.')};
}

/**
 * Checks where what the network says and what the browser says disagree.
 * server: the Worker's describeRequest() output plus ip; client: what the browser collected.
 * Each finding: { level: 'ok' | 'warn' | 'info', title, detail }.
 */
export function consistency(server = {}, client = {}, now = new Date()) {
  const out = [];
  const ua = server.headers?.['user-agent'] || client.userAgent || '';
  const ipZone = server.place?.timezone, browserZone = client.timezone;
  if (ipZone && browserZone) {
    const a = offsetMinutes(ipZone, now), b = offsetMinutes(browserZone, now);
    if (a !== null && b !== null && a !== b) out.push({ level: 'warn', title: 'Time zone does not match your IP', detail: 'Your IP is in ' + ipZone + ' but your device clock uses ' + browserZone + '. Sites read this as a VPN, proxy or travel.' });
    else if(a!==null&&b!==null) out.push({ level: 'ok', title: 'Time zone matches your IP', detail: 'Device clock and IP location have the same UTC offset now; this does not establish location or VPN status.' });
    else out.push({level:'info',title:'Time zone comparison unavailable',detail:'A reported time zone could not be interpreted.'});
  }
  const org = server.network?.organization;
  if (org) out.push(looksLikeDatacenter(org)
    ? { level: 'warn', title: 'Datacenter or VPN network', detail: org + ' looks like a hosting, cloud or VPN provider rather than a home or mobile ISP. Many sites add friction (captchas, blocks) for these.' }
    : { level: 'info', title: 'No known hosting-network hint', detail: org + ' did not match the local name heuristic. VPN status is unknown.' });
  const uaOs = osFromUserAgent(ua), gpuOs = osFromGpu(client.gpu?.renderer);
  if (uaOs && gpuOs) {
    const fits = gpuOs === uaOs || (gpuOs === 'Apple' && (uaOs === 'macOS' || uaOs === 'iOS')) || (gpuOs === 'Linux' && (uaOs === 'ChromeOS' || uaOs === 'Android'));
    out.push(fits
      ? { level: 'ok', title: 'Graphics card matches the browser’s system', detail: 'The User-Agent says ' + uaOs + ' and the GPU agrees.' }
      : { level: 'warn', title: 'User-Agent and graphics card disagree', detail: 'The User-Agent says ' + uaOs + ' but the GPU looks like ' + gpuOs + '. A spoofed User-Agent or an emulator is easy to spot this way.' });
  }
  const platform = client.uaData?.platform;
  if (platform && uaOs && !platform.toLowerCase().startsWith(uaOs.toLowerCase().slice(0, 3))) out.push({ level: 'warn', title: 'Browser platform hints disagree', detail: 'User-Agent says ' + uaOs + ' but client hints say ' + platform + '.' });
  const mobileUa = /Mobi|Android|iPhone|iPad/.test(ua);
  if (client.touchPoints === 0 && mobileUa) out.push({ level: 'warn', title: 'Mobile browser without a touch screen', detail: 'The User-Agent says phone or tablet, but the device reports no touch points: typical of an emulator or spoofing.' });
  if (client.webdriver) out.push({ level: 'warn', title: 'Automation flag is on', detail: 'navigator.webdriver is true, which marks the browser as driven by a script (Selenium, Playwright, Puppeteer).' });
  if (client.canvas?.randomized || client.audio?.randomized) out.push({ level: 'info', title: 'Fingerprint randomization detected', detail: 'Your browser changes canvas or audio output between reads (Brave, Firefox resistFingerprinting, Tor). That breaks those IDs but is itself rare.' });
  if (client.webrtc) {
    const leaked = client.webrtc.public.filter(a => server.ip && !sameAddress(a, server.ip));
    out.push(leaked.length
      ? { level: 'warn', title: 'WebRTC reveals another public IP', detail: 'Sites can see ' + leaked.join(', ') + ' in addition to ' + server.ip + '. This may be another network route or address family; compare with your VPN-off baseline to investigate.' }
      : client.webrtc.public.length && server.ip ? { level: 'ok', title: 'No additional WebRTC public IP observed', detail: 'Observed WebRTC public IP matches the web request. This is not a comprehensive leak test.' } : {level:'info',title:'No WebRTC public address observed',detail:'No public candidate was returned; blocked, unavailable or incomplete testing is possible.'});
    if (client.webrtc.local.length) out.push({ level: 'warn', title: 'WebRTC shows your local network address', detail: client.webrtc.local.join(', ') + ' is visible to sites; modern browsers usually hide it.' });
  }
  return out;
}

// Approximate identifying bits per attribute, from published fingerprinting studies (Panopticlick, AmIUnique).
// Typical values only: nothing is compared against other visitors, because nothing is stored.
const BITS = { userAgent: 10, screen: 4.8, pixelRatio: 2, timezone: 3, languages: 5, canvas: 8, gpu: 4.5, audio: 3, cores: 2, memory: 1.5, touch: 1, colorDepth: 0.5, privacy: 1, adBlock: 1 };

/** Rough number of identifying bits in this combination, and what each attribute contributes. */
export function uniqueness(server = {}, client = {}) {
  const parts = [];
  const add = (label, bits) => { if (bits > 0) parts.push([label, Math.round(bits * 10) / 10]); };
  if (server.headers?.['user-agent'] || client.userAgent) add('User-Agent', BITS.userAgent);
  if (client.screen) add('Screen size', BITS.screen);
  if (client.screen?.pixelRatio) add('Pixel ratio', BITS.pixelRatio);
  if (client.timezone) add('Time zone', BITS.timezone);
  if (client.languages?.length) add('Languages', client.languages.length > 1 ? BITS.languages : BITS.languages / 2);
  if (client.fonts) add('Installed fonts', Math.min(7, client.fonts.length * 0.4));
  if (client.canvas?.hash && !client.canvas.randomized) add('Canvas drawing', BITS.canvas);
  if (client.gpu?.renderer) add('Graphics card', BITS.gpu);
  if (client.audio?.hash && !client.audio.randomized) add('Audio processing', BITS.audio);
  if (client.cores) add('CPU cores', BITS.cores);
  if (client.memoryGb) add('Memory', BITS.memory);
  if (client.touchPoints !== undefined) add('Touch support', BITS.touch);
  if (client.screen?.colorDepth) add('Colour depth', BITS.colorDepth);
  if (client.doNotTrack || client.gpc) add('Privacy signals', BITS.privacy);
  if (client.adBlock !== undefined) add('Ad blocker', BITS.adBlock);
  const bits = Math.round(parts.reduce((sum, [, b]) => sum + b, 0));
  return { bits, parts, verdict: verdict(bits) };
}

function verdict(bits) {
  if (bits >= 33) return 'Enough to single out one browser among everyone online (about 8 billion is 33 bits), even without cookies.';
  if (bits >= 20) return 'Enough to pick you out of roughly ' + Math.round(2 ** bits / 1e6).toLocaleString('en-US') + ' million browsers.';
  return 'You share this combination with many other browsers.';
}

/** Plain-language one-liner: what a site can guess about the visitor. */
export function summary(server = {}, client = {}) {
  const ua = server.headers?.['user-agent'] || client.userAgent || '';
  const place = [server.place?.city, server.place?.postalCode, server.place?.country].filter(Boolean).join(' ');
  const bits = [];
  if (server.network?.organization) bits.push('you’re on ' + server.network.organization + (server.network.asn ? ' (AS' + server.network.asn + ')' : ''));
  if (place) bits.push('near ' + place);
  const browser = browserFromUserAgent(ua), os = osFromUserAgent(ua);
  if (browser || os) bits.push('using ' + [browser, os && 'on ' + os].filter(Boolean).join(' '));
  if (client.gpu?.renderer) bits.push('with ' + shortGpu(client.gpu.renderer));
  if (client.screen) bits.push('a ' + client.screen.width + '×' + client.screen.height + ' screen');
  if (server.edge?.colo) bits.push(Number.isFinite(server.edge.rttMs) ? server.edge.rttMs + ' ms from Cloudflare’s ' + server.edge.colo + ' datacenter' : 'served by Cloudflare’s ' + server.edge.colo + ' datacenter');
  return bits.length ? 'Sites can guess ' + joinList(bits) + '.' : '';
}

/** Trim the vendor noise from WebGL renderer strings, e.g. ANGLE (NVIDIA, NVIDIA GeForce RTX 3090 Direct3D11 …). */
export function shortGpu(renderer = '') {
  const angle = renderer.match(/^ANGLE \([^,]+, (.+?)(?: \(0x[0-9a-f]+\))?(?: Direct3D.*| OpenGL.*| Metal.*| Vulkan.*)?, [^,]+\)$/i);
  return (angle ? angle[1] : renderer).replace(/\s*\(0x[0-9a-f]+\)/gi, '').replace(/\s+/g, ' ').trim();
}

function joinList(items) {
  return items.length < 2 ? items.join('') : items.slice(0, -1).join(', ') + ' and ' + items[items.length - 1];
}

/** Readable byte count. */
export function formatBytes(n) {
  if (!Number.isFinite(n)) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  while (n >= 1024 && i < units.length - 1) { n /= 1024; i++; }
  return (i ? n.toFixed(n < 10 ? 1 : 0) : n) + ' ' + units[i];
}

/** Short stable hex id for a fingerprint value. */
export async function shortHash(text, subtle = globalThis.crypto?.subtle) {
  const digest = await subtle.digest('SHA-256', new TextEncoder().encode(String(text)));
  return [...new Uint8Array(digest)].slice(0, 6).map(b => b.toString(16).padStart(2, '0')).join('');
}
