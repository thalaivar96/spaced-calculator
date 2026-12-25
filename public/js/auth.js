// Firebase Realtime Database REST authentication (zero firebase/auth, zero SDK, zero analytics).
import {
  PBKDF2_ITERATIONS,
  derivePasswordHashHex,
  generateSaltHex,
  timingSafeEqualHex,
} from './crypto.js';
import { isValidPassword, isValidUsername, normalizeUsername } from './format.js';

export const RTDB_BASE_URL =
  'https://spaced-2027-default-rtdb.asia-southeast1.firebasedatabase.app';
export const SESSION_STORAGE_KEY = 'spaced:session';

const REQUEST_TIMEOUT_MS = 8000;

export function readSession() {
  try {
    const raw = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      typeof parsed.username !== 'string' ||
      !isValidUsername(normalizeUsername(parsed.username))
    ) {
      return null;
    }
    return {
      username: normalizeUsername(parsed.username),
      signedInAt: typeof parsed.signedInAt === 'string' ? parsed.signedInAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveSession(username) {
  const normalized = normalizeUsername(username);
  const session = {
    username: normalized,
    signedInAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
  } catch {
    // Ignore quota errors cleanly.
  }
  return session;
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_STORAGE_KEY);
  } catch {
    // Ignore storage errors cleanly.
  }
}

async function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      ...options,
      signal: controller.signal,
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

function accountUrl(username) {
  return `${RTDB_BASE_URL}/accounts/${encodeURIComponent(username)}.json`;
}

/**
 * Sign in against RTDB `/accounts/{username}.json` using PBKDF2-HMAC-SHA256.
 * Returns { ok: true, session } or { ok: false, error }.
 */
export async function signInWithRtdb(rawUsername, password) {
  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    return { ok: false, error: 'Invalid username' };
  }
  if (!isValidPassword(password)) {
    return { ok: false, error: 'Password min 6 chars' };
  }

  let res;
  try {
    res = await fetchWithTimeout(accountUrl(username), { method: 'GET' });
  } catch {
    return { ok: false, error: 'No connection' };
  }

  if (!res.ok) {
    return { ok: false, error: 'No connection' };
  }

  let record;
  try {
    record = await res.json();
  } catch {
    return { ok: false, error: 'No connection' };
  }

  if (
    !record ||
    typeof record.salt !== 'string' ||
    typeof record.hash !== 'string' ||
    typeof record.iterations !== 'number' ||
    !Number.isInteger(record.iterations) ||
    record.iterations < PBKDF2_ITERATIONS ||
    record.iterations > 1000000
  ) {
    return { ok: false, error: 'Invalid credentials' };
  }

  let derivedHex;
  try {
    derivedHex = await derivePasswordHashHex(password, record.salt, record.iterations);
  } catch {
    return { ok: false, error: 'Invalid credentials' };
  }

  if (!timingSafeEqualHex(derivedHex, record.hash)) {
    return { ok: false, error: 'Invalid credentials' };
  }

  return { ok: true, session: saveSession(username) };
}

/**
 * Create account at RTDB `/accounts/{username}.json`.
 * Returns { ok: true, session } or { ok: false, error }.
 */
export async function signUpWithRtdb(rawUsername, password) {
  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    return { ok: false, error: 'Invalid username' };
  }
  if (!isValidPassword(password)) {
    return { ok: false, error: 'Password min 6 chars' };
  }

  // 1. Check availability.
  let checkRes;
  try {
    checkRes = await fetchWithTimeout(accountUrl(username), { method: 'GET' });
  } catch {
    return { ok: false, error: 'No connection' };
  }

  if (!checkRes.ok) {
    return { ok: false, error: 'No connection' };
  }

  let existing;
  try {
    existing = await checkRes.json();
  } catch {
    return { ok: false, error: 'No connection' };
  }

  if (existing !== null) {
    return { ok: false, error: 'Username taken' };
  }

  // 2. Hash password client-side via Web Crypto PBKDF2-HMAC-SHA256.
  const salt = generateSaltHex();
  const hash = await derivePasswordHashHex(password, salt, PBKDF2_ITERATIONS);

  const payload = {
    username,
    salt,
    hash,
    iterations: PBKDF2_ITERATIONS,
    createdAt: new Date().toISOString(),
  };

  // 3. Write record via PUT (RTDB rule blocks overwriting existing records via !data.exists()).
  let putRes;
  try {
    putRes = await fetchWithTimeout(accountUrl(username), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    return { ok: false, error: 'No connection' };
  }

  if (putRes.status === 401 || putRes.status === 403) {
    return { ok: false, error: 'Username taken' };
  }
  if (!putRes.ok) {
    return { ok: false, error: 'No connection' };
  }

  return { ok: true, session: saveSession(username) };
}
