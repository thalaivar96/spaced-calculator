import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ERROR_UNDEFINED,
  computeDisplayFontSize,
  createInitialState,
  decimalAdd,
  decimalDiv,
  decimalMul,
  decimalSub,
  formatDisplayNumber,
  reduceCalculator,
} from '../public/js/math.js';
import {
  formatHistoryTimestamp,
  formatIndianDate,
  formatTime12Hour,
  isValidPassword,
  isValidUsername,
  normalizeUsername,
} from '../public/js/format.js';
import {
  PBKDF2_ITERATIONS,
  derivePasswordHashHex,
  generateSaltHex,
  timingSafeEqualHex,
} from '../public/js/crypto.js';
import { MAX_HISTORY_ITEMS, mergeHistoryLists, normalizeHistoryList, parseSyncPref } from '../public/js/history.js';

function applyActions(actions) {
  return actions.reduce((s, a) => reduceCalculator(s, a), createInitialState());
}

test('exact decimal arithmetic avoids IEEE-754 float errors', () => {
  assert.equal(decimalAdd('0.1', '0.2'), '0.3');
  assert.equal(decimalSub('0.3', '0.1'), '0.2');
  assert.equal(decimalMul('0.1', '0.2'), '0.02');
  assert.equal(decimalDiv('0.3', '0.1'), '3');
  assert.equal(decimalDiv('1', '3'), '0.333333333333');
  assert.equal(decimalDiv('5', '0'), ERROR_UNDEFINED);
  assert.equal(decimalAdd('999999999999.99', '0.01'), '1000000000000');
});

test('calculator reducer handles operator swap, chaining, and repeated equals', () => {
  // 0.1 + 0.2 = 0.3, repeated = -> 0.5, repeated = -> 0.7
  const s1 = applyActions([
    { type: 'DIGIT', digit: '0' },
    { type: 'DECIMAL' },
    { type: 'DIGIT', digit: '1' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '0' },
    { type: 'DECIMAL' },
    { type: 'DIGIT', digit: '2' },
    { type: 'EQUALS' },
  ]);
  assert.equal(s1.display, '0.3');
  assert.equal(s1.historyEntry?.expression, '0.1 + 0.2');
  assert.equal(s1.historyEntry?.result, '0.3');

  const s2 = reduceCalculator(s1, { type: 'EQUALS' });
  assert.equal(s2.display, '0.5');
  const s3 = reduceCalculator(s2, { type: 'EQUALS' });
  assert.equal(s3.display, '0.7');

  // Operator swap: 5 + × 3 = 15
  const sSwap = applyActions([
    { type: 'DIGIT', digit: '5' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'OPERATOR', operator: '×' },
    { type: 'DIGIT', digit: '3' },
    { type: 'EQUALS' },
  ]);
  assert.equal(sSwap.display, '15');

  // Chaining: 2 + 3 × 4 = 20
  const sChain = applyActions([
    { type: 'DIGIT', digit: '2' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '3' },
    { type: 'OPERATOR', operator: '×' },
    { type: 'DIGIT', digit: '4' },
    { type: 'EQUALS' },
  ]);
  assert.equal(sChain.display, '20');
});

test('calculator reducer handles divide-by-zero, percent, negate, backspace, AC', () => {
  const errState = applyActions([
    { type: 'DIGIT', digit: '5' },
    { type: 'OPERATOR', operator: '÷' },
    { type: 'DIGIT', digit: '0' },
    { type: 'EQUALS' },
  ]);
  assert.equal(errState.display, ERROR_UNDEFINED);
  assert.equal(errState.error, true);
  assert.equal(errState.historyEntry, null);

  // Recovers cleanly when typing a digit after error.
  const recovered = reduceCalculator(errState, { type: 'DIGIT', digit: '9' });
  assert.equal(recovered.display, '9');
  assert.equal(recovered.error, false);

  // Percent with pending addition: 200 + 10 % = 220
  const pct = applyActions([
    { type: 'DIGIT', digit: '2' },
    { type: 'DIGIT', digit: '0' },
    { type: 'DIGIT', digit: '0' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '1' },
    { type: 'DIGIT', digit: '0' },
    { type: 'PERCENT' },
    { type: 'EQUALS' },
  ]);
  assert.equal(pct.display, '220');

  // Standalone percent: 50 % = 0.5
  const pctSolo = applyActions([
    { type: 'DIGIT', digit: '5' },
    { type: 'DIGIT', digit: '0' },
    { type: 'PERCENT' },
  ]);
  assert.equal(pctSolo.display, '0.5');

  // Negate avoids -0, toggles positive/negative.
  assert.equal(reduceCalculator(createInitialState(), { type: 'NEGATE' }).display, '0');
  const neg = applyActions([
    { type: 'DIGIT', digit: '4' },
    { type: 'DIGIT', digit: '2' },
    { type: 'NEGATE' },
  ]);
  assert.equal(neg.display, '-42');
  assert.equal(reduceCalculator(neg, { type: 'BACKSPACE' }).display, '-4');
  assert.equal(reduceCalculator(reduceCalculator(neg, { type: 'BACKSPACE' }), { type: 'BACKSPACE' }).display, '0');
  assert.equal(reduceCalculator(neg, { type: 'CLEAR' }).display, '0');
});

test('display formatting and dynamic font shrink behave accurately at 360px', () => {
  assert.equal(formatDisplayNumber('1234567.89'), '1,234,567.89');
  assert.equal(formatDisplayNumber('12.', { preserveTyping: true }), '12.');
  assert.equal(formatDisplayNumber('1.50', { preserveTyping: true }), '1.50');
  assert.equal(formatDisplayNumber('1000000000000'), '1e+12');
  assert.equal(formatDisplayNumber('-5'), '−5');
  assert.equal(formatDisplayNumber(ERROR_UNDEFINED), ERROR_UNDEFINED);

  const shortSize = computeDisplayFontSize('0.3', 328);
  const longSize = computeDisplayFontSize('12,345,678,901,234', 328);
  assert.ok(longSize < shortSize);
  assert.ok(longSize >= 22);
});

test('date, time, and credential validation follow SPACED India defaults', () => {
  const sample = new Date(2026, 11, 25, 18, 14, 0);
  assert.equal(formatIndianDate(sample), '25/12/2026');
  assert.equal(formatTime12Hour(sample), '6:14 PM');
  assert.equal(formatHistoryTimestamp(sample), '25/12/2026 · 6:14 PM');

  const morning = new Date(2026, 0, 5, 0, 5, 0);
  assert.equal(formatHistoryTimestamp(morning), '05/01/2026 · 12:05 AM');

  assert.equal(normalizeUsername('  Test_User-1  '), 'test_user-1');
  assert.equal(isValidUsername('ab'), false);
  assert.equal(isValidUsername('valid_user-9'), true);
  assert.equal(isValidUsername('dot.user'), false);
  assert.equal(isValidUsername('bad user!'), false);
  assert.equal(isValidPassword('12345'), false);
  assert.equal(isValidPassword('123456'), true);
});

test('PBKDF2-HMAC-SHA256 matches spec parameters and constant-time check', async () => {
  const salt = generateSaltHex();
  assert.match(salt, /^[0-9a-f]{32}$/);

  const hashA = await derivePasswordHashHex('spaced-test-pw', salt, PBKDF2_ITERATIONS);
  const hashB = await derivePasswordHashHex('spaced-test-pw', salt, PBKDF2_ITERATIONS);
  const hashWrong = await derivePasswordHashHex('other-password', salt, PBKDF2_ITERATIONS);

  assert.match(hashA, /^[0-9a-f]{64}$/);
  assert.equal(timingSafeEqualHex(hashA, hashB), true);
  assert.equal(timingSafeEqualHex(hashA, hashWrong), false);
  assert.equal(timingSafeEqualHex(hashA, 'abcd'), false);
});

test('history normalization deduplicates, sorts newest-first, and caps at 50', () => {
  const many = Array.from({ length: 65 }, (_, i) => ({
    id: `id-${i}`,
    expression: `${i} + 1`,
    result: `${i + 1}`,
    rawResult: `${i + 1}`,
    timestamp: new Date(2026, 11, 25, 10, i, 0).toISOString(),
  }));

  const normalized = normalizeHistoryList(many);
  assert.equal(normalized.length, MAX_HISTORY_ITEMS);
  assert.equal(normalized[0].id, 'id-64');

  const merged = mergeHistoryLists(normalized.slice(0, 2), [normalized[0], normalized[2]]);
  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, normalized[0].id);
});

test('history sync preference defaults to OFF and parses explicit booleans', () => {
  assert.equal(parseSyncPref(null), false);
  assert.equal(parseSyncPref(undefined), false);
  assert.equal(parseSyncPref({}), false);
  assert.equal(parseSyncPref({ historySync: 'true' }), false);
  assert.equal(parseSyncPref({ historySync: false }), false);
  assert.equal(parseSyncPref({ historySync: true }), true);
});
