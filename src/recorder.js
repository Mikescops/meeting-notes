import * as rec from "./recordings.js";
import { tr } from "./text.js";

const keepAwakeOnce = async () => { try { return await navigator.wakeLock.request("screen"); } catch { return null; } };
export { keepAwakeOnce as keepAwake };

// Starts recording. withTab: also record a shared browser tab. onTick({ seconds, paused }); onPcm(16 kHz chunk); onDone(blob, item, kept).
// Returns { stop(), level(), hold(yes) }: hold pauses and resumes.
export async function startRecording({ withTab, onTick, onPcm, onDone }) {
  const streams = [], off = () => streams.forEach(s => s.getTracks().forEach(t => t.stop()));
  const ctx = new AudioContext();
  try {
    if (withTab) {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { suppressLocalAudioPlayback: false } });
      streams.push(s);
      if (!s.getAudioTracks().length) throw new Error(tr("No sound was shared. Choose the meeting's tab and turn on tab audio."));
    }
    streams.push(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: withTab, noiseSuppression: withTab, autoGainControl: true } }));
    await ctx.resume();
  } catch (e) { off(); ctx.close(); throw e; }

  let held = false;
  const out = ctx.createMediaStreamDestination(), meter = ctx.createAnalyser(), wave = new Float32Array(1024);
  meter.fftSize = 1024; out.channelCount = 1;
  const mix = ctx.createGain(); mix.connect(out); mix.connect(meter);
  for (const s of streams) ctx.createMediaStreamSource(s).connect(mix);
  ctx.audioWorklet?.addModule("pcm-worklet.js").then(() => {
    const n = new AudioWorkletNode(ctx, "pcm", { numberOfOutputs: 0 }); n.port.onmessage = e => { if (!held) onPcm(e.data); }; mix.connect(n);
  }).catch(e => console.warn("no live preview", e));
  const type = ["audio/webm;codecs=opus", "audio/mp4"].find(t => MediaRecorder.isTypeSupported(t));
  const mr = new MediaRecorder(out.stream, { mimeType: type, audioBitsPerSecond: 48000 });
  const key = Date.now(), parts = [], item = { key, date: key, type: mr.mimeType };
  let lock = await keepAwakeOnce(), safe = true, before = 0, since = Date.now();
  try { await rec.begin(item); navigator.storage?.persist?.(); } catch { safe = false; }
  mr.ondataavailable = e => {
    if (!e.data.size) return;
    parts.push(e.data);
    if (safe) rec.addChunk(key, parts.length, e.data).catch(() => { safe = false; });
  };
  const back = async () => { if (document.visibilityState === "visible") { lock = await keepAwakeOnce(); ctx.resume(); } };
  document.addEventListener("visibilitychange", back);
  const level = () => { meter.getFloatTimeDomainData(wave); let p = 0; for (const v of wave) p = Math.max(p, Math.abs(v)); return held ? 0 : Math.min(1, p * 1.5); };
  const hold = yes => { if (yes === held) return; held = yes; if (yes) { before += Date.now() - since; mr.pause(); } else { since = Date.now(); mr.resume(); } };
  since = Date.now();
  const timer = setInterval(() => onTick({ seconds: Math.floor((before + (held ? 0 : Date.now() - since)) / 1000), paused: ctx.state !== "running" }), 250);
  mr.onstop = () => {
    clearInterval(timer); document.removeEventListener("visibilitychange", back); off(); ctx.close(); lock?.release?.().catch?.(() => {});
    onDone(new Blob(parts, { type: mr.mimeType }), item, safe);
  };
  const stop = () => { if (mr.state !== "inactive") mr.stop(); };
  for (const s of streams) for (const t of s.getAudioTracks()) t.onended = stop;  // mic unplugged, or sharing stopped
  mr.start(5000);
  return { stop, level, hold };
}
