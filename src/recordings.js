// Everything is kept in this browser (IndexedDB). "rec": one small entry per recording { key, type, date, title, seconds,
// people, ready }. "chunks": its audio, written every 5 seconds so a crash loses almost nothing. "notes": its transcript.
let dbp;
function db(mode, f) {
  dbp ||= new Promise((ok, no) => {
    const r = indexedDB.open("meeting", 2);
    r.onupgradeneeded = () => { for (const n of ["rec", "chunks", "notes"]) if (!r.result.objectStoreNames.contains(n)) r.result.createObjectStore(n); };
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); dbp = null; }; ok(r.result); };
    r.onerror = () => no(r.error);
  });
  return dbp.then(d => new Promise((ok, no) => {
    const t = d.transaction(["rec", "chunks", "notes"], mode), r = f(t.objectStore("rec"), t.objectStore("chunks"), t.objectStore("notes"));
    t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error);
  }));
}
const range = k => IDBKeyRange.bound([k, 0], [k, 1e9]);

export const begin = item => db("readwrite", s => s.put(item, item.key));
// stored as bytes, not as a Blob: Safari refuses Blobs here in private windows
export const addChunk = async (key, i, blob) => { const bytes = await blob.arrayBuffer(); return db("readwrite", (s, c) => c.put(bytes, [key, i])); };
export const save = (item, note) => db("readwrite", (s, c, n) => { s.put(item, item.key); n.put(note, item.key); });
export const loadNote = key => db("readonly", (s, c, n) => n.get(key));
export const loadAudio = async item => { const parts = await db("readonly", (s, c) => c.getAll(range(item.key))); return parts.length ? new Blob(parts, { type: item.type }) : null; };
export const remove = key => db("readwrite", (s, c, n) => { s.delete(key); c.delete(range(key)); n.delete(key); });
export const list = async () => (await db("readonly", s => s.getAll())).sort((a, b) => (b.date || b.key) - (a.date || a.key));
