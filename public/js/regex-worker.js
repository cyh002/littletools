// Runs one regex job off the main thread, so a runaway pattern can be killed by a timeout.
// Input:  { pattern, flags, text, replacement? }
// Output: { matches: [{ index, text, groups, named }], capped, replaced? } or { error }
const MAX_MATCHES = 500;

self.onmessage = ({ data: { pattern, flags, text, replacement } }) => {
  try {
    if (pattern.length > 1000 || text.length > 30000) {
      throw Error('Limit: 1,000 pattern characters and 30,000 text characters');
    }
    const re = new RegExp(pattern, flags);
    const matches = [];
    let m;
    while ((m = re.exec(text)) !== null) {
      matches.push({ index: m.index, text: m[0], groups: Array.from(m).slice(1), named: m.groups || null });
      if (!re.global && !re.sticky) break;
      if (matches.length >= MAX_MATCHES) break;
      // An empty match would loop forever: step past it (by a whole code point in unicode mode).
      if (m[0] === '') {
        const i = re.lastIndex;
        re.lastIndex = i + (re.unicode && text.codePointAt(i) > 0xffff ? 2 : 1);
      }
    }
    const result = { matches, capped: matches.length === MAX_MATCHES };
    if (typeof replacement === 'string') result.replaced = text.replace(new RegExp(pattern, flags), replacement);
    self.postMessage(result);
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
