import test from 'node:test';import assert from 'node:assert/strict';import {testedLimit} from '../public/js/labs/files-disk.js';
const M=1048576;
test('large-file limits are conservative and browser-specific',()=>{assert.equal(testedLimit('Mozilla/5.0 Firefox/155.0'),2048*M);assert.equal(testedLimit('Mozilla/5.0 HeadlessChrome/153.0'),500*M);assert.equal(testedLimit('Mozilla/5.0 Chrome/153.0 Mobile'),128*M);assert.equal(testedLimit('Mozilla/5.0 Safari/605.1'),128*M);assert.equal(testedLimit('Mozilla/5.0 iPhone FxiOS/155.0'),128*M);});
