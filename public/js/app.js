// SPACED / CALCULATOR — Pure vanilla DOM application (zero bundler, zero Firebase SDK).
import { clearSession, readSession, signInWithRtdb, signUpWithRtdb } from './auth.js';
import { formatHistoryTimestamp, isAppleDesktop } from './format.js';
import {
  createHistoryEntry,
  fetchSyncPrefFromRtdb,
  pushHistoryToRtdb,
  pushSyncPrefToRtdb,
  readLocalHistory,
  readLocalSyncPref,
  syncHistoryFromRtdb,
  writeLocalHistory,
  writeLocalSyncPref,
} from './history.js';
import { iconBack, iconBackspace, iconHistory, iconSettings } from './icons.js';
import {
  computeDisplayFontSize,
  computeExpressionFontSize,
  createInitialState,
  formatDisplayNumber,
  reduceCalculator,
} from './math.js';
import { THEME_DARK, applyTheme, readTheme, toggleTheme } from './theme.js';

const APP_VERSION = 'v0.1.0';
const APP_STATUS_BADGE = '[ H ]';
const APP_LAUNCH_DATE = '25/12/2026';
const SOURCE_URL = 'https://github.com/spaced-apps/calculator';
const SPLASH_DURATION_MS = 500;

const appEl = document.getElementById('app');
const splashEl = document.getElementById('splash');
const toastRegionEl = document.getElementById('toast-region');

// Application state
const state = {
  theme: applyTheme(readTheme()),
  session: readSession(),
  route: parseRoute(),
  calc: createInitialState(),
  history: readLocalHistory(),
  syncHistory: readLocalSyncPref(),
  syncPrefBusy: false,
  historySyncError: '',
  authMode: 'signin', // 'signin' | 'signup'
  authBusy: false,
  authShowPassword: false,
  authMessage: '',
  authMessageIsError: false,
  authUsernameDraft: '',
  authPasswordDraft: '',
  deferredInstallPrompt: null,
  isStandalone: detectStandalone(),
  isIOS: detectIOS(),
  showIOSGuide: false,
};

let toastTimer = null;
let undoSnapshot = null;
let readoutResizeObserver = null;
let displayReadoutRef = null;
let displayAreaRef = null;
let displayExprRef = null;
let keypadButtons = new Map();

function detectStandalone() {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function detectIOS() {
  const ua = window.navigator.userAgent.toLowerCase();
  return /iphone|ipad|ipod/.test(ua);
}

function parseRoute() {
  const hash = window.location.hash || '#/';
  if (hash.startsWith('#/history')) return 'history';
  if (hash.startsWith('#/about') || hash.startsWith('#/settings')) return 'about';
  return 'calc';
}

function navigate(route) {
  const target = route === 'history' ? '#/history' : route === 'about' ? '#/about' : '#/';
  state.route = route;
  render();
  if (state.session && route === 'history') {
    if (state.syncHistory) {
      triggerHistorySync({ showErrorNote: true });
    } else {
      state.historySyncError = '';
    }
  }
  if (state.session && route === 'about') {
    refreshSyncPrefFromRtdb();
  }
  if (window.location.hash !== target) {
    window.location.hash = target;
  }
}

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

// =====================================================================
// Toast notifications (terse copy + optional UNDO action)
// =====================================================================
function dismissToast() {
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  clearChildren(toastRegionEl);
}

function showToast(message, { actionLabel = '', onAction = null, duration = 2200 } = {}) {
  dismissToast();
  const toast = el('div', 'toast');
  toast.appendChild(el('span', '', message));

  if (actionLabel && typeof onAction === 'function') {
    const btn = el('button', 'toast-action', actionLabel);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      onAction();
      dismissToast();
    });
    toast.appendChild(btn);
  }

  toastRegionEl.appendChild(toast);
  requestAnimationFrame(() => {
    toast.classList.add('is-visible');
  });

  toastTimer = setTimeout(() => {
    toast.classList.remove('is-visible');
    setTimeout(() => {
      if (toast.parentNode === toastRegionEl) {
        toastRegionEl.removeChild(toast);
      }
    }, 120);
  }, duration);
}

// =====================================================================
// Clipboard copy for main readout
// =====================================================================
async function copyReadoutValue() {
  const raw = state.calc.error
    ? state.calc.display
    : formatDisplayNumber(state.calc.display, { preserveTyping: !state.calc.evaluated && !state.calc.preview });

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

  showToast(copied ? 'Copied' : 'Copy failed');
}

// =====================================================================
// Header builder
// =====================================================================
function buildBrandMark(appName) {
  const mark = el('span', 'brand-mark');
  mark.appendChild(el('span', 'spaced', 'SPACED'));
  mark.appendChild(el('span', 'sep', '/'));
  mark.appendChild(el('span', 'app-name', appName));
  return mark;
}

// =====================================================================
// Auth View (strict fidelity to unified_signin_3fa52e4d.png)
// =====================================================================
function renderAuthView() {
  const isSignup = state.authMode === 'signup';
  const screen = el('main', 'auth-screen');
  const card = el('section', 'auth-card');
  card.setAttribute('aria-labelledby', 'auth-title');

  // Header
  const header = el('div', 'auth-header');
  const kicker = el('div', 'auth-kicker');
  kicker.appendChild(document.createTextNode('SPACED'));
  kicker.appendChild(el('span', 'slash', '/'));
  kicker.appendChild(document.createTextNode('AUTH'));
  header.appendChild(kicker);

  const title = el('h1', 'auth-title', isSignup ? 'CREATE ACCOUNT' : 'SIGN IN');
  title.id = 'auth-title';
  header.appendChild(title);

  header.appendChild(
    el(
      'p',
      'auth-subtitle',
      isSignup ? 'CHOOSE A SPACED USERNAME AND PASSWORD' : 'ENTER YOUR SPACED CREDENTIALS'
    )
  );
  card.appendChild(header);

  // Form
  const form = el('form', 'auth-form');
  form.noValidate = true;

  // Username field
  const userGroup = el('div', 'field-group');
  const userLabel = el('label', 'field-label', 'USERNAME');
  userLabel.setAttribute('for', 'auth-username');
  userGroup.appendChild(userLabel);

  const userInput = document.createElement('input');
  userInput.id = 'auth-username';
  userInput.className = 'field-input';
  userInput.type = 'text';
  userInput.placeholder = 'username';
  userInput.autocomplete = 'username';
  userInput.setAttribute('autocapitalize', 'none');
  userInput.setAttribute('spellcheck', 'false');
  userInput.value = state.authUsernameDraft;
  userInput.disabled = state.authBusy;
  userInput.addEventListener('input', (e) => {
    state.authUsernameDraft = e.target.value;
    if (state.authMessage) {
      state.authMessage = '';
      state.authMessageIsError = false;
      msgEl.textContent = '';
      msgEl.hidden = true;
      msgEl.classList.remove('is-error');
    }
  });
  userGroup.appendChild(userInput);
  form.appendChild(userGroup);

  // Password field with SHOW/HIDE toggle
  const passGroup = el('div', 'field-group');
  const passLabel = el('label', 'field-label', 'PASSWORD');
  passLabel.setAttribute('for', 'auth-password');
  passGroup.appendChild(passLabel);

  const passWrap = el('div', 'field-input-wrap');
  const passInput = document.createElement('input');
  passInput.id = 'auth-password';
  passInput.className = 'field-input has-toggle';
  passInput.type = state.authShowPassword ? 'text' : 'password';
  passInput.placeholder = isSignup ? 'min 6 characters' : '••••••••••••';
  passInput.autocomplete = isSignup ? 'new-password' : 'current-password';
  passInput.value = state.authPasswordDraft;
  passInput.disabled = state.authBusy;
  passInput.addEventListener('input', (e) => {
    state.authPasswordDraft = e.target.value;
    if (state.authMessage) {
      state.authMessage = '';
      state.authMessageIsError = false;
      msgEl.textContent = '';
      msgEl.hidden = true;
      msgEl.classList.remove('is-error');
    }
  });
  passWrap.appendChild(passInput);

  const toggleBtn = el('button', 'field-toggle', state.authShowPassword ? 'HIDE' : 'SHOW');
  toggleBtn.type = 'button';
  toggleBtn.setAttribute('aria-label', state.authShowPassword ? 'Hide password' : 'Show password');
  toggleBtn.setAttribute('aria-pressed', String(state.authShowPassword));
  toggleBtn.addEventListener('click', () => {
    state.authShowPassword = !state.authShowPassword;
    passInput.type = state.authShowPassword ? 'text' : 'password';
    toggleBtn.textContent = state.authShowPassword ? 'HIDE' : 'SHOW';
    toggleBtn.setAttribute('aria-label', state.authShowPassword ? 'Hide password' : 'Show password');
    toggleBtn.setAttribute('aria-pressed', String(state.authShowPassword));
  });
  passWrap.appendChild(toggleBtn);
  passGroup.appendChild(passWrap);
  form.appendChild(passGroup);

  // Meta row: FORGOT PASSWORD? + shortcut hint
  const metaRow = el('div', 'auth-meta-row');
  if (!isSignup) {
    const forgotBtn = el('button', 'auth-link', 'FORGOT PASSWORD?');
    forgotBtn.type = 'button';
    forgotBtn.addEventListener('click', () => {
      state.authMessage = 'Reset managed manually. Contact admin.';
      state.authMessageIsError = false;
      msgEl.textContent = state.authMessage;
      msgEl.hidden = false;
      msgEl.classList.remove('is-error');
    });
    metaRow.appendChild(forgotBtn);
  } else {
    metaRow.appendChild(el('span', 'auth-security-note', 'Do not reuse real passwords.'));
  }

  const shortcut = el('span', 'auth-shortcut mono', isAppleDesktop() ? '[ ⌘ + ↵ ]' : '[ CTRL + ↵ ]');
  shortcut.setAttribute('aria-hidden', 'true');
  metaRow.appendChild(shortcut);
  form.appendChild(metaRow);

  // Inline message slot (errors or forgot password note)
  const msgEl = el(
    'p',
    `auth-message${state.authMessageIsError ? ' is-error' : ''}`,
    state.authMessage
  );
  msgEl.setAttribute('role', 'status');
  msgEl.setAttribute('aria-live', 'polite');
  if (!state.authMessage) {
    msgEl.hidden = true;
  }
  form.appendChild(msgEl);

  // Action buttons
  const actions = el('div', 'auth-actions');
  const submitBtn = el(
    'button',
    'btn btn-primary',
    state.authBusy
      ? isSignup
        ? 'CREATING...'
        : 'SIGNING IN...'
      : isSignup
        ? 'CREATE ACCOUNT'
        : 'SIGN IN'
  );
  submitBtn.type = 'submit';
  submitBtn.disabled = state.authBusy;
  actions.appendChild(submitBtn);

  const switchBtn = el(
    'button',
    'btn btn-outline',
    isSignup ? 'BACK TO SIGN IN' : 'CREATE AN ACCOUNT'
  );
  switchBtn.type = 'button';
  switchBtn.disabled = state.authBusy;
  switchBtn.addEventListener('click', () => {
    state.authMode = isSignup ? 'signin' : 'signup';
    state.authMessage = '';
    state.authMessageIsError = false;
    render();
  });
  actions.appendChild(switchBtn);
  form.appendChild(actions);

  const handleSubmit = async (e) => {
    if (e) e.preventDefault();
    if (state.authBusy) return;

    state.authBusy = true;
    state.authMessage = '';
    state.authMessageIsError = false;
    submitBtn.disabled = true;
    switchBtn.disabled = true;
    userInput.disabled = true;
    passInput.disabled = true;
    submitBtn.textContent = isSignup ? 'CREATING...' : 'SIGNING IN...';
    msgEl.hidden = true;

    const result = isSignup
      ? await signUpWithRtdb(state.authUsernameDraft, state.authPasswordDraft)
      : await signInWithRtdb(state.authUsernameDraft, state.authPasswordDraft);

    state.authBusy = false;

    if (!result.ok) {
      state.authMessage = result.error;
      state.authMessageIsError = true;
      render();
      return;
    }

    state.session = result.session;
    state.authPasswordDraft = '';
    state.authShowPassword = false;
    state.authMessage = '';
    state.authMessageIsError = false;
    state.route = 'calc';
    render();
    refreshSyncPrefFromRtdb({ syncIfEnabled: true });
  };

  form.addEventListener('submit', handleSubmit);
  form.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      handleSubmit(e);
    }
  });

  card.appendChild(form);

  // Footer meta line (no SPACED.DEV placeholder domain per SPACED.md)
  card.appendChild(el('div', 'auth-footer mono', `SESSION: SECURE · ${APP_VERSION.toUpperCase()}`));

  screen.appendChild(card);
  return screen;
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
  if (state.calc.evaluated) {
    const rawSize = computeDisplayFontSize(readoutText || '0', width);
    const size = isShort ? Math.min(rawSize, 32) : rawSize;
    displayReadoutRef.style.fontSize = `${size}px`;
  } else if (readoutText) {
    const maxPreview = isShort ? 22 : width >= 420 ? 32 : 28;
    const minPreview = 16;
    const available = Math.max(240, width - 20);
    const previewSize = Math.round(
      Math.max(minPreview, Math.min(maxPreview, available / (Math.max(1, readoutText.length) * 0.63)))
    );
    displayReadoutRef.style.fontSize = `${previewSize}px`;
  } else {
    displayReadoutRef.style.fontSize = '';
  }
}

function updateCalcDisplayDOM() {
  if (!displayReadoutRef || !displayExprRef) return;

  displayExprRef.textContent = state.calc.expression || '0';
  displayExprRef.classList.toggle('is-evaluated', state.calc.evaluated);

  const showPreview = state.calc.evaluated
    ? state.calc.display
    : state.calc.preview;

  const formattedAnswer = !showPreview
    ? ''
    : state.calc.error
      ? showPreview
      : formatDisplayNumber(showPreview, { preserveTyping: false });

  displayReadoutRef.textContent = formattedAnswer;
  displayReadoutRef.classList.toggle('is-preview', !state.calc.evaluated);
  displayReadoutRef.classList.toggle('is-evaluated', state.calc.evaluated);
  displayReadoutRef.classList.toggle('is-error', state.calc.error);

  for (const [op, btn] of keypadButtons.entries()) {
    if (op.startsWith('op:')) {
      const symbol = op.slice(3);
      btn.classList.toggle(
        'is-active',
        !state.calc.evaluated && state.calc.pendingOperator === symbol
      );
    }
  }

  updateReadoutFontSize();

  // Keep single-line expression scrolled to the latest typed character on the right.
  displayExprRef.scrollLeft = displayExprRef.scrollWidth;
}

function dispatchCalc(action) {
  const next = reduceCalculator(state.calc, action);
  state.calc = next;

  if (next.historyEntry) {
    const item = createHistoryEntry(next.historyEntry);
    state.history = writeLocalHistory([item, ...state.history]);
    if (state.session && state.syncHistory) {
      pushHistoryToRtdb(state.session.username, state.history).catch(() => {});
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
  const shell = el('div', 'shell calc-shell');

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

  const expr = el('div', 'display-expression mono', '0');
  expr.setAttribute('data-testid', 'calc-expression');
  expr.setAttribute('aria-label', 'Expression');
  expr.addEventListener('click', () => {
    if (!state.calc.evaluated && !state.calc.preview) copyReadoutValue();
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

  main.appendChild(keypad);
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
  const result = await fetchSyncPrefFromRtdb(state.session.username);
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
  if (!state.session || !state.syncHistory) {
    state.historySyncError = '';
    return;
  }
  const result = await syncHistoryFromRtdb(state.session.username, state.history);
  state.history = result.items;
  state.historySyncError = result.ok ? '' : showErrorNote ? 'No connection' : '';
  if (state.route === 'history') {
    render();
  }
}

function renderHistoryView() {
  const shell = el('div', 'shell');

  const header = el('header', 'top-header');
  const left = el('div', 'header-left');
  const backBtn = el('button', 'icon-btn');
  backBtn.type = 'button';
  backBtn.setAttribute('aria-label', 'Back to calculator');
  backBtn.appendChild(iconBack());
  backBtn.addEventListener('click', () => navigate('calc'));
  left.appendChild(backBtn);
  left.appendChild(buildBrandMark('HISTORY'));
  header.appendChild(left);

  const clearBtn = el('button', 'btn-ghost', 'CLEAR');
  clearBtn.type = 'button';
  clearBtn.disabled = state.history.length === 0;
  clearBtn.addEventListener('click', () => {
    if (state.history.length === 0) return;
    undoSnapshot = [...state.history];
    state.history = writeLocalHistory([]);
    if (state.session && state.syncHistory) {
      pushHistoryToRtdb(state.session.username, []).catch(() => {});
    }
    render();
    showToast('Cleared', {
      actionLabel: 'UNDO',
      duration: 5000,
      onAction: () => {
        if (!undoSnapshot) return;
        const restored = undoSnapshot;
        undoSnapshot = null;
        state.history = writeLocalHistory(restored);
        if (state.session && state.syncHistory) {
          pushHistoryToRtdb(state.session.username, state.history).catch(() => {});
        }
        if (state.route === 'history') render();
      },
    });
  });
  header.appendChild(clearBtn);
  shell.appendChild(header);

  const main = el('main', 'page-main');
  if (state.historySyncError) {
    main.appendChild(el('p', 'sync-note', state.historySyncError));
  }

  if (state.history.length === 0) {
    main.appendChild(el('div', 'history-empty mono', '0 items'));
  } else {
    const list = el('ul', 'history-list');
    list.setAttribute('aria-label', 'Calculation history');
    for (const item of state.history) {
      const li = el('li', 'history-row');
      const btn = el('button', 'history-item-btn');
      btn.type = 'button';
      btn.setAttribute('aria-label', `Load ${item.result}`);
      btn.appendChild(el('span', 'history-expr mono', item.expression));
      btn.appendChild(el('span', 'history-result mono', item.result));
      btn.appendChild(el('span', 'history-time mono', formatHistoryTimestamp(item.timestamp)));
      btn.addEventListener('click', () => {
        state.calc = reduceCalculator(state.calc, {
          type: 'LOAD_VALUE',
          value: item.rawResult,
          expression: `${item.expression} =`,
        });
        navigate('calc');
      });
      li.appendChild(btn);
      list.appendChild(li);
    }
    main.appendChild(list);
  }

  shell.appendChild(main);
  return shell;
}

// =====================================================================
// About / Settings View (#/about)
// =====================================================================
function renderAboutView() {
  const shell = el('div', 'shell');

  const header = el('header', 'top-header');
  const left = el('div', 'header-left');
  const backBtn = el('button', 'icon-btn');
  backBtn.type = 'button';
  backBtn.setAttribute('aria-label', 'Back to calculator');
  backBtn.appendChild(iconBack());
  backBtn.addEventListener('click', () => navigate('calc'));
  left.appendChild(backBtn);
  left.appendChild(buildBrandMark('ABOUT'));
  header.appendChild(left);
  shell.appendChild(header);

  const main = el('main', 'page-main');

  // Identity & Release Metadata
  const identitySec = el('section', 'about-section');
  identitySec.appendChild(el('h2', 'about-section-label', 'APP'));

  const idRow = el('div', 'about-identity');
  idRow.appendChild(el('span', 'about-app-title', 'SPACED / CALCULATOR'));
  const badge = el('span', 'status-badge mono', APP_STATUS_BADGE);
  badge.setAttribute('aria-label', 'Status Prototype');
  idRow.appendChild(badge);
  identitySec.appendChild(idRow);

  const metaRows = el('div', 'meta-rows');
  const addMeta = (key, valNode) => {
    const row = el('div', 'meta-row');
    row.appendChild(el('span', 'meta-key', key));
    row.appendChild(valNode);
    metaRows.appendChild(row);
  };

  addMeta('STATUS', el('span', 'meta-val mono', 'PROTOTYPE'));
  addMeta('VERSION', el('span', 'meta-val mono', APP_VERSION));
  addMeta('LAUNCH DATE', el('span', 'meta-val mono', APP_LAUNCH_DATE));

  const sourceLink = el('a', 'meta-link', 'SOURCE');
  sourceLink.href = SOURCE_URL;
  sourceLink.target = '_blank';
  sourceLink.rel = 'noopener noreferrer';
  addMeta('REPOSITORY', sourceLink);

  identitySec.appendChild(metaRows);
  main.appendChild(identitySec);

  // Preferences (Theme toggle + PWA install)
  const prefSec = el('section', 'about-section');
  prefSec.appendChild(el('h2', 'about-section-label', 'PREFERENCES'));

  const themeRow = el('div', 'theme-toggle-row');
  themeRow.appendChild(el('span', 'meta-key', 'THEME'));

  const themeMeta = el('div', 'theme-toggle-meta');
  const isLight = state.theme !== THEME_DARK;
  const themeStateText = el('span', 'theme-toggle-state mono', isLight ? 'LIGHT' : 'DARK');
  themeMeta.appendChild(themeStateText);

  const switchBtn = el('button', 'switch');
  switchBtn.type = 'button';
  switchBtn.setAttribute('role', 'switch');
  switchBtn.setAttribute('aria-checked', String(isLight));
  switchBtn.setAttribute('aria-label', 'Toggle dark or light theme');
  switchBtn.appendChild(el('span', 'switch-thumb'));
  switchBtn.addEventListener('click', () => {
    state.theme = toggleTheme(state.theme);
    render();
  });
  themeMeta.appendChild(switchBtn);
  themeRow.appendChild(themeMeta);
  prefSec.appendChild(themeRow);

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
    state.syncHistory = writeLocalSyncPref(next);
    state.syncPrefBusy = true;
    if (!next) state.historySyncError = '';
    render();

    const res = await pushSyncPrefToRtdb(state.session.username, next);
    state.syncPrefBusy = false;
    if (!res.ok) {
      showToast('No connection');
    } else if (next) {
      triggerHistorySync();
    }
    if (state.route === 'about') render();
  });
  syncMeta.appendChild(syncSwitch);
  syncRow.appendChild(syncMeta);
  syncGroup.appendChild(syncRow);
  syncGroup.appendChild(el('p', 'pref-note', 'Local only when off.'));
  prefSec.appendChild(syncGroup);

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
    prefSec.appendChild(installWrap);
  }
  main.appendChild(prefSec);

  // Account section
  const acctSec = el('section', 'about-section');
  acctSec.appendChild(el('h2', 'about-section-label', 'ACCOUNT'));

  const acctRows = el('div', 'meta-rows');
  const userRow = el('div', 'meta-row');
  userRow.appendChild(el('span', 'meta-key', 'USERNAME'));
  userRow.appendChild(el('span', 'meta-val mono', state.session?.username || '-'));
  acctRows.appendChild(userRow);
  acctSec.appendChild(acctRows);

  acctSec.appendChild(el('p', 'about-account-note', 'Do not reuse real passwords.'));

  const logoutBtn = el('button', 'btn btn-outline btn-full', 'LOG OUT');
  logoutBtn.type = 'button';
  logoutBtn.addEventListener('click', () => {
    clearSession();
    state.session = null;
    state.syncHistory = writeLocalSyncPref(false);
    state.syncPrefBusy = false;
    state.historySyncError = '';
    state.authMode = 'signin';
    state.authMessage = '';
    state.authMessageIsError = false;
    state.authPasswordDraft = '';
    state.authShowPassword = false;
    state.calc = createInitialState();
    window.location.hash = '#/';
    render();
  });
  acctSec.appendChild(logoutBtn);
  main.appendChild(acctSec);

  shell.appendChild(main);
  return shell;
}

// =====================================================================
// Main Render
// =====================================================================
function render() {
  if (readoutResizeObserver) {
    readoutResizeObserver.disconnect();
    readoutResizeObserver = null;
  }
  displayReadoutRef = null;
  displayExprRef = null;
  displayAreaRef = null;

  clearChildren(appEl);

  const isCalc = Boolean(state.session && state.route === 'calc');
  document.body.classList.toggle('is-calc-view', isCalc);

  if (!state.session) {
    appEl.appendChild(renderAuthView());
    return;
  }

  if (state.route === 'history') {
    appEl.appendChild(renderHistoryView());
    return;
  }

  if (state.route === 'about') {
    appEl.appendChild(renderAboutView());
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

// =====================================================================
// Boot & PWA Lifecycle
// =====================================================================
window.addEventListener('hashchange', () => {
  const nextRoute = parseRoute();
  if (nextRoute === state.route) return;
  state.route = nextRoute;
  render();
  if (state.session && nextRoute === 'history') {
    if (state.syncHistory) {
      triggerHistorySync({ showErrorNote: true });
    } else {
      state.historySyncError = '';
    }
  }
  if (state.session && nextRoute === 'about') {
    refreshSyncPrefFromRtdb();
  }
});

window.addEventListener('keydown', onKeyDown);
window.addEventListener('resize', updateReadoutFontSize);

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  state.deferredInstallPrompt = e;
  if (state.route === 'about') render();
});

window.addEventListener('appinstalled', () => {
  state.isStandalone = true;
  state.deferredInstallPrompt = null;
  if (state.route === 'about') render();
});

// Register service worker (relative path for GitHub Pages subpath safety).
if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  });
}

// Initial render + ~500ms splash exit (skipped when ?autostart=1 for automated checks).
render();
appEl.hidden = false;

const skipSplash = new URLSearchParams(window.location.search).get('autostart') === '1';
if (skipSplash) {
  splashEl.remove();
} else {
  setTimeout(() => {
    splashEl.classList.add('is-leaving');
    setTimeout(() => splashEl.remove(), 130);
  }, SPLASH_DURATION_MS);
}

if (state.session) {
  refreshSyncPrefFromRtdb({ syncIfEnabled: true });
}
