import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTrustProxy } from './config.js';

test('parses TRUST_PROXY as an integer hop count', () => {
  assert.equal(parseTrustProxy(undefined), 0);
  assert.equal(parseTrustProxy('0'), 0);
  assert.equal(parseTrustProxy('1'), 1);
});

test('rejects invalid TRUST_PROXY values', () => {
  assert.throws(() => parseTrustProxy('1.5'), /non-negative integer hop count/);
  assert.throws(() => parseTrustProxy('-1'), /non-negative integer hop count/);
});
