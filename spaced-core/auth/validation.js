// Credential validation & platform shortcut helper for SPACED auth.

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
