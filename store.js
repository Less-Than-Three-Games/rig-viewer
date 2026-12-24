// Keeps the artist's uploaded files on her device (IndexedDB), one list per creature. Nothing is sent anywhere.
const open = () => new Promise((ok, no) => {
  const r = indexedDB.open('rigviewer', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('art');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});

async function run(mode, work) {
  const db = await open();
  return new Promise((ok, no) => {
    const tx = db.transaction('art', mode), req = work(tx.objectStore('art'));
    tx.oncomplete = () => ok(req.result);
    tx.onerror = () => no(tx.error);
  });
}

export const load = name => run('readonly', s => s.get(name)).catch(() => null);
export const save = (name, files) => run('readwrite', s => s.put(files, name)).catch(() => {});
export const forget = name => run('readwrite', s => s.delete(name)).catch(() => {});
