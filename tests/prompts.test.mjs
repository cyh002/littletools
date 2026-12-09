import test from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, diff, diffStats, findSecrets, emptyStore, addVersion, importInto, loadStore, saveStore } from '../public/js/labs/prompts.js';

const rebuild = (ops, side) => ops.filter(o => o.type === 'eq' || o.type === side).map(o => o.text).join('');

test('diff: rebuilds both sides exactly', () => {
  const cases = [
    ['', ''], ['', 'hello'], ['hello', ''], ['a b c', 'a b c'],
    ['You are a helpful assistant.', 'You are a concise, helpful assistant.'],
    ['one\ntwo\nthree\n', 'one\nTWO\nthree\nfour\n'],
    ['the cat sat on the mat', 'a dog sat on a mat today'],
  ];
  for (const [a, b] of cases) for (const mode of ['words', 'lines']) {
    const ops = diff(a, b, { mode });
    assert.equal(rebuild(ops, 'del'), a, `A for ${JSON.stringify([a, b, mode])}`);
    assert.equal(rebuild(ops, 'add'), b, `B for ${JSON.stringify([a, b, mode])}`);
  }
});

test('diff: random edits round-trip and stay minimal-ish', () => {
  const words = 'alpha beta gamma delta epsilon zeta eta theta'.split(' ');
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 200; i++) {
    const a = Array.from({ length: 1 + Math.floor(rnd() * 30) }, () => words[Math.floor(rnd() * 8)]);
    const b = a.filter(() => rnd() > 0.2).flatMap(w => rnd() > 0.85 ? [w, words[Math.floor(rnd() * 8)]] : [w]);
    const ops = diff(a.join(' '), b.join(' '));
    assert.equal(rebuild(ops, 'del'), a.join(' '));
    assert.equal(rebuild(ops, 'add'), b.join(' '));
  }
});

test('diff: marks only the changed word', () => {
  const ops = diff('Answer in English.', 'Answer in French.');
  assert.deepEqual(ops.filter(o => o.type !== 'eq'), [{ type: 'del', text: 'English' }, { type: 'add', text: 'French' }]);
  assert.deepEqual(diffStats(ops), { add: 1, del: 1 });
});

test('diff: ignore whitespace', () => {
  assert.ok(diff('a  b\nc', 'a b c', { ignoreWs: true }).every(o => o.type === 'eq'));
  assert.ok(diff('  x\n', 'x\n', { mode: 'lines', ignoreWs: true }).every(o => o.type === 'eq'));
  assert.ok(diff('a  b', 'a b').some(o => o.type !== 'eq'));
});

test('diff: gives up cleanly on huge rewrites', () => {
  const a = Array.from({ length: 3000 }, (_, i) => 'a' + i).join(' ');
  const b = Array.from({ length: 3000 }, (_, i) => 'b' + i).join(' ');
  const ops = diff(a, b, { maxD: 100 });
  assert.equal(rebuild(ops, 'del'), a); assert.equal(rebuild(ops, 'add'), b);
});

test('tokenize keeps everything', () => {
  const s = 'Héllo, wörld!  {{name}}\n— done';
  assert.equal(tokenize(s).join(''), s);
  assert.equal(tokenize(s, 'lines').join(''), s);
});

test('findSecrets', () => {
  assert.deepEqual(findSecrets('Be nice.'), []);
  assert.deepEqual(findSecrets('key: sk-abcdefghijklmnop1234'), ['API key']);
  assert.ok(findSecrets('AKIAABCDEFGHIJKLMNOP').includes('AWS key'));
  assert.ok(findSecrets('-----BEGIN RSA PRIVATE KEY-----').includes('private key'));
});

test('store: versions, dedupe, import, round-trip', () => {
  const s = emptyStore(); const p = s.prompts[0];
  assert.equal(addVersion(p, 'one', ' first ', 1).n, 1);
  assert.equal(addVersion(p, 'one'), null);
  assert.equal(addVersion(p, 'two').n, 2);
  assert.equal(p.versions[0].label, 'first');
  const n = importInto(s, { prompts: [{ name: p.name, versions: [{ text: 'x' }] }, { bad: true }] });
  assert.equal(n, 1); assert.equal(s.prompts[1].name, 'Untitled prompt (imported)');
  assert.throws(() => importInto(s, {}), /Not a prompt history/);
  const mem = { v: null, getItem() { return this.v; }, setItem(_, v) { this.v = v; } };
  saveStore(s, mem);
  assert.equal(loadStore(mem).prompts.length, 2);
  mem.v = '{bad'; assert.equal(loadStore(mem).prompts.length, 1);
});
