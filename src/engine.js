// Speech and voices, without any interface. say(text, progress): progress is 0..1, or null when unknown.
import { tr } from "./text.js";

// Small engine files ship with the site (public/engine). Large models come from public hosts, each with a second source.
// Versions are pinned, and a file whose SHA-256 doesn't match is refused.
const HF = "https://huggingface.co/", TINY = HF + "TelegramMessenger/TinyASR/resolve/688bb321efd4609a4ff1378647faba0a6ce4e48e/models/";
const GIT = "https://raw.githubusercontent.com/dkaraush/tinyasr/82df8aaa266baacd80f54f80459028dd24e55b31/models/";
const VOICE = "csukuangfj/speaker-embedding-models/resolve/7829dca2f727a909e19d85983779c16db91a8f98/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx";
const SHERPA = "sherpa-onnx@2.0.4/sherpa-onnx-wasm-nodejs.wasm";
// name: [[addresses], bytes, sha256]
const FILES = {
  "tinyasr": [["engine/tinyasr.wasm"], 885977, "feaf674f85b66ff80243397f3c10f103d5eef92ffae277490601ea45af2eb0e7"],
  "tinyasr-relaxed": [["engine/tinyasr-relaxed.wasm"], 881201, "02f5b68c069a71596817992adfdfeb1657e979b39fdb9463c48ecbef7acf1e1d"],
  "tinyasr-mt": [["engine/tinyasr-mt.wasm"], 940066, "80207fee72bef4b7302531f47707c33529e33c2d49f2e6cb9b9f227e8c91676e"],
  "tinyasr-mt-relaxed": [["engine/tinyasr-mt-relaxed.wasm"], 935138, "a129bb4e1eb5beabd3bdf544fc0491c7d3231d2f01aad5d1273eeb960dc4923f"],
  "vad": [["engine/silero_vad.bin"], 1936861, "4f4fd094f7d05a852d037c5c190c91fd2c0b87047f4f788da63ad7322e7fbc13"],
  "glue": [["engine/sherpa-onnx-wasm-nodejs.js"], 103321, "677afa67e4d3e7ef32bf11af62b62a73fd966b977bf0a25bf52106f87e1a1d3f"],
  "api": [["engine/sherpa-onnx-speaker-diarization.js"], 7958, "6705c427422be9a7cee57b03b8d6216cba15a4c8ac0540e27de85d6ab08e6e72"],
  "segmentation": [["engine/segmentation.onnx"], 1540506, "d582f4b4c6b48205de7e0643c57df0df5615a3c176189be3fc461e9d18827b5d"],
  "fr": [[TINY + "fr-de.tzf.gz", GIT + "fr-de.tzf.gz"], 32274593, "bad824503ae2250abab9004e36e863746e540209e01200a2294314e185a6b226"],
  "en": [[TINY + "en-ru-uk.tzf.gz", GIT + "en-ru-uk.tzf.gz"], 33400935, "5215d4e6c90b9c119f1267862d83833ba5b6ea9c28c5df4ebefe4265e26f2f53"],
  "sherpa": [["https://cdn.jsdelivr.net/npm/" + SHERPA, "https://unpkg.com/" + SHERPA], 16553660, "9c3a0caf3091c02b0027c5dfae4253bf9acecee3cd239008a46c0d6afe700b6a"],
  "voice": [[HF + VOICE], 29596979, "98daf9bcf1c8abf3db374fec4c27a5eda7c58705bb3f180d057b085a72a88bb5"],
};
export const clock = s => { s = Math.floor(s); const m = Math.floor(s / 60), h = Math.floor(m / 60), z = n => String(n).padStart(2, "0"); return (h ? h + ":" + z(m % 60) : m) + ":" + z(s % 60); };

// ---- files: downloaded once, checked, kept in the browser ----
async function get(name, onBytes = () => {}) {
  const [urls, size, sha] = FILES[name], key = new URL(urls[0], location.href).href;
  let cache; try { cache = await caches.open("models-v1"); } catch {}
  const hit = cache && await cache.match(key);
  let buf;
  if (hit) buf = await hit.arrayBuffer();
  else {
    // every address in turn, three rounds, waiting longer each time: hosts sometimes refuse for a few seconds
    let parts;
    for (let i = 0; ; i++) {
      let got = 0;
      try {
        const r = await fetch(urls[i % urls.length]);
        if (!r.ok) throw new Error(`error ${r.status}`);
        const rd = r.body.getReader(); parts = [];
        for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); got += value.length; onBytes(value.length); }
        break;
      } catch (e) {
        onBytes(-got);
        if (i >= urls.length * 3 - 1) throw new Error(tr("A download failed ({0}). Check the connection and try again.", e.message));
        if ((i + 1) % urls.length === 0) await new Promise(ok => setTimeout(ok, 2000 * (i + 1)));
      }
    }
    buf = await new Blob(parts).arrayBuffer();
    const hex = [...new Uint8Array(await crypto.subtle.digest("SHA-256", buf))].map(b => b.toString(16).padStart(2, "0")).join("");
    if (hex !== sha) throw new Error("A downloaded file is not the expected one; it was not used");
    if (cache) await cache.put(key, new Response(buf)).catch(() => {});
  }
  const b = new Uint8Array(buf, 0, 2);
  return b[0] === 0x1f && b[1] === 0x8b ? new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer() : buf;
}
async function getAll(names, label, say) {
  let missing = 0, got = 0;
  for (const n of names) if (!await caches.match(new URL(FILES[n][0][0], location.href).href).catch(() => null)) missing += FILES[n][1];
  const show = n => { got += n; if (missing) say(tr("{0} (first time only): {1} of {2} MB", tr(label), (got / 1e6).toFixed(0), (missing / 1e6).toFixed(0)), Math.min(1, got / missing)); };
  if (missing) show(0); else say(tr("Loading…"), null);
  return Promise.all(names.map(n => get(n, show)));
}

// ---- workers: ask() sends a message and waits for the answer ----
function ask(w, msg, transfer, want, onProgress) {
  return new Promise((ok, no) => {
    w.onmessage = e => { const m = e.data; if (m.type === "error") no(new Error(m.text)); else if (m.type === want) ok(m); else onProgress?.(m); };
    w.onerror = e => no(new Error(e.message || "The speech engine stopped (possibly out of memory)"));
    w.postMessage(msg, transfer);
  });
}
// one SIMD probe: a module that uses i8x16.relaxed_swizzle
const relaxed = WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,15,1,13,0,65,1,253,15,65,2,253,15,253,128,2,11]));
let asr, speakers, loading = {};
// the recognizer with one language loaded; recording and transcribing share the same load
function speech(lang, say) { return loading[lang] ||= loadSpeech(lang, say).catch(e => { delete loading[lang]; throw e; }); }
async function loadSpeech(lang, say) {
  if (!asr) {
    const mt = self.crossOriginIsolated && navigator.hardwareConcurrency > 1, x = relaxed ? "-relaxed" : "";
    const [wasm, vad, mtb, helper] = await Promise.all([get("tinyasr" + x), get("vad"), mt ? get("tinyasr-mt" + x) : null, fetch("asr-helper.js").then(r => r.text())]);
    const w = new Worker("asr-worker.js");
    await ask(w, { type: "init", wasm, vad, mt: mtb, threads: mt ? Math.min(4, navigator.hardwareConcurrency) : 1, helper }, [], "ready");
    asr = w;
  }
  const [buf] = await getAll([lang], "Getting the speech model", say);
  await ask(asr, { type: "model", file: lang, buf }, [buf], "loaded");
  return asr;
}
export async function transcribe(pcm, lang, say) {
  const w = await speech(lang, say);
  say(tr("Transcribing…"), 0);
  return ask(w, { type: "file", file: lang, lang, pcm }, [pcm.buffer], "words", m => say(tr("Transcribing…"), m.done));
}
// Words while recording: a quick first pass. onText({ text, open }): text is settled, open may still change.
// Audio waits while the model loads. Falling 20 s behind afterwards means the device is too slow, so it gives up.
export function livePreview(lang, onText, onNote) {
  let w = null, queue = [], late = 0, over = false, text = "", open = "";
  const join = (a, words) => words.reduce((t, x) => t + (t && !x.join ? " " : "") + x.text, a);
  const quit = note => { over = true; queue = []; onNote(note); };
  const send = pcm => { late += pcm.length; w.postMessage({ type: "live-audio", pcm }, [pcm.buffer]); };
  speech(lang, (t, p) => { if (!over) onNote(t, p); }).then(ready => {
    if (over) return;
    w = ready;
    w.onmessage = e => {
      const m = e.data;
      if (over) return;
      if (m.type === "error") return quit(tr("Live preview stopped. Your recording goes on."));
      if (m.type !== "live") return;
      late -= m.samples;
      for (const v of m.events) {
        if (v.type === "commit") { text = join(text, v.words); open = ""; }
        else if (v.type === "partial") open = join("", [...v.open, ...v.tail]);
      }
      onText({ text, open });
    };
    w.postMessage({ type: "live-start", file: lang, lang });
    onNote(""); late = -queue.reduce((n, c) => n + c.length, 0);  // the wait for the model doesn't count
    queue.forEach(send); queue = [];
  }).catch(() => { if (!over) quit(tr("No live preview. Your recording goes on.")); });
  return {
    push(pcm) { if (over) return; if (!w) queue.push(pcm); else if (late > 320000) quit(tr("This device is too slow for the live preview. Your recording goes on.")); else send(pcm); },
    stop() { over = true; queue = []; },
  };
}
export async function separate(pcm, people, say, onStart) {
  if (!speakers) {
    const [glue, api, wasm, segmentation, voice] = await getAll(["glue", "api", "sherpa", "segmentation", "voice"], "Getting the voice model", say);
    const w = new Worker("speaker-worker.js");
    await ask(w, { type: "init", scripts: [glue, api], wasm, segmentation, voice }, [wasm, segmentation, voice], "ready");
    speakers = w;
  }
  onStart();
  return (await ask(speakers, { type: "run", pcm, people }, [pcm.buffer], "segments")).segments;
}
// frees the recognizer's memory; the model reloads from the browser's cache next time
export function freeSpeech() { asr?.terminate(); asr = null; loading = {}; }
export function freeVoices() { speakers?.terminate(); speakers = null; }
// ---- words + voices -> turns ----
// Which words are yours, from a recording with the microphone and the meeting on separate channels. A microphone also picks
// up loudspeakers, so this first measures how much of the meeting usually leaks into it; you are speaking when the
// microphone is clearly louder than that leak. silent: nothing came from the meeting.
export function whoseWords(mic, far) {
  const STEP = 800;  // 50 ms
  const loudness = x => Float32Array.from({ length: Math.ceil(x.length / STEP) }, (_, i) => { let t = 0; const z = Math.min(x.length, (i + 1) * STEP); for (let j = i * STEP; j < z; j++) t += x[j] * x[j]; return Math.sqrt(t / STEP); });
  const at = (e, q) => e.length ? Float32Array.from(e).sort()[Math.floor((e.length - 1) * q)] : 0;
  const a = loudness(mic), b = loudness(far), usual = Math.max(.004, at(a, .95)), active = Math.max(.002, at(b, .95) * .3);
  const leak = Math.max(.15, at(a.map((v, i) => b[i] > active ? v / b[i] : -1).filter(v => v >= 0), .5));
  const over = (e, w) => { let t = 0, n = 0; for (let i = Math.floor(w.start * 20); i <= w.end * 20 && i < e.length; i++) { t += e[i]; n++; } return n ? t / n : 0; };
  return { mine: w => { const m = over(a, w); return m > usual * .2 && m > 2.5 * leak * over(b, w); }, silent: !b.some(v => v > .002) };
}
// mine: optional, tells your own words; you are then speaker 0, whatever the voices say
export function toTurns(words, segs, mine) {
  const near = w => {
    let best = null, d = Infinity;
    for (const s of segs) { const g = Math.max(s.start - w.end, w.start - s.end); if (g < d) { d = g; best = s.speaker; } }  // most negative: most overlap
    return best;
  };
  const sentences = []; let cur = [];
  words.forEach((w, i) => {
    cur.push({ ...w, who: mine?.(w) ? -1 : segs.length ? near(w) : 0 });
    const n = words[i + 1];
    if (!n || (/[.?!…]["»)]?$/.test(w.text) && !/^["»)]/.test(n.text)) || n.start - w.end > 1.2) { sentences.push(cur); cur = []; }
  });
  const runs = [];
  for (const s of sentences) {
    // runs of the same voice; a run under 4 words inside a sentence is noise and joins the sentence's main voice
    const time = {}; for (const w of s) time[w.who] = (time[w.who] || 0) + w.end - w.start + .01;
    const main = +Object.entries(time).sort((a, b) => b[1] - a[1])[0][0];
    const part = []; for (const w of s) { const p = part.at(-1); if (p && p.who === w.who) p.words.push(w); else part.push({ who: w.who, words: [w] }); }
    for (const p of part) runs.push({ who: p.words.length < 4 ? main : p.who, words: p.words });
  }
  const turns = [];
  for (const r of runs) {
    const t = turns.at(-1);
    if (t && t.who === r.who && r.words[0].start - t.words[0].start < 90) t.words.push(...r.words); else turns.push({ who: r.who, words: [...r.words] });
  }
  const order = [...new Set(turns.map(t => t.who))].sort((a, b) => (b === -1) - (a === -1));  // you, then the others as they first speak
  return turns.map(t => ({ who: order.indexOf(t.who), start: t.words[0].start, end: t.words.at(-1).end, text: t.words.map((w, i) => (i && !w.join ? " " : "") + w.text).join("") }));
}
