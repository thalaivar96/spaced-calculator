// Exact decimal arithmetic engine backed by BigInt.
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

/**
 * Normalize an ASCII operator symbol to display operator token.
 */
export function normalizeOperator(op) {
  if (op === '+' || op === OPERATORS.ADD) return OPERATORS.ADD;
  if (op === '-' || op === OPERATORS.SUB) return OPERATORS.SUB;
  if (op === '*' || op === 'x' || op === 'X' || op === OPERATORS.MUL) return OPERATORS.MUL;
  if (op === '/' || op === OPERATORS.DIV) return OPERATORS.DIV;
  return null;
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

/**
 * Convert { coeff: BigInt, scale: number } into a normalized plain decimal string.
 */
function formatDecimal({ coeff, scale }, maxFraction = MAX_RESULT_FRACTION) {
  if (coeff === 0n) return '0';

  const neg = coeff < 0n;
  let absCoeff = neg ? -coeff : coeff;
  let s = scale;

  // Round half away from zero when fractional digits exceed maxFraction.
  if (s > maxFraction) {
    const drop = s - maxFraction;
    const factor = 10n ** BigInt(drop);
    const half = factor / 2n;
    absCoeff = (absCoeff + half) / factor;
    s = maxFraction;
  }

  if (absCoeff === 0n) return '0';

  // Trim trailing fractional zeros.
  while (s > 0 && absCoeff % 10n === 0n) {
    absCoeff /= 10n;
    s -= 1;
  }

  let digits = absCoeff.toString();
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

/**
 * Strip trailing zeros / trailing dot from a plain decimal string.
 */
export function normalizeNumberString(raw) {
  if (raw === ERROR_UNDEFINED) return ERROR_UNDEFINED;
  const parsed = parseDecimal(raw);
  return formatDecimal(parsed, MAX_RESULT_FRACTION);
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

  // Target extra fractional digits so division rounds accurately.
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
  // Round half away from zero.
  if (rem * 2n >= denominator) {
    q += 1n;
  }

  const coeff = neg ? -q : q;
  return formatDecimal({ coeff, scale: targetScale }, MAX_RESULT_FRACTION);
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
 * Count visible significant numeric characters (ignoring sign and decimal dot).
 */
function countDigits(s) {
  return s.replace(/[^0-9]/g, '').length;
}

/**
 * Format a numeric value string for display in Space Mono.
 * Preserves trailing decimal point and fractional zeros during active typing.
 */
export function formatDisplayNumber(raw, { preserveTyping = false } = {}) {
  if (raw === ERROR_UNDEFINED) return ERROR_UNDEFINED;
  const str = String(raw ?? '0');
  if (!str) return '0';

  if (!preserveTyping) {
    // Switch very large or tiny non-zero results to compact scientific notation.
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

  const signOut = neg && !(intSafe === '0' && (!fracRaw || /^0*$/.test(fracRaw)) && !preserveTyping)
    ? '−'
    : '';

  if (fracRaw === null) {
    return `${signOut}${intGrouped}`;
  }
  return `${signOut}${intGrouped}.${fracRaw}`;
}

export function createInitialState() {
  return {
    display: '0',
    expression: '',
    leftOperand: null,
    operator: null,
    lastOperator: null,
    lastOperand: null,
    overwrite: true,
    error: false,
    historyEntry: null,
  };
}

/**
 * Pure calculator state reducer.
 * Emits `state.historyEntry = { expression, result }` only when EQUALS succeeds.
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
      ...createInitialState(),
      display: val,
      expression: action.expression || '',
      overwrite: true,
    };
  }

  if (action.type === 'DIGIT') {
    const digit = String(action.digit);
    if (!/^[0-9]$/.test(digit)) return base;

    if (base.error || base.overwrite) {
      return {
        ...base,
        display: digit,
        expression: base.error ? '' : base.expression,
        leftOperand: base.error ? null : base.leftOperand,
        operator: base.error ? null : base.operator,
        lastOperator: base.error ? null : base.lastOperator,
        lastOperand: base.error ? null : base.lastOperand,
        overwrite: false,
        error: false,
      };
    }

    if (base.display === '0') {
      return { ...base, display: digit };
    }
    if (base.display === '-0') {
      return { ...base, display: `-${digit}` };
    }
    if (countDigits(base.display) >= MAX_INPUT_DIGITS) {
      return base;
    }
    return { ...base, display: `${base.display}${digit}` };
  }

  if (action.type === 'DECIMAL') {
    if (base.error || base.overwrite) {
      return {
        ...base,
        display: '0.',
        expression: base.error ? '' : base.expression,
        leftOperand: base.error ? null : base.leftOperand,
        operator: base.error ? null : base.operator,
        overwrite: false,
        error: false,
      };
    }
    if (base.display.includes('.')) {
      return base;
    }
    return { ...base, display: `${base.display}.` };
  }

  if (action.type === 'BACKSPACE') {
    if (base.error) {
      return createInitialState();
    }
    if (base.overwrite) {
      return base;
    }
    if (base.display.length <= 1 || (base.display.length === 2 && base.display.startsWith('-'))) {
      return { ...base, display: '0', overwrite: true };
    }
    return { ...base, display: base.display.slice(0, -1) };
  }

  if (action.type === 'NEGATE') {
    if (base.error) {
      return createInitialState();
    }
    const next = negateValue(base.display);
    // Keep expression synced if editing after an "=" result.
    if (base.overwrite && base.operator === null) {
      return {
        ...base,
        display: next,
        expression: '',
        lastOperator: null,
        lastOperand: null,
      };
    }
    return { ...base, display: next };
  }

  if (action.type === 'PERCENT') {
    if (base.error) {
      return createInitialState();
    }
    const next = computePercent(base.display, base.leftOperand, base.operator);
    return {
      ...base,
      display: next,
      overwrite: true,
    };
  }

  if (action.type === 'OPERATOR') {
    const nextOp = normalizeOperator(action.operator);
    if (!nextOp) return base;
    if (base.error) {
      return base;
    }

    const currentNormalized = normalizeNumberString(base.display);

    // Operator swap when an operator is already pending and user hasn't typed a new operand.
    if (base.operator !== null && base.leftOperand !== null && base.overwrite) {
      return {
        ...base,
        operator: nextOp,
        expression: `${formatDisplayNumber(base.leftOperand)} ${nextOp}`,
      };
    }

    // Immediate chaining evaluation (e.g., 2 + 3 × -> evaluates 2 + 3 = 5, queues ×).
    if (base.operator !== null && base.leftOperand !== null && !base.overwrite) {
      const result = evaluateBinary(base.leftOperand, base.operator, currentNormalized);
      if (result === ERROR_UNDEFINED) {
        return {
          ...createInitialState(),
          display: ERROR_UNDEFINED,
          expression: `${formatDisplayNumber(base.leftOperand)} ${base.operator} ${formatDisplayNumber(currentNormalized)}`,
          error: true,
          overwrite: true,
        };
      }
      return {
        ...base,
        display: result,
        leftOperand: result,
        operator: nextOp,
        expression: `${formatDisplayNumber(result)} ${nextOp}`,
        lastOperator: null,
        lastOperand: null,
        overwrite: true,
      };
    }

    // Starting a new binary operation.
    return {
      ...base,
      display: currentNormalized,
      leftOperand: currentNormalized,
      operator: nextOp,
      expression: `${formatDisplayNumber(currentNormalized)} ${nextOp}`,
      lastOperator: null,
      lastOperand: null,
      overwrite: true,
    };
  }

  if (action.type === 'EQUALS') {
    if (base.error) {
      return base;
    }

    // Case 1: Active pending binary operation.
    if (base.operator !== null && base.leftOperand !== null) {
      const right = normalizeNumberString(base.display);
      const result = evaluateBinary(base.leftOperand, base.operator, right);
      const expr = `${formatDisplayNumber(base.leftOperand)} ${base.operator} ${formatDisplayNumber(right)}`;

      if (result === ERROR_UNDEFINED) {
        return {
          ...createInitialState(),
          display: ERROR_UNDEFINED,
          expression: `${expr} =`,
          error: true,
          overwrite: true,
        };
      }

      return {
        ...base,
        display: result,
        expression: `${expr} =`,
        leftOperand: null,
        operator: null,
        lastOperator: base.operator,
        lastOperand: right,
        overwrite: true,
        error: false,
        historyEntry: {
          expression: expr,
          result: formatDisplayNumber(result),
          rawResult: result,
        },
      };
    }

    // Case 2: Repeated "=" re-applies last operator & right operand.
    if (base.lastOperator !== null && base.lastOperand !== null) {
      const left = normalizeNumberString(base.display);
      const result = evaluateBinary(left, base.lastOperator, base.lastOperand);
      const expr = `${formatDisplayNumber(left)} ${base.lastOperator} ${formatDisplayNumber(base.lastOperand)}`;

      if (result === ERROR_UNDEFINED) {
        return {
          ...createInitialState(),
          display: ERROR_UNDEFINED,
          expression: `${expr} =`,
          error: true,
          overwrite: true,
        };
      }

      return {
        ...base,
        display: result,
        expression: `${expr} =`,
        overwrite: true,
        error: false,
        historyEntry: {
          expression: expr,
          result: formatDisplayNumber(result),
          rawResult: result,
        },
      };
    }

    return base;
  }

  return base;
}

/**
 * Compute responsive readout font size (px) so long numbers fit cleanly at 360px.
 */
export function computeDisplayFontSize(text, containerWidth = 360) {
  const len = Math.max(1, String(text || '0').length);
  const available = Math.max(240, containerWidth - 40);
  // Space Mono average glyph width is ~0.60em; keep modest breathing room.
  const maxForSize = available / (len * 0.63);
  const baseMax = containerWidth >= 420 ? 60 : 54;
  return Math.round(Math.max(22, Math.min(baseMax, maxForSize)));
}
