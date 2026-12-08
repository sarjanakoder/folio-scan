// Source images are immutable. Drafts and saved versions refer to their asset
// keys, so opening a document never copies or overwrites its original photos.
const DATABASE = 'folio-scan@' + new URL('../', import.meta.url).pathname;
let db, revision = 0, queue = Promise.resolve(), conflicted = false;
const stash = new Map();
export const remember = (id, blob) => stash.set(id, blob);
export function available() { return Boolean(db) && !conflicted; }
const read = request => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const complete = tx => new Promise((resolve, reject) => {
  tx.oncomplete = resolve;
  tx.onerror = tx.onabort = () => reject(tx.error || new Error('Local write was interrupted.'));
});
export async function initialize() {
  const request = indexedDB.open(DATABASE, 1);
  request.onupgradeneeded = () => {
    for (const name of ['drafts', 'assets', 'documents']) request.result.createObjectStore(name);
  };
  db = await read(request);
  db.onversionchange = () => { db.close(); db = null; };
  const draft = await read(db.transaction('drafts').objectStore('drafts').get('current'));
  revision = draft?.revision || 0;
  return draft?.state || null;
}

export async function asset(id) {
  if (stash.has(id)) return stash.get(id);
  if (!db) throw new Error('Local photo storage is unavailable.');
  const blob = await read(db.transaction('assets').objectStore('assets').get(id));
  if (!blob) throw new Error('The original photo is missing. Retake this page.');
  return blob;
}
export async function listDocuments() {
  if (!db) throw new Error('My Scans requires local storage in this browser.');
  await queue;
  return (await read(db.transaction('documents').objectStore('documents').getAll()))
    .sort((a, b) => b.date - a.date);
}

function transact(state, options, newAssets) {
  if (!available()) throw new Error(conflicted ? 'Another tab changed this draft. Export a copy or reload.' : 'Local storage is unavailable.');
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['drafts', 'assets', 'documents'], 'readwrite');
    const drafts = tx.objectStore('drafts'), assets = tx.objectStore('assets'), docs = tx.objectStore('documents');
    let cause;
    const done = complete(tx);
    done.then(() => {
      revision++;
      for (const [id] of newAssets) stash.delete(id);
      resolve();
    }, error => reject(cause || error));
    const check = drafts.get('current');
    check.onsuccess = () => {
      if ((check.result?.revision || 0) !== revision) {
        conflicted = true;
        cause = new Error('Another tab saved a newer draft. Export this copy or reload before editing.');
        tx.abort(); return;
      }
      for (const [id, blob] of newAssets) assets.put(blob, id);
      drafts.put({revision: revision + 1, state}, 'current');
      if (options.document) docs.put(options.document, options.document.id);
      if (options.remove) docs.delete(options.remove);
      if (!options.collect) return;
      const scan = docs.openCursor(), live = new Set(state.pages.map(page => page.asset));
      scan.onsuccess = () => {
        const cursor = scan.result;
        if (cursor) {
          for (const page of cursor.value.state.pages) live.add(page.asset);
          cursor.continue(); return;
        }
        const walk = assets.openKeyCursor();
        walk.onsuccess = () => {
          const key = walk.result;
          if (!key) return;
          if (!live.has(key.key)) assets.delete(key.key);
          key.continue();
        };
      };
    };
  });
}
export function persist(state, options = {}) {
  // Snapshot before the async write. Serialize saves and retry unsaved assets
  // on the next edit if the previous transaction failed (for example, quota).
  const snapshot = JSON.parse(JSON.stringify(state));
  const newAssets = Array.from(stash);
  const job = queue.then(() => transact(snapshot, options, newAssets));
  queue = job.catch(() => {});
  return job;
}
