import * as rec from "./recordings.js";

const keepAwakeOnce = async () => { try { return await navigator.wakeLock.request("screen"); } catch { return null; } };
export { keepAwakeOnce as keepAwake };

// Starts recording. withTab: also record a shared browser tab. onTick({ seconds, level, paused }); onDone(blob, date, key)
export async function startRecording({ withTab, onTick, onDone }) {
  const streams = [], off = () => streams.forEach(s => s.getTracks().forEach(t => t.stop()));
  const ctx = new AudioContext();
  try {
    if (withTab) {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { suppressLocalAudioPlayback: false } });
      streams.push(s);
      if (!s.getAudioTracks().length) throw new Error("No sound was shared. Choose the meeting's tab and turn on tab audio.");
    }
    streams.push(await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: withTab, noiseSuppression: withTab, autoGainControl: true } }));
    await ctx.resume();
  } catch (e) { off(); ctx.close(); throw e; }

  const out = ctx.createMediaStreamDestination(), meter = ctx.createAnalyser(), wave = new Float32Array(1024);
  meter.fftSize = 1024; out.channelCount = 1;
  for (const s of streams) { const n = ctx.createMediaStreamSource(s); n.connect(out); n.connect(meter); }
  const type = ["audio/webm;codecs=opus", "audio/mp4"].find(t => MediaRecorder.isTypeSupported(t));
  const mr = new MediaRecorder(out.stream, { mimeType: type, audioBitsPerSecond: 48000 });
  const key = Date.now(), parts = [];
  let lock = await keepAwakeOnce(), safe = true;
  try { await rec.removeDone(); await rec.begin(key, mr.mimeType); navigator.storage?.persist?.(); } catch { safe = false; }
  mr.ondataavailable = e => {
    if (!e.data.size) return;
    parts.push(e.data);
    if (safe) rec.addChunk(key, parts.length, e.data).catch(() => { safe = false; });
  };
  const back = async () => { if (document.visibilityState === "visible") { lock = await keepAwakeOnce(); ctx.resume(); } };
  document.addEventListener("visibilitychange", back);
  const t0 = Date.now(), timer = setInterval(() => {
    meter.getFloatTimeDomainData(wave);
    let p = 0; for (const v of wave) p = Math.max(p, Math.abs(v));
    onTick({ seconds: (Date.now() - t0) / 1000, level: Math.min(1, p * 1.5), paused: ctx.state !== "running" });
  }, 150);
  mr.onstop = () => {
    clearInterval(timer); document.removeEventListener("visibilitychange", back); off(); ctx.close(); lock?.release?.().catch?.(() => {});
    onDone(new Blob(parts, { type: mr.mimeType }), new Date(key), safe ? key : null);
  };
  const stop = () => { if (mr.state !== "inactive") mr.stop(); };
  for (const s of streams) for (const t of s.getAudioTracks()) t.onended = stop;  // mic unplugged, or sharing stopped
  mr.start(5000);
  return stop;
}
