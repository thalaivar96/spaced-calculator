// Offline-tolerant calculation history cache (IndexedDB) + minimal Firestore REST sync (last 50 items).
// Firestore stores only { items: [{ id, rawAtoms, angleMode, timestamp }], updatedAt } — no redundant username or results.
// Derived expression/result/rawResult are recalculated locally in standard 12-digit precision and stored in IndexedDB.
// Sync preference (historySync ON/OFF) intentionally remains on Firebase Realtime Database and cached locally in IndexedDB.
import { FIRESTORE_BASE_URL } from '@spaced/core/auth/client';
import { isValidUsername, normalizeUsername } from '@spaced/core/auth/validation';
import { evaluateAtoms, formatDisplayNumber, formatExpressionAtoms } from './math.js';
import {
  LEGACY_HIGH_PRECISION_KEY,
  LEGACY_HISTORY_KEY,
  LEGACY_SYNC_PREF_KEY,
  PREF_HIGH_PRECISION,
  PREF_INFINITY_APP,
  PREF_SYNC_HISTORY,
  createCalculatorStorage,
} from './storage.js';

export const RTDB_BASE_URL = 'https://spaced-2027-default-rtdb.asia-southeast1.firebasedatabase.app';
export const HISTORY_STORAGE_KEY = LEGACY_HISTORY_KEY;
export const SYNC_PREF_STORAGE_KEY = LEGACY_SYNC_PREF_KEY;
export const HIGH_PRECISION_STORAGE_KEY = LEGACY_HIGH_PRECISION_KEY;
export const MAX_HISTORY_ITEMS = 50;

const REQUEST_TIMEOUT_MS = 8000;
const MAX_ID_LEN = 100;
const MAX_EXPR_LEN = 500;
const MAX_RESULT_LEN = 200;
const MAX_ATOMS = 200;
const MAX_ATOM_LEN = 20;

/**
 * Parse raw RTDB preference object into a strict boolean (defaults to false / OFF).
 */
export function parseSyncPref(raw) {
  if (raw && typeof raw === 'object' && typeof raw.historySync === 'boolean') {
    return raw.historySync;
  }
  return false;
}

/**
 * Validate a history entry's minimal fields and recalculate expression/result/rawResult
 * locally in standard precision (12 fractional digits). Drops entries lacking rawAtoms.
 */
export function hydrateHistoryEntry(item) {
  if (!item || typeof item !== 'object') return null;
  if (
    !Array.isArray(item.rawAtoms) ||
    item.rawAtoms.length === 0 ||
    !item.rawAtoms.every((a) => typeof a === 'string' && a.length > 0 && a.length <= MAX_ATOM_LEN)
  ) {
    return null;
  }

  const rawAtoms = item.rawAtoms.slice(0, MAX_ATOMS);
  const angleMode = item.angleMode === 'RAD' ? 'RAD' : 'DEG';
  const timestamp =
    typeof item.timestamp === 'string' && !Number.isNaN(Date.parse(item.timestamp))
      ? item.timestamp.slice(0, 40)
      : new Date().toISOString();

  const evaluated = evaluateAtoms(rawAtoms, {
    angleMode,
    requireOp: false,
    highPrecision: false,
  });
  if (!evaluated || !evaluated.ok || typeof evaluated.value !== 'string') {
    return null;
  }

  const expression = formatExpressionAtoms(rawAtoms).slice(0, MAX_EXPR_LEN);
  const rawResult = evaluated.value.slice(0, MAX_RESULT_LEN);
  const result = formatDisplayNumber(rawResult, {
    preserveTyping: false,
    highPrecision: false,
  }).slice(0, MAX_RESULT_LEN);
  const id = (
    typeof item.id === 'string' && item.id.trim()
      ? item.id.trim()
      : `${Date.parse(timestamp)}-${rawAtoms.length}-${angleMode}`
  ).slice(0, MAX_ID_LEN);

  return {
    id,
    rawAtoms,
    angleMode,
    timestamp,
    expression,
    result,
    rawResult,
  };
}

export function normalizeHistoryList(raw) {
  let list = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (raw && typeof raw === 'object') {
    list = Object.values(raw);
  }
  const seen = new Set();
  const cleaned = [];
  for (const entry of list) {
    const item = hydrateHistoryEntry(entry);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    cleaned.push(item);
  }
  cleaned.sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp));
  return cleaned.slice(0, MAX_HISTORY_ITEMS);
}

export function mergeHistoryLists(localList, remoteList) {
  return normalizeHistoryList([...localList, ...remoteList]);
}

export const calculatorStorage = createCalculatorStorage({
  normalizeHistory: normalizeHistoryList,
});

export function hydrateStorage() {
  return calculatorStorage.hydrate();
}

export function readStoredHistory() {
  return calculatorStorage.readHistory();
}

export function writeStoredHistory(items) {
  return calculatorStorage.writeHistory(items);
}

export function readStoredSyncPref() {
  return calculatorStorage.readPref(PREF_SYNC_HISTORY, false);
}

export function writeStoredSyncPref(enabled) {
  return calculatorStorage.writePref(PREF_SYNC_HISTORY, enabled);
}

export function readStoredHighPrecision() {
  return calculatorStorage.readPref(PREF_HIGH_PRECISION, false);
}

export function writeStoredHighPrecision(enabled) {
  return calculatorStorage.writePref(PREF_HIGH_PRECISION, enabled);
}

export function readStoredInfinityApp() {
  return calculatorStorage.readPref(PREF_INFINITY_APP, false);
}

export function writeStoredInfinityApp(enabled) {
  return calculatorStorage.writePref(PREF_INFINITY_APP, enabled);
}

export function createHistoryEntry({ rawAtoms, angleMode, expression, result, rawResult }) {
  const now = new Date();
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const base = {
    id: `${now.getTime()}-${rand}`.slice(0, MAX_ID_LEN),
    rawAtoms: Array.isArray(rawAtoms) ? rawAtoms.slice(0, MAX_ATOMS).map((a) => String(a)) : [],
    angleMode: angleMode === 'RAD' ? 'RAD' : 'DEG',
    timestamp: now.toISOString(),
  };
  const hydrated = hydrateHistoryEntry(base);
  if (hydrated) return hydrated;
  return {
    ...base,
    expression: String(expression ?? '').slice(0, MAX_EXPR_LEN),
    result: String(result ?? '').slice(0, MAX_RESULT_LEN),
    rawResult: String(rawResult ?? '').slice(0, MAX_RESULT_LEN),
  };
}

function normalizeBaseUrl(baseUrl) {
  return String(baseUrl || FIRESTORE_BASE_URL).replace(/\/+$/, '');
}

function historyDocUrl(username, baseUrl = FIRESTORE_BASE_URL) {
  const normalized = normalizeUsername(username);
  return `${normalizeBaseUrl(baseUrl)}/accounts/${encodeURIComponent(normalized)}/calculator/history`;
}

function prefsUrl(username) {
  const normalized = normalizeUsername(username);
  return `${RTDB_BASE_URL}/data/${encodeURIComponent(normalized)}/calculator/prefs.json`;
}

function encodeHistoryItemValue(item) {
  return {
    mapValue: {
      fields: {
        id: { stringValue: item.id },
        rawAtoms: {
          arrayValue: {
            values: item.rawAtoms.slice(0, MAX_ATOMS).map((a) => ({ stringValue: String(a) })),
          },
        },
        angleMode: { stringValue: item.angleMode === 'RAD' ? 'RAD' : 'DEG' },
        timestamp: { stringValue: item.timestamp },
      },
    },
  };
}

/**
 * Encode capped history items into minimal Cloud Firestore REST API v1 fields.
 * Stores only { items: [{ id, rawAtoms, angleMode, timestamp }], updatedAt }.
 */
export function encodeHistoryDocument(items, updatedAt = new Date().toISOString()) {
  const capped = normalizeHistoryList(items);
  return {
    fields: {
      items: {
        arrayValue: {
          values: capped.map(encodeHistoryItemValue),
        },
      },
      updatedAt: { stringValue: String(updatedAt).slice(0, 40) },
    },
  };
}

function decodeHistoryItemValue(value) {
  const f = value?.mapValue?.fields;
  if (!f || typeof f !== 'object') return null;
  const atomValues = f.rawAtoms?.arrayValue?.values;
  if (
    !Array.isArray(atomValues) ||
    atomValues.length === 0 ||
    !atomValues.every((v) => typeof v?.stringValue === 'string')
  ) {
    return null;
  }
  return {
    id: typeof f.id?.stringValue === 'string' ? f.id.stringValue : undefined,
    rawAtoms: atomValues.map((v) => v.stringValue),
    angleMode: f.angleMode?.stringValue === 'RAD' ? 'RAD' : 'DEG',
    timestamp: typeof f.timestamp?.stringValue === 'string' ? f.timestamp.stringValue : undefined,
  };
}

/**
 * Decode a Cloud Firestore REST API v1 history document and hydrate all entries
 * locally in standard 12-digit precision. Handles empty `{ arrayValue: {} }`.
 */
export function decodeHistoryDocument(doc) {
  if (!doc || typeof doc !== 'object' || !doc.fields || typeof doc.fields !== 'object') {
    return null;
  }
  const f = doc.fields;
  if (f.items !== undefined && f.items?.arrayValue === undefined) {
    return null;
  }
  const rawValues = f.items?.arrayValue?.values;
  const list = Array.isArray(rawValues) ? rawValues.map(decodeHistoryItemValue).filter(Boolean) : [];
  return normalizeHistoryList(list);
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
 * Read historySync preference from RTDB `/data/{username}/calculator/prefs.json`.
 * Defaults to false (OFF) when unset.
 */
export async function fetchSyncPrefFromRtdb(
  username,
  {
    fetchImpl = fetch,
    fallbackEnabled = false,
    persistPref = writeStoredSyncPref,
  } = {}
) {
  const normalizedUser = normalizeUsername(username);
  if (!isValidUsername(normalizedUser)) {
    return { ok: false, enabled: Boolean(fallbackEnabled), error: 'Invalid username' };
  }

  try {
    const res = await fetchWithTimeout(prefsUrl(normalizedUser), { method: 'GET' }, fetchImpl);
    if (!res.ok) return { ok: false, enabled: Boolean(fallbackEnabled), error: 'No connection' };
    const remoteRaw = await res.json();
    const enabled = parseSyncPref(remoteRaw);
    await persistPref(enabled);
    return { ok: true, enabled };
  } catch {
    return { ok: false, enabled: Boolean(fallbackEnabled), error: 'No connection' };
  }
}

/**
 * Persist historySync preference to RTDB `/data/{username}/calculator/prefs.json`.
 */
export async function pushSyncPrefToRtdb(username, enabled, { fetchImpl = fetch } = {}) {
  const normalizedUser = normalizeUsername(username);
  if (!isValidUsername(normalizedUser)) {
    return { ok: false, error: 'Invalid username' };
  }

  const next = Boolean(enabled);
  try {
    const res = await fetchWithTimeout(
      prefsUrl(normalizedUser),
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          historySync: next,
          updatedAt: new Date().toISOString(),
        }),
      },
      fetchImpl
    );
    if (!res.ok) return { ok: false, error: 'No connection' };
    return { ok: true, enabled: next };
  } catch {
    return { ok: false, error: 'No connection' };
  }
}

/**
 * Push slim history array (last 50 items) to Firestore `/accounts/{username}/calculator/history`.
 * Uses PATCH without updateMask so Firestore creates or replaces the document atomically.
 */
export async function pushHistoryToFirestore(
  username,
  items,
  { baseUrl = FIRESTORE_BASE_URL, fetchImpl = fetch } = {}
) {
  const normalizedUser = normalizeUsername(username);
  if (!isValidUsername(normalizedUser)) return { ok: false, error: 'Invalid username' };

  const capped = normalizeHistoryList(items);
  try {
    const res = await fetchWithTimeout(
      historyDocUrl(normalizedUser, baseUrl),
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(encodeHistoryDocument(capped)),
      },
      fetchImpl
    );
    if (!res.ok) return { ok: false, error: 'No connection' };
    return { ok: true, items: capped };
  } catch {
    return { ok: false, error: 'No connection' };
  }
}

/**
 * Pull minimal remote history from Firestore, recalculate locally in standard 12-digit
 * precision, merge with local cache, and push missing local entries back.
 */
export async function syncHistoryFromFirestore(
  username,
  localItems,
  {
    baseUrl = FIRESTORE_BASE_URL,
    fetchImpl = fetch,
    persistHistory = writeStoredHistory,
  } = {}
) {
  const normalizedUser = normalizeUsername(username);
  if (!isValidUsername(normalizedUser)) {
    return { ok: false, items: localItems, error: 'Invalid username' };
  }

  try {
    const res = await fetchWithTimeout(
      historyDocUrl(normalizedUser, baseUrl),
      { method: 'GET' },
      fetchImpl
    );
    let remoteItems = [];
    if (res.status === 404) {
      remoteItems = [];
    } else if (!res.ok) {
      return { ok: false, items: localItems, error: 'No connection' };
    } else {
      const doc = await res.json();
      const decoded = decodeHistoryDocument(doc);
      if (decoded === null) {
        return { ok: false, items: localItems, error: 'No connection' };
      }
      remoteItems = decoded;
    }

    const merged = mergeHistoryLists(localItems, remoteItems);
    await persistHistory(merged);
    if (merged.length > remoteItems.length) {
      await pushHistoryToFirestore(normalizedUser, merged, { baseUrl, fetchImpl });
    }
    return { ok: true, items: merged };
  } catch {
    return { ok: false, items: localItems, error: 'No connection' };
  }
}
