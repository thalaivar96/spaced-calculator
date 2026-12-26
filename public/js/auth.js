// Cloud Firestore REST API v1 authentication (zero firebase/auth, zero SDK, zero analytics).
// RTDB_BASE_URL remains exported for sync preferences in history.js.
import {
  PBKDF2_ITERATIONS,
  derivePasswordHashHex,
  generateSaltHex,
  timingSafeEqualHex,
} from './crypto.js';
import { isValidPassword, isValidUsername, normalizeUsername } from './format.js';

export const FIRESTORE_PROJECT_ID = 'spaced-2027';
export const FIRESTORE_DATABASE_ID = '(default)';
export const FIRESTORE_BASE_URL =
  `https://firestore.googleapis.com/v1/projects/${FIRESTORE_PROJECT_ID}/databases/${FIRESTORE_DATABASE_ID}/documents`;
export const RTDB_BASE_URL =
  'https://spaced-2027-default-rtdb.asia-southeast1.firebasedatabase.app';
export const SESSION_STORAGE_KEY = 'spaced:session';

const REQUEST_TIMEOUT_MS = 8000;
const MAX_PBKDF2_ITERATIONS = 1000000;
const SALT_HEX_RE = /^[0-9a-fA-F]{32}$/;
const HASH_HEX_RE = /^[0-9a-fA-F]{64}$/;
const INT_STR_RE = /^\d+$/;

export function readSession(storageKey = SESSION_STORAGE_KEY) {
  try {
    const raw = localStorage.getItem(storageKey);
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
      signedInAt:
        typeof parsed.signedInAt === 'string' ? parsed.signedInAt : new Date().toISOString(),
    };
  } catch {
    return null;
  }
}

export function saveSession(username, storageKey = SESSION_STORAGE_KEY) {
  const normalized = normalizeUsername(username);
  const session = {
    username: normalized,
    signedInAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(storageKey, JSON.stringify(session));
  } catch {
    // Ignore quota errors cleanly.
  }
  return session;
}

export function clearSession(storageKey = SESSION_STORAGE_KEY) {
  try {
    localStorage.removeItem(storageKey);
  } catch {
    // Ignore storage errors cleanly.
  }
}

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || FIRESTORE_BASE_URL).replace(/\/+$/, '');
}

function accountDocUrl(username, baseUrl = FIRESTORE_BASE_URL) {
  return `${normalizeBaseUrl(baseUrl)}/accounts/${encodeURIComponent(username)}`;
}

function accountsCreateUrl(username, baseUrl = FIRESTORE_BASE_URL) {
  return `${normalizeBaseUrl(baseUrl)}/accounts?documentId=${encodeURIComponent(username)}`;
}

/**
 * Encode an account payload into Cloud Firestore REST API v1 typed fields.
 * Note: Firestore REST encodes 64-bit integerValue fields as quoted strings.
 */
export function encodeAccountFields(payload) {
  return {
    fields: {
      username: { stringValue: String(payload.username) },
      salt: { stringValue: String(payload.salt) },
      hash: { stringValue: String(payload.hash) },
      iterations: { integerValue: String(Math.trunc(payload.iterations)) },
      createdAt: { stringValue: String(payload.createdAt) },
    },
  };
}

/**
 * Decode a Cloud Firestore REST API v1 account document into a plain object.
 * Returns null if required fields are absent or malformed.
 */
export function decodeAccountDocument(doc) {
  if (!doc || typeof doc !== 'object' || !doc.fields || typeof doc.fields !== 'object') {
    return null;
  }
  const f = doc.fields;
  const username = typeof f.username?.stringValue === 'string' ? f.username.stringValue : null;
  const salt = typeof f.salt?.stringValue === 'string' ? f.salt.stringValue : null;
  const hash = typeof f.hash?.stringValue === 'string' ? f.hash.stringValue : null;
  const createdAt = typeof f.createdAt?.stringValue === 'string' ? f.createdAt.stringValue : null;

  const rawIterations = f.iterations?.integerValue;
  if (
    rawIterations === undefined ||
    rawIterations === null ||
    !INT_STR_RE.test(String(rawIterations))
  ) {
    return null;
  }
  const iterations = Number.parseInt(String(rawIterations), 10);
  if (!Number.isSafeInteger(iterations)) {
    return null;
  }

  if (!username || !salt || !hash || !createdAt) {
    return null;
  }

  return { username, salt, hash, iterations, createdAt };
}

async function fetchWithTimeout(url, options = {}, fetchImpl = fetch) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetchImpl(url, {
      ...options,
      signal: controller.signal,
      cache: 'no-store',
    });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sign in against Firestore `/accounts/{username}` using PBKDF2-HMAC-SHA256.
 * Returns { ok: true, session } or { ok: false, error }.
 */
export async function signInWithFirestore(
  rawUsername,
  password,
  { baseUrl = FIRESTORE_BASE_URL, storageKey = SESSION_STORAGE_KEY, fetchImpl = fetch } = {}
) {
  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    return { ok: false, error: 'Invalid username' };
  }
  if (!isValidPassword(password)) {
    return { ok: false, error: 'Password min 6 chars' };
  }

  let res;
  try {
    res = await fetchWithTimeout(accountDocUrl(username, baseUrl), { method: 'GET' }, fetchImpl);
  } catch {
    return { ok: false, error: 'No connection' };
  }

  if (res.status === 404) {
    return { ok: false, error: 'Invalid credentials' };
  }
  if (!res.ok) {
    return { ok: false, error: 'No connection' };
  }

  let doc;
  try {
    doc = await res.json();
  } catch {
    return { ok: false, error: 'No connection' };
  }

  const record = decodeAccountDocument(doc);
  if (
    !record ||
    record.username !== username ||
    !SALT_HEX_RE.test(record.salt) ||
    !HASH_HEX_RE.test(record.hash) ||
    record.iterations < PBKDF2_ITERATIONS ||
    record.iterations > MAX_PBKDF2_ITERATIONS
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

  return { ok: true, session: saveSession(username, storageKey) };
}

/**
 * Create account atomically at Firestore `/accounts/{username}` via POST ?documentId=.
 * Returns { ok: true, session } or { ok: false, error }.
 */
export async function signUpWithFirestore(
  rawUsername,
  password,
  { baseUrl = FIRESTORE_BASE_URL, storageKey = SESSION_STORAGE_KEY, fetchImpl = fetch } = {}
) {
  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    return { ok: false, error: 'Invalid username' };
  }
  if (!isValidPassword(password)) {
    return { ok: false, error: 'Password min 6 chars' };
  }

  // 1. Check availability before running PBKDF2.
  let checkRes;
  try {
    checkRes = await fetchWithTimeout(
      accountDocUrl(username, baseUrl),
      { method: 'GET' },
      fetchImpl
    );
  } catch {
    return { ok: false, error: 'No connection' };
  }

  if (checkRes.status === 200) {
    return { ok: false, error: 'Username taken' };
  }
  if (checkRes.status !== 404) {
    return { ok: false, error: 'No connection' };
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

  // 3. Create document atomically via POST ?documentId={username}.
  // Firestore returns 409 Conflict if the document already exists; rules also forbid update/delete.
  let postRes;
  try {
    postRes = await fetchWithTimeout(
      accountsCreateUrl(username, baseUrl),
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(encodeAccountFields(payload)),
      },
      fetchImpl
    );
  } catch {
    return { ok: false, error: 'No connection' };
  }

  if (postRes.status === 409 || postRes.status === 401 || postRes.status === 403) {
    return { ok: false, error: 'Username taken' };
  }
  if (!postRes.ok) {
    return { ok: false, error: 'No connection' };
  }

  return { ok: true, session: saveSession(username, storageKey) };
}
