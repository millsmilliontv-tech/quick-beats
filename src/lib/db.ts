// Tiny promise wrapper over IndexedDB. Audio is stored as ArrayBuffer (more reliable than Blob on iOS).

const DB_NAME = 'quick-beats';
const DB_VERSION = 1;
export const STORES = ['samples', 'audio', 'projects', 'beats', 'files', 'queue', 'kv', 'renders'] as const;
export type StoreName = (typeof STORES)[number];

let dbp: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbp) return dbp;
  dbp = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbp;
}

function wrap<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}

export async function get<T = any>(store: StoreName, key: string): Promise<T | undefined> {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).get(key));
}
export async function put(store: StoreName, key: string, value: unknown): Promise<void> {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(value, key);
  await done(tx);
}
export async function del(store: StoreName, key: string): Promise<void> {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(key);
  await done(tx);
}
export async function all<T = any>(store: StoreName): Promise<T[]> {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).getAll());
}
export async function keys(store: StoreName): Promise<string[]> {
  const db = await open();
  return wrap(db.transaction(store).objectStore(store).getAllKeys()) as Promise<string[]>;
}
export async function clear(store: StoreName): Promise<void> {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).clear();
  await done(tx);
}
function done(tx: IDBTransaction): Promise<void> {
  return new Promise((res, rej) => {
    tx.oncomplete = () => res();
    tx.onerror = () => rej(tx.error);
    tx.onabort = () => rej(tx.error);
  });
}

// Inbox written by the service worker's share-target handler (separate DB so versions never clash).
// Files stay in the inbox until they've been imported (ackShareInbox), so a reload/navigation mid-import loses nothing.
function openInbox(): Promise<IDBDatabase> {
  return new Promise((res, rej) => {
    const r = indexedDB.open('quick-beats-inbox', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files', { autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
export async function readShareInbox(): Promise<{ files: File[]; keys: IDBValidKey[] }> {
  const db = await openInbox();
  const store = db.transaction('files').objectStore('files');
  const [keys, items] = await Promise.all([wrap(store.getAllKeys()), wrap(store.getAll())]);
  db.close();
  return { keys, files: (items as { name: string; type: string; data: ArrayBuffer }[]).map((i) => new File([i.data], i.name, { type: i.type })) };
}
export async function ackShareInbox(keys: IDBValidKey[]) {
  if (!keys.length) return;
  const db = await openInbox();
  const tx = db.transaction('files', 'readwrite');
  for (const k of keys) tx.objectStore('files').delete(k);
  await done(tx);
  db.close();
}

export async function storageEstimate(): Promise<{ usage: number; quota: number } | null> {
  try {
    const e = await navigator.storage?.estimate?.();
    return e ? { usage: e.usage || 0, quota: e.quota || 0 } : null;
  } catch {
    return null;
  }
}

export async function requestPersistence() {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist();
  } catch {
    /* ignore */
  }
}
