// Speicher auf dem Gerät (IndexedDB): Rezepte und Fotos. Nichts davon verlässt das iPhone.
const DB_NAME = 'culina';
const VERSION = 1;
let dbp = null;

function open() {
  if (!dbp) {
    dbp = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('recipes')) db.createObjectStore('recipes', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('photos')) db.createObjectStore('photos', { keyPath: 'id' });
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbp;
}

async function tx(store, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const s = t.objectStore(store);
    let out;
    Promise.resolve(fn(s)).then((r) => { out = r; });
    t.oncomplete = () => resolve(out);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}
const req = (r) => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });

export const allRecipes = () => tx('recipes', 'readonly', (s) => req(s.getAll()));
export const getRecipe = (id) => tx('recipes', 'readonly', (s) => req(s.get(id)));
export const putRecipe = (r) => tx('recipes', 'readwrite', (s) => { s.put(r); });
export const deleteRecipe = (id) => tx('recipes', 'readwrite', (s) => { s.delete(id); });

export const getPhoto = (id) => tx('photos', 'readonly', (s) => req(s.get(id))).then((p) => p?.blob || null);
export const putPhoto = (id, blob) => tx('photos', 'readwrite', (s) => { s.put({ id, blob }); });
export const deletePhoto = (id) => tx('photos', 'readwrite', (s) => { s.delete(id); });
export const allPhotos = () => tx('photos', 'readonly', (s) => req(s.getAll()));
