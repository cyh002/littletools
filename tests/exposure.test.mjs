import test from 'node:test';
import assert from 'node:assert/strict';
import {
  offsetMinutes, osFromUserAgent, browserFromUserAgent, osFromGpu, parseCandidates, isPrivate, consistency, uniqueness, summary, shortGpu, looksLikeDatacenter, formatBytes, shortHash, sameAddress, vpnComparison,
} from '../public/js/labs/exposure-core.js';

const WIN_CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36';
const MAC_SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15';
const RTX = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3090 (0x00002204) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const server = { ip: '203.0.113.8', network: { asn: 7473, organization: 'Singtel' }, place: { city: 'Singapore', postalCode: '520123', country: 'SG', timezone: 'Asia/Singapore' }, edge: { colo: 'SIN', rttMs: 4 }, headers: { 'user-agent': WIN_CHROME } };
const findings = (s, c) => Object.fromEntries(consistency(s, c, new Date('2026-12-10T00:00:00Z')).map(f => [f.title, f.level]));

test('time zone offsets, including half-hour zones', () => {
  const winter = new Date('2026-01-15T12:00:00Z');
  assert.equal(offsetMinutes('Asia/Singapore', winter), 480);
  assert.equal(offsetMinutes('Asia/Kolkata', winter), 330);
  assert.equal(offsetMinutes('Europe/London', winter), 0);
  assert.equal(offsetMinutes('America/New_York', winter), -300);
  assert.equal(offsetMinutes('Not/AZone', winter), null);
});

test('reads browser, system and GPU family', () => {
  assert.equal(osFromUserAgent(WIN_CHROME), 'Windows');
  assert.equal(browserFromUserAgent(WIN_CHROME), 'Chrome 142');
  assert.equal(osFromUserAgent(MAC_SAFARI), 'macOS');
  assert.equal(browserFromUserAgent(MAC_SAFARI), 'Safari 18');
  assert.equal(browserFromUserAgent(WIN_CHROME.replace('Safari/537.36', 'Safari/537.36 Edg/142.0.0.0')), 'Edge 142');
  assert.equal(osFromGpu(RTX), 'Windows');
  assert.equal(osFromGpu('Apple M3 Pro'), 'Apple');
  assert.equal(shortGpu(RTX), 'NVIDIA GeForce RTX 3090');
  assert.equal(shortGpu('Mali-G78'), 'Mali-G78');
});

test('flags VPN-like mismatches and stays quiet when everything agrees', () => {
  const ok = findings(server, { timezone: 'Asia/Singapore', gpu: { renderer: RTX } });
  assert.equal(ok['Time zone matches your IP'], 'ok');
  assert.equal(ok['No known hosting-network hint'], 'info');
  assert.equal(ok['Graphics card matches the browser’s system'], 'ok');
  const vpn = findings({ ...server, network: { organization: 'M247 Europe SRL' } }, { timezone: 'Europe/London', gpu: { renderer: 'Apple M2' }, webdriver: true });
  assert.equal(vpn['Time zone does not match your IP'], 'warn');
  assert.equal(vpn['Datacenter or VPN network'], 'warn');
  assert.equal(vpn['User-Agent and graphics card disagree'], 'warn');
  assert.equal(vpn['Automation flag is on'], 'warn');
  assert.equal(looksLikeDatacenter('Starhub Ltd'), false);
  assert.equal(looksLikeDatacenter('DigitalOcean, LLC'), true);
});

test('WebRTC candidates: public, local and hidden addresses; leak detection', () => {
  const lines = [
    'candidate:1 1 udp 2122260223 abcd-1234.local 54321 typ host generation 0',
    'candidate:2 1 udp 1686052607 198.51.100.7 54321 typ srflx raddr 0.0.0.0 rport 0 generation 0',
    'candidate:3 1 udp 2122260223 192.168.1.20 54321 typ host generation 0',
    'not a candidate',
  ];
  const c = parseCandidates(lines);
  assert.deepEqual(c, { public: ['198.51.100.7'], local: ['192.168.1.20'], mdns: true });
  assert.equal(isPrivate('100.72.1.1'), true);
  assert.equal(isPrivate('8.8.8.8'), false);
  assert.equal(isPrivate('fd00::1'), true);
  const f = findings(server, { webrtc: c });
  assert.equal(f['WebRTC reveals another public IP'], 'warn');
  assert.equal(f['WebRTC shows your local network address'], 'warn');
  assert.equal(findings(server, { webrtc: { public: ['203.0.113.8'], local: [], mdns: true } })['No additional WebRTC public IP observed'], 'ok');
});

test('uniqueness adds typical bits and skips randomized values', () => {
  const client = { timezone: 'Asia/Singapore', languages: ['en-SG', 'en'], screen: { width: 2560, height: 1440, pixelRatio: 1, colorDepth: 24 }, canvas: { hash: 'a', randomized: false }, audio: { hash: 'b', randomized: true }, gpu: { renderer: RTX }, fonts: ['Calibri', 'Consolas'], cores: 16, memoryGb: 8, touchPoints: 0, adBlock: true };
  const u = uniqueness(server, client);
  assert.ok(u.bits >= 33, String(u.bits));
  assert.match(u.verdict, /single out/);
  assert.equal(u.parts.some(([label]) => label === 'Audio processing'), false);
  assert.equal(uniqueness({}, {}).bits, 0);
});

test('plain-language summary', () => {
  const s = summary(server, { gpu: { renderer: RTX }, screen: { width: 2560, height: 1440 } });
  assert.equal(s, 'Sites can guess you’re on Singtel (AS7473), near Singapore 520123 SG, using Chrome 142 on Windows, with NVIDIA GeForce RTX 3090, a 2560×1440 screen and 4 ms from Cloudflare’s SIN datacenter.');
  assert.equal(summary({}, {}), '');
});

test('formatting helpers', async () => {
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(3 * 1024 ** 3), '3.0 GB');
  assert.match(await shortHash('x'), /^[0-9a-f]{12}$/);
  assert.equal(await shortHash('x'), await shortHash('x'));
});

test('VPN baseline changes and normalized IPv6 comparisons are observations, not proof',()=>{assert.equal(sameAddress('2001:0db8:0:0:0:0:0:1','2001:db8::1'),true);assert.equal(sameAddress('::ffff:cb00:7108','203.0.113.8'),true);assert.equal(vpnComparison(null,server).level,'info');assert.equal(vpnComparison(server,{ip:'198.51.100.7'}).title,'Public IP changed');assert.equal(vpnComparison(server,server).level,'warn');assert.equal(findings(server,{webrtc:{public:[],local:[],mdns:true}})['No WebRTC public address observed'],'info');});
