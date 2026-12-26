import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PBKDF2_ITERATIONS,
  derivePasswordHashHex,
  generateSaltHex,
  timingSafeEqualHex,
} from '../auth/crypto.js';
import { isValidPassword, isValidUsername, normalizeUsername } from '../auth/validation.js';
import {
  FIRESTORE_BASE_URL,
  decodeAccountDocument,
  encodeAccountFields,
  signInWithFirestore,
  signUpWithFirestore,
} from '../auth/auth.js';
import {
  formatIndianDate,
  formatSpacedTimestamp,
  formatTime12Hour,
} from '../js/format.js';
import { SPACED_STATUS, getStatusMeta } from '../js/status.js';
import { formatHashForRoute, parseHashRoute } from '../js/router.js';
import { composeFirestoreRules } from '../rules/compose-rules.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(__dirname, '..');

test('PBKDF2-HMAC-SHA256 hashing and constant-time comparison match SPACED spec', async () => {
  const salt = generateSaltHex();
  assert.match(salt, /^[0-9a-f]{32}$/);

  const hashA = await derivePasswordHashHex('spaced-pass', salt, PBKDF2_ITERATIONS);
  const hashB = await derivePasswordHashHex('spaced-pass', salt, PBKDF2_ITERATIONS);
  const hashWrong = await derivePasswordHashHex('wrong-pass', salt, PBKDF2_ITERATIONS);

  assert.match(hashA, /^[0-9a-f]{64}$/);
  assert.equal(timingSafeEqualHex(hashA, hashB), true);
  assert.equal(timingSafeEqualHex(hashA, hashWrong), false);
  assert.equal(timingSafeEqualHex(hashA, 'abcd'), false);
});

test('username, password, and India date/time formatting enforce SPACED rules', () => {
  assert.equal(normalizeUsername('  User_One-2 '), 'user_one-2');
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('dot.name'), false);
  assert.equal(isValidUsername('user_one-2'), true);
  assert.equal(isValidPassword('12345'), false);
  assert.equal(isValidPassword('123456'), true);

  const sample = new Date(2026, 11, 25, 18, 14, 0);
  assert.equal(formatIndianDate(sample), '25/12/2026');
  assert.equal(formatTime12Hour(sample), '6:14 PM');
  assert.equal(formatSpacedTimestamp(sample), '25/12/2026 · 6:14 PM');
});

test('Cloud Firestore REST auth encodes typed fields, signs up, and verifies sign-in', async () => {
  assert.ok(FIRESTORE_BASE_URL.includes('/projects/spaced-2027/databases/(default)/documents'));

  const encoded = encodeAccountFields({
    username: 'alice_1',
    salt: '0123456789abcdef0123456789abcdef',
    hash: 'a'.repeat(64),
    iterations: PBKDF2_ITERATIONS,
    createdAt: '2026-12-26T10:00:00.000Z',
  });
  assert.equal(encoded.fields.iterations.integerValue, String(PBKDF2_ITERATIONS));
  assert.equal(decodeAccountDocument(encoded)?.username, 'alice_1');
  assert.equal(decodeAccountDocument({ fields: { ...encoded.fields, iterations: { integerValue: 'bad' } } }), null);

  const docs = new Map();
  const mockFetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    if (method === 'GET') {
      const m = url.match(/\/accounts\/([^?]+)$/);
      const id = m ? decodeURIComponent(m[1]) : '';
      if (docs.has(id)) return { ok: true, status: 200, json: async () => docs.get(id) };
      return { ok: false, status: 404, json: async () => ({}) };
    }
    if (method === 'POST') {
      const id = decodeURIComponent(new URL(url).searchParams.get('documentId') || '');
      if (docs.has(id)) return { ok: false, status: 409, json: async () => ({}) };
      const body = JSON.parse(options.body);
      docs.set(id, body);
      return { ok: true, status: 200, json: async () => body };
    }
    return { ok: false, status: 500, json: async () => ({}) };
  };

  const up = await signUpWithFirestore('Alice_1', 'secret123', { fetchImpl: mockFetch });
  assert.equal(up.ok, true);
  assert.equal(up.session.username, 'alice_1');

  const dup = await signUpWithFirestore('alice_1', 'secret123', { fetchImpl: mockFetch });
  assert.deepEqual(dup, { ok: false, error: 'Username taken' });

  const okIn = await signInWithFirestore('alice_1', 'secret123', { fetchImpl: mockFetch });
  assert.equal(okIn.ok, true);

  const badIn = await signInWithFirestore('alice_1', 'wrongpass', { fetchImpl: mockFetch });
  assert.deepEqual(badIn, { ok: false, error: 'Invalid credentials' });
});

test('elemental status scale covers H through Ne and hash router resolves GitHub Pages routes', () => {
  assert.deepEqual(Object.keys(SPACED_STATUS), ['H', 'He', 'Li', 'Be', 'B', 'C', 'Ne']);
  assert.equal(getStatusMeta('Ne').badge, '[ Ne ]');
  assert.equal(getStatusMeta('Ne').label, 'ARCHIVED');
  assert.equal(getStatusMeta('unknown').code, 'H');

  assert.equal(parseHashRoute('#/', ['home', 'about'], 'home'), 'home');
  assert.equal(parseHashRoute('#/about?foo=1', ['home', 'about'], 'home'), 'about');
  assert.equal(parseHashRoute('#/missing', ['home', 'about'], 'home'), 'home');
  assert.equal(formatHashForRoute('home', 'home'), '#/');
  assert.equal(formatHashForRoute('about', 'home'), '#/about');
});

test('Firestore rules composer preserves locked /accounts rules and injects app extensions cleanly', () => {
  const baseComposed = composeFirestoreRules();
  assert.ok(baseComposed.includes('match /accounts/{username}'));
  assert.ok(baseComposed.includes('allow update, delete: if false;'));
  assert.ok(!baseComposed.includes('{{APP_ACCOUNT_SUBCOLLECTIONS}}'));

  const ext = fs.readFileSync(path.join(PKG_ROOT, 'rules', 'firestore.extension.template.rules'), 'utf8');
  const withExt = composeFirestoreRules({ accountExtension: ext });
  assert.ok(withExt.includes('match /YOUR_APP_ID/{docId}'));
  assert.ok(withExt.includes('accountExists(username)'));
  assert.ok(withExt.includes('allow read, write: if false;'));
});
