import { test } from 'node:test';
import assert from 'node:assert/strict';
import { beautify } from '../public/js/pretty-json.js';

test('beautifies a JSON response', () => {
  assert.deepEqual(beautify('{"a":1,"b":[true,null]}'), { text: '{\n  "a": 1,\n  "b": [\n    true,\n    null\n  ]\n}', json: true });
});

test('beautifies each data line of an SSE stream', () => {
  const r = beautify('event: message\ndata: {"id":1}\n\ndata: [DONE]\n\n');
  assert.equal(r.json, true);
  assert.equal(r.text, 'event: message\ndata: {\n        "id": 1\n      }\n\ndata: [DONE]\n\n');
});

test('leaves non-JSON alone', () => {
  assert.deepEqual(beautify('<html>nope</html>'), { text: '<html>nope</html>', json: false });
  assert.deepEqual(beautify('{broken'), { text: '{broken', json: false });
});
