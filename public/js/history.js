// Offline-tolerant calculation history cache + RTDB REST sync (last 50 items).
import { RTDB_BASE_URL } from './auth.js';
import { isValidUsername, normalizeUsername } from './format.js';

export const HISTORY_STORAGE_KEY = 'spaced:calculator:history';
export const SYNC_PREF_STORAGE_KEY = 'spaced:calculator:syncHistory';
export const MAX_HISTORY_ITEMS = 50;

const REQUEST_TIMEOUT_MS = 8000;

/**
 * Parse raw RTDB preference object into a strict boolean (defaults to false / OFF).
 */
export function parseSyncPref(raw) {
  if (raw && typeof raw === 'object' && typeof raw.historySync === 'boolean') {
    return raw.historySync;
  }
  return false;
}

export function readLocalSyncPref() {
  try {
    return localStorage.getItem(SYNC_PREF_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function writeLocalSyncPref(enabled) {
  const next = Boolean(enabled);
  try {
    localStorage.setItem(SYNC_PREF_STORAGE_KEY, next ? 'true' : 'false');
  } catch {
    // Ignore storage quota issues.
  }
  return next;
}

function sanitizeItem(item) {
  if (!item || typeof item !== 'object') return null;
  if (typeof item.expression !== 'string' || typeof item.result !== 'string') return null;
  const timestamp =
    typeof item.timestamp === 'string' && !Number.isNaN(Date.parse(item.timestamp))
      ? item.timestamp
      : new Date().toISOString();
  const rawResult =
    typeof item.rawResult === 'string' && item.rawResult.trim()
      ? item.rawResult.trim()
      : item.result.replaceAll(',', '').replaceAll('−', '-');
  const id =
    typeof item.id === 'string' && item.id
      ? item.id
      : `${Date.parse(timestamp)}-${item.expression.length}-${item.result.length}`;
  const angleMode = item.angleMode === 'RAD' ? 'RAD' : item.angleMode === 'DEG' ? 'DEG' : undefined;
  const rawAtoms =
    Array.isArray(item.rawAtoms) && item.rawAtoms.every((a) => typeof a === 'string')
      ? item.rawAtoms.slice(0, 200)
      : undefined;
  const entry = {
    id,
    expression: item.expression,
    result: item.result,
    rawResult,
    timestamp,
  };
  if (angleMode) entry.angleMode = angleMode;
  if (rawAtoms && rawAtoms.length > 0) entry.rawAtoms = rawAtoms;
  return entry;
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
    const item = sanitizeItem(entry);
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

export function readLocalHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    return normalizeHistoryList(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function writeLocalHistory(items) {
  const normalized = normalizeHistoryList(items);
  try {
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Ignore storage quota issues.
  }
  return normalized;
}

export function createHistoryEntry({ expression, result, rawResult, rawAtoms, angleMode }) {
  const now = new Date();
  const rand =
    typeof globalThis.crypto?.randomUUID === 'function'
      ? globalThis.crypto.randomUUID().slice(0, 8)
      : Math.random().toString(36).slice(2, 10);
  const entry = {
    id: `${now.getTime()}-${rand}`,
    expression: String(expression),
    result: String(result),
    rawResult: String(rawResult),
    timestamp: now.toISOString(),
  };
  if (angleMode === 'DEG' || angleMode === 'RAD') entry.angleMode = angleMode;
  if (Array.isArray(rawAtoms) && rawAtoms.length > 0) {
    entry.rawAtoms = rawAtoms.slice(0, 200);
  }
  return entry;
}

function historyUrl(username) {
  const normalized = normalizeUsername(username);
  return `${RTDB_BASE_URL}/data/${encodeURIComponent(normalized)}/calculator/history.json`;
}

function prefsUrl(username) {
  const normalized = normalizeUsername(username);
  return `${RTDB_BASE_URL}/data/${encodeURIComponent(normalized)}/calculator/prefs.json`;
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

/**
 * Read historySync preference from RTDB `/data/{username}/calculator/prefs.json`.
 * Defaults to false (OFF) when unset.
 */
export async function fetchSyncPrefFromRtdb(username) {
  const normalizedUser = normalizeUsername(username);
  if (!isValidUsername(normalizedUser)) {
    return { ok: false, enabled: readLocalSyncPref(), error: 'Invalid username' };
  }

  try {
    const res = await fetchWithTimeout(prefsUrl(normalizedUser), { method: 'GET' });
    if (!res.ok) return { ok: false, enabled: readLocalSyncPref(), error: 'No connection' };
    const remoteRaw = await res.json();
    const enabled = parseSyncPref(remoteRaw);
    writeLocalSyncPref(enabled);
    return { ok: true, enabled };
  } catch {
    return { ok: false, enabled: readLocalSyncPref(), error: 'No connection' };
  }
}

/**
 * Persist historySync preference to RTDB `/data/{username}/calculator/prefs.json`.
 */
export async function pushSyncPrefToRtdb(username, enabled) {
  const normalizedUser = normalizeUsername(username);
  if (!isValidUsername(normalizedUser)) {
    return { ok: false, error: 'Invalid username' };
  }

  const next = Boolean(enabled);
  try {
    const res = await fetchWithTimeout(prefsUrl(normalizedUser), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        historySync: next,
        updatedAt: new Date().toISOString(),
      }),
    });
    if (!res.ok) return { ok: false, error: 'No connection' };
    return { ok: true, enabled: next };
  } catch {
    return { ok: false, error: 'No connection' };
  }
}

/**
 * Push history array (last 50 items) to RTDB. Fails silently/gracefully offline.
 */
export async function pushHistoryToRtdb(username, items) {
  const normalizedUser = normalizeUsername(username);
  if (!isValidUsername(normalizedUser)) return { ok: false, error: 'Invalid username' };

  const capped = normalizeHistoryList(items);
  try {
    const res = await fetchWithTimeout(historyUrl(normalizedUser), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(capped),
    });
    if (!res.ok) return { ok: false, error: 'No connection' };
    return { ok: true, items: capped };
  } catch {
    return { ok: false, error: 'No connection' };
  }
}

/**
 * Pull remote history from RTDB and merge with local cache.
 */
export async function syncHistoryFromRtdb(username, localItems) {
  const normalizedUser = normalizeUsername(username);
  if (!isValidUsername(normalizedUser)) return { ok: false, items: localItems, error: 'Invalid username' };

  try {
    const res = await fetchWithTimeout(historyUrl(normalizedUser), { method: 'GET' });
    if (!res.ok) return { ok: false, items: localItems, error: 'No connection' };
    const remoteRaw = await res.json();
    const remoteItems = normalizeHistoryList(remoteRaw);
    const merged = mergeHistoryLists(localItems, remoteItems);
    writeLocalHistory(merged);
    if (merged.length > remoteItems.length) {
      await pushHistoryToRtdb(normalizedUser, merged);
    }
    return { ok: true, items: merged };
  } catch {
    return { ok: false, items: localItems, error: 'No connection' };
  }
}
