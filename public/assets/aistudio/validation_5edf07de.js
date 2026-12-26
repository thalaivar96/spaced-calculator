// Credential validation & platform shortcut helper for SPACED auth.

// Firebase Realtime Database paths forbid '.', so usernames allow a-z, 0-9, '_', and '-'.
const USERNAME_RE = /^[a-z0-9_-]{3,20}$/;

export function normalizeUsername(raw) {
  return String(raw ?? '').trim().toLowerCase();
}

export function isValidUsername(username) {
  return USERNAME_RE.test(username);
}

export function isValidPassword(password) {
  return typeof password === 'string' && password.length >= 6;
}

/**
 * Detect macOS / Apple desktop platform for adaptive keyboard hint.
 */
export function isAppleDesktop() {
  if (typeof navigator === 'undefined') return false;
  const platform = (navigator.userAgentData?.platform || navigator.platform || '').toLowerCase();
  return platform.includes('mac');
}
