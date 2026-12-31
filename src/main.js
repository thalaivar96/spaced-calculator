// SPACED / CALCULATOR — Vanilla DOM application built on @spaced/core.
import './styles.css';
import { clearSession, readSession } from '@spaced/core/auth/client';
import { createAuthView } from '@spaced/core/auth/view';
import { formatSpacedTimestamp } from '@spaced/core/format';
import { iconBackspace, iconClose, iconHistory, iconSettings } from '@spaced/core/icons';
import {
  detectIOS,
  detectStandalone,
  registerServiceWorker,
  watchInstallPrompt,
} from '@spaced/core/pwa';
import { INFINITY_MODES, mountInfinitySpace } from '@spaced/core/infinity-space';
import { createHashRouter } from '@spaced/core/router';
import { buildBrandMark, createAboutContent, createAppShell, mountSplash } from '@spaced/core/shell';
import { applyTheme, readTheme } from '@spaced/core/theme';
import { showToast } from '@spaced/core/toast';
import {
  createHistoryEntry,
  fetchSyncPrefFromRtdb,
  hydrateStorage,
  normalizeHistoryList,
  pushHistoryToFirestore,
  pushSyncPrefToRtdb,
  syncHistoryFromFirestore,
  writeStoredHighPrecision,
  writeStoredHistory,
  writeStoredInfinityApp,
  writeStoredSyncPref,
} from './history.js';
import {
  buildExpressionSegments,
  computeDisplayFontSize,
  computeExpressionFontSize,
  createInitialState,
  formatDisplayNumber,
  parsePastedExpression,
  reduceCalculator,
} from './math.js';

const APP_VERSION = 'v1.0.0';
const APP_LAUNCH_DATE = '25/12/2026';
const SOURCE_URL = 'https://github.com/thalaivar96/spaced-calculator';
const SPLASH_DURATION_MS = 500;

const appEl = document.getElementById('app');
const splashEl = document.getElementById('splash');
const toastRegionEl = document.getElementById('toast-region');

// Application state
const state = {
  theme: applyTheme(readTheme()),
  session: readSession(),
  route: 'calc',
  highPrecision: false,
  infinityApp: false,
  calc: createInitialState('DEG', false),
  history: [],
  syncHistory: false,
  syncPrefBusy: false,
  historySyncError: '',
  sciOpen: false,
  sciSecond: false,
  deferredInstallPrompt: null,
  isStandalone: detectStandalone(),
  isIOS: detectIOS(),
  showIOSGuide: false,
};

// Hydration guards so actions taken before IndexedDB opens are never clobbered.
let storageHydrated = false;
let historyDirty = false;
let historyClearedBeforeHydration = false;
let syncPrefDirty = false;
let hpDirty = false;
let infinityAppDirty = false;
let hydrationPromise = null;

function setHistoryState(items, { isClear = false } = {}) {
  const normalized = normalizeHistoryList(items);
  state.history = normalized;
  if (!storageHydrated) {
    historyDirty = true;
    if (isClear) historyClearedBeforeHydration = true;
  }
  writeStoredHistory(normalized).catch(() => {});
  return normalized;
}

function setSyncPrefState(enabled) {
  const next = Boolean(enabled);
  state.syncHistory = next;
  if (!storageHydrated) {
    syncPrefDirty = true;
  }
  writeStoredSyncPref(next).catch(() => {});
  return next;
}

function setHighPrecisionState(enabled) {
  const next = Boolean(enabled);
  state.highPrecision = next;
  if (!storageHydrated) {
    hpDirty = true;
  }
  writeStoredHighPrecision(next).catch(() => {});
  return next;
}

function setInfinityAppState(enabled) {
  const next = Boolean(enabled);
  state.infinityApp = next;
  if (!storageHydrated) {
    infinityAppDirty = true;
  }
  writeStoredInfinityApp(next).catch(() => {});
  return next;
}

let undoSnapshot = null;
let readoutResizeObserver = null;
let displayReadoutRef = null;
let displayAreaRef = null;
let displayExprRef = null;
let angleBadgeRef = null;
let hpBadgeRef = null;
let sciCollapseRef = null;
let sciGridRef = null;
let calcShellRef = null;
let lastRenderedRoute = null;
let infinityInstance = null;
let infinityHostEl = null;
let keypadButtons = new Map();
let sciButtons = new Map();

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function clearChildren(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

// Always start on the calculator home page when the app opens or reloads.
if (window.location.hash && window.location.hash !== '#/') {
  history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/`);
}

const router = createHashRouter({
  routes: ['calc', 'history', 'about'],
  defaultRoute: 'calc',
  enableEscapeBack: false,
  onChange: (nextRoute) => {
    state.route = nextRoute;
    render();
    onRouteEntered(nextRoute);
  },
});

function onRouteEntered(route) {
  if (!state.session) return;
  if (route === 'history') {
    if (state.syncHistory) {
      triggerHistorySync({ showErrorNote: true });
    } else {
      state.historySyncError = '';
    }
  } else if (route === 'about') {
    refreshSyncPrefFromRtdb();
  }
}

function navigate(route) {
  router.navigate(route, { force: true });
}

// =====================================================================
// Clipboard copy for main readout
// =====================================================================
async function copyReadoutValue() {
  const raw = state.calc.error
    ? state.calc.display
    : formatDisplayNumber(state.calc.display, {
        preserveTyping: !state.calc.evaluated && !state.calc.preview,
        highPrecision: state.highPrecision,
      });

  if (!raw) return;
  const plain = raw.replaceAll('−', '-');

  let copied = false;
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(plain);
      copied = true;
    } catch {
      copied = false;
    }
  }

  if (!copied) {
    try {
      const area = document.createElement('textarea');
      area.value = plain;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      copied = document.execCommand('copy');
      document.body.removeChild(area);
    } catch {
      copied = false;
    }
  }

  showToast(copied ? 'Copied' : 'Copy failed', { regionEl: toastRegionEl });
}

// =====================================================================
// Calculator Display Update & Dynamic Font Shrink
// =====================================================================
function updateReadoutFontSize() {
  if (!displayReadoutRef || !displayExprRef || !displayAreaRef) return;
  const width = displayAreaRef.clientWidth || Math.min(window.innerWidth - 24, 408);

  const isShort = window.innerHeight <= 520;

  const exprText = displayExprRef.textContent || '0';
  if (state.calc.evaluated) {
    displayExprRef.style.fontSize = '';
  } else {
    const rawExprSize = computeExpressionFontSize(exprText, width);
    const exprSize = isShort ? Math.min(rawExprSize, 28) : rawExprSize;
    displayExprRef.style.fontSize = `${exprSize}px`;
  }

  const readoutText = displayReadoutRef.textContent || '';
  const isHpLong = displayReadoutRef.classList.contains('is-hp-long');
  if (isHpLong) {
    const hpSize = state.calc.evaluated ? (isShort ? 14 : 18) : (isShort ? 13 : 15);
    displayReadoutRef.style.fontSize = `${hpSize}px`;
  } else if (state.calc.evaluated) {
    const rawSize = computeDisplayFontSize(readoutText || '0', width);
    const size = isShort ? Math.min(rawSize, 32) : rawSize;
    displayReadoutRef.style.fontSize = `${size}px`;
  } else if (readoutText) {
    const t = Math.max(0, Math.min(1, (width - 400) / 280));
    const maxPreview = isShort ? 22 : 28 + 4 * t;
    const minPreview = 16;
    const available = Math.max(240, width - 20);
    const previewSize =
      Math.round(
        Math.max(minPreview, Math.min(maxPreview, available / (Math.max(1, readoutText.length) * 0.63))) * 100
      ) / 100;
    displayReadoutRef.style.fontSize = `${previewSize}px`;
  } else {
    displayReadoutRef.style.fontSize = '';
  }
}

function renderExpressionTokensDOM() {
  if (!displayExprRef) return;
  clearChildren(displayExprRef);

  const atoms = state.calc.atoms || [];
  const isEval = state.calc.evaluated;

  if (atoms.length === 0) {
    displayExprRef.appendChild(el('span', 'expr-placeholder', '0'));
    return;
  }

  const segments = buildExpressionSegments(atoms, { spaced: false });
  const caretPos = Math.max(0, Math.min(atoms.length, state.calc.cursor));

  const appendCaret = () => {
    const caret = el('span', 'expr-caret');
    caret.setAttribute('aria-hidden', 'true');
    displayExprRef.appendChild(caret);
  };

  for (let i = 0; i < segments.length; i += 1) {
    if (!isEval && i === caretPos) {
      appendCaret();
    }
    const seg = segments[i];
    const span = el('span', `expr-tok expr-${seg.kind}`, seg.text);
    span.dataset.pos = String(seg.atomIndex);
    displayExprRef.appendChild(span);
  }

  if (!isEval && caretPos === segments.length) {
    appendCaret();
  }

  if (isEval) {
    displayExprRef.appendChild(el('span', 'expr-eq', '='));
  }
}

function resolveCursorFromClick(e) {
  if (!displayExprRef) return state.calc.atoms.length;
  const atoms = state.calc.atoms || [];
  if (atoms.length === 0) return 0;

  const tokEls = Array.from(displayExprRef.querySelectorAll('.expr-tok'));
  if (tokEls.length === 0) return 0;

  const clickX = e.clientX;
  for (let i = 0; i < tokEls.length; i += 1) {
    const rect = tokEls[i].getBoundingClientRect();
    const mid = rect.left + rect.width / 2;
    if (clickX < mid) {
      return Number(tokEls[i].dataset.pos);
    }
  }
  return atoms.length;
}

const SCI_SPECS = [
  { id: '2ND', area: 'second', label: '2ND', aria: 'Second functions', isToggle: true },
  { id: 'sin', area: 'sin', label: 'sin', label2: 'sin⁻¹', aria: 'Sine', aria2: 'Inverse sine', insert: ['sin('], insert2: ['sin⁻¹('] },
  { id: 'cos', area: 'cos', label: 'cos', label2: 'cos⁻¹', aria: 'Cosine', aria2: 'Inverse cosine', insert: ['cos('], insert2: ['cos⁻¹('] },
  { id: 'tan', area: 'tan', label: 'tan', label2: 'tan⁻¹', aria: 'Tangent', aria2: 'Inverse tangent', insert: ['tan('], insert2: ['tan⁻¹('] },
  { id: 'DEG', area: 'deg', label: 'DEG', aria: 'Toggle degrees or radians', isAngle: true },
  { id: 'ln', area: 'ln', label: 'ln', label2: 'eˣ', aria: 'Natural log', aria2: 'e to the power', insert: ['ln('], insert2: ['e', '^', '('] },
  { id: 'log', area: 'log', label: 'log', label2: '10ˣ', aria: 'Base 10 log', aria2: '10 to the power', insert: ['log('], insert2: ['1', '0', '^', '('] },
  { id: 'sqrt', area: 'sqrt', label: '√', label2: 'x²', aria: 'Square root', aria2: 'Square', insert: ['√('], insert2: ['^', '2'] },
  { id: 'pow', area: 'pow', label: '^', aria: 'Power', insert: ['^'] },
  { id: 'fact', area: 'fact', label: '!', aria: 'Factorial', insert: ['!'] },
  { id: 'lparen', area: 'lparen', label: '(', aria: 'Open parenthesis', paren: '(' },
  { id: 'rparen', area: 'rparen', label: ')', aria: 'Close parenthesis', paren: ')' },
  { id: 'pi', area: 'pi', label: 'π', aria: 'Pi', insert: ['π'] },
  { id: 'e', area: 'e', label: 'e', aria: 'Euler number e', insert: ['e'] },
  { id: 'inv', area: 'inv', label: '1/x', label2: '|x|', aria: 'Reciprocal', aria2: 'Absolute value', special: 'RECIPROCAL', insert2: ['abs('] },
];

function updateSciButtonsDOM() {
  const mode = state.calc.angleMode || 'DEG';
  if (angleBadgeRef) {
    angleBadgeRef.textContent = mode;
    angleBadgeRef.setAttribute('aria-label', `Angle mode ${mode}, tap to switch`);
  }
  for (const spec of SCI_SPECS) {
    const btn = sciButtons.get(spec.id);
    if (!btn) continue;
    if (spec.isToggle) {
      btn.classList.toggle('is-active', state.sciSecond);
      btn.setAttribute('aria-pressed', String(state.sciSecond));
    } else if (spec.isAngle) {
      btn.textContent = mode;
      btn.setAttribute('aria-label', `Angle mode ${mode}, tap to switch`);
    } else if (spec.label2) {
      const useSecond = state.sciSecond;
      btn.textContent = useSecond ? spec.label2 : spec.label;
      btn.setAttribute('aria-label', useSecond ? spec.aria2 : spec.aria);
    }
  }
}

function updateCalcDisplayDOM() {
  if (!displayReadoutRef || !displayExprRef) return;

  const prevScrollLeft = displayExprRef.scrollLeft;
  renderExpressionTokensDOM();
  displayExprRef.classList.toggle('is-evaluated', state.calc.evaluated);

  const showPreview = state.calc.evaluated
    ? state.calc.display
    : state.calc.preview;

  const formattedAnswer = !showPreview
    ? ''
    : state.calc.error
      ? showPreview
      : formatDisplayNumber(showPreview, { preserveTyping: false, highPrecision: state.highPrecision });

  displayReadoutRef.textContent = formattedAnswer;
  displayReadoutRef.classList.toggle('is-preview', !state.calc.evaluated);
  displayReadoutRef.classList.toggle('is-evaluated', state.calc.evaluated);
  displayReadoutRef.classList.toggle('is-error', state.calc.error);
  displayReadoutRef.classList.toggle(
    'is-hp-long',
    Boolean(state.highPrecision && !state.calc.error && formattedAnswer.length > 20),
  );

  for (const [op, btn] of keypadButtons.entries()) {
    if (op.startsWith('op:')) {
      const symbol = op.slice(3);
      btn.classList.toggle(
        'is-active',
        !state.calc.evaluated && state.calc.pendingOperator === symbol
      );
    }
  }

  updateSciButtonsDOM();
  updateReadoutFontSize();

  // Keep cursor visible on single-line horizontal scroll without losing user pan offset.
  if (state.calc.evaluated || state.calc.cursor >= (state.calc.atoms?.length || 0)) {
    displayExprRef.scrollLeft = displayExprRef.scrollWidth;
  } else {
    displayExprRef.scrollLeft = prevScrollLeft;
    const caret = displayExprRef.querySelector('.expr-caret');
    if (caret && typeof caret.scrollIntoView === 'function') {
      caret.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }
}

function dispatchCalc(action) {
  const next = reduceCalculator(state.calc, action);
  state.calc = next;

  if (next.historyEntry) {
    const item = createHistoryEntry(next.historyEntry);
    setHistoryState([item, ...state.history]);
    if (state.session && state.syncHistory) {
      pushHistoryToFirestore(state.session.username, state.history).catch(() => {});
    }
  }

  updateCalcDisplayDOM();
}

function flashKey(keyId) {
  const btn = keypadButtons.get(keyId);
  if (!btn) return;
  btn.classList.add('is-pressed');
  setTimeout(() => btn.classList.remove('is-pressed'), 95);
}

// =====================================================================
// Calculator View (#/)
// =====================================================================
function renderCalcView() {
  const shell = el('div', `shell calc-shell${state.sciOpen ? ' is-sci-open' : ''}`);
  calcShellRef = shell;

  // Top Header
  const header = el('header', 'top-header');
  const left = el('div', 'header-left');
  left.appendChild(buildBrandMark('CALCULATOR'));
  header.appendChild(left);

  const actions = el('div', 'header-actions');
  const historyBtn = el('button', 'icon-btn');
  historyBtn.type = 'button';
  historyBtn.setAttribute('aria-label', 'History');
  historyBtn.title = 'HISTORY';
  historyBtn.appendChild(iconHistory());
  historyBtn.addEventListener('click', () => navigate('history'));
  actions.appendChild(historyBtn);

  const aboutBtn = el('button', 'icon-btn');
  aboutBtn.type = 'button';
  aboutBtn.setAttribute('aria-label', 'Settings and About');
  aboutBtn.title = 'ABOUT';
  aboutBtn.appendChild(iconSettings());
  aboutBtn.addEventListener('click', () => navigate('about'));
  actions.appendChild(aboutBtn);

  header.appendChild(actions);
  shell.appendChild(header);

  // Main Calculator Canvas
  const main = el('main', 'calc-main');

  // Airy Display Area
  const displayArea = el('section', 'display-area');
  displayArea.setAttribute('aria-label', 'Calculator display');
  displayAreaRef = displayArea;

  // Subtle top-left badges: clickable DEG/RAD and clickable HP (40-digit high precision)
  const displayBadges = el('div', 'display-badges');
  const angleBadge = el('button', 'angle-badge mono', state.calc.angleMode || 'DEG');
  angleBadge.type = 'button';
  angleBadge.setAttribute('data-testid', 'angle-badge');
  angleBadge.addEventListener('click', (e) => {
    if (e.detail > 0) e.currentTarget.blur();
    dispatchCalc({ type: 'TOGGLE_ANGLE_MODE' });
  });
  angleBadgeRef = angleBadge;
  displayBadges.appendChild(angleBadge);

  const hpBadge = el('button', `hp-badge mono${state.highPrecision ? ' is-active' : ''}`, 'HP');
  hpBadge.type = 'button';
  hpBadge.setAttribute('data-testid', 'hp-badge');
  hpBadge.setAttribute('aria-pressed', String(state.highPrecision));
  hpBadge.setAttribute(
    'aria-label',
    state.highPrecision
      ? 'High precision on, tap to turn off'
      : 'High precision off, tap to turn on'
  );
  hpBadge.addEventListener('click', (e) => {
    if (e.detail > 0) e.currentTarget.blur();
    const next = setHighPrecisionState(!state.highPrecision);
    hpBadge.classList.toggle('is-active', next);
    hpBadge.setAttribute('aria-pressed', String(next));
    hpBadge.setAttribute(
      'aria-label',
      next ? 'High precision on, tap to turn off' : 'High precision off, tap to turn on'
    );
    dispatchCalc({ type: 'SET_HIGH_PRECISION', enabled: next });
    showToast(next ? 'HP on' : 'HP off', { regionEl: toastRegionEl });
  });
  hpBadgeRef = hpBadge;
  displayBadges.appendChild(hpBadge);
  displayArea.appendChild(displayBadges);

  const expr = el('div', 'display-expression mono');
  expr.setAttribute('data-testid', 'calc-expression');
  expr.setAttribute('aria-label', 'Expression');

  let dragState = null;
  let suppressNextExprClick = false;

  expr.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (expr.scrollWidth <= expr.clientWidth) return;
    dragState = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: expr.scrollLeft,
      dragged: false,
    };
  });

  expr.addEventListener('pointermove', (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const dx = e.clientX - dragState.startX;
    if (!dragState.dragged && Math.abs(dx) > 4) {
      dragState.dragged = true;
      expr.classList.add('is-dragging');
      if (typeof expr.setPointerCapture === 'function') {
        try {
          expr.setPointerCapture(e.pointerId);
        } catch {
          // Ignore capture failures if pointer was already released.
        }
      }
    }
    if (dragState.dragged) {
      expr.scrollLeft = dragState.startScrollLeft - dx;
    }
  });

  const endMouseDrag = (e) => {
    if (!dragState || e.pointerId !== dragState.pointerId) return;
    const didDrag = dragState.dragged;
    dragState = null;
    expr.classList.remove('is-dragging');
    if (didDrag) {
      suppressNextExprClick = true;
      setTimeout(() => {
        suppressNextExprClick = false;
      }, 0);
    }
  };

  expr.addEventListener('pointerup', endMouseDrag);
  expr.addEventListener('pointercancel', endMouseDrag);
  expr.addEventListener(
    'wheel',
    (e) => {
      if (expr.scrollWidth <= expr.clientWidth) return;
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX) && e.deltaY !== 0) {
        e.preventDefault();
        expr.scrollLeft += e.deltaY;
      }
    },
    { passive: false }
  );

  expr.addEventListener('click', (e) => {
    if (suppressNextExprClick) {
      suppressNextExprClick = false;
      return;
    }
    if (state.calc.atoms.length === 0) return;
    const pos = resolveCursorFromClick(e);
    dispatchCalc({ type: 'SET_CURSOR', cursor: pos });
  });
  displayExprRef = expr;
  displayArea.appendChild(expr);

  const readoutBtn = el('button', 'display-readout-btn');
  readoutBtn.type = 'button';
  readoutBtn.setAttribute('aria-label', 'Copy result');
  readoutBtn.title = 'Tap to copy';
  readoutBtn.addEventListener('click', copyReadoutValue);

  const readout = el('span', 'display-readout mono', '');
  readout.setAttribute('data-testid', 'calc-readout');
  readout.setAttribute('aria-live', 'polite');
  displayReadoutRef = readout;
  readoutBtn.appendChild(readout);
  displayArea.appendChild(readoutBtn);
  main.appendChild(displayArea);

  // Quiet toolbar strip: collapsible scientific panel toggle on left, ANS recall on right
  const calcToolbar = el('div', 'calc-toolbar');
  const sciToggleBtn = el('button', `sci-toggle-btn mono${state.sciOpen ? ' is-open' : ''}`);
  sciToggleBtn.type = 'button';
  sciToggleBtn.setAttribute('data-testid', 'sci-toggle');
  sciToggleBtn.setAttribute('aria-expanded', String(state.sciOpen));
  sciToggleBtn.setAttribute('aria-label', state.sciOpen ? 'Hide scientific keys' : 'Show scientific keys');
  const toggleLabel = el('span', '', state.sciOpen ? 'SCI −' : 'SCI +');
  sciToggleBtn.appendChild(toggleLabel);
  sciToggleBtn.addEventListener('click', (e) => {
    if (e.detail > 0) e.currentTarget.blur();
    state.sciOpen = !state.sciOpen;
    if (calcShellRef) calcShellRef.classList.toggle('is-sci-open', state.sciOpen);
    sciToggleBtn.classList.toggle('is-open', state.sciOpen);
    sciToggleBtn.setAttribute('aria-expanded', String(state.sciOpen));
    sciToggleBtn.setAttribute('aria-label', state.sciOpen ? 'Hide scientific keys' : 'Show scientific keys');
    toggleLabel.textContent = state.sciOpen ? 'SCI −' : 'SCI +';
    if (sciCollapseRef) sciCollapseRef.classList.toggle('is-open', state.sciOpen);
    if (sciGridRef) sciGridRef.classList.toggle('is-open', state.sciOpen);
    requestAnimationFrame(updateReadoutFontSize);
  });
  calcToolbar.appendChild(sciToggleBtn);

  const ansBtn = el('button', 'ans-btn mono', 'ANS');
  ansBtn.type = 'button';
  ansBtn.setAttribute('data-testid', 'ans-btn');
  ansBtn.setAttribute('aria-label', 'Insert previous answer');
  ansBtn.title = 'Insert last result';
  ansBtn.addEventListener('click', (e) => {
    if (e.detail > 0) e.currentTarget.blur();
    dispatchCalc({ type: 'INSERT_ATOMS', atoms: ['Ans'] });
  });
  calcToolbar.appendChild(ansBtn);
  main.appendChild(calcToolbar);

  // Pad area: holds collapsible scientific grid + 4x5 keypad (smoothly animates in portrait & desktop)
  const padArea = el('div', 'calc-pad-area');

  const sciCollapse = el('div', `sci-collapse${state.sciOpen ? ' is-open' : ''}`);
  sciCollapseRef = sciCollapse;
  const sciCollapseInner = el('div', 'sci-collapse-inner');

  const sciGrid = el('div', `sci-grid${state.sciOpen ? ' is-open' : ''}`);
  sciGrid.setAttribute('role', 'group');
  sciGrid.setAttribute('aria-label', 'Scientific keys');
  sciGridRef = sciGrid;
  sciButtons = new Map();

  for (const spec of SCI_SPECS) {
    const btn = el('button', `key sci-key${spec.isToggle ? ' sci-toggle-key' : ''}`);
    btn.type = 'button';
    btn.dataset.sci = spec.area;
    btn.setAttribute('aria-label', spec.aria);
    btn.textContent = spec.label;
    btn.addEventListener('click', () => {
      if (spec.isToggle) {
        state.sciSecond = !state.sciSecond;
        updateSciButtonsDOM();
        return;
      }
      if (spec.isAngle) {
        dispatchCalc({ type: 'TOGGLE_ANGLE_MODE' });
        return;
      }
      if (spec.paren) {
        dispatchCalc({ type: 'PAREN', paren: spec.paren });
        return;
      }
      if (state.sciSecond && spec.insert2) {
        dispatchCalc({ type: 'INSERT_ATOMS', atoms: spec.insert2 });
        return;
      }
      if (spec.special) {
        dispatchCalc({ type: 'INSERT_ATOMS', atoms: ['1'], special: spec.special });
        return;
      }
      if (spec.insert) {
        dispatchCalc({ type: 'INSERT_ATOMS', atoms: spec.insert });
      }
    });
    sciGrid.appendChild(btn);
    sciButtons.set(spec.id, btn);
  }
  sciCollapseInner.appendChild(sciGrid);
  sciCollapse.appendChild(sciCollapseInner);
  padArea.appendChild(sciCollapse);

  // Bottom Thumb-Zone Keypad (4 x 5)
  const keypad = el('div', 'keypad');
  keypad.setAttribute('role', 'group');
  keypad.setAttribute('aria-label', 'Calculator keypad');
  keypadButtons = new Map();

  const keys = [
    { id: 'AC', label: 'AC', aria: 'All clear', kind: 'utility', action: { type: 'CLEAR' } },
    { id: 'BACK', icon: iconBackspace, aria: 'Backspace', kind: 'utility', action: { type: 'BACKSPACE' } },
    { id: '%', label: '%', aria: 'Percent', kind: 'utility', action: { type: 'PERCENT' } },
    { id: 'op:÷', label: '÷', aria: 'Divide', kind: 'operator', action: { type: 'OPERATOR', operator: '÷' } },

    { id: '7', label: '7', aria: '7', kind: 'digit', action: { type: 'DIGIT', digit: '7' } },
    { id: '8', label: '8', aria: '8', kind: 'digit', action: { type: 'DIGIT', digit: '8' } },
    { id: '9', label: '9', aria: '9', kind: 'digit', action: { type: 'DIGIT', digit: '9' } },
    { id: 'op:×', label: '×', aria: 'Multiply', kind: 'operator', action: { type: 'OPERATOR', operator: '×' } },

    { id: '4', label: '4', aria: '4', kind: 'digit', action: { type: 'DIGIT', digit: '4' } },
    { id: '5', label: '5', aria: '5', kind: 'digit', action: { type: 'DIGIT', digit: '5' } },
    { id: '6', label: '6', aria: '6', kind: 'digit', action: { type: 'DIGIT', digit: '6' } },
    { id: 'op:−', label: '−', aria: 'Subtract', kind: 'operator', action: { type: 'OPERATOR', operator: '−' } },

    { id: '1', label: '1', aria: '1', kind: 'digit', action: { type: 'DIGIT', digit: '1' } },
    { id: '2', label: '2', aria: '2', kind: 'digit', action: { type: 'DIGIT', digit: '2' } },
    { id: '3', label: '3', aria: '3', kind: 'digit', action: { type: 'DIGIT', digit: '3' } },
    { id: 'op:+', label: '+', aria: 'Add', kind: 'operator', action: { type: 'OPERATOR', operator: '+' } },

    { id: 'NEG', label: '±', aria: 'Toggle sign', kind: 'digit', action: { type: 'NEGATE' } },
    { id: '0', label: '0', aria: '0', kind: 'digit', action: { type: 'DIGIT', digit: '0' } },
    { id: '.', label: '.', aria: 'Decimal point', kind: 'digit', action: { type: 'DECIMAL' } },
    { id: '=', label: '=', aria: 'Equals', kind: 'equals', action: { type: 'EQUALS' } },
  ];

  for (const spec of keys) {
    const cls =
      spec.kind === 'utility'
        ? 'key key-utility'
        : spec.kind === 'operator'
          ? 'key key-operator'
          : spec.kind === 'equals'
            ? 'key key-equals'
            : 'key';
    const btn = el('button', cls);
    btn.type = 'button';
    btn.setAttribute('aria-label', spec.aria);
    if (spec.icon) {
      btn.appendChild(spec.icon());
    } else {
      btn.textContent = spec.label;
    }
    btn.addEventListener('click', () => dispatchCalc(spec.action));
    keypad.appendChild(btn);
    keypadButtons.set(spec.id, btn);
  }

  padArea.appendChild(keypad);
  main.appendChild(padArea);
  shell.appendChild(main);

  // Sync display & observe container resizes cleanly.
  if (readoutResizeObserver) {
    readoutResizeObserver.disconnect();
  }
  if (typeof ResizeObserver !== 'undefined') {
    readoutResizeObserver = new ResizeObserver(() => updateReadoutFontSize());
    readoutResizeObserver.observe(displayArea);
  }

  requestAnimationFrame(updateCalcDisplayDOM);
  return shell;
}

// =====================================================================
// History View (#/history)
// =====================================================================
async function refreshSyncPrefFromRtdb({ syncIfEnabled = false } = {}) {
  if (!state.session) return;
  if (hydrationPromise) await hydrationPromise;
  if (!state.session) return;
  const result = await fetchSyncPrefFromRtdb(state.session.username, {
    fallbackEnabled: state.syncHistory,
  });
  if (result.ok) {
    const changed = state.syncHistory !== result.enabled;
    state.syncHistory = result.enabled;
    if (!result.enabled) {
      state.historySyncError = '';
    }
    if (changed && (state.route === 'about' || state.route === 'history')) {
      render();
    }
  }
  if (syncIfEnabled && state.syncHistory) {
    triggerHistorySync();
  }
}

async function triggerHistorySync({ showErrorNote = false } = {}) {
  if (!state.session) {
    state.historySyncError = '';
    return;
  }
  if (hydrationPromise) await hydrationPromise;
  if (!state.session || !state.syncHistory) {
    state.historySyncError = '';
    return;
  }
  const result = await syncHistoryFromFirestore(state.session.username, state.history);
  state.history = result.items;
  state.historySyncError = result.ok ? '' : showErrorNote ? 'No connection' : '';
  if (state.route === 'history') {
    render();
  }
}

function renderHistoryView() {
  const clearBtn = el('button', 'btn-ghost', 'CLEAR');
  clearBtn.type = 'button';
  clearBtn.disabled = state.history.length === 0;
  clearBtn.addEventListener('click', () => {
    if (state.history.length === 0) return;
    undoSnapshot = [...state.history];
    setHistoryState([], { isClear: true });
    if (state.session && state.syncHistory) {
      pushHistoryToFirestore(state.session.username, []).catch(() => {});
    }
    render();
    showToast('Cleared', {
      actionLabel: 'UNDO',
      duration: 5000,
      regionEl: toastRegionEl,
      onAction: () => {
        if (!undoSnapshot) return;
        const restored = undoSnapshot;
        undoSnapshot = null;
        setHistoryState(restored);
        if (state.session && state.syncHistory) {
          pushHistoryToFirestore(state.session.username, state.history).catch(() => {});
        }
        if (state.route === 'history') render();
      },
    });
  });

  const content = document.createDocumentFragment();
  if (state.historySyncError) {
    content.appendChild(el('p', 'sync-note', state.historySyncError));
  }

  if (state.history.length === 0) {
    content.appendChild(el('div', 'history-empty mono', '0 items'));
  } else {
    const list = el('ul', 'history-list');
    list.setAttribute('aria-label', 'Calculation history');
    for (const item of state.history) {
      const li = el('li', 'history-row');
      const btn = el('button', 'history-item-btn');
      btn.type = 'button';
      btn.setAttribute('aria-label', `Recall ${item.expression}`);
      btn.appendChild(el('span', 'history-expr mono', item.expression));
      btn.appendChild(el('span', 'history-result mono', item.result));
      btn.appendChild(el('span', 'history-time mono', formatSpacedTimestamp(item.timestamp)));
      btn.addEventListener('click', () => {
        state.calc = reduceCalculator(state.calc, {
          type: 'LOAD_EXPRESSION',
          atoms: item.rawAtoms,
          expression: item.expression,
          angleMode: item.angleMode,
        });
        navigate('calc');
      });

      const deleteBtn = el('button', 'history-delete-btn');
      deleteBtn.type = 'button';
      deleteBtn.setAttribute('data-testid', 'history-delete');
      deleteBtn.setAttribute('aria-label', `Delete ${item.expression}`);
      deleteBtn.title = 'Delete';
      deleteBtn.appendChild(iconClose(15));
      deleteBtn.addEventListener('click', () => {
        undoSnapshot = [...state.history];
        const nextItems = state.history.filter((entry) => entry.id !== item.id);
        setHistoryState(nextItems, { isClear: nextItems.length === 0 });
        if (state.session && state.syncHistory) {
          pushHistoryToFirestore(state.session.username, nextItems).catch(() => {});
        }
        render();
        showToast('Deleted', {
          actionLabel: 'UNDO',
          duration: 5000,
          regionEl: toastRegionEl,
          onAction: () => {
            if (!undoSnapshot) return;
            const restored = undoSnapshot;
            undoSnapshot = null;
            setHistoryState(restored);
            if (state.session && state.syncHistory) {
              pushHistoryToFirestore(state.session.username, state.history).catch(() => {});
            }
            if (state.route === 'history') render();
          },
        });
      });

      li.appendChild(btn);
      li.appendChild(deleteBtn);
      list.appendChild(li);
    }
    content.appendChild(list);
  }

  const { shell } = createAppShell({
    appName: 'HISTORY',
    onBack: () => navigate('calc'),
    actions: [clearBtn],
    content,
    scrollable: true,
  });
  return shell;
}

// =====================================================================
// About / Settings View (#/about)
// =====================================================================
function renderAboutView() {
  const extraPreferences = [];

  // History Sync toggle (default OFF, stored in RTDB prefs.json)
  const syncGroup = el('div', 'pref-row-group');
  const syncRow = el('div', 'theme-toggle-row');
  syncRow.appendChild(el('span', 'meta-key', 'HISTORY SYNC'));

  const syncMeta = el('div', 'theme-toggle-meta');
  const syncStateText = el('span', 'theme-toggle-state mono', state.syncHistory ? 'ON' : 'OFF');
  syncMeta.appendChild(syncStateText);

  const syncSwitch = el('button', 'switch');
  syncSwitch.type = 'button';
  syncSwitch.disabled = state.syncPrefBusy;
  syncSwitch.setAttribute('role', 'switch');
  syncSwitch.setAttribute('aria-checked', String(state.syncHistory));
  syncSwitch.setAttribute('aria-label', 'Toggle history sync to database');
  syncSwitch.appendChild(el('span', 'switch-thumb'));
  syncSwitch.addEventListener('click', async () => {
    if (state.syncPrefBusy || !state.session) return;
    const next = !state.syncHistory;
    setSyncPrefState(next);
    state.syncPrefBusy = true;
    if (!next) state.historySyncError = '';
    syncStateText.textContent = next ? 'ON' : 'OFF';
    syncSwitch.setAttribute('aria-checked', String(next));
    syncSwitch.disabled = true;

    const res = await pushSyncPrefToRtdb(state.session.username, next);
    state.syncPrefBusy = false;
    syncSwitch.disabled = false;
    if (!res.ok) {
      showToast('No connection', { regionEl: toastRegionEl });
    } else if (next) {
      triggerHistorySync();
    }
  });
  syncMeta.appendChild(syncSwitch);
  syncRow.appendChild(syncMeta);
  syncGroup.appendChild(syncRow);
  syncGroup.appendChild(el('p', 'pref-note', 'Local only when off.'));
  extraPreferences.push(syncGroup);

  // Full-app InfinitySpace halftone backdrop toggle (default OFF, stored locally in IndexedDB)
  const infGroup = el('div', 'pref-row-group');
  const infRow = el('div', 'theme-toggle-row');
  infRow.appendChild(el('span', 'meta-key', 'INFINITY SPACE'));

  const infMeta = el('div', 'theme-toggle-meta');
  const infStateText = el('span', 'theme-toggle-state mono', state.infinityApp ? 'ON' : 'OFF');
  infMeta.appendChild(infStateText);

  const infSwitch = el('button', 'switch');
  infSwitch.type = 'button';
  infSwitch.setAttribute('data-testid', 'infinity-switch');
  infSwitch.setAttribute('role', 'switch');
  infSwitch.setAttribute('aria-checked', String(state.infinityApp));
  infSwitch.setAttribute('aria-label', 'Toggle InfinitySpace backdrop across app');
  infSwitch.appendChild(el('span', 'switch-thumb'));
  infSwitch.addEventListener('click', () => {
    const next = setInfinityAppState(!state.infinityApp);
    infStateText.textContent = next ? 'ON' : 'OFF';
    infSwitch.setAttribute('aria-checked', String(next));
    syncInfinitySpace(next ? appEl : null);
  });
  infMeta.appendChild(infSwitch);
  infRow.appendChild(infMeta);
  infGroup.appendChild(infRow);
  infGroup.appendChild(el('p', 'pref-note', 'Halftone canvas across app.'));
  extraPreferences.push(infGroup);

  if (!state.isStandalone && (state.deferredInstallPrompt || state.isIOS)) {
    const installWrap = el('div', 'about-actions');
    const installBtn = el('button', 'btn btn-outline', 'INSTALL APP');
    installBtn.type = 'button';
    installBtn.addEventListener('click', async () => {
      if (state.deferredInstallPrompt) {
        await state.deferredInstallPrompt.prompt();
        const choice = await state.deferredInstallPrompt.userChoice;
        if (choice.outcome === 'accepted') {
          state.isStandalone = true;
          state.deferredInstallPrompt = null;
          render();
        }
      } else if (state.isIOS) {
        state.showIOSGuide = !state.showIOSGuide;
        render();
      }
    });
    installWrap.appendChild(installBtn);
    if (state.isIOS && state.showIOSGuide) {
      installWrap.appendChild(
        el('p', 'ios-guide', 'Tap Share in Safari, then choose Add to Home Screen.')
      );
    }
    extraPreferences.push(installWrap);
  }

  const content = createAboutContent({
    appTitle: 'SPACED / CALCULATOR',
    statusCode: 'He',
    version: APP_VERSION,
    launchDate: APP_LAUNCH_DATE,
    sourceUrl: SOURCE_URL,
    theme: state.theme,
    onThemeChange: (nextTheme) => {
      state.theme = nextTheme;
    },
    username: state.session?.username || '',
    extraPreferences,
    onLogout: () => {
      clearSession();
      state.session = null;
      setSyncPrefState(false);
      state.syncPrefBusy = false;
      state.historySyncError = '';
      state.calc = createInitialState('DEG', state.highPrecision);
      navigate('calc');
    },
  });

  const { shell } = createAppShell({
    appName: 'ABOUT',
    onBack: () => navigate('calc'),
    content,
    scrollable: true,
  });
  return shell;
}

// =====================================================================
// Main Render
// =====================================================================
function destroyInfinitySpace() {
  if (infinityInstance) {
    infinityInstance.destroy();
    infinityInstance = null;
    infinityHostEl = null;
  }
}

function syncInfinitySpace(targetEl) {
  if (!targetEl) {
    destroyInfinitySpace();
    return;
  }
  if (infinityInstance && infinityHostEl === targetEl) {
    infinityInstance.redraw();
    return;
  }
  destroyInfinitySpace();
  infinityHostEl = targetEl;
  infinityInstance = mountInfinitySpace({
    mode: INFINITY_MODES.CANVAS,
    shell: targetEl,
  });
}

function clearAppContent({ preserveCanvas = false } = {}) {
  let child = appEl.firstChild;
  while (child) {
    const next = child.nextSibling;
    if (
      preserveCanvas &&
      child.nodeType === 1 &&
      child.classList?.contains('infinity-backdrop-canvas')
    ) {
      child = next;
      continue;
    }
    appEl.removeChild(child);
    child = next;
  }
}

function render() {
  if (readoutResizeObserver) {
    readoutResizeObserver.disconnect();
    readoutResizeObserver = null;
  }
  displayReadoutRef = null;
  displayExprRef = null;
  displayAreaRef = null;
  angleBadgeRef = null;
  hpBadgeRef = null;
  sciCollapseRef = null;
  sciGridRef = null;
  calcShellRef = null;

  const isSignedIn = Boolean(state.session);
  const keepAppInfinity = Boolean(isSignedIn && state.infinityApp);

  if (!keepAppInfinity && infinityHostEl === appEl) {
    destroyInfinitySpace();
  }

  const prevMain = lastRenderedRoute === state.route ? appEl.querySelector('.page-main') : null;
  const savedScrollTop = prevMain ? prevMain.scrollTop : 0;

  clearAppContent({ preserveCanvas: keepAppInfinity });

  const isCalc = Boolean(isSignedIn && state.route === 'calc');
  document.body.classList.toggle('is-app-view', isSignedIn);
  document.body.classList.toggle('is-calc-view', isCalc);

  lastRenderedRoute = isSignedIn ? state.route : 'auth';

  if (!state.session) {
    const authView = createAuthView({
      appVersion: APP_VERSION,
      onAuthenticated: (session) => {
        state.session = session;
        navigate('calc');
        refreshSyncPrefFromRtdb({ syncIfEnabled: true });
      },
    });
    appEl.appendChild(authView);
    syncInfinitySpace(authView);
    return;
  }

  syncInfinitySpace(keepAppInfinity ? appEl : null);

  if (state.route === 'history') {
    appEl.appendChild(renderHistoryView());
    const nextMain = appEl.querySelector('.page-main');
    if (nextMain && savedScrollTop > 0) nextMain.scrollTop = savedScrollTop;
    return;
  }

  if (state.route === 'about') {
    appEl.appendChild(renderAboutView());
    const nextMain = appEl.querySelector('.page-main');
    if (nextMain && savedScrollTop > 0) nextMain.scrollTop = savedScrollTop;
    return;
  }

  appEl.appendChild(renderCalcView());
}

// =====================================================================
// Global Keyboard Shortcuts (Web)
// =====================================================================
function onKeyDown(e) {
  if (!state.session) return;

  // Ignore shortcuts when typing inside inputs.
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

  if (e.key === 'Escape' && state.route !== 'calc') {
    e.preventDefault();
    navigate('calc');
    return;
  }

  if (state.route !== 'calc') return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;

  const k = e.key;
  if (/^[0-9]$/.test(k)) {
    e.preventDefault();
    dispatchCalc({ type: 'DIGIT', digit: k });
    flashKey(k);
    return;
  }
  if (k === '.') {
    e.preventDefault();
    dispatchCalc({ type: 'DECIMAL' });
    flashKey('.');
    return;
  }
  if (k === '+') {
    e.preventDefault();
    dispatchCalc({ type: 'OPERATOR', operator: '+' });
    flashKey('op:+');
    return;
  }
  if (k === '-') {
    e.preventDefault();
    dispatchCalc({ type: 'OPERATOR', operator: '−' });
    flashKey('op:−');
    return;
  }
  if (k === '*') {
    e.preventDefault();
    dispatchCalc({ type: 'OPERATOR', operator: '×' });
    flashKey('op:×');
    return;
  }
  if (k === '/') {
    e.preventDefault();
    dispatchCalc({ type: 'OPERATOR', operator: '÷' });
    flashKey('op:÷');
    return;
  }
  if (k === '%') {
    e.preventDefault();
    dispatchCalc({ type: 'PERCENT' });
    flashKey('%');
    return;
  }
  if (k === 'Enter' || k === '=') {
    // Allow header/icon buttons to keep native Enter activation, while readout/keypad trigger =.
    if (
      tag === 'BUTTON' &&
      !e.target.classList.contains('key') &&
      !e.target.classList.contains('display-readout-btn')
    ) {
      return;
    }
    e.preventDefault();
    dispatchCalc({ type: 'EQUALS' });
    flashKey('=');
    return;
  }
  if (k === '(' || k === ')') {
    e.preventDefault();
    dispatchCalc({ type: 'PAREN', paren: k });
    return;
  }
  if (k === '^') {
    e.preventDefault();
    dispatchCalc({ type: 'INSERT_ATOMS', atoms: ['^'] });
    return;
  }
  if (k === '!') {
    e.preventDefault();
    dispatchCalc({ type: 'INSERT_ATOMS', atoms: ['!'] });
    return;
  }
  if (k === 'ArrowLeft') {
    e.preventDefault();
    dispatchCalc({ type: 'MOVE_CURSOR', delta: -1 });
    return;
  }
  if (k === 'ArrowRight') {
    e.preventDefault();
    dispatchCalc({ type: 'MOVE_CURSOR', delta: 1 });
    return;
  }
  if (k === 'Backspace') {
    e.preventDefault();
    dispatchCalc({ type: 'BACKSPACE' });
    flashKey('BACK');
    return;
  }
  if (k === 'Escape') {
    e.preventDefault();
    dispatchCalc({ type: 'CLEAR' });
    flashKey('AC');
  }
}

function onPaste(e) {
  if (!state.session || state.route !== 'calc') return;
  const tag = e.target?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const raw = e.clipboardData?.getData('text/plain') || '';
  if (!raw.trim()) return;
  e.preventDefault();
  const parsed = parsePastedExpression(raw);
  if (parsed.length === 0) {
    showToast('Nothing to paste', { regionEl: toastRegionEl });
    return;
  }
  dispatchCalc({ type: 'PASTE_EXPRESSION', atoms: parsed });
  showToast('Pasted', { regionEl: toastRegionEl });
}

// =====================================================================
// Boot & PWA Lifecycle
// =====================================================================
router.start();
window.addEventListener('keydown', onKeyDown);
window.addEventListener('paste', onPaste);
window.addEventListener('resize', updateReadoutFontSize);

watchInstallPrompt({
  onReady: (prompt) => {
    state.deferredInstallPrompt = prompt;
    if (state.route === 'about') render();
  },
  onInstalled: () => {
    state.isStandalone = true;
    state.deferredInstallPrompt = null;
    if (state.route === 'about') render();
  },
});

registerServiceWorker('./sw.js', './');

// Initial render + ~500ms splash exit (skipped when ?autostart=1 for automated checks).
render();
appEl.hidden = false;
mountSplash({ appName: 'CALCULATOR', duration: SPLASH_DURATION_MS, splashEl });

// Hydrate IndexedDB asynchronously (with safe one-time migration from legacy localStorage keys).
hydrationPromise = hydrateStorage()
  .then((hydrated) => {
    storageHydrated = true;
    let shouldRender = false;

    if (historyClearedBeforeHydration) {
      writeStoredHistory(state.history).catch(() => {});
    } else if (historyDirty) {
      const merged = normalizeHistoryList([...state.history, ...hydrated.history]);
      if (merged.length !== state.history.length && state.route === 'history') {
        shouldRender = true;
      }
      state.history = merged;
      writeStoredHistory(merged).catch(() => {});
    } else {
      const changed =
        hydrated.history.length !== state.history.length ||
        hydrated.history.some((item, idx) => item.id !== state.history[idx]?.id);
      state.history = hydrated.history;
      if (changed && state.route === 'history') shouldRender = true;
    }

    if (syncPrefDirty) {
      writeStoredSyncPref(state.syncHistory).catch(() => {});
    } else if (state.syncHistory !== hydrated.syncHistory) {
      state.syncHistory = hydrated.syncHistory;
      if (state.route === 'about' || state.route === 'history') shouldRender = true;
    }

    if (hpDirty) {
      writeStoredHighPrecision(state.highPrecision).catch(() => {});
    } else if (state.highPrecision !== hydrated.highPrecision) {
      state.highPrecision = hydrated.highPrecision;
      state.calc = reduceCalculator(state.calc, {
        type: 'SET_HIGH_PRECISION',
        enabled: hydrated.highPrecision,
      });
      if (state.route === 'calc') {
        if (hpBadgeRef) {
          hpBadgeRef.classList.toggle('is-active', state.highPrecision);
          hpBadgeRef.setAttribute('aria-pressed', String(state.highPrecision));
          hpBadgeRef.setAttribute(
            'aria-label',
            state.highPrecision
              ? 'High precision on, tap to turn off'
              : 'High precision off, tap to turn on'
          );
        }
        updateCalcDisplayDOM();
      }
    }

    if (infinityAppDirty) {
      writeStoredInfinityApp(state.infinityApp).catch(() => {});
    } else if (state.infinityApp !== Boolean(hydrated.infinityApp)) {
      state.infinityApp = Boolean(hydrated.infinityApp);
      if (state.session) {
        syncInfinitySpace(state.infinityApp ? appEl : null);
        if (state.route === 'about') shouldRender = true;
      }
    }

    if (shouldRender && state.session) {
      render();
    }
    return hydrated;
  })
  .catch(() => {
    storageHydrated = true;
    return {
      ok: false,
      migrated: false,
      history: state.history,
      syncHistory: state.syncHistory,
      highPrecision: state.highPrecision,
      infinityApp: state.infinityApp,
    };
  });

if (state.session) {
  refreshSyncPrefFromRtdb({ syncIfEnabled: true });
}
