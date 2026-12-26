// Standalone reusable SPACED / AUTH screen component.
// Drop-in match to the SPACED / CALCULATOR sign-in & create-account UI.

import {
  FIRESTORE_BASE_URL,
  SESSION_STORAGE_KEY,
  signInWithFirestore,
  signUpWithFirestore,
} from './auth.js';
import { isAppleDesktop } from './validation.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

/**
 * Mount or build the SPACED Sign In / Create Account view.
 *
 * Options:
 * - appVersion: string (default 'v1.0.0')
 * - brandLabel: string (default 'SPACED')
 * - authLabel: string (default 'AUTH')
 * - firestoreBaseUrl: string (defaults to shared SPACED Firestore REST documents URL)
 * - sessionKey: string (defaults to 'spaced:session')
 * - initialMode: 'signin' | 'signup' (default 'signin')
 * - onAuthenticated: (session) => void
 */
export function createAuthView({
  appVersion = 'v1.0.0',
  brandLabel = 'SPACED',
  authLabel = 'AUTH',
  firestoreBaseUrl = FIRESTORE_BASE_URL,
  sessionKey = SESSION_STORAGE_KEY,
  initialMode = 'signin',
  onAuthenticated = () => {},
} = {}) {
  let mode = initialMode === 'signup' ? 'signup' : 'signin';
  let busy = false;
  let showPassword = false;
  let usernameDraft = '';
  let passwordDraft = '';
  let message = '';
  let messageIsError = false;

  const screen = el('main', 'auth-screen');

  function renderCard() {
    while (screen.firstChild) screen.removeChild(screen.firstChild);

    const isSignup = mode === 'signup';
    const card = el('section', 'auth-card');
    card.setAttribute('aria-labelledby', 'auth-title');

    // Header
    const header = el('div', 'auth-header');
    const kicker = el('div', 'auth-kicker');
    kicker.appendChild(document.createTextNode(brandLabel));
    kicker.appendChild(el('span', 'slash', '/'));
    kicker.appendChild(document.createTextNode(authLabel));
    header.appendChild(kicker);

    const title = el('h1', 'auth-title', isSignup ? 'CREATE ACCOUNT' : 'SIGN IN');
    title.id = 'auth-title';
    header.appendChild(title);

    header.appendChild(
      el(
        'p',
        'auth-subtitle',
        isSignup
          ? `CHOOSE A ${brandLabel} USERNAME AND PASSWORD`
          : `ENTER YOUR ${brandLabel} CREDENTIALS`
      )
    );
    card.appendChild(header);

    // Form
    const form = el('form', 'auth-form');
    form.noValidate = true;

    const msgEl = el('p', `auth-message${messageIsError ? ' is-error' : ''}`, message);
    msgEl.setAttribute('role', 'status');
    msgEl.setAttribute('aria-live', 'polite');
    if (!message) msgEl.hidden = true;

    const clearMessage = () => {
      if (!message) return;
      message = '';
      messageIsError = false;
      msgEl.textContent = '';
      msgEl.hidden = true;
      msgEl.classList.remove('is-error');
    };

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
    userInput.value = usernameDraft;
    userInput.disabled = busy;
    userInput.addEventListener('input', (e) => {
      usernameDraft = e.target.value;
      clearMessage();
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
    passInput.type = showPassword ? 'text' : 'password';
    passInput.placeholder = isSignup ? 'min 6 characters' : '••••••••••••';
    passInput.autocomplete = isSignup ? 'new-password' : 'current-password';
    passInput.value = passwordDraft;
    passInput.disabled = busy;
    passInput.addEventListener('input', (e) => {
      passwordDraft = e.target.value;
      clearMessage();
    });
    passWrap.appendChild(passInput);

    const toggleBtn = el('button', 'field-toggle', showPassword ? 'HIDE' : 'SHOW');
    toggleBtn.type = 'button';
    toggleBtn.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
    toggleBtn.setAttribute('aria-pressed', String(showPassword));
    toggleBtn.addEventListener('click', () => {
      showPassword = !showPassword;
      passInput.type = showPassword ? 'text' : 'password';
      toggleBtn.textContent = showPassword ? 'HIDE' : 'SHOW';
      toggleBtn.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
      toggleBtn.setAttribute('aria-pressed', String(showPassword));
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
        message = 'Reset managed manually. Contact admin.';
        messageIsError = false;
        msgEl.textContent = message;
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

    form.appendChild(msgEl);

    // Action buttons
    const actions = el('div', 'auth-actions');
    const submitBtn = el(
      'button',
      'btn btn-primary',
      busy
        ? isSignup
          ? 'CREATING...'
          : 'SIGNING IN...'
        : isSignup
          ? 'CREATE ACCOUNT'
          : 'SIGN IN'
    );
    submitBtn.type = 'submit';
    submitBtn.disabled = busy;
    actions.appendChild(submitBtn);

    const switchBtn = el(
      'button',
      'btn btn-outline',
      isSignup ? 'BACK TO SIGN IN' : 'CREATE AN ACCOUNT'
    );
    switchBtn.type = 'button';
    switchBtn.disabled = busy;
    switchBtn.addEventListener('click', () => {
      mode = isSignup ? 'signin' : 'signup';
      message = '';
      messageIsError = false;
      renderCard();
    });
    actions.appendChild(switchBtn);
    form.appendChild(actions);

    const handleSubmit = async (e) => {
      if (e) e.preventDefault();
      if (busy) return;

      busy = true;
      message = '';
      messageIsError = false;
      submitBtn.disabled = true;
      switchBtn.disabled = true;
      userInput.disabled = true;
      passInput.disabled = true;
      submitBtn.textContent = isSignup ? 'CREATING...' : 'SIGNING IN...';
      msgEl.hidden = true;

      const opts = { baseUrl: firestoreBaseUrl, storageKey: sessionKey };
      const result = isSignup
        ? await signUpWithFirestore(usernameDraft, passwordDraft, opts)
        : await signInWithFirestore(usernameDraft, passwordDraft, opts);

      busy = false;

      if (!result.ok) {
        message = result.error;
        messageIsError = true;
        renderCard();
        return;
      }

      passwordDraft = '';
      showPassword = false;
      message = '';
      messageIsError = false;
      onAuthenticated(result.session);
    };

    form.addEventListener('submit', handleSubmit);
    form.addEventListener('keydown', (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        handleSubmit(e);
      }
    });

    card.appendChild(form);
    card.appendChild(el('div', 'auth-footer mono', `SESSION: SECURE · ${appVersion.toUpperCase()}`));

    screen.appendChild(card);
  }

  renderCard();
  return screen;
}
