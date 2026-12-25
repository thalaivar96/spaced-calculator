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

test('calculator reducer evaluates expressions in real time with standard precedence', () => {
  // Typing 0.1 + 0.2 previews "0.3" live BEFORE pressing "="
  const sLive = applyActions([
    { type: 'DIGIT', digit: '0' },
    { type: 'DECIMAL' },
    { type: 'DIGIT', digit: '1' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '0' },
    { type: 'DECIMAL' },
    { type: 'DIGIT', digit: '2' },
  ]);
  assert.equal(sLive.expression, '0.1 + 0.2');
  assert.equal(sLive.preview, '0.3');
  assert.equal(sLive.evaluated, false);

  const sEq = reduceCalculator(sLive, { type: 'EQUALS' });
  assert.equal(sEq.display, '0.3');
  assert.equal(sEq.expression, '0.1 + 0.2 =');
  assert.equal(sEq.evaluated, true);
  assert.equal(sEq.historyEntry?.expression, '0.1 + 0.2');
  assert.equal(sEq.historyEntry?.result, '0.3');

  // Repeated "=" re-applies last operator & operand
  const s2 = reduceCalculator(sEq, { type: 'EQUALS' });
  assert.equal(s2.display, '0.5');
  const s3 = reduceCalculator(s2, { type: 'EQUALS' });
  assert.equal(s3.display, '0.7');

  // Operator swap: 5 + × 3 previews 15 live
  const sSwap = applyActions([
    { type: 'DIGIT', digit: '5' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'OPERATOR', operator: '×' },
    { type: 'DIGIT', digit: '3' },
  ]);
  assert.equal(sSwap.expression, '5 × 3');
  assert.equal(sSwap.preview, '15');

  // Standard precedence: 2 + 3 × 4 previews 14 (not 20)
  const sPrec = applyActions([
    { type: 'DIGIT', digit: '2' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '3' },
    { type: 'OPERATOR', operator: '×' },
    { type: 'DIGIT', digit: '4' },
  ]);
  assert.equal(sPrec.expression, '2 + 3 × 4');
  assert.equal(sPrec.preview, '14');

  // Backspace updates expression & live answer immediately
  const sBack = applyActions([
    { type: 'DIGIT', digit: '1' },
    { type: 'DIGIT', digit: '2' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '3' },
    { type: 'DIGIT', digit: '4' },
    { type: 'BACKSPACE' },
  ]);
  assert.equal(sBack.expression, '12 + 3');
  assert.equal(sBack.preview, '15');
});

test('calculator reducer handles divide-by-zero live, percent, negate, backspace, AC', () => {
  // Divide by zero previews "Undefined" live even before "="
  const errState = applyActions([
    { type: 'DIGIT', digit: '5' },
    { type: 'OPERATOR', operator: '÷' },
    { type: 'DIGIT', digit: '0' },
  ]);
  assert.equal(errState.expression, '5 ÷ 0');
  assert.equal(errState.preview, ERROR_UNDEFINED);
  assert.equal(errState.error, true);

  // Backspace off the 0 recovers cleanly without error
  const recovered = reduceCalculator(errState, { type: 'BACKSPACE' });
  assert.equal(recovered.expression, '5 ÷');
  assert.equal(recovered.preview, '');
  assert.equal(recovered.error, false);

  // Pressing "=" on divide-by-zero does not record history
  const errEq = reduceCalculator(errState, { type: 'EQUALS' });
  assert.equal(errEq.display, ERROR_UNDEFINED);
  assert.equal(errEq.historyEntry, null);

  // Percent with pending addition: 200 + 10 % previews 220 live
  const pct = applyActions([
    { type: 'DIGIT', digit: '2' },
    { type: 'DIGIT', digit: '0' },
    { type: 'DIGIT', digit: '0' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '1' },
    { type: 'DIGIT', digit: '0' },
    { type: 'PERCENT' },
  ]);
  assert.equal(pct.expression, '200 + 20');
  assert.equal(pct.preview, '220');

  // Standalone percent: 50 % -> 0.5
  const pctSolo = applyActions([
    { type: 'DIGIT', digit: '5' },
    { type: 'DIGIT', digit: '0' },
    { type: 'PERCENT' },
  ]);
  assert.equal(pctSolo.expression, '0.5');

  // Negate wraps negative second operand in parentheses
  const negSecond = applyActions([
    { type: 'DIGIT', digit: '1' },
    { type: 'DIGIT', digit: '2' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '5' },
    { type: 'NEGATE' },
  ]);
  assert.equal(negSecond.expression, '12 + (−5)');
  assert.equal(negSecond.preview, '7');

  assert.equal(reduceCalculator(createInitialState(), { type: 'NEGATE' }).expression, '0');
  assert.equal(reduceCalculator(negSecond, { type: 'CLEAR' }).expression, '0');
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

test('parentheses, implicit multiplication, and scientific functions evaluate live', () => {
  // (2 + 3) × 4 = 20
  const paren = applyActions([
    { type: 'PAREN', paren: '(' },
    { type: 'DIGIT', digit: '2' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '3' },
    { type: 'PAREN', paren: ')' },
    { type: 'OPERATOR', operator: '×' },
    { type: 'DIGIT', digit: '4' },
  ]);
  assert.equal(paren.expression, '(2 + 3) × 4');
  assert.equal(paren.preview, '20');

  // Implicit multiplication: 2(3 + 4) = 14
  const impl = applyActions([
    { type: 'DIGIT', digit: '2' },
    { type: 'PAREN', paren: '(' },
    { type: 'DIGIT', digit: '3' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '4' },
    { type: 'PAREN', paren: ')' },
  ]);
  assert.equal(impl.preview, '14');

  // Trig in DEG (default) with live auto-closing paren: sin(30 -> 0.5
  const sinDeg = applyActions([
    { type: 'INSERT_ATOMS', atoms: ['sin('] },
    { type: 'DIGIT', digit: '3' },
    { type: 'DIGIT', digit: '0' },
  ]);
  assert.equal(sinDeg.expression, 'sin(30');
  assert.equal(sinDeg.preview, '0.5');

  // Switch to RAD and back to DEG
  const sinRad = reduceCalculator(sinDeg, { type: 'TOGGLE_ANGLE_MODE' });
  assert.equal(sinRad.angleMode, 'RAD');
  assert.notEqual(sinRad.preview, '0.5');
  assert.equal(reduceCalculator(sinRad, { type: 'TOGGLE_ANGLE_MODE' }).preview, '0.5');

  // tan(90°), √(-1), inverse trig, logs, powers (right-assoc), factorial
  const tan90 = applyActions([
    { type: 'INSERT_ATOMS', atoms: ['tan('] },
    { type: 'DIGIT', digit: '9' },
    { type: 'DIGIT', digit: '0' },
    { type: 'PAREN', paren: ')' },
  ]);
  assert.equal(tan90.preview, ERROR_UNDEFINED);
  assert.equal(tan90.error, true);

  const asinHalf = applyActions([
    { type: 'INSERT_ATOMS', atoms: ['sin⁻¹('] },
    { type: 'DIGIT', digit: '0' },
    { type: 'DECIMAL' },
    { type: 'DIGIT', digit: '5' },
    { type: 'PAREN', paren: ')' },
  ]);
  assert.equal(asinHalf.preview, '30');

  const lnE = applyActions([
    { type: 'INSERT_ATOMS', atoms: ['ln('] },
    { type: 'INSERT_ATOMS', atoms: ['e'] },
    { type: 'PAREN', paren: ')' },
  ]);
  assert.equal(lnE.preview, '1');

  const log1000 = applyActions([
    { type: 'INSERT_ATOMS', atoms: ['log('] },
    { type: 'DIGIT', digit: '1' },
    { type: 'DIGIT', digit: '0' },
    { type: 'DIGIT', digit: '0' },
    { type: 'DIGIT', digit: '0' },
    { type: 'PAREN', paren: ')' },
  ]);
  assert.equal(log1000.preview, '3');

  const sqrtNeg = applyActions([
    { type: 'INSERT_ATOMS', atoms: ['√('] },
    { type: 'OPERATOR', operator: '−' },
    { type: 'DIGIT', digit: '4' },
    { type: 'PAREN', paren: ')' },
  ]);
  assert.equal(sqrtNeg.preview, ERROR_UNDEFINED);

  // Right-associative power: 2^3^2 = 2^9 = 512
  const pow = applyActions([
    { type: 'DIGIT', digit: '2' },
    { type: 'INSERT_ATOMS', atoms: ['^'] },
    { type: 'DIGIT', digit: '3' },
    { type: 'INSERT_ATOMS', atoms: ['^'] },
    { type: 'DIGIT', digit: '2' },
  ]);
  assert.equal(pow.preview, '512');

  // Factorial: 5! = 120, 0! = 1
  const fact5 = applyActions([
    { type: 'DIGIT', digit: '5' },
    { type: 'INSERT_ATOMS', atoms: ['!'] },
  ]);
  assert.equal(fact5.preview, '120');
  const fact0 = applyActions([
    { type: 'DIGIT', digit: '0' },
    { type: 'INSERT_ATOMS', atoms: ['!'] },
  ]);
  assert.equal(fact0.preview, '1');
});

test('tap-to-edit cursor edits middle digits, removes function atoms cleanly, and recalls full expressions', () => {
  // Type 12 + 30, move cursor to index 1 (between 1 and 2), insert 0 -> 102 + 30 = 132
  let s = applyActions([
    { type: 'DIGIT', digit: '1' },
    { type: 'DIGIT', digit: '2' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '3' },
    { type: 'DIGIT', digit: '0' },
  ]);
  assert.equal(s.preview, '42');
  s = reduceCalculator(s, { type: 'SET_CURSOR', cursor: 1 });
  s = reduceCalculator(s, { type: 'DIGIT', digit: '0' });
  assert.equal(s.expression, '102 + 30');
  assert.equal(s.preview, '132');

  // Atomic backspace removes 'sin(' in a single press
  let fn = applyActions([
    { type: 'INSERT_ATOMS', atoms: ['sin('] },
    { type: 'DIGIT', digit: '3' },
    { type: 'DIGIT', digit: '0' },
    { type: 'SET_CURSOR', cursor: 1 },
    { type: 'BACKSPACE' },
  ]);
  assert.equal(fn.expression, '30');

  // Tapping inside an evaluated expression re-enters edit mode live
  const done = reduceCalculator(s, { type: 'EQUALS' });
  assert.equal(done.evaluated, true);
  assert.ok(Array.isArray(done.historyEntry?.rawAtoms));
  const reopened = reduceCalculator(done, { type: 'SET_CURSOR', cursor: done.atoms.length });
  assert.equal(reopened.evaluated, false);
  assert.equal(reopened.preview, '132');

  // Recall from legacy formatted string (no rawAtoms)
  const recalledLegacy = reduceCalculator(createInitialState(), {
    type: 'LOAD_EXPRESSION',
    expression: '1,250 + 340 × 2',
  });
  assert.equal(recalledLegacy.evaluated, false);
  assert.equal(recalledLegacy.expression, '1,250 + 340 × 2');
  assert.equal(recalledLegacy.preview, '1930');

  // Recall with rawAtoms + angleMode
  const recalledSci = reduceCalculator(createInitialState('RAD'), {
    type: 'LOAD_EXPRESSION',
    atoms: ['sin(', '3', '0', ')'],
    angleMode: 'DEG',
  });
  assert.equal(recalledSci.angleMode, 'DEG');
  assert.equal(recalledSci.preview, '0.5');
});

