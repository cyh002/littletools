import { $, copy, recordCopy, status, download } from '../ui.js?v=4';
import { bytesToB64 } from './decode.js?v=6';
import { randomText, randomString, validateTextBatch, bufferedRandom } from './random-text.js?v=3';

const LOWERCASE = 'abcdefghijklmnopqrstuvwxyz';
const UPPERCASE = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const DIGITS = '0123456789';
const SYMBOLS = '!@#$%^&*()-_=+[]{}:,.?';
const PASSWORD_GROUPS = [
  ['gen-upper', UPPERCASE],
  ['gen-digits', DIGITS],
  ['gen-symbols', SYMBOLS],
];

// Mask unused bits and reject out-of-range draws to keep all choices equally likely.
function randomBelow(limit) {
  if (limit === 1n) return 0n;
  const bits = (limit - 1n).toString(2).length;
  const bytes = new Uint8Array(Math.ceil(bits / 8));
  const mask = (1 << ((bits - 1) % 8 + 1)) - 1;
  let draw;
  do {
    crypto.getRandomValues(bytes);
    draw = BigInt(bytes[0] & mask);
    for (let i = 1; i < bytes.length; i++) draw = (draw << 8n) | BigInt(bytes[i]);
  } while (draw >= limit);
  return draw;
}

function randomCharacters(alphabet, length) {
  const limit = BigInt(alphabet.length);
  return Array.from({ length }, () => alphabet[Number(randomBelow(limit))]);
}

function passwordSettings() {
  const groups = PASSWORD_GROUPS.map(([id, alphabet]) => [$(id).valueAsNumber, alphabet]);
  const lowercase = $('gen-length').valueAsNumber - groups.reduce((total, [size]) => total + size, 0);
  return { groups, lowercase };
}

function passwordGenerator() {
  const { groups, lowercase } = passwordSettings();
  if (lowercase < 0) throw new RangeError('The character counts exceed the password length.');
  const excludeSimilar = $('gen-unambiguous').checked;
  const alphabets = [[lowercase, LOWERCASE], ...groups].map(([size, alphabet]) => [
    size, excludeSimilar ? alphabet.replace(/[Il1O0]/g, '') : alphabet,
  ]);
  return () => {
    const characters = alphabets.flatMap(([size, alphabet]) => randomCharacters(alphabet, size));
    for (let i = characters.length - 1; i > 0; i--) {
      const j = Number(randomBelow(BigInt(i + 1)));
      [characters[i], characters[j]] = [characters[j], characters[i]];
    }
    return characters.join('');
  };
}

function integerGenerator(quantity) {
  const bounds = [$('gen-min').value, $('gen-max').value];
  if (bounds.some(value => !/^-?\d+$/.test(value) || !Number.isSafeInteger(Number(value)))) {
    throw new RangeError('Enter minimum and maximum bounds as whole numbers between −9007199254740991 and 9007199254740991.');
  }
  const [min, max] = bounds.map(BigInt);
  if (max < min) throw new RangeError('Maximum must be at least the minimum.');
  let remaining = max - min + 1n;
  if (!$('gen-unique').checked) return () => String(min + randomBelow(remaining));
  if (BigInt(quantity) > remaining) throw new RangeError('Quantity exceeds the number of distinct integers in the range.');

  // Sample without replacement by swapping chosen indices to the end of a virtual array.
  const swaps = new Map();
  return () => {
    const index = randomBelow(remaining);
    const chosen = swaps.get(index) ?? index;
    remaining--;
    swaps.set(index, swaps.get(remaining) ?? remaining);
    swaps.delete(remaining);
    return String(min + chosen);
  };
}

function tokenGenerator() {
  const bytes = $('gen-bytes').valueAsNumber;
  const encoding = $('gen-encoding').value;
  return () => {
    const random = crypto.getRandomValues(new Uint8Array(bytes));
    if (encoding === 'hex') return Array.from(random, byte => byte.toString(16).padStart(2, '0')).join('');
    return bytesToB64(random, encoding === 'base64url');
  };
}

function generatorFor(mode, quantity) {
  switch (mode) {
    case 'password': return passwordGenerator();
    case 'integer': return integerGenerator(quantity);
    case 'pin': return () => randomCharacters(DIGITS, $('gen-pin-length').valueAsNumber).join('');
    case 'uuid': return () => crypto.randomUUID();
    case 'openssl': return tokenGenerator();
    case 'text': {
      const words=$('gen-word-count').valueAsNumber;
      validateTextBatch(words,quantity);
      const random=bufferedRandom();
      const options={words,punctuation:$('gen-text-punctuation').checked,letters:$('gen-text-letters').checked,digits:$('gen-text-digits').checked,symbols:$('gen-text-symbols').checked};
      return () => randomText(options,random);
    }
    case 'characters': return () => randomString({length:$('gen-char-count').valueAsNumber,lower:$('gen-char-lower').checked,upper:$('gen-char-upper').checked,digits:$('gen-char-digits').checked,symbols:$('gen-char-symbols').checked},n=>Number(randomBelow(BigInt(n))));
  }
}

function updatePasswordControls() {
  const length = $('gen-length').valueAsNumber;
  for (const [id] of PASSWORD_GROUPS) $(id).max = length;
  for (const label of document.querySelectorAll('[data-gen-value]')) {
    label.textContent = $(label.dataset.genValue).value;
  }
  const { lowercase } = passwordSettings();
  $('gen-lower').textContent = lowercase < 0 ? '—' : String(lowercase);
  if (lowercase < 0) status('gen-error', 'The character counts exceed the password length.', true);
}

function updateCommand(mode) {
  const bytes = $('gen-bytes');
  const encoding = $('gen-encoding').value;
  const visible = mode === 'openssl' && bytes.validity.valid;
  $('gen-command-box').hidden = !visible;
  if (!visible) return;
  const flag = encoding === 'hex' ? '-hex' : '-base64';
  const urlSafe = encoding === 'base64url' ? " | tr -d '\\n=' | tr '/+' '_-'" : '';
  $('gen-command').textContent = `openssl rand ${flag} ${bytes.valueAsNumber}${urlSafe}`;
}

export function init() {
  const form = $('gen-form');
  const output = $('gen-output');
  const mode = $('gen-mode');
  const copyButton = $('gen-copy');
  const clearButton = $('gen-clear');
  const downloadButton = $('gen-download');
  const generateButton = $('gen-run');

  function setOutput(value, message = '') {
    output.value = value;
    copyButton.disabled = clearButton.disabled = downloadButton.disabled = !value;
    status('gen-status', message);
  }

  function updateSettings() {
    for (const fields of form.querySelectorAll('[data-gen-mode]')) {
      fields.hidden = fields.disabled = fields.dataset.genMode !== mode.value;
    }
    setOutput('');
    status('gen-error', '');
    generateButton.disabled=false;
    if (mode.value === 'text') {
      const words=$('gen-word-count').valueAsNumber,quantity=$('gen-quantity').valueAsNumber;
      try { const total=validateTextBatch(words,quantity); $('gen-text-total').textContent=total.toLocaleString('en-US')+' / 100,000 words per batch'; }
      catch(error){ $('gen-text-total').textContent='Maximum 100,000 words per batch';status('gen-error',error.message,true);generateButton.disabled=true; }
    }
    if (mode.value === 'password') updatePasswordControls();
    updateCommand(mode.value);
  }

  async function copyText(text, message) {
    try {
      await copy(text);
      status('gen-status', message);
    } catch {
      status('gen-status', 'Clipboard unavailable. Select the text to copy it manually.', true);
    }
  }

  form.addEventListener('input', updateSettings);
  form.addEventListener('submit', event => {
    event.preventDefault();
    status('gen-error', '');
    try {
      const quantity = $('gen-quantity').valueAsNumber;
      const generate = generatorFor(mode.value, quantity);
      const values = Array.from({ length: quantity }, generate);
      const detail=mode.value==='text'?` · ${$('gen-word-count').value} words each`:mode.value==='characters'?` · ${$('gen-char-count').value} characters each`:'';
      setOutput(values.join('\n'), `${quantity} ${quantity === 1 ? 'value' : 'values'} generated${detail}.`);
    } catch (error) {
      setOutput('');
      status('gen-error', error instanceof RangeError ? error.message : 'Secure random generation is unavailable in this browser.', true);
    }
  });
  // Secrets (passwords, PINs, OpenSSL random bytes) never enter the Scratchpad copy history; the other kinds do.
  const SECRET_MODES = ['password', 'pin', 'openssl'];
  copyButton.addEventListener('click', () => { if (!SECRET_MODES.includes(mode.value)) recordCopy(output.value, copyButton); copyText(output.value, 'Copied all values.'); });
  downloadButton.addEventListener('click',()=>{if(output.value)download('littletools-'+mode.value+'.txt',output.value,'text/plain;charset=utf-8');});
  clearButton.addEventListener('click', () => setOutput('', 'Output cleared.'));
  $('gen-copy-command').addEventListener('click', (e) => { recordCopy($('gen-command').textContent, e.currentTarget); copyText($('gen-command').textContent, 'Copied the OpenSSL command.'); });
  updateSettings();
}
