import * as rec from "./recordings.js";
import { tr } from "./text.js";

const keepAwakeOnce = async () => { try { return await navigator.wakeLock.request("screen"); } catch { return null; } };
export { keepAwakeOnce as keepAwake };

export const linux = /Linux|X11|CrOS/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent);
// only Chromium browsers (Chrome, Edge…) can record the sound of a shared tab, window or screen; Firefox and Safari can't
export const sharesSound = !!navigator.userAgentData;
// Linux browsers never share the sound of a window or a screen. This makes it an ordinary input, which they can record.
export const LINUX_SETUP = 'pactl load-module module-remap-source master="$(pactl get-default-sink).monitor" source_name=computer_sound source_properties=device.description=Computer-sound';
// inputs that carry what the computer plays: the one above, and the usual ones on Windows and macOS
const LOOPBACK = /computer.sound|^monitor of|loopback|blackhole|stereo mix|cable output|soundflower/i;
export async function findComputerSound() {
  return (await navigator.mediaDevices.enumerateDevices()).find(d => d.kind === "audioinput" && LOOPBACK.test(d.label));
}

// Starts recording. source: "room" (microphone), "tab" (plus a shared browser tab) or "app" (plus the computer's sound).
// onTick({ seconds, paused }); onPcm(16 kHz chunk); onDone(blob, item, kept).
// Online, the microphone is the left channel and the meeting the right one (item.split), so your own voice is known for sure.
// Returns { stop(), level(), levels(), hold(yes) }: levels is [microphone, meeting] online; hold pauses and resumes. Throws an error named "NeedsSetup" when the computer's sound isn't available.
export async function startRecording({ source, onTick, onPcm, onDone }) {
  const streams = [], off = () => streams.forEach(s => s.getTracks().forEach(t => t.stop())), online = source !== "room";
  const ctx = new AudioContext(); let mic;
  const share = async (options, silent) => {
    const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: { suppressLocalAudioPlayback: false }, ...options });
    streams.push(s);
    if (!s.getAudioTracks().length) throw new Error(silent);
  };
  try {
    const known = source === "app" && await findComputerSound();
    if (source === "tab") await share({ video: { displaySurface: "browser" } }, tr("No sound was shared. Choose the meeting's tab and turn on tab audio."));
    // Windows and macOS: a window or the screen, with everything the computer plays
    if (source === "app" && !known && !linux && sharesSound) await share({ video: { displaySurface: "monitor" }, systemAudio: "include", windowAudio: "system" }, tr("No sound was shared. Try again: choose Entire screen, and turn on the audio switch before you share."));
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: online, noiseSuppression: online, autoGainControl: true } }); streams.push(mic);
    if (source === "app" && streams.length === 1) {  // names of inputs are only visible once the microphone is allowed
      const d = await findComputerSound();
      if (!d) throw Object.assign(new Error("computer sound not found"), { name: "NeedsSetup" });
      streams.push(await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: d.deviceId }, echoCancellation: false, noiseSuppression: false, autoGainControl: false } }));
    }
    await ctx.resume();
  } catch (e) { off(); ctx.close(); throw e; }

  let held = false;
  const out = ctx.createMediaStreamDestination(), mix = ctx.createGain(), wave = new Float32Array(2048);
  const listen = node => { const m = ctx.createAnalyser(); m.fftSize = 2048; node.connect(m); return () => { if (held) return 0; m.getFloatTimeDomainData(wave); let p = 0; for (const v of wave) p = Math.max(p, Math.abs(v)); return p; }; };
  const sides = online ? ctx.createChannelMerger(2) : null, meters = [];
  out.channelCount = online ? 2 : 1;
  (sides || mix).connect(out);
  for (const st of [mic, ...streams.filter(x => x !== mic)]) {
    const mono = ctx.createGain(); mono.channelCount = 1; mono.channelCountMode = "explicit";
    ctx.createMediaStreamSource(st).connect(mono); mono.connect(mix); sides && mono.connect(sides, 0, st === mic ? 0 : 1);
    meters.push(listen(mono));
  }
  ctx.audioWorklet?.addModule("pcm-worklet.js").then(() => {
    const n = new AudioWorkletNode(ctx, "pcm", { numberOfOutputs: 0 }); n.port.onmessage = e => { if (!held) onPcm(e.data); }; mix.connect(n);
  }).catch(e => console.warn("no live preview", e));
  const type = ["audio/webm;codecs=opus", "audio/mp4"].find(t => MediaRecorder.isTypeSupported(t));
  const mr = new MediaRecorder(out.stream, { mimeType: type, audioBitsPerSecond: online ? 96000 : 48000 });
  const key = Date.now(), parts = [], item = { key, date: key, type: mr.mimeType, split: online };
  let lock = await keepAwakeOnce(), safe = true, before = 0, since = Date.now();
  try { await rec.begin(item); navigator.storage?.persist?.(); } catch { safe = false; }
  mr.ondataavailable = e => {
    if (!e.data.size) return;
    parts.push(e.data);
    if (safe) rec.addChunk(key, parts.length, e.data).catch(() => { safe = false; });
  };
  const back = async () => { if (document.visibilityState === "visible") { lock = await keepAwakeOnce(); ctx.resume(); } };
  document.addEventListener("visibilitychange", back);
  const levels = () => meters.map(m => m()), level = () => Math.min(1, Math.max(...levels()) * 1.5);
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
  return { stop, level, levels, hold };
}
