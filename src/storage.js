// Zero-dependency IndexedDB adapter for SPACED / CALCULATOR local storage.
// Stores calculation history (max 50 items) and calculator preferences
// (`syncHistory`, `highPrecision`) inside `spaced:calculator` v1.
// Shared global keys (`spaced:session`, `spaced:theme`) remain in localStorage per SPACED spec.

export const IDB_NAME = 'spaced:calculator';
export const IDB_VERSION = 1;
export const HISTORY_STORE = 'entries';
export const PREFS_STORE = 'prefs';

export const LEGACY_HISTORY_KEY = 'spaced:calculator:history';
export const LEGACY_SYNC_PREF_KEY = 'spaced:calculator:syncHistory';
export const LEGACY_HIGH_PRECISION_KEY = 'spaced:calculator:highPrecision';

export const PREF_SYNC_HISTORY = 'syncHistory';
export const PREF_HIGH_PRECISION = 'highPrecision';
export const PREF_INFINITY_APP = 'infinityApp';

function getIndexedDB(override) {
  if (override !== undefined) return override;
  return typeof globalThis !== 'undefined' ? globalThis.indexedDB || null : null;
}

function getStorage(override) {
  if (override !== undefined) return override;
  try {
    return typeof globalThis !== 'undefined' ? globalThis.localStorage || null : null;
  } catch {
    return null;
  }
}

function requestToPromise(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Open the `spaced:calculator` IndexedDB database (v1) with `entries` and `prefs` stores.
 */
export function openCalculatorDb({ indexedDBImpl } = {}) {
  const idb = getIndexedDB(indexedDBImpl);
  if (!idb || typeof idb.open !== 'function') {
    return Promise.resolve(null);
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const req = idb.open(IDB_NAME, IDB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event?.target?.result || req.result;
      if (!db.objectStoreNames.contains(HISTORY_STORE)) {
        db.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(PREFS_STORE)) {
        db.createObjectStore(PREFS_STORE, { keyPath: 'key' });
      }
    };

    req.onsuccess = () => {
      if (settled) return;
      settled = true;
      resolve(req.result);
    };

    req.onerror = () => {
      if (settled) return;
      settled = true;
      reject(req.error || new Error('Failed to open IndexedDB'));
    };

    req.onblocked = () => {
      if (settled) return;
      settled = true;
      reject(new Error('IndexedDB open blocked'));
    };
  });
}

function safeReadLegacy(storage, key) {
  if (!storage) return { exists: false, raw: null };
  try {
    const raw = storage.getItem(key);
    return { exists: raw !== null, raw };
  } catch {
    return { exists: false, raw: null };
  }
}

function safeRemoveLegacy(storage, key) {
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // Ignore storage removal errors cleanly.
  }
}

/**
 * Parse legacy JSON history array safely.
 */
function parseLegacyHistory(raw) {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) || (parsed && typeof parsed === 'object') ? parsed : [];
  } catch {
    return [];
  }
}

function prefsListToMap(rows) {
  const map = new Map();
  if (!Array.isArray(rows)) return map;
  for (const row of rows) {
    if (row && typeof row.key === 'string') {
      map.set(row.key, row.value);
    }
  }
  return map;
}

/**
 * Create a serialized IndexedDB repository with safe one-time migration from
 * legacy localStorage keys (`spaced:calculator:history`, `syncHistory`, `highPrecision`).
 * Legacy keys are deleted strictly AFTER the IndexedDB write transaction commits.
 */
export function createCalculatorStorage({
  indexedDBImpl,
  storageImpl,
  normalizeHistory = (items) => (Array.isArray(items) ? items : []),
} = {}) {
  let dbPromise = null;
  let dbAvailable = true;
  let writeQueue = Promise.resolve();

  function getDb() {
    if (!dbAvailable) return Promise.resolve(null);
    if (!dbPromise) {
      dbPromise = openCalculatorDb({ indexedDBImpl })
        .then((db) => {
          if (!db) dbAvailable = false;
          return db;
        })
        .catch(() => {
          dbAvailable = false;
          return null;
        });
    }
    return dbPromise;
  }

  function enqueueWrite(fn) {
    const next = writeQueue.then(fn, fn);
    writeQueue = next.catch(() => {});
    return next;
  }

  function readLegacyFallback() {
    const storage = getStorage(storageImpl);
    const legacyHist = safeReadLegacy(storage, LEGACY_HISTORY_KEY);
    const legacySync = safeReadLegacy(storage, LEGACY_SYNC_PREF_KEY);
    const legacyHp = safeReadLegacy(storage, LEGACY_HIGH_PRECISION_KEY);

    return {
      ok: false,
      migrated: false,
      history: legacyHist.exists ? normalizeHistory(parseLegacyHistory(legacyHist.raw)) : [],
      syncHistory: legacySync.exists ? legacySync.raw === 'true' : false,
      highPrecision: legacyHp.exists ? legacyHp.raw === 'true' : false,
      infinityApp: false,
    };
  }

  /**
   * Open IndexedDB, read existing history & prefs, migrate any legacy localStorage
   * values atomically, and remove legacy keys strictly after transaction commit.
   */
  async function hydrate() {
    const db = await getDb();
    if (!db) return readLegacyFallback();

    const storage = getStorage(storageImpl);
    const legacyHist = safeReadLegacy(storage, LEGACY_HISTORY_KEY);
    const legacySync = safeReadLegacy(storage, LEGACY_SYNC_PREF_KEY);
    const legacyHp = safeReadLegacy(storage, LEGACY_HIGH_PRECISION_KEY);

    let existingEntries = [];
    let existingPrefsMap = new Map();

    try {
      const readTx = db.transaction([HISTORY_STORE, PREFS_STORE], 'readonly');
      const [rawEntries, rawPrefs] = await Promise.all([
        requestToPromise(readTx.objectStore(HISTORY_STORE).getAll()),
        requestToPromise(readTx.objectStore(PREFS_STORE).getAll()),
        txDone(readTx),
      ]);
      existingEntries = Array.isArray(rawEntries) ? rawEntries : [];
      existingPrefsMap = prefsListToMap(rawPrefs);
    } catch {
      return readLegacyFallback();
    }

    const legacyItems = legacyHist.exists ? parseLegacyHistory(legacyHist.raw) : [];
    const mergedHistory = legacyHist.exists
      ? normalizeHistory([...existingEntries, ...(Array.isArray(legacyItems) ? legacyItems : Object.values(legacyItems))])
      : normalizeHistory(existingEntries);

    const hasSyncInIdb = existingPrefsMap.has(PREF_SYNC_HISTORY);
    const hasHpInIdb = existingPrefsMap.has(PREF_HIGH_PRECISION);
    const hasInfinityInIdb = existingPrefsMap.has(PREF_INFINITY_APP);

    const nextSyncHistory = hasSyncInIdb
      ? Boolean(existingPrefsMap.get(PREF_SYNC_HISTORY))
      : legacySync.exists
        ? legacySync.raw === 'true'
        : false;

    const nextHighPrecision = hasHpInIdb
      ? Boolean(existingPrefsMap.get(PREF_HIGH_PRECISION))
      : legacyHp.exists
        ? legacyHp.raw === 'true'
        : false;

    const nextInfinityApp = hasInfinityInIdb
      ? Boolean(existingPrefsMap.get(PREF_INFINITY_APP))
      : false;

    const keysToRemove = [];
    const shouldWriteHistory = legacyHist.exists;
    const prefsToWrite = [];

    if (legacyHist.exists) keysToRemove.push(LEGACY_HISTORY_KEY);
    if (legacySync.exists) {
      if (!hasSyncInIdb) {
        prefsToWrite.push({ key: PREF_SYNC_HISTORY, value: nextSyncHistory });
      }
      keysToRemove.push(LEGACY_SYNC_PREF_KEY);
    }
    if (legacyHp.exists) {
      if (!hasHpInIdb) {
        prefsToWrite.push({ key: PREF_HIGH_PRECISION, value: nextHighPrecision });
      }
      keysToRemove.push(LEGACY_HIGH_PRECISION_KEY);
    }

    let migrated = false;
    if (shouldWriteHistory || prefsToWrite.length > 0) {
      try {
        const stores = [];
        if (shouldWriteHistory) stores.push(HISTORY_STORE);
        if (prefsToWrite.length > 0) stores.push(PREFS_STORE);

        const writeTx = db.transaction(stores, 'readwrite');
        if (shouldWriteHistory) {
          const histStore = writeTx.objectStore(HISTORY_STORE);
          histStore.clear();
          for (const item of mergedHistory) {
            histStore.put(item);
          }
        }
        if (prefsToWrite.length > 0) {
          const prefStore = writeTx.objectStore(PREFS_STORE);
          for (const pref of prefsToWrite) {
            prefStore.put(pref);
          }
        }

        // Wait until IndexedDB commits before removing any legacy localStorage keys.
        await txDone(writeTx);
        migrated = true;
        for (const key of keysToRemove) {
          safeRemoveLegacy(storage, key);
        }
      } catch {
        // Leave legacy localStorage keys untouched if migration commit fails.
        return {
          ok: false,
          migrated: false,
          history: mergedHistory,
          syncHistory: nextSyncHistory,
          highPrecision: nextHighPrecision,
          infinityApp: nextInfinityApp,
        };
      }
    } else if (keysToRemove.length > 0) {
      for (const key of keysToRemove) {
        safeRemoveLegacy(storage, key);
      }
    }

    return {
      ok: true,
      migrated,
      history: mergedHistory,
      syncHistory: nextSyncHistory,
      highPrecision: nextHighPrecision,
      infinityApp: nextInfinityApp,
    };
  }

  /**
   * Read normalized history directly from IndexedDB (empty array if unavailable).
   */
  async function readHistory() {
    const db = await getDb();
    if (!db) return [];
    try {
      const tx = db.transaction(HISTORY_STORE, 'readonly');
      const rows = await requestToPromise(tx.objectStore(HISTORY_STORE).getAll());
      await txDone(tx);
      return normalizeHistory(rows);
    } catch {
      return [];
    }
  }

  /**
   * Atomically replace the `entries` object store with normalized, capped history items.
   */
  function writeHistory(items) {
    const normalized = normalizeHistory(items);
    return enqueueWrite(async () => {
      const db = await getDb();
      if (!db) return { ok: false, items: normalized };
      try {
        const tx = db.transaction(HISTORY_STORE, 'readwrite');
        const store = tx.objectStore(HISTORY_STORE);
        store.clear();
        for (const item of normalized) {
          store.put(item);
        }
        await txDone(tx);
        return { ok: true, items: normalized };
      } catch {
        return { ok: false, items: normalized };
      }
    });
  }

  /**
   * Read a single boolean preference from the `prefs` object store.
   */
  async function readPref(key, fallback = false) {
    const db = await getDb();
    if (!db) return Boolean(fallback);
    try {
      const tx = db.transaction(PREFS_STORE, 'readonly');
      const row = await requestToPromise(tx.objectStore(PREFS_STORE).get(key));
      await txDone(tx);
      return row && typeof row.value === 'boolean' ? row.value : Boolean(fallback);
    } catch {
      return Boolean(fallback);
    }
  }

  /**
   * Persist a single boolean preference into the `prefs` object store.
   */
  function writePref(key, value) {
    const next = Boolean(value);
    return enqueueWrite(async () => {
      const db = await getDb();
      if (!db) return { ok: false, value: next };
      try {
        const tx = db.transaction(PREFS_STORE, 'readwrite');
        tx.objectStore(PREFS_STORE).put({ key, value: next });
        await txDone(tx);
        return { ok: true, value: next };
      } catch {
        return { ok: false, value: next };
      }
    });
  }

  /**
   * Close the underlying database handle if open (useful in tests).
   */
  async function close() {
    if (!dbPromise) return;
    const db = await dbPromise;
    dbPromise = null;
    if (db && typeof db.close === 'function') {
      db.close();
    }
  }

  return {
    hydrate,
    readHistory,
    writeHistory,
    readPref,
    writePref,
    close,
  };
}
