// recordings go to IndexedDB every 5 seconds, so a crash or a closed tab loses almost nothing
let dbp;
function db(mode, f) {
  dbp ||= new Promise((ok, no) => { const r = indexedDB.open("meeting", 1); r.onupgradeneeded = () => { r.result.createObjectStore("rec"); r.result.createObjectStore("chunks"); }; r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  return dbp.then(d => new Promise((ok, no) => { const t = d.transaction(["rec", "chunks"], mode); const r = f(t.objectStore("rec"), t.objectStore("chunks")); t.oncomplete = () => ok(r?.result); t.onerror = t.onabort = () => no(t.error); }));
}
const range = k => IDBKeyRange.bound([k, 0], [k, 1e9]);
async function drop(k) { await db("readwrite", (s, c) => { s.delete(k); c.delete(range(k)); }); }

export const begin = (key, type) => db("readwrite", s => s.put({ key, type }, key));
export const addChunk = (key, i, data) => db("readwrite", (s, c) => c.put(data, [key, i]));
export const markDone = key => db("readwrite", s => s.put({ key, done: true }, key));
export const load = async r => new Blob(await db("readonly", (s, c) => c.getAll(range(r.key))), { type: r.type });
export const remove = drop;
export async function removeDone() { for (const r of await db("readonly", s => s.getAll())) if (r.done) await drop(r.key); }
export async function pending() { return (await db("readonly", s => s.getAll())).filter(r => !r.done).sort((a, b) => b.key - a.key)[0] || null; }
