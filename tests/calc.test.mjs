// Unit tests for the Calc lab's engine (no browser needed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateSheet, parseNumbers, stats, format } from '../public/js/labs/calc.js';

const answers = (text) => evaluateSheet(text).map((r) => (r.kind === 'value' ? r.display : r.kind === 'error' ? 'ERR: ' + r.error : r.kind));

test('arithmetic, precedence, powers and functions', () => {
  assert.deepEqual(answers('2 + 3 * 4\n(2 + 3) * 4\n-2 ^ 2\n2 ^ 10\n10 / 4\nround(10 / 3, 2)\nmax(3, 9, 4)\nsqrt(81)\n7 × 6 ÷ 2'),
    ['14', '20', '-4', '1,024', '2.5', '3.33', '9', '9', '21']);
});

test('suffixes, thousands commas and scale words', () => {
  assert.deepEqual(answers('40k\n1.5M\n2bn\n3 million\n1,234,567.5\n250m'), ['40,000', '1,500,000', '2,000,000,000', '3,000,000', '1,234,567.5', '250,000,000']);
});

test('named values, multi-word names, labels and prev', () => {
  const out = answers('seats = 250\nprice = $45\nper seat cost = price * 1.1\nMonthly: seats * per seat cost\nprev * 12\nseats per month = 3');
  assert.deepEqual(out, ['250', '$45.00', '$49.50', '$12,375.00', '$148,500.00', '3']);
});

test('money keeps its symbol, ratios drop it, mixing is an error', () => {
  assert.deepEqual(answers('$100 / 4\n$100 / $25\n100 / $5\n$5 + €5\n$0.003 * 2'), ['$25.00', '4', '20', 'ERR: Can\'t mix $ and €', '$0.006']);
});

test('percentages: add, take off, of, off, on and as %', () => {
  assert.deepEqual(answers('200 + 15%\n$80 - 10%\n15% of 200\n15% off 200\n15% on 200\n45 / 60 as %\n15%\n10% + 5%\n200 * 15%'),
    ['230', '$72.00', '30', '170', '230', '75%', '15%', '15%', '30']);
  assert.match(answers('15 of 200')[0], /^ERR: Use a percentage/);
});

test('sum and avg cover the block back to a blank line or heading, and skip themselves', () => {
  const out = answers('1\n2\nsum\n\n$10\n$20\ntotal\navg\n# next\n5\nsum * 2');
  assert.deepEqual(out, ['1', '2', '3', 'blank', '$10.00', '$20.00', '$30.00', '$15.00', 'heading', '5', '10']);
  assert.match(answers('sum')[0], /^ERR: Nothing above/);
});

test('prose is a note, broken maths is an error, comments are ignored', () => {
  assert.deepEqual(answers('Notes for Thursday\n3 +\n12 // twelve\nx = 1 +\nsum = 4'), ['text', 'ERR: Expression ends early', '12', 'ERR: Expression ends early', 'ERR: "sum" is a built-in word; pick another name']);
  assert.match(answers('5 / 0')[0], /Division by zero/);
  assert.match(answers('foo * 2')[0], /Unknown name "foo"/);
});

test('pasted columns: money, negatives in brackets, words skipped', () => {
  const { nums, skipped, kind } = parseNumbers('Amount\n$1,200\n$350.50\n($89.99)\n\n-10');
  assert.deepEqual(nums, [1200, 350.5, -89.99, -10]);
  assert.equal(skipped, 1);
  assert.equal(kind, 'money');
  assert.deepEqual(parseNumbers('1\t2\t3').nums, [1, 2, 3]);
  assert.deepEqual(parseNumbers('1 2 3').nums, [1, 2, 3]);
  assert.deepEqual(parseNumbers('1,2,3').nums, [1, 2, 3]);
  assert.equal(parseNumbers('10%\n20%').kind, 'percent');
  assert.equal(parseNumbers('$1,200\n(89.99)\n350.50').kind, 'money');
  assert.equal(parseNumbers('$5\n10%').kind, 'plain');
  const s = stats([4, 1, 3, 2]);
  assert.deepEqual([s.sum, s.mean, s.median, s.min, s.max, s.count], [10, 2.5, 2.5, 1, 4, 4]);
  assert.equal(stats([]), null);
});

test('formatting: money, tiny and huge numbers', () => {
  assert.equal(format({ v: -1234.5, cur: '$', pct: false }), '-$1,234.50');
  assert.equal(format({ v: 0.25, cur: null, pct: true }), '25%');
  assert.equal(format({ v: 2e16, cur: null, pct: false }), '2.0000e+16');
  assert.equal(format({ v: 1 / 3, cur: null, pct: false }), '0.333333');
});
