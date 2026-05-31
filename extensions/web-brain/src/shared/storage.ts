import type { BufferedCapture, Settings } from "./types";
import { DEFAULT_SETTINGS } from "./types";

// ─── Chrome storage helpers ──────────────────────────────────────────────────

const STORAGE_KEYS = {
  token: "wb_token",
  baseUrl: "wb_base_url",
  mode: "wb_mode",
  paused: "wb_paused",
  denylist: "wb_denylist",
} as const;

export async function getSettings(): Promise<Settings> {
  return new Promise((resolve) => {
    chrome.storage.local.get(Object.values(STORAGE_KEYS), (items) => {
      resolve({
        baseUrl: (items[STORAGE_KEYS.baseUrl] as string) || DEFAULT_SETTINGS.baseUrl,
        token: (items[STORAGE_KEYS.token] as string) || "",
        mode: (items[STORAGE_KEYS.mode] as Settings["mode"]) || DEFAULT_SETTINGS.mode,
        paused: (items[STORAGE_KEYS.paused] as boolean) ?? DEFAULT_SETTINGS.paused,
        denylist: (items[STORAGE_KEYS.denylist] as string[]) || DEFAULT_SETTINGS.denylist,
      });
    });
  });
}

export async function saveSettings(partial: Partial<Settings>): Promise<void> {
  return new Promise((resolve) => {
    const updates: Record<string, unknown> = {};
    if (partial.baseUrl !== undefined) updates[STORAGE_KEYS.baseUrl] = partial.baseUrl;
    if (partial.token !== undefined) updates[STORAGE_KEYS.token] = partial.token;
    if (partial.mode !== undefined) updates[STORAGE_KEYS.mode] = partial.mode;
    if (partial.paused !== undefined) updates[STORAGE_KEYS.paused] = partial.paused;
    if (partial.denylist !== undefined) updates[STORAGE_KEYS.denylist] = partial.denylist;
    chrome.storage.local.set(updates, () => resolve());
  });
}

// ─── IndexedDB capture queue ─────────────────────────────────────────────────

const DB_NAME = "web-brain";
const DB_VERSION = 1;
const STORE_NAME = "capture_queue";

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "id", autoIncrement: true });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function enqueueCapture(
  capture: Omit<BufferedCapture, "id">
): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.add(capture);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function drainQueue(
  limit = 50
): Promise<{ items: BufferedCapture[]; ids: number[] }> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll(undefined, limit);
    req.onsuccess = () => {
      const items = req.result as BufferedCapture[];
      const ids = items.map((i) => i.id as number);
      resolve({ items, ids });
    };
    req.onerror = () => reject(req.error);
  });
}

export async function removeFromQueue(ids: number[]): Promise<void> {
  if (ids.length === 0) return;
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    let pending = ids.length;
    for (const id of ids) {
      const req = store.delete(id);
      req.onsuccess = () => {
        pending--;
        if (pending === 0) resolve();
      };
      req.onerror = () => reject(req.error);
    }
  });
}

export async function getQueueCount(): Promise<number> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.count();
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
