import { AnimationScene } from './types';
import { countSceneDrawings } from './perfEngine';

const DB_NAME = 'toonse_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'projects';
const ACTIVE_KEY = 'active_scene_v2';
const LEGACY_LS_KEY = 'toonse_harmony_scene_v1';

// Threshold above which synchronous localStorage serialization is skipped in favor of async IndexedDB
const LOCALSTORAGE_MAX_DRAWINGS = 1200;

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openStudioDB(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
      req.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

/**
 * Saves the scene asynchronously into IndexedDB (supports massive 100k-drawing projects
 * via structured clone without blocking UI frames or hitting 5MB localStorage limits).
 * Falls back gracefully to localStorage only for small scenes if IndexedDB is unavailable.
 */
export async function saveSceneAsync(scene: AnimationScene): Promise<boolean> {
  const drawingCount = countSceneDrawings(scene);
  try {
    const db = await openStudioDB();
    if (db) {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(scene, ACTIVE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IDB write failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IDB write aborted'));
      });
      if (drawingCount <= LOCALSTORAGE_MAX_DRAWINGS && typeof localStorage !== 'undefined') {
        try {
          const raw = JSON.stringify(scene);
          if (raw.length < 2_500_000) {
            localStorage.setItem(LEGACY_LS_KEY, raw);
          }
        } catch {
          // Non-fatal since IndexedDB succeeded
        }
      }
      return true;
    }
  } catch {
    // Fall through to guarded localStorage fallback below
  }

  if (drawingCount <= LOCALSTORAGE_MAX_DRAWINGS && typeof localStorage !== 'undefined') {
    try {
      const raw = JSON.stringify(scene);
      if (raw.length < 3_500_000) {
        localStorage.setItem(LEGACY_LS_KEY, raw);
        return true;
      }
    } catch {
      // Safe no-op on quota errors
    }
  }
  return false;
}

/**
 * Loads the persisted scene asynchronously from IndexedDB (falling back to legacy localStorage).
 */
export async function loadSceneAsync(): Promise<AnimationScene | null> {
  try {
    const db = await openStudioDB();
    if (db) {
      const found = await new Promise<AnimationScene | null>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(ACTIVE_KEY);
        req.onsuccess = () => resolve((req.result as AnimationScene | undefined) ?? null);
        req.onerror = () => resolve(null);
      });
      if (found && isValidSceneShape(found)) {
        return found;
      }
    }
  } catch {
    // Fall through to legacy localStorage
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(LEGACY_LS_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as AnimationScene;
      if (isValidSceneShape(parsed)) return parsed;
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Clears all persisted studio project data (used by ErrorBoundary emergency reset).
 */
export async function clearPersistedSceneAsync(): Promise<void> {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(LEGACY_LS_KEY);
    }
  } catch {
    // ignore
  }
  try {
    const db = await openStudioDB();
    if (db) {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).delete(ACTIVE_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    }
  } catch {
    // ignore
  }
}

export function isValidSceneShape(candidate: unknown): candidate is AnimationScene {
  if (!candidate || typeof candidate !== 'object') return false;
  const s = candidate as Partial<AnimationScene>;
  return (
    typeof s.width === 'number' &&
    s.width > 0 &&
    typeof s.height === 'number' &&
    s.height > 0 &&
    typeof s.fps === 'number' &&
    s.fps > 0 &&
    Array.isArray(s.layers) &&
    s.layers.length > 0 &&
    Array.isArray(s.palette)
  );
}
