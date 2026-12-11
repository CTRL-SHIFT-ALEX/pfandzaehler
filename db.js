// Kleiner Wrapper um IndexedDB. Alle Daten bleiben lokal auf dem Gerät.
const DB_NAME = 'pfandzaehler';
const DB_VERSION = 1;
export const DATA_STORES = ['entries', 'purchases', 'wins'];

let dbPromise = null;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const name of DATA_STORES) {
        if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: 'id', autoIncrement: true });
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

const request = (r) => new Promise((resolve, reject) => {
  r.onsuccess = () => resolve(r.result);
  r.onerror = () => reject(r.error);
});

const finished = (tx) => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error);
  tx.onabort = () => reject(tx.error || new Error('Transaktion abgebrochen'));
});

export async function getAll(store) {
  const db = await open();
  return request(db.transaction(store).objectStore(store).getAll());
}

export async function add(store, value) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const done = finished(tx);
  const id = await request(tx.objectStore(store).add(value));
  await done;
  return id;
}

export async function put(store, value) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const done = finished(tx);
  tx.objectStore(store).put(value);
  await done;
}

export async function remove(store, id) {
  const db = await open();
  const tx = db.transaction(store, 'readwrite');
  const done = finished(tx);
  tx.objectStore(store).delete(id);
  await done;
}

export async function getSetting(key, fallback = null) {
  const db = await open();
  const row = await request(db.transaction('settings').objectStore('settings').get(key));
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  return put('settings', { key, value });
}

/** Löscht alle Daten und Einstellungen. */
export async function clearAll() {
  const db = await open();
  const stores = [...DATA_STORES, 'settings'];
  const tx = db.transaction(stores, 'readwrite');
  const done = finished(tx);
  for (const s of stores) tx.objectStore(s).clear();
  await done;
}

/** Ersetzt alle Daten in einer einzigen Transaktion (für den Import). */
export async function replaceAll({ entries, purchases, wins, settings }) {
  const db = await open();
  const stores = [...DATA_STORES, 'settings'];
  const tx = db.transaction(stores, 'readwrite');
  const done = finished(tx);
  for (const s of stores) tx.objectStore(s).clear();
  for (const e of entries) tx.objectStore('entries').add(e);
  for (const p of purchases) tx.objectStore('purchases').add(p);
  for (const w of wins) tx.objectStore('wins').add(w);
  for (const [key, value] of Object.entries(settings)) tx.objectStore('settings').put({ key, value });
  await done;
}
