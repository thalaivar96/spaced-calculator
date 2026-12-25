// Exact decimal arithmetic & real-time expression engine backed by BigInt.
// Zero eval(), zero raw IEEE-754 float artifacts (0.1 + 0.2 === "0.3").

export const OPERATORS = Object.freeze({
  ADD: '+',
  SUB: '−',
  MUL: '×',
  DIV: '÷',
});

export const ERROR_UNDEFINED = 'Undefined';
export const MAX_INPUT_DIGITS = 16;
export const MAX_RESULT_FRACTION = 12;
const DIV_PRECISION = 14;

export function normalizeOperator(op) {
  if (op === '+' || op === OPERATORS.ADD) return OPERATORS.ADD;
  if (op === '-' || op === OPERATORS.SUB) return OPERATORS.SUB;
  if (op === '*' || op === 'x' || op === 'X' || op === OPERATORS.MUL) return OPERATORS.MUL;
  if (op === '/' || op === OPERATORS.DIV) return OPERATORS.DIV;
  return null;
}

export function isOperatorToken(tok) {
  return (
    tok === OPERATORS.ADD ||
    tok === OPERATORS.SUB ||
    tok === OPERATORS.MUL ||
    tok === OPERATORS.DIV
  );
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

export function normalizeNumberString(raw) {
  if (raw === ERROR_UNDEFINED) return ERROR_UNDEFINED;
  return formatDecimal(parseDecimal(raw), MAX_RESULT_FRACTION);
}

export function decimalAdd(aStr, bStr) {
  const a = parseDecimal(aStr);
  const b = parseDecimal(bStr);
  const scale = Math.max(a.scale, b.scale);
  const aCoeff = a.coeff * 10n ** BigInt(scale - a.scale);
  const bCoeff = b.coeff * 10n ** BigInt(scale - b.scale);
  return formatDecimal({ coeff: aCoeff + bCoeff, scale }, MAX_RESULT_FRACTION);
}

export function decimalSub(aStr, bStr) {
  const a = parseDecimal(aStr);
  const b = parseDecimal(bStr);
  const scale = Math.max(a.scale, b.scale);
  const aCoeff = a.coeff * 10n ** BigInt(scale - a.scale);
  const bCoeff = b.coeff * 10n ** BigInt(scale - b.scale);
  return formatDecimal({ coeff: aCoeff - bCoeff, scale }, MAX_RESULT_FRACTION);
}

export function decimalMul(aStr, bStr) {
  const a = parseDecimal(aStr);
  const b = parseDecimal(bStr);
  return formatDecimal(
    { coeff: a.coeff * b.coeff, scale: a.scale + b.scale },
    MAX_RESULT_FRACTION
  );
}

export function decimalDiv(aStr, bStr) {
  const a = parseDecimal(aStr);
  const b = parseDecimal(bStr);
  if (b.coeff === 0n) return ERROR_UNDEFINED;
  if (a.coeff === 0n) return '0';

  const neg = (a.coeff < 0n) !== (b.coeff < 0n);
  const absA = a.coeff < 0n ? -a.coeff : a.coeff;
  const absB = b.coeff < 0n ? -b.coeff : b.coeff;

  const targetScale = DIV_PRECISION;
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

  return formatDecimal({ coeff: neg ? -q : q, scale: targetScale }, MAX_RESULT_FRACTION);
}

export function evaluateBinary(left, operator, right) {
  const op = normalizeOperator(operator);
  if (op === OPERATORS.ADD) return decimalAdd(left, right);
  if (op === OPERATORS.SUB) return decimalSub(left, right);
  if (op === OPERATORS.MUL) return decimalMul(left, right);
  if (op === OPERATORS.DIV) return decimalDiv(left, right);
  return normalizeNumberString(right);
}

export function negateValue(raw) {
  if (raw === ERROR_UNDEFINED) return '0';
  const s = String(raw);
  if (s === '0' || s === '0.' || s === '-0') return '0';
  if (s.startsWith('-')) return s.slice(1);
  return `-${s}`;
}

export function computePercent(current, pendingLeft, pendingOp) {
  if (current === ERROR_UNDEFINED) return '0';
  const ratio = decimalDiv(current, '100');
  if (
    pendingLeft !== null &&
    (pendingOp === OPERATORS.ADD || pendingOp === OPERATORS.SUB)
  ) {
    return decimalMul(pendingLeft, ratio);
  }
  return ratio;
}

/**
 * Evaluate an alternating array of numeric operands & operators using standard
 * arithmetic precedence (× and ÷ before + and −).
 * Returns { ok: true, value } | { ok: false, value: 'Undefined' } | null (if incomplete).
 */
export function evaluateTokens(tokens) {
  if (!Array.isArray(tokens) || tokens.length === 0) return null;

  // Ignore trailing dangling operator during live preview evaluation.
  const work = [...tokens];
  while (work.length > 0 && isOperatorToken(work[work.length - 1])) {
    work.pop();
  }
  if (work.length < 3 || work.length % 2 === 0) return null;

  // Pass 1: high precedence (×, ÷).
  const reduced = [normalizeNumberString(work[0])];
  for (let i = 1; i < work.length; i += 2) {
    const op = work[i];
    const right = normalizeNumberString(work[i + 1]);
    if (op === OPERATORS.MUL || op === OPERATORS.DIV) {
      const left = reduced.pop();
      const res = evaluateBinary(left, op, right);
      if (res === ERROR_UNDEFINED) return { ok: false, value: ERROR_UNDEFINED };
      reduced.push(res);
    } else {
      reduced.push(op, right);
    }
  }

  // Pass 2: low precedence (+, −).
  let acc = reduced[0];
  for (let i = 1; i < reduced.length; i += 2) {
    acc = evaluateBinary(acc, reduced[i], reduced[i + 1]);
  }
  return { ok: true, value: acc };
}

function countDigits(s) {
  return s.replace(/[^0-9]/g, '').length;
}

export function formatDisplayNumber(raw, { preserveTyping = false } = {}) {
  if (raw === ERROR_UNDEFINED) return ERROR_UNDEFINED;
  const str = String(raw ?? '0');
  if (!str) return '0';

  if (!preserveTyping) {
    const parsed = parseDecimal(str);
    if (parsed.coeff !== 0n) {
      const absDigits = (parsed.coeff < 0n ? -parsed.coeff : parsed.coeff).toString();
      const order = absDigits.length - 1 - parsed.scale;
      if (order >= 12 || order <= -10) {
        const neg = parsed.coeff < 0n ? '-' : '';
        const mantissaRaw =
          absDigits.length > 1 ? `${absDigits[0]}.${absDigits.slice(1, 8)}` : absDigits[0];
        const mantissa = mantissaRaw.includes('.')
          ? mantissaRaw.replace(/0+$/, '').replace(/\.$/, '')
          : mantissaRaw;
        const sign = order >= 0 ? '+' : '';
        return `${neg}${mantissa}e${sign}${order}`;
      }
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

export function formatExpressionTokens(tokens, { preserveLast = true } = {}) {
  if (!Array.isArray(tokens) || tokens.length === 0) return '0';
  return tokens
    .map((tok, idx) => {
      if (isOperatorToken(tok)) return tok;
      const isLast = idx === tokens.length - 1;
      const formatted = formatDisplayNumber(tok, { preserveTyping: preserveLast && isLast });
      // Wrap negative operands after an operator in parentheses for unambiguous reading.
      if (idx > 0 && tok.startsWith('-') && formatted.startsWith('−')) {
        return `(${formatted})`;
      }
      return formatted;
    })
    .join(' ');
}

function buildStateFromTokens(tokens, extras = {}) {
  const safeTokens = tokens.length > 0 ? tokens : ['0'];
  const evalResult = evaluateTokens(safeTokens);
  const hasBinary = safeTokens.length >= 3;
  const expression = formatExpressionTokens(safeTokens, { preserveLast: true });

  const last = safeTokens[safeTokens.length - 1];
  const lastOp = safeTokens.length >= 2 && isOperatorToken(last) ? last : null;

  return {
    tokens: safeTokens,
    display: hasBinary && evalResult ? evalResult.value : safeTokens[safeTokens.length - 1],
    preview: evalResult ? evalResult.value : '',
    expression,
    evaluated: false,
    error: Boolean(evalResult && !evalResult.ok),
    lastOperator: extras.lastOperator ?? null,
    lastOperand: extras.lastOperand ?? null,
    pendingOperator: lastOp,
    historyEntry: null,
  };
}

export function createInitialState() {
  return {
    tokens: ['0'],
    display: '0',
    preview: '',
    expression: '0',
    evaluated: false,
    error: false,
    lastOperator: null,
    lastOperand: null,
    pendingOperator: null,
    historyEntry: null,
  };
}

/**
 * Pure real-time expression calculator reducer.
 * - `expression` holds the live single-line expression as typed.
 * - `preview` updates live on every digit/operator/backspace/percent/negate change.
 * - Pressing EQUALS commits `historyEntry`, promotes result to `display`, and marks `evaluated: true`.
 */
export function reduceCalculator(prevState, action) {
  const base = { ...prevState, historyEntry: null };

  if (action.type === 'CLEAR') {
    return createInitialState();
  }

  if (action.type === 'LOAD_VALUE') {
    const val = normalizeNumberString(action.value);
    if (val === ERROR_UNDEFINED) return createInitialState();
    return {
      tokens: [val],
      display: val,
      preview: formatDisplayNumber(val),
      expression: action.expression || formatDisplayNumber(val),
      evaluated: true,
      error: false,
      lastOperator: null,
      lastOperand: null,
      pendingOperator: null,
      historyEntry: null,
    };
  }

  if (action.type === 'DIGIT') {
    const digit = String(action.digit);
    if (!/^[0-9]$/.test(digit)) return base;

    if (base.evaluated || (base.error && base.tokens.length <= 1)) {
      return buildStateFromTokens([digit]);
    }

    const tokens = [...base.tokens];
    const last = tokens[tokens.length - 1];

    if (isOperatorToken(last)) {
      tokens.push(digit);
      return buildStateFromTokens(tokens);
    }

    if (last === '0') {
      tokens[tokens.length - 1] = digit;
    } else if (last === '-0') {
      tokens[tokens.length - 1] = `-${digit}`;
    } else if (countDigits(last) < MAX_INPUT_DIGITS) {
      tokens[tokens.length - 1] = `${last}${digit}`;
    } else {
      return base;
    }
    return buildStateFromTokens(tokens);
  }

  if (action.type === 'DECIMAL') {
    if (base.evaluated) {
      return buildStateFromTokens(['0.']);
    }
    const tokens = [...base.tokens];
    const last = tokens[tokens.length - 1];

    if (isOperatorToken(last)) {
      tokens.push('0.');
      return buildStateFromTokens(tokens);
    }
    if (last.includes('.')) return base;
    tokens[tokens.length - 1] = `${last}.`;
    return buildStateFromTokens(tokens);
  }

  if (action.type === 'BACKSPACE') {
    if (base.evaluated) {
      return createInitialState();
    }
    const tokens = [...base.tokens];
    const last = tokens[tokens.length - 1];

    if (isOperatorToken(last)) {
      tokens.pop();
      return buildStateFromTokens(tokens);
    }

    if (last.length <= 1 || (last.length === 2 && last.startsWith('-'))) {
      if (tokens.length === 1) {
        return createInitialState();
      }
      tokens.pop();
      return buildStateFromTokens(tokens);
    }

    tokens[tokens.length - 1] = last.slice(0, -1);
    return buildStateFromTokens(tokens);
  }

  if (action.type === 'NEGATE') {
    if (base.error && base.evaluated) {
      return createInitialState();
    }
    if (base.evaluated) {
      const next = negateValue(base.display);
      return buildStateFromTokens([next]);
    }
    const tokens = [...base.tokens];
    const last = tokens[tokens.length - 1];
    if (isOperatorToken(last)) return base;
    tokens[tokens.length - 1] = negateValue(last);
    return buildStateFromTokens(tokens);
  }

  if (action.type === 'PERCENT') {
    if (base.error && base.evaluated) {
      return createInitialState();
    }
    if (base.evaluated) {
      const next = computePercent(base.display, null, null);
      return buildStateFromTokens([next]);
    }
    const tokens = [...base.tokens];
    const last = tokens[tokens.length - 1];
    if (isOperatorToken(last)) return base;

    let pendingLeft = null;
    let pendingOp = null;
    if (tokens.length >= 3) {
      pendingOp = tokens[tokens.length - 2];
      const prefix = evaluateTokens(tokens.slice(0, -2));
      if (prefix && prefix.ok) {
        pendingLeft = prefix.value;
      } else if (tokens.length === 3) {
        pendingLeft = normalizeNumberString(tokens[0]);
      }
    }

    tokens[tokens.length - 1] = computePercent(last, pendingLeft, pendingOp);
    return buildStateFromTokens(tokens);
  }

  if (action.type === 'OPERATOR') {
    const nextOp = normalizeOperator(action.operator);
    if (!nextOp) return base;
    if (base.error && base.evaluated) return base;

    if (base.evaluated) {
      return buildStateFromTokens([normalizeNumberString(base.display), nextOp]);
    }

    const tokens = [...base.tokens];
    const last = tokens[tokens.length - 1];

    // Operator swap when user hits another operator consecutively.
    if (isOperatorToken(last)) {
      tokens[tokens.length - 1] = nextOp;
      return buildStateFromTokens(tokens);
    }

    // Normalize trailing dot / zeros on committed operand before adding operator.
    tokens[tokens.length - 1] = normalizeNumberString(last);
    tokens.push(nextOp);
    return buildStateFromTokens(tokens);
  }

  if (action.type === 'EQUALS') {
    if (base.error && base.evaluated) return base;

    // Repeated "=" re-applies last operator & operand cleanly.
    if (base.evaluated && base.lastOperator !== null && base.lastOperand !== null) {
      const left = normalizeNumberString(base.display);
      const exprTokens = [left, base.lastOperator, base.lastOperand];
      const exprText = formatExpressionTokens(exprTokens, { preserveLast: false });
      const res = evaluateBinary(left, base.lastOperator, base.lastOperand);

      if (res === ERROR_UNDEFINED) {
        return {
          ...createInitialState(),
          tokens: [ERROR_UNDEFINED],
          display: ERROR_UNDEFINED,
          preview: ERROR_UNDEFINED,
          expression: `${exprText} =`,
          evaluated: true,
          error: true,
        };
      }

      return {
        tokens: [res],
        display: res,
        preview: res,
        expression: `${exprText} =`,
        evaluated: true,
        error: false,
        lastOperator: base.lastOperator,
        lastOperand: base.lastOperand,
        pendingOperator: null,
        historyEntry: {
          expression: exprText,
          result: formatDisplayNumber(res),
          rawResult: res,
        },
      };
    }

    // Strip any trailing dangling operator when evaluating.
    const cleanTokens = [...base.tokens];
    while (cleanTokens.length > 0 && isOperatorToken(cleanTokens[cleanTokens.length - 1])) {
      cleanTokens.pop();
    }
    if (cleanTokens.length < 3) return base;

    const normalizedTokens = cleanTokens.map((t) =>
      isOperatorToken(t) ? t : normalizeNumberString(t)
    );
    const exprText = formatExpressionTokens(normalizedTokens, { preserveLast: false });
    const result = evaluateTokens(normalizedTokens);
    if (!result) return base;

    const lastOp = normalizedTokens[normalizedTokens.length - 2];
    const lastOperand = normalizedTokens[normalizedTokens.length - 1];

    if (!result.ok) {
      return {
        ...createInitialState(),
        tokens: [ERROR_UNDEFINED],
        display: ERROR_UNDEFINED,
        preview: ERROR_UNDEFINED,
        expression: `${exprText} =`,
        evaluated: true,
        error: true,
      };
    }

    return {
      tokens: [result.value],
      display: result.value,
      preview: result.value,
      expression: `${exprText} =`,
      evaluated: true,
      error: false,
      lastOperator: lastOp,
      lastOperand,
      pendingOperator: null,
      historyEntry: {
        expression: exprText,
        result: formatDisplayNumber(result.value),
        rawResult: result.value,
      },
    };
  }

  return base;
}

/**
 * Compute responsive single-line expression font size (px).
 */
export function computeExpressionFontSize(text, containerWidth = 360) {
  const len = Math.max(1, String(text || '0').length);
  const available = Math.max(240, containerWidth - 20);
  const maxForSize = available / (len * 0.63);
  const baseMax = containerWidth >= 420 ? 48 : 42;
  return Math.round(Math.max(20, Math.min(baseMax, maxForSize)));
}

/**
 * Compute responsive answer / readout font size (px) so long numbers fit at 360px.
 */
export function computeDisplayFontSize(text, containerWidth = 360) {
  const len = Math.max(1, String(text || '0').length);
  const available = Math.max(240, containerWidth - 20);
  const maxForSize = available / (len * 0.63);
  const baseMax = containerWidth >= 420 ? 52 : 46;
  return Math.round(Math.max(22, Math.min(baseMax, maxForSize)));
}
