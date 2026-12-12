// Runs one regex job off the main thread, so a runaway pattern can be killed by a timeout.
// Input:  { pattern, flags, text, replacement? }
// Output: { matches: [{ index, text, groups, named }], capped, replaced? } or { error }
import { ALL_SECRETS } from './credential-patterns.js?v=1';
const MAX_MATCHES = 500;
const MAX_PREVIEW_CHARS = 1000000;

self.onmessage = ({ data: { pattern, flags, text, replacement } }) => {
  try {
    if (pattern.length > 1000 && pattern !== ALL_SECRETS) throw Error('Patterns can be up to 1,000 characters.');
    if (text.length > 1000000) throw Error('Test text can be up to 1,000,000 characters.');
    if (typeof replacement === 'string' && text.length > 30000) throw Error('Replace supports up to 30,000 characters. Turn off Replace to match the full text.');
    const re = new RegExp(pattern, flags);
    const matches = [];
    let previewChars = 0;
    let capped = false;
    let m;
    while ((m = re.exec(text)) !== null) {
      previewChars += [...m, ...Object.values(m.groups || {})].reduce((total, value) => total + (value?.length ?? 0), 0);
      if (previewChars > MAX_PREVIEW_CHARS) { capped = true; break; }
      const kind = pattern === ALL_SECRETS ? Object.keys(m.groups || {}).find(k => m.groups[k] !== undefined) : undefined;
      matches.push(kind ? { index: m.index, text: m[0], groups: [], named: null, kind } : { index: m.index, text: m[0], groups: Array.from(m).slice(1), named: m.groups || null });
      if (!re.global && !re.sticky) break;
      if (matches.length >= MAX_MATCHES) { capped = true; break; }
      // An empty match would loop forever: step past it (by a whole code point in unicode mode).
      if (m[0] === '') {
        const i = re.lastIndex;
        re.lastIndex = i + (re.unicode && text.codePointAt(i) > 0xffff ? 2 : 1);
      }
    }
    const result = { matches, capped };
    if (typeof replacement === 'string') result.replaced = text.replace(new RegExp(pattern, flags), replacement);
    self.postMessage(result);
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
