// Devices: check a keyboard, webcam, microphone and speakers. Nothing leaves the tab:
// the mic clip is decoded into memory and played with Web Audio, and every stream stops
// when you switch to another tool.
import { $, el } from '../ui.js?v=4';

const MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

// Keyboard map, keyed by KeyboardEvent.code. A row is a list of keys, "_N" is a gap N keys
// wide, and "Code|label|width" overrides the label (default: derived) and width (default 1).
const R = s => s.split(' ');
export const KEY_BLOCKS = {
  main: [
    R('Escape|Esc _1 F1 F2 F3 F4 _0.5 F5 F6 F7 F8 _0.5 F9 F10 F11 F12'),
    R('Backquote|` Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 Digit9 Digit0 Minus|- Equal|= Backspace|⌫|2'),
    R('Tab|Tab|1.5 KeyQ KeyW KeyE KeyR KeyT KeyY KeyU KeyI KeyO KeyP BracketLeft|[ BracketRight|] Backslash|\\|1.5'),
    R('CapsLock|Caps|1.75 KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK KeyL Semicolon|; Quote|\' Enter|Enter|2.25'),
    R('ShiftLeft|Shift|2.25 KeyZ KeyX KeyC KeyV KeyB KeyN KeyM Comma|, Period|. Slash|/ ShiftRight|Shift|2.75'),
    R('ControlLeft|Ctrl|1.25 MetaLeft|Meta|1.25 AltLeft|Alt|1.25 Space|Space|6.25 AltRight|Alt|1.25 MetaRight|Meta|1.25 ContextMenu|Menu|1.25 ControlRight|Ctrl|1.25'),
  ],
  nav: [
    R('PrintScreen|PrtSc ScrollLock|ScrLk Pause'),
    R('Insert|Ins Home PageUp|PgUp'),
    R('Delete|Del End PageDown|PgDn'),
    R('_3'),
    R('_1 ArrowUp|↑ _1'),
    R('ArrowLeft|← ArrowDown|↓ ArrowRight|→'),
  ],
  pad: [
    R('_4'),
    R('NumLock|Num NumpadDivide|/ NumpadMultiply|* NumpadSubtract|-'),
    R('Numpad7|7 Numpad8|8 Numpad9|9 NumpadAdd|+'),
    R('Numpad4|4 Numpad5|5 Numpad6|6 _1'),
    R('Numpad1|1 Numpad2|2 Numpad3|3 NumpadEnter|Ent'),
    R('Numpad0|0|2 NumpadDecimal|. _1'),
  ],
};

/** Parse one token of KEY_BLOCKS: { code, label, width } or { gap }. */
export function parseKey(token) {
  if (token.startsWith('_')) return { gap: Number(token.slice(1)) };
  const [code, label, width] = token.split('|');
  return { code, label: label ?? defaultLabel(code), width: Number(width || 1) };
}
function defaultLabel(code) {
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  return code;
}
const macLabel = (code, label) => !MAC ? label : /^Meta/.test(code) ? '⌘' : /^Alt/.test(code) ? '⌥' : /^Control/.test(code) ? '⌃' : label;

/** Turn a getUserMedia / MediaRecorder error into one plain sentence. */
export function mediaError(err, what) {
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError': return `Blocked. Allow the ${what} from the icon in the address bar, then try again.`;
    case 'NotFoundError':
    case 'OverconstrainedError': return `No ${what} found.`;
    case 'NotReadableError':
    case 'AbortError': return `The ${what} is busy. Close other apps or tabs using it.`;
    case 'InsecureContext': return `The ${what} needs HTTPS.`;
    default: return `The ${what} failed: ${err?.message || err}`;
  }
}

/** RMS of samples in dBFS, floored at -100. */
export function dbfs(samples) {
  let sum = 0;
  for (const s of samples) sum += s * s;
  const rms = Math.sqrt(sum / (samples.length || 1));
  return rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100;
}

// ---- status strip ----
function setPill(name, state, text) {
  const p = $('dev-pill-' + name);
  p.className = 'pill ' + (state || '');
  p.lastChild.textContent = text;
}

function needMedia() {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('insecure'), { name: 'InsecureContext' });
}

async function fillSelect(select, kind, current) {
  const devices = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === kind);
  const keep = current || select.value;
  select.replaceChildren(...devices.map((d, i) => {
    const o = el('option', d.label || `${kind === 'videoinput' ? 'Camera' : 'Microphone'} ${i + 1}`);
    o.value = d.deviceId;
    return o;
  }));
  if ([...select.options].some(o => o.value === keep)) select.value = keep;
  select.disabled = devices.length < 2;
}

// ---- keyboard ----
const kb = { keys: new Map(), down: new Set(), tested: new Set(), unmapped: new Set(), history: [], most: 0, lastEsc: 0 };

function buildKeyboard() {
  const board = $('dev-kb');
  for (const [name, rows] of Object.entries(KEY_BLOCKS)) {
    const block = el('div', undefined, 'kb-block kb-' + name);
    for (const row of rows) {
      const r = el('div', undefined, 'kb-row');
      for (const token of row) {
        const k = parseKey(token);
        const node = el('span', k.gap ? '' : macLabel(k.code, k.label), k.gap ? 'kb-gap' : 'kb-key');
        node.style.setProperty('--w', String(k.gap ?? k.width));
        if (k.code) { node.title = k.code; kb.keys.set(k.code, node); }
        r.append(node);
      }
      block.append(r);
    }
    board.append(block);
  }
}

function renderKeyboardStats() {
  $('dev-kb-count').textContent = String(kb.tested.size);
  $('dev-kb-most').textContent = String(kb.most);
  $('dev-kb-history').replaceChildren(...kb.history.map(c => el('code', c)));
  $('dev-kb-extra').replaceChildren(...[...kb.unmapped].map(c => el('code', c, 'ok')));
  $('dev-kb-extra-row').hidden = kb.unmapped.size === 0;
  if (kb.tested.size) setPill('kb', 'ok', `${kb.tested.size} keys`);
}

function keyDown(e) {
  const code = e.code || e.key;
  if (code === 'Escape' && !e.repeat) {
    const now = performance.now();
    if (now - kb.lastEsc < 800) { $('dev-kb').blur(); kb.lastEsc = 0; }
    else kb.lastEsc = now;
  }
  e.preventDefault(); // keep Tab, Space, arrows, F-keys and shortcuts inside the test
  if (e.repeat) return;
  kb.down.add(code);
  kb.tested.add(code);
  kb.most = Math.max(kb.most, kb.down.size);
  const node = kb.keys.get(code);
  if (node) node.classList.add('down', 'ok');
  else kb.unmapped.add(code);
  kb.history.unshift(code);
  kb.history.length = Math.min(kb.history.length, 20);
  renderKeyboardStats();
}

function keyUp(e) {
  const code = e.code || e.key;
  e.preventDefault();
  release(code);
  // macOS sends no keyup for other keys held while ⌘ is down.
  if (code.startsWith('Meta')) for (const c of [...kb.down]) release(c);
}
function release(code) {
  kb.down.delete(code);
  kb.keys.get(code)?.classList.remove('down');
}
function releaseAll() { for (const c of [...kb.down]) release(c); }

function resetKeyboard() {
  releaseAll();
  for (const node of kb.keys.values()) node.classList.remove('ok');
  kb.tested.clear(); kb.unmapped.clear(); kb.history = []; kb.most = 0;
  renderKeyboardStats();
  setPill('kb', '', 'untested');
}

// ---- webcam ----
const cam = { stream: null, frames: 0, since: 0, fps: 0, handle: 0 };

async function startCamera() {
  stopCamera();
  setPill('cam', '', 'starting');
  try {
    needMedia();
    const id = $('dev-cam-select').value;
    cam.stream = await navigator.mediaDevices.getUserMedia({
      video: id ? { deviceId: { exact: id }, width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1920 }, height: { ideal: 1080 } },
    });
  } catch (err) {
    $('dev-cam-status').textContent = mediaError(err, 'camera');
    $('dev-cam-status').dataset.error = 'true';
    setPill('cam', 'bad', 'failed');
    return;
  }
  const track = cam.stream.getVideoTracks()[0];
  track.addEventListener('ended', () => { cameraStatus('Camera disconnected.', true); setPill('cam', 'bad', 'lost'); });
  const video = $('dev-cam-video');
  video.srcObject = cam.stream;
  await video.play().catch(() => {});
  await fillSelect($('dev-cam-select'), 'videoinput', track.getSettings().deviceId);
  $('dev-cam-start').textContent = 'Stop';
  $('dev-cam-snap').disabled = false;
  $('dev-cam-empty').hidden = true;
  cam.frames = 0; cam.since = performance.now();
  countFrames();
  cameraStatus('', false);
}

function countFrames() {
  const video = $('dev-cam-video');
  const tick = () => {
    if (!cam.stream) return;
    cam.frames++;
    const now = performance.now();
    if (now - cam.since >= 1000) {
      cam.fps = Math.round(cam.frames * 1000 / (now - cam.since));
      cam.frames = 0; cam.since = now;
      const s = cam.stream.getVideoTracks()[0]?.getSettings() || {};
      $('dev-cam-res').textContent = `${video.videoWidth || s.width}×${video.videoHeight || s.height}`;
      $('dev-cam-fps').textContent = String(cam.fps);
      setPill('cam', cam.fps > 0 ? 'ok' : 'bad', cam.fps > 0 ? `${video.videoHeight || s.height}p` : 'no frames');
    }
    cam.handle = video.requestVideoFrameCallback ? video.requestVideoFrameCallback(tick) : requestAnimationFrame(tick);
  };
  tick();
}

function cameraStatus(text, isError) {
  $('dev-cam-status').textContent = text;
  $('dev-cam-status').dataset.error = String(isError);
}

function stopCamera() {
  if (!cam.stream) return;
  for (const t of cam.stream.getTracks()) t.stop();
  cam.stream = null;
  const video = $('dev-cam-video');
  video.srcObject = null;
  $('dev-cam-start').textContent = 'Start camera';
  $('dev-cam-snap').disabled = true;
  $('dev-cam-empty').hidden = false;
  $('dev-cam-res').textContent = $('dev-cam-fps').textContent = '–';
}

function snapshot() {
  const video = $('dev-cam-video');
  if (!video.videoWidth) return;
  const canvas = el('canvas');
  canvas.width = video.videoWidth; canvas.height = video.videoHeight;
  canvas.getContext('2d').drawImage(video, 0, 0);
  const url = canvas.toDataURL('image/png');
  $('dev-cam-shot').src = url;
  $('dev-cam-save').href = url;
  $('dev-cam-shot-wrap').hidden = false;
}

// ---- microphone ----
const mic = { stream: null, ctx: null, analyser: null, raf: 0, recorder: null, clip: null, timer: 0, heard: false, player: null };

async function startMic() {
  stopMic();
  setPill('mic', '', 'starting');
  try {
    needMedia();
    const id = $('dev-mic-select').value;
    mic.stream = await navigator.mediaDevices.getUserMedia({ audio: id ? { deviceId: { exact: id } } : true });
  } catch (err) {
    micStatus(mediaError(err, 'microphone'), true);
    setPill('mic', 'bad', 'failed');
    return;
  }
  const track = mic.stream.getAudioTracks()[0];
  track.addEventListener('ended', () => { micStatus('Microphone disconnected.', true); setPill('mic', 'bad', 'lost'); });
  mic.ctx = new AudioContext();
  mic.analyser = mic.ctx.createAnalyser();
  mic.analyser.fftSize = 2048;
  mic.ctx.createMediaStreamSource(mic.stream).connect(mic.analyser); // never to the speakers: no feedback
  await fillSelect($('dev-mic-select'), 'audioinput', track.getSettings().deviceId);
  $('dev-mic-start').textContent = 'Stop';
  $('dev-mic-rec').disabled = typeof MediaRecorder === 'undefined';
  mic.heard = false;
  setPill('mic', '', 'say something');
  micStatus('Say something. The bar should move.', false);
  drawLevel();
}

function drawLevel() {
  const canvas = $('dev-mic-wave');
  const g = canvas.getContext('2d');
  const data = new Float32Array(mic.analyser.fftSize);
  const css = getComputedStyle(document.documentElement);
  const gold = css.getPropertyValue('--gold').trim(), line = css.getPropertyValue('--line').trim();
  const frame = () => {
    if (!mic.analyser) return;
    mic.analyser.getFloatTimeDomainData(data);
    const db = dbfs(data);
    const w = canvas.width = canvas.clientWidth * devicePixelRatio, h = canvas.height = canvas.clientHeight * devicePixelRatio;
    g.clearRect(0, 0, w, h);
    g.strokeStyle = line; g.beginPath(); g.moveTo(0, h / 2); g.lineTo(w, h / 2); g.stroke();
    g.strokeStyle = gold; g.lineWidth = 1.5 * devicePixelRatio; g.beginPath();
    for (let i = 0; i < data.length; i++) {
      const x = i / (data.length - 1) * w, y = h / 2 - data[i] * h / 2 * 0.95;
      i ? g.lineTo(x, y) : g.moveTo(x, y);
    }
    g.stroke();
    const pct = Math.max(0, Math.min(100, (db + 60) / 60 * 100)); // -60 dB .. 0 dB
    $('dev-mic-bar').style.setProperty('--level', pct + '%');
    $('dev-mic-db').textContent = db <= -100 ? '−∞ dB' : `${Math.round(db)} dB`;
    if (!mic.heard && db > -45) { mic.heard = true; setPill('mic', 'ok', 'hearing you'); micStatus('', false); }
    mic.raf = requestAnimationFrame(frame);
  };
  frame();
}

function micStatus(text, isError) {
  $('dev-mic-status').textContent = text;
  $('dev-mic-status').dataset.error = String(isError);
}

const REC_SECONDS = 10;
function toggleRecord() {
  if (mic.recorder?.state === 'recording') { mic.recorder.stop(); return; }
  if (!mic.stream) return;
  stopPlayback();
  const chunks = [];
  try { mic.recorder = new MediaRecorder(mic.stream); }
  catch (err) { micStatus(mediaError(err, 'recorder'), true); return; }
  mic.recorder.ondataavailable = e => e.data.size && chunks.push(e.data);
  mic.recorder.onstop = async () => {
    clearInterval(mic.timer);
    $('dev-mic-rec').textContent = 'Record';
    if (!mic.ctx) return;
    try {
      const bytes = await new Blob(chunks, { type: mic.recorder.mimeType }).arrayBuffer();
      mic.clip = await mic.ctx.decodeAudioData(bytes);
      $('dev-mic-play').disabled = false;
      $('dev-mic-clip').textContent = `${mic.clip.duration.toFixed(1)} s clip`;
    } catch (err) { micStatus('Could not decode the recording: ' + err.message, true); }
  };
  mic.recorder.start();
  const started = performance.now();
  const tick = () => {
    const left = Math.max(0, REC_SECONDS - (performance.now() - started) / 1000);
    $('dev-mic-rec').textContent = `Stop (${Math.ceil(left)})`;
    if (left <= 0 && mic.recorder.state === 'recording') mic.recorder.stop();
  };
  tick();
  mic.timer = setInterval(tick, 200);
}

function play() {
  if (!mic.clip || !mic.ctx) return;
  stopPlayback();
  const src = mic.ctx.createBufferSource();
  src.buffer = mic.clip;
  src.connect(mic.ctx.destination);
  src.onended = () => { if (mic.player === src) { mic.player = null; $('dev-mic-play').textContent = 'Play'; } };
  src.start();
  mic.player = src;
  $('dev-mic-play').textContent = 'Stop';
}
function stopPlayback() {
  if (!mic.player) return;
  const p = mic.player; mic.player = null;
  try { p.stop(); } catch {}
  $('dev-mic-play').textContent = 'Play';
}

function stopMic() {
  cancelAnimationFrame(mic.raf);
  clearInterval(mic.timer);
  if (mic.recorder?.state === 'recording') { mic.recorder.onstop = null; mic.recorder.stop(); }
  stopPlayback();
  if (mic.stream) for (const t of mic.stream.getTracks()) t.stop();
  mic.ctx?.close();
  Object.assign(mic, { stream: null, ctx: null, analyser: null, recorder: null, clip: null });
  $('dev-mic-start').textContent = 'Start mic';
  $('dev-mic-rec').disabled = $('dev-mic-play').disabled = true;
  $('dev-mic-rec').textContent = 'Record';
  $('dev-mic-clip').textContent = '';
  $('dev-mic-db').textContent = '–';
  $('dev-mic-bar').style.setProperty('--level', '0%');
}

// ---- speakers ----
const spk = { ctx: null, played: new Set() };
function tone(pan, side) {
  spk.ctx ??= new AudioContext();
  const t = spk.ctx.currentTime;
  const osc = spk.ctx.createOscillator(), gain = spk.ctx.createGain(), panner = spk.ctx.createStereoPanner();
  osc.frequency.value = 440;
  panner.pan.value = pan;
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.25, t + 0.03);
  gain.gain.setValueAtTime(0.25, t + 0.6);
  gain.gain.linearRampToValueAtTime(0, t + 0.7);
  osc.connect(gain).connect(panner).connect(spk.ctx.destination);
  osc.start(t); osc.stop(t + 0.72);
  spk.played.add(side);
  const done = ['left', 'right'].filter(s => spk.played.has(s));
  setPill('spk', done.length === 2 ? 'ok' : '', done.length === 2 ? 'L + R played' : `${done.join(' ') || 'both'} played`);
}

function stopAll() {
  stopCamera();
  stopMic();
  releaseAll();
}

export function init() {
  buildKeyboard();
  const board = $('dev-kb');
  board.addEventListener('keydown', keyDown);
  board.addEventListener('keyup', keyUp);
  board.addEventListener('blur', () => { releaseAll(); $('dev-kb-hint').hidden = false; });
  board.addEventListener('focus', () => { $('dev-kb-hint').hidden = true; });
  window.addEventListener('blur', releaseAll); // keyups are lost while another window has focus
  $('dev-kb-reset').addEventListener('click', resetKeyboard);

  $('dev-cam-start').addEventListener('click', () => cam.stream ? stopCamera() : startCamera());
  $('dev-cam-select').addEventListener('change', () => cam.stream && startCamera());
  $('dev-cam-mirror').addEventListener('change', e => $('dev-cam-video').classList.toggle('mirror', e.target.checked));
  $('dev-cam-snap').addEventListener('click', snapshot);

  $('dev-mic-start').addEventListener('click', () => mic.stream ? stopMic() : startMic());
  $('dev-mic-select').addEventListener('change', () => mic.stream && startMic());
  $('dev-mic-rec').addEventListener('click', toggleRecord);
  $('dev-mic-play').addEventListener('click', () => mic.player ? stopPlayback() : play());

  for (const b of document.querySelectorAll('[data-tone]')) {
    b.addEventListener('click', () => tone(Number(b.dataset.tone), b.dataset.side));
  }

  // Never leave the camera light on in a tab you aren't looking at.
  window.addEventListener('hashchange', () => { if (!location.hash.startsWith('#devices')) stopAll(); });
  window.addEventListener('pagehide', stopAll);
  navigator.mediaDevices?.addEventListener?.('devicechange', () => {
    if (cam.stream) fillSelect($('dev-cam-select'), 'videoinput');
    if (mic.stream) fillSelect($('dev-mic-select'), 'audioinput');
  });
}
