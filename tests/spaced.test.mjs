import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ERROR_UNDEFINED,
  HP_MAX_INPUT_DIGITS,
  buildExpressionSegments,
  computeDisplayFontSize,
  computeExpressionFontSize,
  createInitialState,
  decimalAdd,
  decimalDiv,
  decimalMul,
  decimalSub,
  formatDisplayNumber,
  parsePastedExpression,
  reduceCalculator,
} from '../src/math.js';
import {
  formatIndianDate,
  formatSpacedTimestamp as formatHistoryTimestamp,
  formatTime12Hour,
} from '@spaced/core/format';
import {
  isValidPassword,
  isValidUsername,
  normalizeUsername,
} from '@spaced/core/auth/validation';
import {
  PBKDF2_ITERATIONS,
  derivePasswordHashHex,
  generateSaltHex,
  timingSafeEqualHex,
} from '@spaced/core/auth/crypto';
import {
  MAX_HISTORY_ITEMS,
  RTDB_BASE_URL,
  decodeHistoryDocument,
  encodeHistoryDocument,
  fetchSyncPrefFromRtdb,
  hydrateHistoryEntry,
  mergeHistoryLists,
  normalizeHistoryList,
  parseSyncPref,
  pushHistoryToFirestore,
  pushSyncPrefToRtdb,
  syncHistoryFromFirestore,
} from '../src/history.js';
import {
  HISTORY_STORE,
  LEGACY_HIGH_PRECISION_KEY,
  LEGACY_HISTORY_KEY,
  LEGACY_SYNC_PREF_KEY,
  PREFS_STORE,
  PREF_HIGH_PRECISION,
  PREF_INFINITY_APP,
  PREF_SYNC_HISTORY,
  createCalculatorStorage,
} from '../src/storage.js';
import {
  FIRESTORE_BASE_URL,
  decodeAccountDocument,
  encodeAccountFields,
  signInWithFirestore,
  signUpWithFirestore,
} from '@spaced/core/auth/client';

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

  // Smooth desktop interpolation across 400px..680px (no 6px cliff at 420px)
  const expr419 = computeExpressionFontSize('12+30', 419);
  const expr421 = computeExpressionFontSize('12+30', 421);
  assert.ok(Math.abs(expr421 - expr419) < 0.2);
  assert.equal(computeExpressionFontSize('12+30', 400), 42);
  assert.equal(computeExpressionFontSize('12+30', 680), 48);
  assert.ok(Math.abs(computeDisplayFontSize('42', 421) - computeDisplayFontSize('42', 419)) < 0.2);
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

test('history normalization drops entries without rawAtoms, deduplicates, sorts newest-first, and caps at 50', () => {
  const many = Array.from({ length: 65 }, (_, i) => ({
    id: `id-${i}`,
    rawAtoms: [...String(i), '+', '1'],
    angleMode: 'DEG',
    timestamp: new Date(2026, 11, 25, 10, i, 0).toISOString(),
  }));

  const normalized = normalizeHistoryList([
    {
      id: 'legacy-no-atoms',
      expression: '9 + 9',
      result: '18',
      rawResult: '18',
      timestamp: new Date(2026, 11, 25, 12, 0, 0).toISOString(),
    },
    ...many,
  ]);
  assert.equal(normalized.length, MAX_HISTORY_ITEMS);
  assert.equal(normalized[0].id, 'id-64');
  assert.equal(normalized[0].expression, '64 + 1');
  assert.equal(normalized[0].result, '65');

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

test('compact expression segments omit literal spaces around binary operators', () => {
  const atoms = ['1', '2', '+', '3', '0'];
  const spaced = buildExpressionSegments(atoms);
  assert.equal(spaced.map((s) => s.text).join(''), '12 + 30');

  const compact = buildExpressionSegments(atoms, { spaced: false });
  assert.equal(compact.map((s) => s.text).join(''), '12+30');
  const opSeg = compact.find((s) => s.kind === 'op');
  assert.equal(opSeg?.text, '+');
  assert.equal(opSeg?.atomIndex, 2);
});

test('high-precision mode defaults OFF and delivers exact 40-digit / BigInt math when ON', () => {
  const init = createInitialState();
  assert.equal(init.highPrecision, false);

  // Standard 1 ÷ 3 gives 12 fractional digits
  const stdDiv = applyActions([
    { type: 'DIGIT', digit: '1' },
    { type: 'OPERATOR', operator: '÷' },
    { type: 'DIGIT', digit: '3' },
  ]);
  assert.equal(stdDiv.preview, '0.333333333333');

  // Toggling HP ON re-evaluates live expression to 40 fractional digits
  const hpDiv = reduceCalculator(stdDiv, { type: 'SET_HIGH_PRECISION', enabled: true });
  assert.equal(hpDiv.highPrecision, true);
  assert.equal(hpDiv.preview, `0.${'3'.repeat(40)}`);

  // Evaluated expression also re-evaluates on toggle
  const hpEq = reduceCalculator(hpDiv, { type: 'EQUALS' });
  assert.equal(hpEq.display, `0.${'3'.repeat(40)}`);
  const backStd = reduceCalculator(hpEq, { type: 'SET_HIGH_PRECISION', enabled: false });
  assert.equal(backStd.display, '0.333333333333');

  // Exact BigInt Newton-Raphson sqrt(2) to 40 fractional digits
  let hpState = createInitialState('DEG', true);
  for (const a of [
    { type: 'INSERT_ATOMS', atoms: ['√('] },
    { type: 'DIGIT', digit: '2' },
    { type: 'PAREN', paren: ')' },
  ]) {
    hpState = reduceCalculator(hpState, a);
  }
  assert.equal(
    hpState.preview,
    '1.4142135623730950488016887242096980785697',
  );

  // Exact BigInt power 2^100 (no sci notation in HP mode below 10^50)
  let powState = createInitialState('DEG', true);
  for (const ch of '2^100') {
    powState =
      ch === '^'
        ? reduceCalculator(powState, { type: 'INSERT_ATOMS', atoms: ['^'] })
        : reduceCalculator(powState, { type: 'DIGIT', digit: ch });
  }
  assert.equal(powState.preview, '1267650600228229401496703205376');
  assert.equal(
    formatDisplayNumber(powState.preview, { highPrecision: true }),
    '1,267,650,600,228,229,401,496,703,205,376',
  );
  // Same value uses scientific notation when HP is OFF
  assert.equal(formatDisplayNumber(powState.preview, { highPrecision: false }), '1.2676506e+30');

  // Exact BigInt factorial 50!
  let factState = createInitialState('DEG', true);
  factState = reduceCalculator(factState, { type: 'DIGIT', digit: '5' });
  factState = reduceCalculator(factState, { type: 'DIGIT', digit: '0' });
  factState = reduceCalculator(factState, { type: 'INSERT_ATOMS', atoms: ['!'] });
  assert.equal(
    factState.preview,
    '30414093201713378043612608166064768844377641568960512000000000000',
  );

  // Input accepts up to HP_MAX_INPUT_DIGITS (64) digits when HP is ON
  let longState = createInitialState('DEG', true);
  for (let i = 0; i < HP_MAX_INPUT_DIGITS + 5; i += 1) {
    longState = reduceCalculator(longState, { type: 'DIGIT', digit: '9' });
  }
  assert.equal(longState.atoms.length, HP_MAX_INPUT_DIGITS);
});

test('Firestore REST account encoding and decoding enforce typed fields', () => {
  const salt = '0123456789abcdef0123456789abcdef';
  const hash = 'a'.repeat(64);
  const createdAt = '2026-12-26T10:00:00.000Z';

  const encoded = encodeAccountFields({
    username: 'alice_1',
    salt,
    hash,
    iterations: PBKDF2_ITERATIONS,
    createdAt,
  });

  assert.equal(encoded.fields.username.stringValue, 'alice_1');
  assert.equal(encoded.fields.salt.stringValue, salt);
  assert.equal(encoded.fields.hash.stringValue, hash);
  assert.equal(encoded.fields.iterations.integerValue, String(PBKDF2_ITERATIONS));
  assert.equal(encoded.fields.createdAt.stringValue, createdAt);

  const decoded = decodeAccountDocument(encoded);
  assert.deepEqual(decoded, {
    username: 'alice_1',
    salt,
    hash,
    iterations: PBKDF2_ITERATIONS,
    createdAt,
  });

  // Malformed documents return null
  assert.equal(decodeAccountDocument(null), null);
  assert.equal(decodeAccountDocument({}), null);
  assert.equal(
    decodeAccountDocument({ fields: { ...encoded.fields, iterations: { integerValue: 'abc' } } }),
    null,
  );
  assert.equal(
    decodeAccountDocument({ fields: { ...encoded.fields, hash: { doubleValue: 1.5 } } }),
    null,
  );
});

test('Firestore REST sign-up and sign-in verify PBKDF2 credentials and map errors', async () => {
  assert.ok(FIRESTORE_BASE_URL.includes('/projects/spaced-2027/databases/(default)/documents'));
  assert.ok(RTDB_BASE_URL.includes('spaced-2027-default-rtdb'));

  const docs = new Map();
  let lastPostUrl = '';
  let lastPostBody = null;
  let forcePostStatus = null;

  const mockFetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    if (method === 'GET') {
      const m = url.match(/\/accounts\/([^?]+)$/);
      const id = m ? decodeURIComponent(m[1]) : '';
      if (docs.has(id)) {
        return { ok: true, status: 200, json: async () => docs.get(id) };
      }
      return { ok: false, status: 404, json: async () => ({ error: { status: 'NOT_FOUND' } }) };
    }
    if (method === 'POST') {
      lastPostUrl = url;
      lastPostBody = JSON.parse(options.body);
      if (forcePostStatus) {
        return { ok: false, status: forcePostStatus, json: async () => ({}) };
      }
      const id = decodeURIComponent(new URL(url).searchParams.get('documentId') || '');
      if (docs.has(id)) {
        return { ok: false, status: 409, json: async () => ({ error: { status: 'ALREADY_EXISTS' } }) };
      }
      docs.set(id, lastPostBody);
      return { ok: true, status: 200, json: async () => lastPostBody };
    }
    return { ok: false, status: 500, json: async () => ({}) };
  };

  // Validation guards skip network calls
  let called = false;
  const badUser = await signUpWithFirestore('ab', 'secret123', {
    fetchImpl: async () => {
      called = true;
      throw new Error('should not call');
    },
  });
  assert.deepEqual(badUser, { ok: false, error: 'Invalid username' });
  assert.equal(called, false);

  const badPass = await signInWithFirestore('alice_1', '123', {
    fetchImpl: async () => {
      called = true;
      throw new Error('should not call');
    },
  });
  assert.deepEqual(badPass, { ok: false, error: 'Password min 6 chars' });
  assert.equal(called, false);

  // Successful sign-up uses POST ?documentId= and stores string-encoded integerValue
  const up = await signUpWithFirestore('  Alice_1 ', 'correct-horse', { fetchImpl: mockFetch });
  assert.equal(up.ok, true);
  assert.equal(up.session.username, 'alice_1');
  assert.equal('password' in up.session, false);
  assert.equal('hash' in up.session, false);
  assert.ok(lastPostUrl.endsWith('/accounts?documentId=alice_1'));
  assert.equal(lastPostBody.fields.iterations.integerValue, String(PBKDF2_ITERATIONS));
  assert.equal(lastPostBody.fields.username.stringValue, 'alice_1');

  // Duplicate sign-up returns Username taken
  const dup = await signUpWithFirestore('alice_1', 'another-pass', { fetchImpl: mockFetch });
  assert.deepEqual(dup, { ok: false, error: 'Username taken' });

  // Concurrent race condition (GET 404 then POST 409) returns Username taken
  forcePostStatus = 409;
  const race = await signUpWithFirestore('bob_2', 'secret123', { fetchImpl: mockFetch });
  assert.deepEqual(race, { ok: false, error: 'Username taken' });
  forcePostStatus = null;

  // Sign-in with valid password succeeds
  const inOk = await signInWithFirestore('alice_1', 'correct-horse', { fetchImpl: mockFetch });
  assert.equal(inOk.ok, true);
  assert.equal(inOk.session.username, 'alice_1');

  // Sign-in with wrong password or missing account returns Invalid credentials
  const inWrong = await signInWithFirestore('alice_1', 'wrong-pass', { fetchImpl: mockFetch });
  assert.deepEqual(inWrong, { ok: false, error: 'Invalid credentials' });
  const inMissing = await signInWithFirestore('ghost_user', 'secret123', { fetchImpl: mockFetch });
  assert.deepEqual(inMissing, { ok: false, error: 'Invalid credentials' });

  // Tampered username inside document fails verification
  docs.set('eve_3', {
    fields: {
      ...lastPostBody.fields,
      username: { stringValue: 'alice_1' },
    },
  });
  const inTampered = await signInWithFirestore('eve_3', 'correct-horse', { fetchImpl: mockFetch });
  assert.deepEqual(inTampered, { ok: false, error: 'Invalid credentials' });

  // 403/500/network failure maps to No connection
  const err403 = await signInWithFirestore('alice_1', 'correct-horse', {
    fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({}) }),
  });
  assert.deepEqual(err403, { ok: false, error: 'No connection' });
  const errNet = await signInWithFirestore('alice_1', 'correct-horse', {
    fetchImpl: async () => {
      throw new TypeError('Failed to fetch');
    },
  });
  assert.deepEqual(errNet, { ok: false, error: 'No connection' });
});

test('Firestore REST history stores only minimal fields, recalculates locally in 12-digit precision, and keeps prefs on RTDB', async () => {
  const sampleItems = [
    {
      id: 'h-1',
      rawAtoms: ['sin(', '3', '0', ')'],
      angleMode: 'DEG',
      timestamp: '2026-12-26T10:30:00.000Z',
    },
    {
      id: 'h-2',
      rawAtoms: ['1', '÷', '3'],
      angleMode: 'DEG',
      timestamp: '2026-12-26T10:25:00.000Z',
    },
  ];

  // Hydrating always recalculates in standard 12-digit precision
  const hydratedDiv = hydrateHistoryEntry(sampleItems[1]);
  assert.equal(hydratedDiv.rawResult, '0.333333333333');
  assert.equal(hydratedDiv.result, '0.333333333333');
  assert.equal(hydratedDiv.expression, '1 ÷ 3');
  assert.equal(hydrateHistoryEntry({ id: 'old', expression: '2+2', result: '4' }), null);

  // Encoded Firestore document omits redundant username, expression, result, rawResult
  const encoded = encodeHistoryDocument(sampleItems, '2026-12-26T10:30:00.000Z');
  assert.deepEqual(Object.keys(encoded.fields).sort(), ['items', 'updatedAt']);
  assert.equal(encoded.fields.items.arrayValue.values.length, 2);
  const firstFields = encoded.fields.items.arrayValue.values[0].mapValue.fields;
  assert.deepEqual(Object.keys(firstFields).sort(), ['angleMode', 'id', 'rawAtoms', 'timestamp']);
  assert.equal(firstFields.angleMode.stringValue, 'DEG');
  assert.deepEqual(
    firstFields.rawAtoms.arrayValue.values.map((v) => v.stringValue),
    ['sin(', '3', '0', ')'],
  );

  // Round-trip decode hydrates expression & result locally; empty arrayValue ({}) yields []
  const decoded = decodeHistoryDocument(encoded);
  assert.equal(decoded.length, 2);
  assert.equal(decoded[0].expression, 'sin(30)');
  assert.equal(decoded[0].result, '0.5');
  assert.equal(decoded[1].result, '0.333333333333');
  assert.deepEqual(
    decodeHistoryDocument({
      fields: {
        items: { arrayValue: {} },
        updatedAt: { stringValue: '2026-12-26T10:30:00.000Z' },
      },
    }),
    [],
  );

  // Mock Firestore history endpoint + verify PATCH URL & merge-on-404
  const store = new Map();
  let lastPatchUrl = '';
  const mockFsFetch = async (url, options = {}) => {
    const method = options.method || 'GET';
    if (method === 'GET') {
      if (store.has(url)) return { ok: true, status: 200, json: async () => store.get(url) };
      return { ok: false, status: 404, json: async () => ({}) };
    }
    if (method === 'PATCH') {
      lastPatchUrl = url;
      const body = JSON.parse(options.body);
      store.set(url, body);
      return { ok: true, status: 200, json: async () => body };
    }
    return { ok: false, status: 500, json: async () => ({}) };
  };

  // Sync when remote doc is 404 uploads minimal local items to Firestore
  const synced1 = await syncHistoryFromFirestore('alice_1', [sampleItems[1]], {
    fetchImpl: mockFsFetch,
  });
  assert.equal(synced1.ok, true);
  assert.equal(synced1.items.length, 1);
  assert.equal(synced1.items[0].result, '0.333333333333');
  assert.ok(lastPatchUrl.endsWith('/accounts/alice_1/calculator/history'));
  assert.equal('username' in store.get(lastPatchUrl).fields, false);

  // Push full history replaces remote items cleanly
  const pushed = await pushHistoryToFirestore('alice_1', sampleItems, { fetchImpl: mockFsFetch });
  assert.equal(pushed.ok, true);
  assert.equal(pushed.items.length, 2);

  // Subsequent sync merges remote + local without duplicates
  const synced2 = await syncHistoryFromFirestore('alice_1', [sampleItems[1]], {
    fetchImpl: mockFsFetch,
  });
  assert.equal(synced2.ok, true);
  assert.equal(synced2.items.length, 2);
  assert.equal(synced2.items[0].id, 'h-1');
  assert.equal(synced2.items[0].result, '0.5');

  // Verify preferences remain strictly on RTDB and persist via async callback
  const prefUrls = [];
  const persistedPrefs = [];
  const mockRtdbFetch = async (url) => {
    prefUrls.push(url);
    return { ok: true, status: 200, json: async () => ({ historySync: true }) };
  };
  const prefGet = await fetchSyncPrefFromRtdb('alice_1', {
    fetchImpl: mockRtdbFetch,
    persistPref: async (enabled) => {
      persistedPrefs.push(enabled);
    },
  });
  const prefPut = await pushSyncPrefToRtdb('alice_1', true, { fetchImpl: mockRtdbFetch });
  assert.equal(prefGet.ok, true);
  assert.equal(prefGet.enabled, true);
  assert.deepEqual(persistedPrefs, [true]);
  assert.equal(prefPut.ok, true);
  assert.ok(prefUrls.every((u) => u.includes('firebasedatabase.app') && u.endsWith('/calculator/prefs.json')));
});

function createFakeStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function createFakeIndexedDB({ failWrite = false } = {}) {
  const stores = new Map();
  let failWrites = failWrite;

  function makeRequest(executor) {
    const req = { result: undefined, error: null, onsuccess: null, onerror: null };
    queueMicrotask(() => {
      try {
        req.result = executor();
        req.onsuccess?.({ target: req });
      } catch (err) {
        req.error = err;
        req.onerror?.({ target: req });
      }
    });
    return req;
  }

  const fakeDb = {
    objectStoreNames: {
      contains: (name) => stores.has(name),
    },
    createObjectStore(name, { keyPath } = {}) {
      const store = { keyPath, records: new Map() };
      stores.set(name, store);
      return store;
    },
    transaction(names, mode = 'readonly') {
      const txNames = Array.isArray(names) ? names : [names];
      const snapshot = new Map();
      if (mode === 'readwrite') {
        for (const n of txNames) {
          snapshot.set(n, new Map(stores.get(n)?.records || []));
        }
      }
      let pending = 0;
      let aborted = false;
      let committed = false;

      const tx = {
        error: null,
        oncomplete: null,
        onerror: null,
        onabort: null,
        objectStore(name) {
          const store = stores.get(name);
          if (!store) throw new Error(`Missing store: ${name}`);
          const finishOp = () => {
            pending -= 1;
            if (pending === 0 && !committed) {
              committed = true;
              queueMicrotask(() => {
                if (aborted) {
                  for (const [n, snap] of snapshot.entries()) {
                    stores.get(n).records = snap;
                  }
                  tx.error = new Error('Simulated IndexedDB write abort');
                  tx.onabort?.({ target: tx });
                } else {
                  tx.oncomplete?.({ target: tx });
                }
              });
            }
          };
          return {
            getAll() {
              pending += 1;
              return makeRequest(() => {
                const res = Array.from(store.records.values());
                finishOp();
                return res;
              });
            },
            get(key) {
              pending += 1;
              return makeRequest(() => {
                const res = store.records.get(key);
                finishOp();
                return res;
              });
            },
            clear() {
              pending += 1;
              return makeRequest(() => {
                if (mode === 'readwrite' && failWrites) {
                  aborted = true;
                } else {
                  store.records.clear();
                }
                finishOp();
              });
            },
            put(value) {
              pending += 1;
              return makeRequest(() => {
                if (mode === 'readwrite' && failWrites) {
                  aborted = true;
                } else {
                  store.records.set(value[store.keyPath], value);
                }
                finishOp();
                return value[store.keyPath];
              });
            },
          };
        },
      };
      return tx;
    },
    close() {},
  };

  return {
    stores,
    setFailWrites(next) {
      failWrites = Boolean(next);
    },
    open() {
      const req = {
        result: fakeDb,
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      queueMicrotask(() => {
        if (!stores.has(HISTORY_STORE) || !stores.has(PREFS_STORE)) {
          req.onupgradeneeded?.({ target: req });
        }
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };
}

test('IndexedDB storage migrates history and prefs once, enforces 50-item cap, and removes legacy localStorage keys after commit', async () => {
  const legacyItems = Array.from({ length: 60 }, (_, i) => ({
    id: `legacy-${i}`,
    rawAtoms: [...String(i), '+', '2'],
    angleMode: 'DEG',
    timestamp: new Date(2026, 11, 27, 10, i, 0).toISOString(),
  }));

  const fakeStorage = createFakeStorage({
    [LEGACY_HISTORY_KEY]: JSON.stringify(legacyItems),
    [LEGACY_SYNC_PREF_KEY]: 'true',
    [LEGACY_HIGH_PRECISION_KEY]: 'true',
    'spaced:session': '{"username":"demo"}',
    'spaced:theme': 'dark',
  });
  const fakeIdb = createFakeIndexedDB();

  const repo = createCalculatorStorage({
    indexedDBImpl: fakeIdb,
    storageImpl: fakeStorage,
    normalizeHistory: normalizeHistoryList,
  });

  const hydrated = await repo.hydrate();
  assert.equal(hydrated.ok, true);
  assert.equal(hydrated.migrated, true);
  assert.equal(hydrated.history.length, MAX_HISTORY_ITEMS);
  assert.equal(hydrated.history[0].id, 'legacy-59');
  assert.equal(hydrated.syncHistory, true);
  assert.equal(hydrated.highPrecision, true);
  assert.equal(hydrated.infinityApp, false);

  // Legacy calculator keys removed strictly after commit; global SPACED keys untouched
  assert.equal(fakeStorage.getItem(LEGACY_HISTORY_KEY), null);
  assert.equal(fakeStorage.getItem(LEGACY_SYNC_PREF_KEY), null);
  assert.equal(fakeStorage.getItem(LEGACY_HIGH_PRECISION_KEY), null);
  assert.equal(fakeStorage.getItem('spaced:session'), '{"username":"demo"}');
  assert.equal(fakeStorage.getItem('spaced:theme'), 'dark');

  // Verify persistence directly inside IndexedDB on a fresh repo instance
  await repo.writePref(PREF_SYNC_HISTORY, false);
  await repo.writePref(PREF_HIGH_PRECISION, true);
  await repo.writePref(PREF_INFINITY_APP, true);
  const newest = {
    id: 'new-1',
    rawAtoms: ['9', '×', '9'],
    angleMode: 'DEG',
    timestamp: '2026-12-27T12:00:00.000Z',
  };
  await repo.writeHistory([newest, ...hydrated.history]);

  const repo2 = createCalculatorStorage({
    indexedDBImpl: fakeIdb,
    storageImpl: fakeStorage,
    normalizeHistory: normalizeHistoryList,
  });
  const hydrated2 = await repo2.hydrate();
  assert.equal(hydrated2.migrated, false);
  assert.equal(hydrated2.history.length, MAX_HISTORY_ITEMS);
  assert.equal(hydrated2.history[0].id, 'new-1');
  assert.equal(hydrated2.history[0].result, '81');
  assert.equal(hydrated2.syncHistory, false);
  assert.equal(hydrated2.highPrecision, true);
  assert.equal(hydrated2.infinityApp, true);
});

test('IndexedDB migration preserves legacy localStorage keys if write transaction aborts and falls back gracefully when unavailable', async () => {
  const legacyItems = [
    {
      id: 'keep-me',
      rawAtoms: ['4', '+', '5'],
      angleMode: 'DEG',
      timestamp: '2026-12-27T11:00:00.000Z',
    },
  ];
  const fakeStorage = createFakeStorage({
    [LEGACY_HISTORY_KEY]: JSON.stringify(legacyItems),
    [LEGACY_SYNC_PREF_KEY]: 'true',
    [LEGACY_HIGH_PRECISION_KEY]: 'false',
  });
  const failingIdb = createFakeIndexedDB({ failWrite: true });

  const failRepo = createCalculatorStorage({
    indexedDBImpl: failingIdb,
    storageImpl: fakeStorage,
    normalizeHistory: normalizeHistoryList,
  });
  const failRes = await failRepo.hydrate();
  assert.equal(failRes.ok, false);
  assert.equal(failRes.migrated, false);
  assert.equal(failRes.history.length, 1);
  assert.equal(failRes.history[0].result, '9');
  // Legacy keys must NOT be deleted when IndexedDB transaction aborts
  assert.ok(fakeStorage.getItem(LEGACY_HISTORY_KEY));
  assert.equal(fakeStorage.getItem(LEGACY_SYNC_PREF_KEY), 'true');
  assert.equal(fakeStorage.getItem(LEGACY_HIGH_PRECISION_KEY), 'false');

  // Graceful fallback when IndexedDB is unavailable
  const noIdbRepo = createCalculatorStorage({
    indexedDBImpl: null,
    storageImpl: fakeStorage,
    normalizeHistory: normalizeHistoryList,
  });
  const fallbackRes = await noIdbRepo.hydrate();
  assert.equal(fallbackRes.ok, false);
  assert.equal(fallbackRes.history.length, 1);
  assert.equal(fallbackRes.syncHistory, true);
  assert.equal(fallbackRes.highPrecision, false);
});

test('Firestore history sync persists merged entries through async persistHistory callback', async () => {
  const persistedSnapshots = [];
  const sample = [
    {
      id: 'sync-1',
      rawAtoms: ['2', '+', '3'],
      angleMode: 'DEG',
      timestamp: '2026-12-27T11:30:00.000Z',
    },
  ];
  const mockFs = async (url, options = {}) => {
    if ((options.method || 'GET') === 'GET') {
      return { ok: false, status: 404, json: async () => ({}) };
    }
    return { ok: true, status: 200, json: async () => JSON.parse(options.body) };
  };

  const res = await syncHistoryFromFirestore('alice_1', sample, {
    fetchImpl: mockFs,
    persistHistory: async (items) => {
      persistedSnapshots.push(items);
    },
  });
  assert.equal(res.ok, true);
  assert.equal(persistedSnapshots.length, 1);
  assert.equal(persistedSnapshots[0][0].result, '5');
});

test('Ans token recalls last result across AC and resolves concretely in saved history entries', () => {
  let s = applyActions([
    { type: 'DIGIT', digit: '2' },
    { type: 'DIGIT', digit: '0' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '5' },
    { type: 'EQUALS' },
  ]);
  assert.equal(s.lastAnswer, '25');

  // AC preserves lastAnswer
  s = reduceCalculator(s, { type: 'CLEAR' });
  assert.equal(s.lastAnswer, '25');

  // √(Ans) + 12 = 17, history entry saves concrete 25 so remote hydration matches
  for (const a of [
    { type: 'INSERT_ATOMS', atoms: ['√('] },
    { type: 'INSERT_ATOMS', atoms: ['Ans'] },
    { type: 'PAREN', paren: ')' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'DIGIT', digit: '1' },
    { type: 'DIGIT', digit: '2' },
  ]) {
    s = reduceCalculator(s, a);
  }
  assert.equal(s.expression, '√(Ans) + 12');
  assert.equal(s.preview, '17');

  const done = reduceCalculator(s, { type: 'EQUALS' });
  assert.equal(done.display, '17');
  assert.equal(done.lastAnswer, '17');
  assert.equal(done.historyEntry?.rawAtoms.includes('Ans'), false);
  assert.equal(done.historyEntry?.expression, '√(25) + 12');
  const rehydrated = hydrateHistoryEntry({
    id: 'ans-hist',
    rawAtoms: done.historyEntry.rawAtoms,
    angleMode: 'DEG',
    timestamp: '2026-12-31T10:00:00.000Z',
  });
  assert.equal(rehydrated?.result, '17');

  // Negative lastAnswer wraps cleanly in saved history
  const neg = applyActions([
    { type: 'DIGIT', digit: '3' },
    { type: 'OPERATOR', operator: '−' },
    { type: 'DIGIT', digit: '8' },
    { type: 'EQUALS' },
    { type: 'DIGIT', digit: '1' },
    { type: 'DIGIT', digit: '0' },
    { type: 'OPERATOR', operator: '+' },
    { type: 'INSERT_ATOMS', atoms: ['Ans'] },
    { type: 'EQUALS' },
  ]);
  assert.equal(neg.display, '5');
  assert.equal(neg.historyEntry?.expression, '10 + (−5)');
});

test('smart clipboard paste normalizes formatting, operators, functions, and scientific notation', () => {
  const atoms = parsePastedExpression(' (₹1,250.50 * 2) - [500 / 2] + sqrt(9) ');
  const s = reduceCalculator(createInitialState(), { type: 'PASTE_EXPRESSION', atoms });
  assert.equal(s.preview, '2254');

  const sci = reduceCalculator(createInitialState(), {
    type: 'PASTE_EXPRESSION',
    text: '1.5e-2 * 100',
  });
  assert.equal(sci.preview, '1.5');

  const trig = reduceCalculator(createInitialState(), {
    type: 'PASTE_EXPRESSION',
    text: 'asin(0.5) + cos(0)',
  });
  assert.equal(trig.preview, '31');

  // Pasting an operator expression right after "=" chains from previous result
  const eq = reduceCalculator(
    applyActions([
      { type: 'DIGIT', digit: '1' },
      { type: 'DIGIT', digit: '0' },
      { type: 'OPERATOR', operator: '+' },
      { type: 'DIGIT', digit: '5' },
      { type: 'EQUALS' },
    ]),
    { type: 'PASTE_EXPRESSION', text: ' * 3' },
  );
  assert.equal(eq.expression, '15 × 3');
  assert.equal(eq.preview, '45');
});


