// Exact decimal arithmetic (BigInt) + scientific expression engine + atom cursor editing.
// Zero eval(), zero raw IEEE-754 float artifacts (0.1 + 0.2 === "0.3", sin(30°) === "0.5").

export const OPERATORS = Object.freeze({
  ADD: '+',
  SUB: '−',
  MUL: '×',
  DIV: '÷',
  POW: '^',
});

export const ERROR_UNDEFINED = 'Undefined';
export const MAX_INPUT_DIGITS = 16;
export const MAX_RESULT_FRACTION = 12;
const DIV_PRECISION = 14;

export const HP_MAX_INPUT_DIGITS = 64;
export const HP_MAX_RESULT_FRACTION = 40;
const HP_DIV_PRECISION = 44;
const HP_PI = '3.141592653589793238462643383279502884197169';
const HP_E = '2.718281828459045235360287471352662497757247';

export function getPrecisionProfile(highPrecision = false) {
  return highPrecision
    ? {
        maxInputDigits: HP_MAX_INPUT_DIGITS,
        maxResultFraction: HP_MAX_RESULT_FRACTION,
        divPrecision: HP_DIV_PRECISION,
        maxFactorial: 500,
        sciHigh: 50,
        sciLow: -42,
      }
    : {
        maxInputDigits: MAX_INPUT_DIGITS,
        maxResultFraction: MAX_RESULT_FRACTION,
        divPrecision: DIV_PRECISION,
        maxFactorial: 170,
        sciHigh: 12,
        sciLow: -10,
      };
}

export const FUNC_TOKENS = new Set([
  'sin(',
  'cos(',
  'tan(',
  'sin⁻¹(',
  'cos⁻¹(',
  'tan⁻¹(',
  'ln(',
  'log(',
  '√(',
  'abs(',
]);

export const CONST_TOKENS = new Set(['π', 'e', 'Ans']);

const BINARY_OPS = new Set([
  OPERATORS.ADD,
  OPERATORS.SUB,
  OPERATORS.MUL,
  OPERATORS.DIV,
  OPERATORS.POW,
]);

export function normalizeOperator(op) {
  if (op === '+' || op === OPERATORS.ADD) return OPERATORS.ADD;
  if (op === '-' || op === OPERATORS.SUB) return OPERATORS.SUB;
  if (op === '*' || op === 'x' || op === 'X' || op === OPERATORS.MUL) return OPERATORS.MUL;
  if (op === '/' || op === OPERATORS.DIV) return OPERATORS.DIV;
  if (op === '^' || op === OPERATORS.POW) return OPERATORS.POW;
  return null;
}

export function isOperatorToken(tok) {
  return BINARY_OPS.has(tok);
}

export function isDigitOrDot(tok) {
  return /^[0-9.]$/.test(tok);
}

export function isFuncToken(tok) {
  return FUNC_TOKENS.has(tok);
}

export function isConstToken(tok) {
  return CONST_TOKENS.has(tok);
}

/**
 * Parse a finite decimal string (including optional scientific notation) into
 * { coeff: BigInt, scale: number } such that value = coeff * 10^(-scale), scale >= 0.
 */
function parseDecimal(raw) {
  const s = String(raw ?? '').trim().replaceAll('−', '-');
  if (!s || s === '-' || s === '.' || s === '-.') {
    return { coeff: 0n, scale: 0 };
  }

  const match = s.match(/^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/);
  if (!match) {
    throw new Error(`Invalid decimal: ${s}`);
  }

  const sign = match[1] === '-' ? -1n : 1n;
  const intPart = match[2] || '0';
  const fracPart = match[3] || '';
  const exp = match[4] ? Number.parseInt(match[4], 10) : 0;

  let digits = `${intPart}${fracPart}`.replace(/^0+/, '');
  if (!digits) {
    return { coeff: 0n, scale: 0 };
  }

  let scale = fracPart.length - exp;
  if (scale < 0) {
    digits += '0'.repeat(-scale);
    scale = 0;
  }

  return { coeff: sign * BigInt(digits), scale };
}

function formatDecimal({ coeff, scale }, maxFraction = MAX_RESULT_FRACTION) {
  if (coeff === 0n) return '0';

  const neg = coeff < 0n;
  let absCoeff = neg ? -coeff : coeff;
  let s = scale;

  if (s > maxFraction) {
    const drop = s - maxFraction;
    const factor = 10n ** BigInt(drop);
    const half = factor / 2n;
    absCoeff = (absCoeff + half) / factor;
    s = maxFraction;
  }

  if (absCoeff === 0n) return '0';

  while (s > 0 && absCoeff % 10n === 0n) {
    absCoeff /= 10n;
    s -= 1;
  }

  const digits = absCoeff.toString();
  let result;
  if (s === 0) {
    result = digits;
  } else if (digits.length <= s) {
    result = `0.${'0'.repeat(s - digits.length)}${digits}`;
  } else {
    const split = digits.length - s;
    result = `${digits.slice(0, split)}.${digits.slice(split)}`;
  }

  return neg ? `-${result}` : result;
}

export function normalizeNumberString(raw, highPrecision = false) {
  if (raw === ERROR_UNDEFINED) return ERROR_UNDEFINED;
  const s = String(raw ?? '').trim();
  if (!s) return '0';
  const { maxResultFraction } = getPrecisionProfile(highPrecision);
  try {
    return formatDecimal(parseDecimal(s), maxResultFraction);
  } catch {
    const n = Number(s.replaceAll('−', '-'));
    if (!Number.isFinite(n)) return ERROR_UNDEFINED;
    return formatFloatResult(n, highPrecision);
  }
}

function formatFloatResult(num, highPrecision = false) {
  if (!Number.isFinite(num)) return ERROR_UNDEFINED;
  if (Object.is(num, -0) || Math.abs(num) === 0) return '0';

  const { maxResultFraction } = getPrecisionProfile(highPrecision);

  // Clean tiny floating-point dust around 0 and integers (e.g. sin(180°), tan(45°)).
  const roundedInt = Math.round(num);
  if (Math.abs(num) < 1e-12) return '0';
  if (Math.abs(num) < 1e12 && Math.abs(num - roundedInt) < 1e-11 * Math.max(1, Math.abs(roundedInt))) {
    return String(roundedInt);
  }

  const clean = Number(num.toPrecision(12));
  if (!Number.isFinite(clean)) return ERROR_UNDEFINED;
  if (Math.abs(clean) < 1e-12) return '0';

  const asStr = clean.toString();
  if (asStr.includes('e') || asStr.includes('E')) {
    try {
      return formatDecimal(parseDecimal(asStr), maxResultFraction);
    } catch {
      return asStr.toLowerCase();
    }
  }
  return asStr;
}

export function decimalAdd(aStr, bStr, highPrecision = false) {
  const { maxResultFraction } = getPrecisionProfile(highPrecision);
  const a = parseDecimal(aStr);
  const b = parseDecimal(bStr);
  const scale = Math.max(a.scale, b.scale);
  const aCoeff = a.coeff * 10n ** BigInt(scale - a.scale);
  const bCoeff = b.coeff * 10n ** BigInt(scale - b.scale);
  return formatDecimal({ coeff: aCoeff + bCoeff, scale }, maxResultFraction);
}

export function decimalSub(aStr, bStr, highPrecision = false) {
  const { maxResultFraction } = getPrecisionProfile(highPrecision);
  const a = parseDecimal(aStr);
  const b = parseDecimal(bStr);
  const scale = Math.max(a.scale, b.scale);
  const aCoeff = a.coeff * 10n ** BigInt(scale - a.scale);
  const bCoeff = b.coeff * 10n ** BigInt(scale - b.scale);
  return formatDecimal({ coeff: aCoeff - bCoeff, scale }, maxResultFraction);
}

export function decimalMul(aStr, bStr, highPrecision = false) {
  const { maxResultFraction } = getPrecisionProfile(highPrecision);
  const a = parseDecimal(aStr);
  const b = parseDecimal(bStr);
  return formatDecimal(
    { coeff: a.coeff * b.coeff, scale: a.scale + b.scale },
    maxResultFraction
  );
}

export function decimalDiv(aStr, bStr, highPrecision = false) {
  const { maxResultFraction, divPrecision } = getPrecisionProfile(highPrecision);
  const a = parseDecimal(aStr);
  const b = parseDecimal(bStr);
  if (b.coeff === 0n) return ERROR_UNDEFINED;
  if (a.coeff === 0n) return '0';

  const neg = (a.coeff < 0n) !== (b.coeff < 0n);
  const absA = a.coeff < 0n ? -a.coeff : a.coeff;
  const absB = b.coeff < 0n ? -b.coeff : b.coeff;

  const targetScale = divPrecision;
  const expShift = targetScale + b.scale - a.scale;

  let numerator;
  let denominator;
  if (expShift >= 0) {
    numerator = absA * 10n ** BigInt(expShift);
    denominator = absB;
  } else {
    numerator = absA;
    denominator = absB * 10n ** BigInt(-expShift);
  }

  let q = numerator / denominator;
  const rem = numerator % denominator;
  if (rem * 2n >= denominator) {
    q += 1n;
  }

  return formatDecimal({ coeff: neg ? -q : q, scale: targetScale }, maxResultFraction);
}

function decimalSqrtBigInt(valStr, highPrecision = true) {
  const { maxResultFraction, divPrecision } = getPrecisionProfile(highPrecision);
  const parsed = parseDecimal(valStr);
  if (parsed.coeff < 0n) return ERROR_UNDEFINED;
  if (parsed.coeff === 0n) return '0';

  const workScale = divPrecision;
  const targetScaledExp = workScale * 2 - parsed.scale;
  const scaled =
    targetScaledExp >= 0
      ? parsed.coeff * 10n ** BigInt(targetScaledExp)
      : parsed.coeff / 10n ** BigInt(-targetScaledExp);

  if (scaled === 0n) return '0';

  // Integer Newton-Raphson sqrt(scaled).
  let x = 1n << BigInt(Math.ceil(scaled.toString(2).length / 2));
  for (let i = 0; i < 64; i += 1) {
    const next = (x + scaled / x) >> 1n;
    if (next === x || next === x - 1n) {
      x = next;
      break;
    }
    x = next;
  }
  return formatDecimal({ coeff: x, scale: workScale }, maxResultFraction);
}

function decimalPow(baseStr, expStr, highPrecision = false) {
  const { maxResultFraction } = getPrecisionProfile(highPrecision);
  const eNum = Number(expStr);
  const bNum = Number(baseStr);
  if (!Number.isFinite(eNum)) return ERROR_UNDEFINED;
  if (eNum === 0) return '1';
  if (bNum === 0 && eNum < 0) return ERROR_UNDEFINED;

  const maxExp = highPrecision ? 200 : 32;
  const maxDigits = highPrecision ? 240 : 64;
  if (/^-?\d+$/.test(expStr) && eNum > 0 && eNum <= maxExp) {
    try {
      const b = parseDecimal(baseStr);
      const totalDigits = b.coeff.toString().replace('-', '').length * eNum;
      if (totalDigits <= maxDigits && b.scale * eNum <= maxDigits) {
        return formatDecimal(
          { coeff: b.coeff ** BigInt(eNum), scale: b.scale * eNum },
          maxResultFraction
        );
      }
    } catch {
      // Fall through to IEEE Math.pow
    }
  }

  if (!Number.isFinite(bNum)) return ERROR_UNDEFINED;
  const res = Math.pow(bNum, eNum);
  return formatFloatResult(res, highPrecision);
}

function computeFactorial(valStr, highPrecision = false) {
  const { maxFactorial } = getPrecisionProfile(highPrecision);
  const n = Number(valStr);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n) || n > maxFactorial) {
    return ERROR_UNDEFINED;
  }
  if (highPrecision || n <= 20) {
    let acc = 1n;
    for (let i = 2n; i <= BigInt(n); i += 1n) acc *= i;
    return acc.toString();
  }
  let acc = 1;
  for (let i = 2; i <= n; i += 1) acc *= i;
  return formatFloatResult(acc, false);
}

function applyUnaryFunc(fnToken, argStr, angleMode = 'DEG', highPrecision = false) {
  if (argStr === ERROR_UNDEFINED) return ERROR_UNDEFINED;

  if (fnToken === 'abs(') {
    return argStr.startsWith('-')
      ? normalizeNumberString(argStr.slice(1), highPrecision)
      : normalizeNumberString(argStr, highPrecision);
  }

  if (fnToken === '√(' && highPrecision) {
    return decimalSqrtBigInt(argStr, true);
  }

  const x = Number(String(argStr).replaceAll('−', '-'));
  if (!Number.isFinite(x)) return ERROR_UNDEFINED;

  const isDeg = angleMode !== 'RAD';
  const toRad = (deg) => (deg * Math.PI) / 180;
  const fromRad = (rad) => (rad * 180) / Math.PI;

  switch (fnToken) {
    case 'sin(':
      return formatFloatResult(Math.sin(isDeg ? toRad(x) : x), highPrecision);
    case 'cos(':
      return formatFloatResult(Math.cos(isDeg ? toRad(x) : x), highPrecision);
    case 'tan(': {
      const rad = isDeg ? toRad(x) : x;
      if (Math.abs(Math.cos(rad)) < 1e-12) return ERROR_UNDEFINED;
      return formatFloatResult(Math.tan(rad), highPrecision);
    }
    case 'sin⁻¹(':
      if (x < -1 || x > 1) return ERROR_UNDEFINED;
      return formatFloatResult(isDeg ? fromRad(Math.asin(x)) : Math.asin(x), highPrecision);
    case 'cos⁻¹(':
      if (x < -1 || x > 1) return ERROR_UNDEFINED;
      return formatFloatResult(isDeg ? fromRad(Math.acos(x)) : Math.acos(x), highPrecision);
    case 'tan⁻¹(':
      return formatFloatResult(isDeg ? fromRad(Math.atan(x)) : Math.atan(x), highPrecision);
    case 'ln(':
      if (x <= 0) return ERROR_UNDEFINED;
      return formatFloatResult(Math.log(x), highPrecision);
    case 'log(':
      if (x <= 0) return ERROR_UNDEFINED;
      return formatFloatResult(Math.log10(x), highPrecision);
    case '√(':
      if (x < 0) return ERROR_UNDEFINED;
      return formatFloatResult(Math.sqrt(x), highPrecision);
    default:
      return ERROR_UNDEFINED;
  }
}

export function evaluateBinary(left, operator, right, highPrecision = false) {
  const op = normalizeOperator(operator);
  if (op === OPERATORS.ADD) return decimalAdd(left, right, highPrecision);
  if (op === OPERATORS.SUB) return decimalSub(left, right, highPrecision);
  if (op === OPERATORS.MUL) return decimalMul(left, right, highPrecision);
  if (op === OPERATORS.DIV) return decimalDiv(left, right, highPrecision);
  if (op === OPERATORS.POW) return decimalPow(left, right, highPrecision);
  return normalizeNumberString(right, highPrecision);
}

export function negateValue(raw) {
  if (raw === ERROR_UNDEFINED) return '0';
  const s = String(raw);
  if (s === '0' || s === '0.' || s === '-0') return '0';
  if (s.startsWith('-')) return s.slice(1);
  return `-${s}`;
}

export function computePercent(current, pendingLeft, pendingOp, highPrecision = false) {
  if (current === ERROR_UNDEFINED) return '0';
  const ratio = decimalDiv(current, '100', highPrecision);
  if (
    pendingLeft !== null &&
    (pendingOp === OPERATORS.ADD || pendingOp === OPERATORS.SUB)
  ) {
    return decimalMul(pendingLeft, ratio, highPrecision);
  }
  return ratio;
}

// =====================================================================
// Tokenizer & Recursive-Descent Parser over Atom Arrays
// =====================================================================

function lexAtoms(atoms) {
  const tokens = [];
  let i = 0;
  while (i < atoms.length) {
    const a = atoms[i];
    if (isDigitOrDot(a)) {
      let num = '';
      while (i < atoms.length && isDigitOrDot(atoms[i])) {
        num += atoms[i];
        i += 1;
      }
      if (num === '.') num = '0';
      tokens.push({ type: 'num', value: num });
      continue;
    }
    if (isConstToken(a)) {
      tokens.push({ type: 'const', value: a });
      i += 1;
      continue;
    }
    if (isFuncToken(a)) {
      tokens.push({ type: 'func', value: a });
      i += 1;
      continue;
    }
    if (a === '(') {
      tokens.push({ type: 'lparen', value: '(' });
      i += 1;
      continue;
    }
    if (a === ')') {
      tokens.push({ type: 'rparen', value: ')' });
      i += 1;
      continue;
    }
    if (a === '!') {
      tokens.push({ type: 'fact', value: '!' });
      i += 1;
      continue;
    }
    if (isOperatorToken(a)) {
      tokens.push({ type: 'op', value: a });
      i += 1;
      continue;
    }
    i += 1;
  }
  return tokens;
}

function endsValueToken(tok) {
  if (!tok) return false;
  return tok.type === 'num' || tok.type === 'const' || tok.type === 'rparen' || tok.type === 'fact';
}

function startsPrimaryToken(tok) {
  if (!tok) return false;
  return tok.type === 'num' || tok.type === 'const' || tok.type === 'func' || tok.type === 'lparen';
}

function insertImplicitMul(tokens) {
  const out = [];
  for (let i = 0; i < tokens.length; i += 1) {
    const cur = tokens[i];
    const prev = out[out.length - 1];
    if (endsValueToken(prev) && startsPrimaryToken(cur)) {
      out.push({ type: 'op', value: OPERATORS.MUL, implicit: true });
    }
    out.push(cur);
  }
  return out;
}

function hasNonLiteralOperation(tokens) {
  return tokens.some((t) => t.type !== 'num');
}

function trimTrailingOperators(tokens) {
  const work = [...tokens];
  while (work.length > 0 && work[work.length - 1].type === 'op') {
    work.pop();
  }
  return work;
}

function parseNumberLiteralToExact(raw, highPrecision = false) {
  // Exact decimal strings stay exact; scientific notation or floats also normalize safely.
  return normalizeNumberString(raw, highPrecision);
}

/**
 * Evaluate an atom array using exact BigInt decimal arithmetic for + − × ÷
 * (plus 40-digit √, π, e, and up to 500! when highPrecision is enabled).
 * Returns { ok: true, value } | { ok: false, value: 'Undefined' } | null (incomplete / single literal).
 */
export function evaluateAtoms(
  atoms,
  { angleMode = 'DEG', requireOp = true, highPrecision = false, lastAnswer = '0' } = {}
) {
  if (!Array.isArray(atoms) || atoms.length === 0) return null;

  const rawTokens = lexAtoms(atoms);
  if (rawTokens.length === 0) return null;

  const trimmed = trimTrailingOperators(rawTokens);
  if (trimmed.length === 0) return null;

  // Reject bare unclosed opener like "sin(" or "(" with nothing inside yet.
  const hasValue = trimmed.some((t) => t.type === 'num' || t.type === 'const');
  if (!hasValue) return null;

  const tokens = insertImplicitMul(trimmed);
  if (requireOp && !hasNonLiteralOperation(tokens)) {
    return null;
  }

  let pos = 0;
  let errorHit = false;

  const peek = () => tokens[pos];
  const consume = () => {
    const t = tokens[pos];
    pos += 1;
    return t;
  };

  function parseAddSub() {
    let left = parseMulDiv();
    while (peek()?.type === 'op' && (peek().value === OPERATORS.ADD || peek().value === OPERATORS.SUB)) {
      const op = consume().value;
      const right = parseMulDiv();
      if (left === ERROR_UNDEFINED || right === ERROR_UNDEFINED) {
        errorHit = true;
        return ERROR_UNDEFINED;
      }
      left = evaluateBinary(left, op, right, highPrecision);
      if (left === ERROR_UNDEFINED) errorHit = true;
    }
    return left;
  }

  function parseMulDiv() {
    let left = parseUnary();
    while (peek()?.type === 'op' && (peek().value === OPERATORS.MUL || peek().value === OPERATORS.DIV)) {
      const op = consume().value;
      const right = parseUnary();
      if (left === ERROR_UNDEFINED || right === ERROR_UNDEFINED) {
        errorHit = true;
        return ERROR_UNDEFINED;
      }
      left = evaluateBinary(left, op, right, highPrecision);
      if (left === ERROR_UNDEFINED) errorHit = true;
    }
    return left;
  }

  function parseUnary() {
    const t = peek();
    if (t?.type === 'op' && t.value === OPERATORS.SUB) {
      consume();
      const val = parseUnary();
      if (val === ERROR_UNDEFINED) return ERROR_UNDEFINED;
      return negateValue(val);
    }
    if (t?.type === 'op' && t.value === OPERATORS.ADD) {
      consume();
      return parseUnary();
    }
    return parsePow();
  }

  function parsePow() {
    let base = parsePostfix();
    if (peek()?.type === 'op' && peek().value === OPERATORS.POW) {
      consume();
      // Right-associative power, allowing unary minus in exponent (e.g. 2^−3).
      const exp = parseUnary();
      if (base === ERROR_UNDEFINED || exp === ERROR_UNDEFINED) {
        errorHit = true;
        return ERROR_UNDEFINED;
      }
      base = decimalPow(base, exp, highPrecision);
      if (base === ERROR_UNDEFINED) errorHit = true;
    }
    return base;
  }

  function parsePostfix() {
    let val = parsePrimary();
    while (peek()?.type === 'fact') {
      consume();
      if (val === ERROR_UNDEFINED) {
        errorHit = true;
        return ERROR_UNDEFINED;
      }
      val = computeFactorial(val, highPrecision);
      if (val === ERROR_UNDEFINED) errorHit = true;
    }
    return val;
  }

  function parsePrimary() {
    const t = peek();
    if (!t) return ERROR_UNDEFINED;

    if (t.type === 'num') {
      consume();
      return parseNumberLiteralToExact(t.value, highPrecision);
    }

    if (t.type === 'const') {
      consume();
      if (t.value === 'Ans') {
        return normalizeNumberString(lastAnswer, highPrecision);
      }
      if (highPrecision) {
        return t.value === 'π' ? HP_PI : HP_E;
      }
      return t.value === 'π'
        ? String(Math.PI)
        : String(Math.E);
    }

    if (t.type === 'lparen') {
      consume();
      if (!peek() || peek().type === 'rparen') {
        if (peek()?.type === 'rparen') consume();
        return ERROR_UNDEFINED;
      }
      const val = parseAddSub();
      if (peek()?.type === 'rparen') consume();
      return val;
    }

    if (t.type === 'func') {
      const fnTok = consume().value;
      if (!peek() || peek().type === 'rparen') {
        if (peek()?.type === 'rparen') consume();
        return ERROR_UNDEFINED;
      }
      const arg = parseAddSub();
      if (peek()?.type === 'rparen') consume();
      if (arg === ERROR_UNDEFINED) return ERROR_UNDEFINED;
      const res = applyUnaryFunc(fnTok, arg, angleMode, highPrecision);
      if (res === ERROR_UNDEFINED) errorHit = true;
      return res;
    }

    return ERROR_UNDEFINED;
  }

  const value = parseAddSub();
  if (pos < tokens.length) {
    // Unexpected stray tokens (e.g. unmatched ')') -> undefined.
    return { ok: false, value: ERROR_UNDEFINED };
  }
  if (errorHit || value === ERROR_UNDEFINED) {
    return { ok: false, value: ERROR_UNDEFINED };
  }
  return { ok: true, value };
}

/**
 * Legacy helper preserved for direct token-array tests.
 */
export function evaluateTokens(tokens, angleMode = 'DEG') {
  if (!Array.isArray(tokens) || tokens.length === 0) return null;
  const atoms = [];
  for (const tok of tokens) {
    if (isOperatorToken(tok)) {
      atoms.push(tok);
    } else {
      const s = String(tok).replaceAll('−', '-');
      if (s.startsWith('-') && atoms.length > 0) {
        atoms.push('(', '−', ...s.slice(1).split(''), ')');
      } else {
        for (const ch of s) {
          atoms.push(ch === '-' ? '−' : ch);
        }
      }
    }
  }
  return evaluateAtoms(atoms, { angleMode, requireOp: true });
}

// =====================================================================
// Atom Formatting & Tap-to-Edit Segments
// =====================================================================

function isUnaryMinusAt(atoms, index) {
  if (atoms[index] !== OPERATORS.SUB) return false;
  if (index === 0) return true;
  const prev = atoms[index - 1];
  return prev === '(' || isFuncToken(prev) || isOperatorToken(prev);
}

/**
 * Build per-atom display segments with accurate grouping commas for integer runs.
 * Each segment maps 1-to-1 to an atom index `atomIndex` for exact tap-to-edit cursor placement.
 */
export function buildExpressionSegments(atoms, { spaced = true } = {}) {
  if (!Array.isArray(atoms) || atoms.length === 0) {
    return [];
  }

  // First compute which digit indices get a trailing comma (thousands separator).
  const commaAfter = new Set();
  let i = 0;
  while (i < atoms.length) {
    if (isDigitOrDot(atoms[i])) {
      let start = i;
      let dotPos = -1;
      while (i < atoms.length && isDigitOrDot(atoms[i])) {
        if (atoms[i] === '.' && dotPos === -1) dotPos = i;
        i += 1;
      }
      const intEnd = dotPos === -1 ? i : dotPos;
      const intLen = intEnd - start;
      // Only group integers if not leading-zero decimal placeholder like 0012.
      if (intLen >= 4) {
        for (let k = start; k < intEnd - 1; k += 1) {
          const remaining = intEnd - 1 - k;
          if (remaining > 0 && remaining % 3 === 0) {
            commaAfter.add(k);
          }
        }
      }
    } else {
      i += 1;
    }
  }

  const segments = [];
  for (let idx = 0; idx < atoms.length; idx += 1) {
    const a = atoms[idx];
    if (isDigitOrDot(a)) {
      segments.push({
        atomIndex: idx,
        text: commaAfter.has(idx) ? `${a},` : a,
        kind: 'digit',
      });
    } else if (isOperatorToken(a)) {
      if (a === OPERATORS.POW) {
        segments.push({ atomIndex: idx, text: '^', kind: 'op' });
      } else if (isUnaryMinusAt(atoms, idx)) {
        segments.push({ atomIndex: idx, text: OPERATORS.SUB, kind: 'unary' });
      } else {
        segments.push({ atomIndex: idx, text: spaced ? ` ${a} ` : a, kind: 'op' });
      }
    } else if (isFuncToken(a)) {
      segments.push({ atomIndex: idx, text: a, kind: 'func' });
    } else if (isConstToken(a)) {
      segments.push({ atomIndex: idx, text: a, kind: 'const' });
    } else {
      segments.push({ atomIndex: idx, text: a, kind: 'sym' });
    }
  }
  return segments;
}

export function formatExpressionAtoms(atoms) {
  if (!Array.isArray(atoms) || atoms.length === 0) return '0';
  return buildExpressionSegments(atoms)
    .map((s) => s.text)
    .join('')
    .trim();
}

/**
 * Parse a human-formatted expression string (e.g. from legacy history items)
 * back into editable atom units.
 */
export function parseExpressionStringToAtoms(raw) {
  const s = String(raw ?? '').replaceAll(',', '').replaceAll('=', '').replaceAll(' ', '').trim();
  if (!s || s === '0') return [];

  const funcsOrdered = Array.from(FUNC_TOKENS).sort((a, b) => b.length - a.length);
  const atoms = [];
  let i = 0;
  while (i < s.length) {
    let matchedFunc = null;
    for (const f of funcsOrdered) {
      if (s.startsWith(f, i)) {
        matchedFunc = f;
        break;
      }
    }
    if (matchedFunc) {
      atoms.push(matchedFunc);
      i += matchedFunc.length;
      continue;
    }

    if (s.slice(i, i + 3).toLowerCase() === 'ans') {
      atoms.push('Ans');
      i += 3;
      continue;
    }

    const ch = s[i];
    if (/[0-9.]/.test(ch)) {
      atoms.push(ch);
    } else if (ch === '-' || ch === OPERATORS.SUB) {
      atoms.push(OPERATORS.SUB);
    } else if (ch === '+' || ch === OPERATORS.ADD) {
      atoms.push(OPERATORS.ADD);
    } else if (ch === '*' || ch === 'x' || ch === 'X' || ch === OPERATORS.MUL) {
      atoms.push(OPERATORS.MUL);
    } else if (ch === '/' || ch === OPERATORS.DIV) {
      atoms.push(OPERATORS.DIV);
    } else if (ch === '^') {
      atoms.push(OPERATORS.POW);
    } else if (ch === '(' || ch === ')' || ch === '!' || ch === 'π' || ch === 'e') {
      atoms.push(ch);
    }
    i += 1;
  }
  return atoms;
}

/**
 * Smart clipboard paste parser: strips commas/spaces/currency symbols,
 * normalizes unicode operators, brackets, scientific notation, and function names.
 */
export function parsePastedExpression(raw) {
  if (raw === null || raw === undefined) return [];
  let s = String(raw).trim();
  if (!s) return [];

  // Normalize unicode brackets, operators, dashes, whitespace, and currency markers.
  s = s
    .replace(/[\s,_$₹€£¥=]+/g, '')
    .replace(/[–—−]/g, '-')
    .replace(/[⋅·×]/g, '*')
    .replace(/[⁄÷]/g, '/')
    .replace(/[\[{]/g, '(')
    .replace(/[\]}]/g, ')');

  // Expand scientific literals like 1.5e-4 or 1e+12 into exact decimal-friendly forms.
  s = s.replace(/(\d+(?:\.\d+)?)[eE]([+-]?\d+)/g, (_, mantissa, exp) => {
    const cleanExp = exp.startsWith('+') ? exp.slice(1) : exp;
    return cleanExp.startsWith('-')
      ? `(${mantissa}*10^(${cleanExp}))`
      : `(${mantissa}*10^${cleanExp})`;
  });

  // Normalize named aliases (case-insensitive) to canonical calculator tokens.
  const aliases = [
    [/arcsin\(|asin\(|sin\^-1\(|sin⁻¹\(/gi, 'sin⁻¹('],
    [/arccos\(|acos\(|cos\^-1\(|cos⁻¹\(/gi, 'cos⁻¹('],
    [/arctan\(|atan\(|tan\^-1\(|tan⁻¹\(/gi, 'tan⁻¹('],
    [/sqrt\(/gi, '√('],
    [/abs\(/gi, 'abs('],
    [/sin\(/gi, 'sin('],
    [/cos\(/gi, 'cos('],
    [/tan\(/gi, 'tan('],
    [/log\(/gi, 'log('],
    [/ln\(/gi, 'ln('],
    [/pi/gi, 'π'],
  ];
  for (const [pattern, repl] of aliases) {
    s = s.replace(pattern, repl);
  }

  return parseExpressionStringToAtoms(s);
}

/**
 * Expand `Ans` tokens into concrete numeric atoms so persisted history entries
 * remain self-contained and re-evaluate identically across sessions/devices.
 */
function resolveAnsAtoms(atoms, lastAnswer, highPrecision = false) {
  if (!atoms.includes('Ans')) return atoms;
  const resolved = normalizeNumberString(lastAnswer, highPrecision);
  const valAtoms = valueStringToAtoms(resolved, highPrecision);
  const safeVal = valAtoms.length > 0 ? valAtoms : ['0'];
  const out = [];
  for (let i = 0; i < atoms.length; i += 1) {
    if (atoms[i] !== 'Ans') {
      out.push(atoms[i]);
      continue;
    }
    if (resolved.startsWith('-') && i > 0) {
      out.push('(', ...safeVal, ')');
    } else {
      out.push(...safeVal);
    }
  }
  return out;
}

export function valueStringToAtoms(raw, highPrecision = false) {
  const norm = normalizeNumberString(raw, highPrecision);
  if (norm === ERROR_UNDEFINED || norm === '0') return [];
  const atoms = [];
  for (const ch of norm) {
    atoms.push(ch === '-' ? OPERATORS.SUB : ch);
  }
  return atoms;
}

export function formatDisplayNumber(raw, { preserveTyping = false, highPrecision = false } = {}) {
  if (raw === ERROR_UNDEFINED) return ERROR_UNDEFINED;
  const str = String(raw ?? '0').replaceAll('−', '-');
  if (!str) return '0';

  const { sciHigh, sciLow } = getPrecisionProfile(highPrecision);

  if (!preserveTyping) {
    try {
      const parsed = parseDecimal(str);
      if (parsed.coeff !== 0n) {
        const absDigits = (parsed.coeff < 0n ? -parsed.coeff : parsed.coeff).toString();
        const order = absDigits.length - 1 - parsed.scale;
        if (order >= sciHigh || order <= sciLow) {
          const neg = parsed.coeff < 0n ? '-' : '';
          const mantissaRaw =
            absDigits.length > 1 ? `${absDigits[0]}.${absDigits.slice(1, highPrecision ? 16 : 8)}` : absDigits[0];
          const mantissa = mantissaRaw.includes('.')
            ? mantissaRaw.replace(/0+$/, '').replace(/\.$/, '')
            : mantissaRaw;
          const sign = order >= 0 ? '+' : '';
          return `${neg}${mantissa}e${sign}${order}`;
        }
      }
    } catch {
      return str;
    }
  }

  const neg = str.startsWith('-');
  const unsigned = neg ? str.slice(1) : str;
  const dotIdx = unsigned.indexOf('.');
  const intRaw = dotIdx === -1 ? unsigned : unsigned.slice(0, dotIdx);
  const fracRaw = dotIdx === -1 ? null : unsigned.slice(dotIdx + 1);

  const intSafe = intRaw.replace(/^0+(?=\d)/, '') || '0';
  const intGrouped = intSafe.replace(/\B(?=(\d{3})+(?!\d))/g, ',');

  const signOut =
    neg && !(intSafe === '0' && (!fracRaw || /^0*$/.test(fracRaw)) && !preserveTyping)
      ? '−'
      : '';

  if (fracRaw === null) {
    return `${signOut}${intGrouped}`;
  }
  return `${signOut}${intGrouped}.${fracRaw}`;
}

// =====================================================================
// Cursor-Aware Reducer Helpers
// =====================================================================

function findNumberSpanEndingAt(atoms, cursor) {
  let end = cursor;
  while (end > 0 && isDigitOrDot(atoms[end - 1])) {
    end -= 1;
  }
  return { start: end, end: cursor };
}

function findNumberSpanContaining(atoms, cursor) {
  let start = cursor;
  while (start > 0 && isDigitOrDot(atoms[start - 1])) start -= 1;
  let end = cursor;
  while (end < atoms.length && isDigitOrDot(atoms[end])) end += 1;
  return { start, end };
}

function countDigitsInSpan(atoms, start, end) {
  let count = 0;
  for (let i = start; i < end; i += 1) {
    if (/^[0-9]$/.test(atoms[i])) count += 1;
  }
  return count;
}

function detectTrailingBinary(atoms, highPrecision = false) {
  // Check if atoms end with a simple `<op> <number>` so repeated '=' works naturally.
  const n = atoms.length;
  if (n < 2) return null;
  let i = n - 1;
  let operand = '';
  while (i >= 0 && isDigitOrDot(atoms[i])) {
    operand = atoms[i] + operand;
    i -= 1;
  }
  if (!operand || i < 0 || !isOperatorToken(atoms[i])) return null;
  const op = atoms[i];
  if (op === OPERATORS.POW) return null;
  return { op, operand: normalizeNumberString(operand, highPrecision) };
}

function buildStateFromAtoms(atoms, cursor, angleMode = 'DEG', highPrecision = false, extras = {}) {
  const safeCursor = Math.max(0, Math.min(atoms.length, cursor));
  const lastAnswer = extras.lastAnswer ?? '0';
  const evalResult = evaluateAtoms(atoms, { angleMode, requireOp: true, highPrecision, lastAnswer });
  const expression = formatExpressionAtoms(atoms);
  const prevAtom = safeCursor > 0 ? atoms[safeCursor - 1] : null;
  const pendingOperator = prevAtom && isOperatorToken(prevAtom) ? prevAtom : null;

  const fallbackDisplay =
    atoms.length === 0 ? '0' : atoms.every(isDigitOrDot) ? atoms.join('') : '';

  return {
    atoms,
    cursor: safeCursor,
    angleMode,
    highPrecision: Boolean(highPrecision),
    display: evalResult ? evalResult.value : fallbackDisplay || '0',
    preview: evalResult ? evalResult.value : '',
    expression,
    evaluated: false,
    error: Boolean(evalResult && !evalResult.ok),
    lastOperator: extras.lastOperator ?? null,
    lastOperand: extras.lastOperand ?? null,
    lastAnswer,
    pendingOperator,
    historyEntry: null,
  };
}

export function createInitialState(angleMode = 'DEG', highPrecision = false, lastAnswer = '0') {
  return {
    atoms: [],
    cursor: 0,
    angleMode,
    highPrecision: Boolean(highPrecision),
    display: '0',
    preview: '',
    expression: '0',
    evaluated: false,
    error: false,
    lastOperator: null,
    lastOperand: null,
    lastAnswer: normalizeNumberString(lastAnswer, highPrecision),
    pendingOperator: null,
    historyEntry: null,
  };
}

/**
 * Pure real-time scientific expression calculator reducer with tap-to-edit cursor.
 */
export function reduceCalculator(prevState, action) {
  const angleMode = prevState.angleMode || 'DEG';
  const highPrecision = Boolean(prevState.highPrecision);
  const lastAnswer = typeof prevState.lastAnswer === 'string' && prevState.lastAnswer !== ERROR_UNDEFINED
    ? prevState.lastAnswer
    : '0';
  const { maxInputDigits } = getPrecisionProfile(highPrecision);
  const base = { ...prevState, angleMode, highPrecision, lastAnswer, historyEntry: null };
  const build = (atoms, cursor, mode = angleMode, hp = highPrecision, extras = {}) =>
    buildStateFromAtoms(atoms, cursor, mode, hp, { lastAnswer, ...extras });

  if (action.type === 'CLEAR') {
    return createInitialState(angleMode, highPrecision, lastAnswer);
  }

  if (action.type === 'SET_HIGH_PRECISION') {
    const nextHp = Boolean(action.enabled);
    if (base.evaluated && base.atoms.length > 0) {
      const re = evaluateAtoms(base.atoms, { angleMode, requireOp: true, highPrecision: nextHp, lastAnswer });
      if (re) {
        return {
          ...base,
          highPrecision: nextHp,
          display: re.value,
          preview: re.value,
          lastAnswer: re.ok ? re.value : lastAnswer,
          error: !re.ok,
        };
      }
    }
    return build(base.atoms, base.cursor, angleMode, nextHp);
  }

  if (action.type === 'TOGGLE_ANGLE_MODE') {
    const nextMode = angleMode === 'DEG' ? 'RAD' : 'DEG';
    if (base.evaluated) {
      // Re-evaluate completed expression in the new angle mode if it exists.
      if (base.atoms.length > 0) {
        const re = evaluateAtoms(base.atoms, { angleMode: nextMode, requireOp: true, highPrecision, lastAnswer });
        if (re) {
          return {
            ...base,
            angleMode: nextMode,
            display: re.value,
            preview: re.value,
            lastAnswer: re.ok ? re.value : lastAnswer,
            error: !re.ok,
          };
        }
      }
      return { ...base, angleMode: nextMode };
    }
    return build(base.atoms, base.cursor, nextMode, highPrecision);
  }

  if (action.type === 'SET_CURSOR') {
    const pos = Math.max(0, Math.min(base.atoms.length, Number(action.cursor) || 0));
    if (base.evaluated) {
      // Tapping inside a completed expression seamlessly re-enters live edit mode at that position!
      return build([...base.atoms], pos, angleMode, highPrecision);
    }
    return {
      ...base,
      cursor: pos,
      pendingOperator: pos > 0 && isOperatorToken(base.atoms[pos - 1]) ? base.atoms[pos - 1] : null,
    };
  }

  if (action.type === 'MOVE_CURSOR') {
    const delta = action.delta === -1 ? -1 : 1;
    if (base.evaluated) {
      const target = delta < 0 ? base.atoms.length : base.atoms.length;
      return build([...base.atoms], target, angleMode, highPrecision);
    }
    const nextPos = Math.max(0, Math.min(base.atoms.length, base.cursor + delta));
    return {
      ...base,
      cursor: nextPos,
      pendingOperator:
        nextPos > 0 && isOperatorToken(base.atoms[nextPos - 1]) ? base.atoms[nextPos - 1] : null,
    };
  }

  if (action.type === 'LOAD_VALUE') {
    const val = normalizeNumberString(action.value, highPrecision);
    if (val === ERROR_UNDEFINED) return createInitialState(angleMode, highPrecision, lastAnswer);
    const exprAtoms = action.atoms
      ? [...action.atoms]
      : action.expression
        ? parseExpressionStringToAtoms(action.expression)
        : valueStringToAtoms(val, highPrecision);
    return {
      atoms: exprAtoms,
      cursor: exprAtoms.length,
      angleMode: action.angleMode || angleMode,
      highPrecision,
      display: val,
      preview: val,
      expression: `${formatExpressionAtoms(exprAtoms)} =`,
      evaluated: true,
      error: false,
      lastOperator: null,
      lastOperand: null,
      lastAnswer: val,
      pendingOperator: null,
      historyEntry: null,
    };
  }

  if (action.type === 'LOAD_EXPRESSION') {
    const nextMode = action.angleMode === 'RAD' ? 'RAD' : action.angleMode === 'DEG' ? 'DEG' : angleMode;
    const rawAtoms = Array.isArray(action.atoms) && action.atoms.length > 0
      ? [...action.atoms]
      : parseExpressionStringToAtoms(action.expression);
    if (rawAtoms.length === 0) return createInitialState(nextMode, highPrecision, lastAnswer);
    return build(rawAtoms, rawAtoms.length, nextMode, highPrecision);
  }

  if (action.type === 'PASTE_EXPRESSION') {
    const pasted = Array.isArray(action.atoms)
      ? action.atoms.filter(Boolean)
      : parsePastedExpression(action.text);
    if (pasted.length === 0) return base;
    if (base.evaluated) {
      const startsWithOp = isOperatorToken(pasted[0]);
      if (startsWithOp && !base.error) {
        const resAtoms = valueStringToAtoms(base.display, highPrecision);
        const prefix = resAtoms.length > 0 ? resAtoms : ['0'];
        const nextAtoms = [...prefix, ...pasted];
        return build(nextAtoms, nextAtoms.length, angleMode, highPrecision);
      }
      return build([...pasted], pasted.length, angleMode, highPrecision);
    }
    const atoms = [...base.atoms];
    atoms.splice(base.cursor, 0, ...pasted);
    return build(atoms, base.cursor + pasted.length, angleMode, highPrecision);
  }

  if (action.type === 'DIGIT') {
    const digit = String(action.digit);
    if (!/^[0-9]$/.test(digit)) return base;

    if (base.evaluated) {
      return build(digit === '0' ? ['0'] : [digit], 1, angleMode, highPrecision);
    }

    const atoms = [...base.atoms];
    const span = findNumberSpanContaining(atoms, base.cursor);
    if (countDigitsInSpan(atoms, span.start, span.end) >= maxInputDigits) {
      return base;
    }

    // Replace lone leading '0' (not followed by '.') with the newly typed digit.
    if (
      span.end - span.start === 1 &&
      atoms[span.start] === '0' &&
      base.cursor === span.end
    ) {
      atoms[span.start] = digit;
      return build(atoms, span.start + 1, angleMode, highPrecision);
    }

    atoms.splice(base.cursor, 0, digit);
    return build(atoms, base.cursor + 1, angleMode, highPrecision);
  }

  if (action.type === 'DECIMAL') {
    if (base.evaluated) {
      return build(['0', '.'], 2, angleMode, highPrecision);
    }
    const atoms = [...base.atoms];
    const span = findNumberSpanContaining(atoms, base.cursor);
    for (let i = span.start; i < span.end; i += 1) {
      if (atoms[i] === '.') return base;
    }
    const prev = base.cursor > 0 ? atoms[base.cursor - 1] : null;
    if (!prev || !/^[0-9]$/.test(prev)) {
      atoms.splice(base.cursor, 0, '0', '.');
      return build(atoms, base.cursor + 2, angleMode, highPrecision);
    }
    atoms.splice(base.cursor, 0, '.');
    return build(atoms, base.cursor + 1, angleMode, highPrecision);
  }

  if (action.type === 'INSERT_ATOMS') {
    const insertList = Array.isArray(action.atoms) ? action.atoms.filter(Boolean) : [];
    if (insertList.length === 0) return base;

    const first = insertList[0];
    const shouldChainFromEvaluated =
      base.evaluated &&
      !base.error &&
      (first === OPERATORS.POW || first === '!' || first === ')');

    if (base.evaluated && !shouldChainFromEvaluated) {
      if (action.wrapResult && !base.error && base.display !== ERROR_UNDEFINED) {
        const resAtoms = valueStringToAtoms(base.display, highPrecision);
        const safeRes = resAtoms.length > 0 ? resAtoms : ['0'];
        if (action.wrapResult === 'func') {
          const nextAtoms = [first, ...safeRes, ')'];
          return build(nextAtoms, nextAtoms.length, angleMode, highPrecision);
        }
      }
      return build([...insertList], insertList.length, angleMode, highPrecision);
    }

    const baseAtoms = shouldChainFromEvaluated
      ? (valueStringToAtoms(base.display, highPrecision).length > 0 ? valueStringToAtoms(base.display, highPrecision) : ['0'])
      : [...base.atoms];
    const cursorPos = shouldChainFromEvaluated ? baseAtoms.length : base.cursor;

    // Smart handling for reciprocal `1/x` button.
    if (action.special === 'RECIPROCAL') {
      const prev = cursorPos > 0 ? baseAtoms[cursorPos - 1] : null;
      const hasValueBefore =
        prev && (isDigitOrDot(prev) || isConstToken(prev) || prev === ')' || prev === '!');
      const seq = hasValueBefore ? ['^', '(', '−', '1', ')'] : ['1', '÷', '('];
      baseAtoms.splice(cursorPos, 0, ...seq);
      return build(baseAtoms, cursorPos + seq.length, angleMode, highPrecision);
    }

    // Avoid duplicate consecutive '!' or leading '!' with nothing before it.
    if (first === '!') {
      const prev = cursorPos > 0 ? baseAtoms[cursorPos - 1] : null;
      if (!prev || (!isDigitOrDot(prev) && !isConstToken(prev) && prev !== ')')) {
        return base;
      }
    }

    baseAtoms.splice(cursorPos, 0, ...insertList);
    return build(baseAtoms, cursorPos + insertList.length, angleMode, highPrecision);
  }

  if (action.type === 'PAREN') {
    const p = action.paren;
    if (p !== '(' && p !== ')') return base;
    if (base.evaluated) {
      return p === '(' ? build(['('], 1, angleMode, highPrecision) : base;
    }
    const atoms = [...base.atoms];
    atoms.splice(base.cursor, 0, p);
    return build(atoms, base.cursor + 1, angleMode, highPrecision);
  }

  if (action.type === 'BACKSPACE') {
    if (base.evaluated) {
      return createInitialState(angleMode, highPrecision, lastAnswer);
    }
    if (base.cursor <= 0 || base.atoms.length === 0) {
      return base;
    }
    const atoms = [...base.atoms];
    atoms.splice(base.cursor - 1, 1);
    const nextCursor = base.cursor - 1;
    if (atoms.length === 0) {
      return createInitialState(angleMode, highPrecision, lastAnswer);
    }
    return build(atoms, nextCursor, angleMode, highPrecision);
  }

  if (action.type === 'NEGATE') {
    if (base.error && base.evaluated) {
      return createInitialState(angleMode, highPrecision, lastAnswer);
    }
    if (base.evaluated) {
      const next = negateValue(base.display);
      const nextAtoms = valueStringToAtoms(next, highPrecision);
      return build(nextAtoms, nextAtoms.length, angleMode, highPrecision);
    }
    if (base.atoms.length === 0) {
      return createInitialState(angleMode, highPrecision, lastAnswer);
    }

    const atoms = [...base.atoms];
    const span = findNumberSpanEndingAt(atoms, base.cursor);
    if (span.start === span.end) {
      return base;
    }

    const beforeIdx = span.start - 1;
    if (
      beforeIdx >= 1 &&
      atoms[beforeIdx] === OPERATORS.SUB &&
      atoms[beforeIdx - 1] === '(' &&
      atoms[span.end] === ')'
    ) {
      atoms.splice(span.end, 1);
      atoms.splice(beforeIdx - 1, 2);
      return build(atoms, base.cursor - 2, angleMode, highPrecision);
    }
    if (beforeIdx >= 0 && isUnaryMinusAt(atoms, beforeIdx)) {
      atoms.splice(beforeIdx, 1);
      return build(atoms, base.cursor - 1, angleMode, highPrecision);
    }
    if (beforeIdx >= 0 && isOperatorToken(atoms[beforeIdx])) {
      atoms.splice(span.end, 0, ')');
      atoms.splice(span.start, 0, '(', OPERATORS.SUB);
      return build(atoms, base.cursor + 3, angleMode, highPrecision);
    }
    atoms.splice(span.start, 0, OPERATORS.SUB);
    return build(atoms, base.cursor + 1, angleMode, highPrecision);
  }

  if (action.type === 'PERCENT') {
    if (base.error && base.evaluated) {
      return createInitialState(angleMode, highPrecision, lastAnswer);
    }
    if (base.evaluated) {
      const next = computePercent(base.display, null, null, highPrecision);
      const nextAtoms = valueStringToAtoms(next, highPrecision);
      return build(nextAtoms, nextAtoms.length, angleMode, highPrecision);
    }
    const atoms = [...base.atoms];
    const span = findNumberSpanEndingAt(atoms, base.cursor);
    if (span.start === span.end) return base;

    const currentStr = atoms.slice(span.start, span.end).join('');
    let pendingLeft = null;
    let pendingOp = null;

    if (span.start >= 2 && (atoms[span.start - 1] === OPERATORS.ADD || atoms[span.start - 1] === OPERATORS.SUB)) {
      pendingOp = atoms[span.start - 1];
      const prefixAtoms = atoms.slice(0, span.start - 1);
      const prefixEval = evaluateAtoms(prefixAtoms, { angleMode, requireOp: false, highPrecision, lastAnswer });
      if (prefixEval && prefixEval.ok) {
        pendingLeft = prefixEval.value;
      }
    }

    const computed = computePercent(currentStr, pendingLeft, pendingOp, highPrecision);
    const replacement = valueStringToAtoms(computed, highPrecision);
    const safeRepl = replacement.length > 0 ? replacement : ['0'];
    atoms.splice(span.start, span.end - span.start, ...safeRepl);
    return build(atoms, span.start + safeRepl.length, angleMode, highPrecision);
  }

  if (action.type === 'OPERATOR') {
    const nextOp = normalizeOperator(action.operator);
    if (!nextOp) return base;
    if (base.error && base.evaluated) return base;

    if (base.evaluated) {
      const startAtoms = valueStringToAtoms(base.display, highPrecision);
      const prefix = startAtoms.length > 0 ? startAtoms : ['0'];
      const nextAtoms = [...prefix, nextOp];
      return build(nextAtoms, nextAtoms.length, angleMode, highPrecision);
    }

    const atoms = [...base.atoms];
    if (atoms.length === 0) {
      if (nextOp === OPERATORS.SUB) {
        return build([OPERATORS.SUB], 1, angleMode, highPrecision);
      }
      return build(['0', nextOp], 2, angleMode, highPrecision);
    }

    const prev = base.cursor > 0 ? atoms[base.cursor - 1] : null;
    if (
      nextOp === OPERATORS.SUB &&
      (!prev || prev === '(' || isFuncToken(prev) || prev === OPERATORS.POW)
    ) {
      atoms.splice(base.cursor, 0, OPERATORS.SUB);
      return build(atoms, base.cursor + 1, angleMode, highPrecision);
    }

    if (prev && isOperatorToken(prev) && !(prev === OPERATORS.SUB && isUnaryMinusAt(atoms, base.cursor - 1))) {
      atoms[base.cursor - 1] = nextOp;
      return build(atoms, base.cursor, angleMode, highPrecision);
    }

    atoms.splice(base.cursor, 0, nextOp);
    return build(atoms, base.cursor + 1, angleMode, highPrecision);
  }

  if (action.type === 'EQUALS') {
    if (base.error && base.evaluated) return base;

    // Repeated "=" re-applies last trailing binary op & operand cleanly.
    if (base.evaluated && base.lastOperator !== null && base.lastOperand !== null) {
      const left = normalizeNumberString(base.display, highPrecision);
      const leftAtoms = valueStringToAtoms(left, highPrecision).length > 0 ? valueStringToAtoms(left, highPrecision) : ['0'];
      const rightAtoms = valueStringToAtoms(base.lastOperand, highPrecision).length > 0 ? valueStringToAtoms(base.lastOperand, highPrecision) : ['0'];
      const exprAtoms = [...leftAtoms, base.lastOperator, ...rightAtoms];
      const exprText = formatExpressionAtoms(exprAtoms);
      const res = evaluateBinary(left, base.lastOperator, base.lastOperand, highPrecision);

      if (res === ERROR_UNDEFINED) {
        return {
          ...createInitialState(angleMode, highPrecision, lastAnswer),
          atoms: exprAtoms,
          cursor: exprAtoms.length,
          display: ERROR_UNDEFINED,
          preview: ERROR_UNDEFINED,
          expression: `${exprText} =`,
          evaluated: true,
          error: true,
        };
      }

      return {
        atoms: exprAtoms,
        cursor: exprAtoms.length,
        angleMode,
        highPrecision,
        display: res,
        preview: res,
        expression: `${exprText} =`,
        evaluated: true,
        error: false,
        lastOperator: base.lastOperator,
        lastOperand: base.lastOperand,
        lastAnswer: res,
        pendingOperator: null,
        historyEntry: {
          expression: exprText,
          rawAtoms: exprAtoms,
          angleMode,
          result: formatDisplayNumber(res, { highPrecision }),
          rawResult: res,
        },
      };
    }

    // Trim trailing dangling operators before final evaluation.
    const cleanAtoms = [...base.atoms];
    while (cleanAtoms.length > 0 && isOperatorToken(cleanAtoms[cleanAtoms.length - 1])) {
      cleanAtoms.pop();
    }
    if (cleanAtoms.length === 0) return base;

    const evalResult = evaluateAtoms(cleanAtoms, { angleMode, requireOp: true, highPrecision, lastAnswer });
    if (!evalResult) return base;

    const exprText = formatExpressionAtoms(cleanAtoms);
    const trailing = detectTrailingBinary(cleanAtoms, highPrecision);

    if (!evalResult.ok) {
      return {
        ...createInitialState(angleMode, highPrecision, lastAnswer),
        atoms: cleanAtoms,
        cursor: cleanAtoms.length,
        display: ERROR_UNDEFINED,
        preview: ERROR_UNDEFINED,
        expression: `${exprText} =`,
        evaluated: true,
        error: true,
      };
    }

    const historyAtoms = resolveAnsAtoms(cleanAtoms, lastAnswer, highPrecision);
    const historyExpr = formatExpressionAtoms(historyAtoms);

    return {
      atoms: cleanAtoms,
      cursor: cleanAtoms.length,
      angleMode,
      highPrecision,
      display: evalResult.value,
      preview: evalResult.value,
      expression: `${exprText} =`,
      evaluated: true,
      error: false,
      lastOperator: trailing?.op ?? null,
      lastOperand: trailing?.operand ?? null,
      lastAnswer: evalResult.value,
      pendingOperator: null,
      historyEntry: {
        expression: historyExpr,
        rawAtoms: historyAtoms,
        angleMode,
        result: formatDisplayNumber(evalResult.value, { highPrecision }),
        rawResult: evalResult.value,
      },
    };
  }

  return base;
}

function lerpClamped(value, inMin, inMax, outMin, outMax) {
  const t = Math.max(0, Math.min(1, (value - inMin) / (inMax - inMin)));
  return outMin + (outMax - outMin) * t;
}

/**
 * Compute responsive single-line expression font size (px).
 */
export function computeExpressionFontSize(text, containerWidth = 360) {
  const len = Math.max(1, String(text || '0').length);
  const available = Math.max(240, containerWidth - 20);
  const maxForSize = available / (len * 0.63);
  const baseMax = lerpClamped(containerWidth, 400, 680, 42, 48);
  return Math.round(Math.max(20, Math.min(baseMax, maxForSize)) * 100) / 100;
}

/**
 * Compute responsive answer / readout font size (px) so long numbers fit at 360px.
 */
export function computeDisplayFontSize(text, containerWidth = 360) {
  const len = Math.max(1, String(text || '0').length);
  const available = Math.max(240, containerWidth - 20);
  const maxForSize = available / (len * 0.63);
  const baseMax = lerpClamped(containerWidth, 400, 680, 46, 52);
  return Math.round(Math.max(22, Math.min(baseMax, maxForSize)) * 100) / 100;
}
