// Who spoke when: sherpa-onnx (Apache-2.0) in WebAssembly. Keeps the audio so it can be run again with another head count.
// The npm build of sherpa-onnx reads its two model files through Node's fs. This is the small part of Node it needs,
// with the files held in memory.
const files = {}, open = {}; let nextFd = 10;
const no = () => { throw Object.assign(new Error("ENOENT"), { code: "ENOENT" }); };
const stat = p => {
  const f = files[p], dir = p === "/" || p === ".";
  if (!f && !dir) no();
  return { ino: 1, dev: 1, nlink: 1, uid: 0, gid: 0, rdev: 0, mode: dir ? 0o40755 : 0o100644, size: f ? f.length : 0, blksize: 4096, blocks: 0,
    atime: new Date(0), mtime: new Date(0), ctime: new Date(0), isDirectory: () => dir, isFile: () => !dir, isSymbolicLink: () => false };
};
const fs = {
  constants: { O_APPEND: 1024, O_CREAT: 64, O_EXCL: 128, O_NOCTTY: 256, O_RDONLY: 0, O_RDWR: 2, O_SYNC: 1052672, O_TRUNC: 512, O_WRONLY: 1, O_NOFOLLOW: 131072 },
  lstatSync: stat, statSync: stat, realpathSync: p => p, existsSync: p => p in files,
  openSync: p => { stat(p); open[++nextFd] = { p, at: 0 }; return nextFd; },
  fstatSync: fd => stat(open[fd].p), closeSync: fd => { delete open[fd]; },
  readSync: (fd, buf, off, len, pos) => {
    if (typeof off === "object" && off) ({ offset: off = 0, length: len, position: pos } = off);
    const o = open[fd], at = pos ?? o.at, part = files[o.p].subarray(Number(at), Number(at) + len);
    new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength).set(part, off);
    if (pos === null || pos === undefined) o.at += part.length;
    return part.length;
  },
  writeSync: (fd, buf, off, len) => len ?? buf.length,
};
const path = {
  isAbsolute: p => p[0] === "/", dirname: p => p.slice(0, p.lastIndexOf("/")) || "/", basename: p => p.slice(p.lastIndexOf("/") + 1),
  normalize: p => { const o = []; for (const s of p.split("/")) if (s === "..") o.pop(); else if (s && s !== ".") o.push(s); return (p[0] === "/" ? "/" : "") + o.join("/") || "."; },
  join: (...a) => path.normalize(a.join("/")), resolve: (...a) => path.normalize("/" + a.join("/")), relative: (a, b) => b,
};
self.process = { versions: { node: "20.0.0" }, argv: [], env: {}, platform: "linux", cwd: () => "/", on() {}, umask: () => 0, binding: () => ({ fs: fs.constants, ...fs.constants }) };
self.__filename = "/worker.js"; self.__dirname = "/"; self.module = { exports: {} }; self.exports = self.module.exports;
self.require = n => ({ fs, path, crypto: { randomFillSync: v => crypto.getRandomValues(v) } })[n.replace("node:", "")] || {};

let mod, pcm;
onmessage = async ev => {
  const m = ev.data;
  try {
    if (m.type === "init") {
      for (const s of m.scripts) {
        const u = URL.createObjectURL(new Blob([s], { type: "text/javascript" }));
        importScripts(u); URL.revokeObjectURL(u);
      }
      files["/segmentation.onnx"] = new Uint8Array(m.segmentation); files["/voice.onnx"] = new Uint8Array(m.voice);
      mod = await Module({ wasmBinary: m.wasm, print() {}, printErr() {} });
      postMessage({ type: "ready" });
    } else if (m.type === "run") {
      if (m.pcm) pcm = m.pcm;
      const d = new OfflineSpeakerDiarization({
        segmentation: { pyannote: { model: "/segmentation.onnx", windowShiftRatio: 0.5 } },
        embedding: { model: "/voice.onnx" },
        clustering: { numClusters: m.people || -1, threshold: 0.7 },
      }, mod);
      try { postMessage({ type: "segments", segments: d.process(pcm) }); } finally { d.free(); }
    }
  } catch (e) { postMessage({ type: "error", text: String(e && e.message || e) }); }
};
