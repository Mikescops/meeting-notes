import { useEffect, useRef, useState } from "react";
import "@material/web/button/filled-button.js";
import "@material/web/button/outlined-button.js";
import "@material/web/button/text-button.js";
import "@material/web/dialog/dialog.js";
import "@material/web/focus/md-focus-ring.js";
import "@material/web/iconbutton/icon-button.js";
import "@material/web/progress/linear-progress.js";
import "@material/web/ripple/ripple.js";
import "@material/web/select/outlined-select.js";
import "@material/web/select/select-option.js";
import "@material/web/switch/switch.js";
import "@material/web/textfield/outlined-text-field.js";
import micSvg from "@material-symbols/svg-400/rounded/mic-fill.svg?raw";
import stopSvg from "@material-symbols/svg-400/rounded/stop-fill.svg?raw";
import fileSvg from "@material-symbols/svg-400/rounded/upload_file.svg?raw";
import copySvg from "@material-symbols/svg-400/rounded/content_copy.svg?raw";
import shareSvg from "@material-symbols/svg-400/rounded/share.svg?raw";
import saveSvg from "@material-symbols/svg-400/rounded/download.svg?raw";
import listenSvg from "@material-symbols/svg-400/rounded/volume_up.svg?raw";
import { clock, freeSpeech, freeVoices, separate, toTurns, transcribe } from "./engine.js";
import { keepAwake, startRecording } from "./recorder.js";
import * as rec from "./recordings.js";

// the SVG files come from the icon package, not from anything a person typed
const Icon = ({ svg, slot }) => <span slot={slot} aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
const COLORS = ["#b3361f", "#0b6b70", "#7a4bb0", "#8a5a00", "#2c6a2e", "#2f55b5", "#a02c6c", "#4f5b66"];
const canRecord = !!navigator.mediaDevices?.getUserMedia && !!window.MediaRecorder;
const canShareTab = !!navigator.mediaDevices?.getDisplayMedia && !matchMedia("(pointer:coarse)").matches;
const firstLang = () => { try { const l = localStorage.getItem("lang"); if (l) return l; } catch {} return navigator.language.startsWith("fr") ? "fr" : "en"; };

async function readAudio(blob) {
  let a;
  try { a = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer()); }
  catch { throw new Error("This browser can't read that audio file. Try M4A, MP3 or WAV."); }
  const pcm = a.getChannelData(0).slice();
  if (a.numberOfChannels > 1) { const r = a.getChannelData(1); for (let i = 0; i < pcm.length; i++) pcm[i] = (pcm[i] + r[i]) / 2; }
  return { pcm, seconds: a.duration };
}

function textForClaude({ lang, date, seconds, turns }, name) {
  const fr = lang === "fr", several = new Set(turns.map(t => t.who)).size > 1;
  const intro = fr ? "Voici la transcription automatique d'une conversation (elle peut contenir des erreurs de mots ou de personne). Fais-en des notes : résumé, décisions, actions avec responsables, questions ouvertes. Signale les passages douteux au lieu de deviner."
    : "This is an automatic transcript of a conversation (words or speakers may be wrong). Turn it into notes: summary, decisions, action items with owners, open questions. Flag doubtful passages instead of guessing.";
  return `${intro}\n\n${date.toLocaleString(fr ? "fr-FR" : "en-GB", { dateStyle: "long", timeStyle: "short" })}, ${clock(seconds)}\n\n` +
    turns.map(t => `[${clock(t.start)}] ${several ? name(t.who) + ": " : ""}${t.text}`).join("\n\n");
}

export default function App() {
  const [phase, setPhase] = useState("idle");  // idle | starting | recording | working
  const [status, setStatus] = useState(null);  // { text, progress }
  const [error, setError] = useState(canRecord ? "" : "Recording needs a secure (https) page. You can still open a file.");
  const [live, setLive] = useState({ seconds: 0, level: 0, paused: false });
  const [lang, setLang] = useState(firstLang);
  const [withTab, setWithTab] = useState(false);
  const [saved, setSaved] = useState(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState(null);      // the transcript: { words, turns, seconds, date, blob, lang, key, voices }
  const [names, setNames] = useState({});
  const [count, setCount] = useState(0);
  const [toast, setToast] = useState("");
  const dialog = useRef(null), stop = useRef(null), file = useRef(null), player = useRef(null), timer = useRef(0), langNow = useRef(lang);
  langNow.current = lang;

  const say = (text, progress = null) => setStatus({ text, progress });
  const name = i => names[i]?.trim() || `Speaker ${i + 1}`;
  const findSaved = () => rec.pending().then(setSaved).catch(() => {});
  useEffect(() => { findSaved(); const d = dialog.current, f = () => setAsking(false); d.addEventListener("closed", f); return () => d.removeEventListener("closed", f); }, []);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(""), 3000); return () => clearTimeout(t); }, [toast]);
  useEffect(() => {
    window.appBusy = phase !== "idle";
    const warn = e => { if (phase !== "idle") e.preventDefault(); };
    addEventListener("beforeunload", warn); return () => removeEventListener("beforeunload", warn);
  }, [phase]);
  useEffect(() => {
    if (!note?.blob) return;
    const u = URL.createObjectURL(note.blob); player.current.src = u; return () => URL.revokeObjectURL(u);
  }, [note?.blob]);

  async function voices(pcm, people) {
    const t0 = Date.now(), tick = () => say(`Working out who is speaking… ${clock((Date.now() - t0) / 1000)}`);
    let iv;
    try {
      return await separate(pcm, people, say, () => { tick(); iv = setInterval(tick, 1000); });
    } finally { clearInterval(iv); }
  }
  async function process(blob, date, key) {
    setPhase("working"); setError(""); setSaved(null); setNote(null); setNames({}); setCount(0);
    const lock = await keepAwake(), l = langNow.current;
    try {
      say("Reading the audio…");
      let { pcm, seconds } = await readAudio(blob);
      const r = await transcribe(pcm, l, say);
      pcm = r.pcm; freeSpeech();
      if (!r.words.length) { setError("No speech found in this recording."); if (key) findSaved(); return; }
      const base = { key, words: r.words, seconds, date, blob, lang: l, voices: false, turns: toTurns(r.words, []) };
      setNote(base);
      try { const segs = await voices(pcm, 0); setNote({ ...base, voices: true, turns: toTurns(r.words, segs) }); }
      catch (e) { console.error(e); freeVoices(); setError("The transcript is ready, but the voices could not be separated: " + e.message); }
    } catch (e) { console.error(e); freeSpeech(); setError(e.message); if (key) findSaved(); }
    finally { lock?.release?.().catch?.(() => {}); setStatus(null); setPhase("idle"); }
  }
  async function record() {
    setPhase("starting"); setError(""); setLive({ seconds: 0, level: 0, paused: false });
    try {
      stop.current = await startRecording({ withTab, onTick: setLive, onDone: process });
      setNote(null); setSaved(null); setPhase("recording");
    } catch (e) {
      console.error(e); setPhase("idle");
      setError(e.name === "NotAllowedError" ? "Access was refused. Allow the microphone for this site in your browser settings." : e.message);
    }
  }
  async function recount(n) {
    setCount(n); setPhase("working"); setError("");
    try { const segs = n === 1 ? [] : await voices(null, n); setNames({}); setNote(o => ({ ...o, turns: toTurns(o.words, segs) })); }
    catch (e) { setError("The voices could not be separated: " + e.message); }
    finally { setStatus(null); setPhase("idle"); }
  }
  // until its text or audio has left the page, a recording is offered again on the next visit
  const dealt = () => { if (note.key) rec.markDone(note.key).catch(() => {}); };
  const copy = async () => { try { await navigator.clipboard.writeText(textForClaude(note, name)); dealt(); setToast("Copied. Paste it into Claude."); } catch { setToast("Could not copy"); } };
  const share = () => navigator.share({ text: textForClaude(note, name) }).then(dealt).catch(() => {});
  const saveAudio = () => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(note.blob);
    a.download = note.blob.name || `meeting-${note.date.toISOString().slice(0, 10)}.${note.blob.type.includes("mp4") ? "m4a" : "webm"}`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); dealt();
  };
  const listen = i => {
    const t = note.turns.filter(t => t.who === i).sort((a, b) => b.end - b.start - a.end + a.start)[0], a = player.current;
    clearTimeout(timer.current); a.currentTime = t.start; a.play().catch(() => {}); timer.current = setTimeout(() => a.pause(), 6000);
  };

  const idle = phase === "idle", recording = phase === "recording";
  const people = note ? [...new Set(note.turns.map(t => t.who))].sort((a, b) => a - b) : [];
  return (
    <>
      <header><h1>Meeting notes</h1></header>
      <main>
        <section className="hero">
          <button className={recording ? "rec on" : "rec"} style={{ "--level": live.level }} aria-label={recording ? "Stop" : "Record"}
            disabled={!canRecord || phase === "starting" || phase === "working"} onClick={() => recording ? stop.current() : record()}>
            <md-ripple /><md-focus-ring /><Icon svg={recording ? stopSvg : micSvg} />
          </button>
          <div className="status" role="status">
            {recording ? <>
              <p className="time">{clock(live.seconds)}</p>
              <p className="soft">{live.paused ? "Paused by a call or another app. Stay on this page to go on." : "Recording. Keep this page open."}</p>
            </> : status ? <>
              <p className="soft">{status.text}</p>
              <md-linear-progress aria-label="Progress" indeterminate={status.progress === null} value={status.progress || 0} />
            </> : <p className="soft">{note ? "Done. Name the speakers, then copy." : "Tap to record, or open an audio file."}</p>}
          </div>
          {!recording && <div className="row">
            <md-outlined-select label="Language" value={lang} disabled={!idle} onInput={e => { setLang(e.target.value); try { localStorage.setItem("lang", e.target.value); } catch {} }}>
              <md-select-option value="fr" selected={lang === "fr"}><div slot="headline">Français</div></md-select-option>
              <md-select-option value="en" selected={lang === "en"}><div slot="headline">English</div></md-select-option>
            </md-outlined-select>
            <md-outlined-button disabled={!idle} onClick={() => file.current.click()}><Icon slot="icon" svg={fileSvg} />Open audio file</md-outlined-button>
            <input ref={file} id="file" type="file" accept="audio/*,video/*" hidden onChange={e => { const f = e.target.files[0]; e.target.value = ""; if (f) process(f, new Date(f.lastModified), null); }} />
            {canShareTab && <label className="switch"><md-switch selected={withTab} disabled={!idle} onInput={e => setWithTab(e.target.selected)} />Online meeting: also record a browser tab</label>}
          </div>}
        </section>

        {error && <div className="banner bad" role="alert"><p>{error}</p><md-text-button onClick={() => setError("")}>Dismiss</md-text-button></div>}
        {saved && idle && <div className="banner" id="saved">
          <p>Recording from {new Date(saved.key).toLocaleString()} not copied yet</p>
          <md-text-button onClick={() => setAsking(true)}>Delete</md-text-button>
          <md-text-button onClick={async () => process(await rec.load(saved), new Date(saved.key), saved.key)}>Transcribe</md-text-button>
        </div>}

        {note && <>
          <div className="actions">
            <md-filled-button onClick={copy}><Icon slot="icon" svg={copySvg} />Copy for Claude</md-filled-button>
            {navigator.share && <md-outlined-button onClick={share}><Icon slot="icon" svg={shareSvg} />Share</md-outlined-button>}
            <md-outlined-button onClick={saveAudio}><Icon slot="icon" svg={saveSvg} />Audio</md-outlined-button>
          </div>
          {note.voices && <section className="card" id="who">
            <h2>Who is who</h2>
            {people.map(i => <md-outlined-text-field key={i} label={`Speaker ${i + 1}`} value={names[i] || ""} onInput={e => { const v = e.target.value; setNames(o => ({ ...o, [i]: v })); }}>
              <div slot="leading-icon" className="dot" style={{ background: COLORS[i % 8] }} />
              <md-icon-button slot="trailing-icon" aria-label={`Listen to speaker ${i + 1}`} onClick={() => listen(i)}><Icon svg={listenSvg} /></md-icon-button>
            </md-outlined-text-field>)}
            <md-outlined-select label="Number of people" value={String(count)} disabled={!idle} supporting-text="Change it if voices were merged or split" onInput={e => recount(+e.target.value)}>
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => <md-select-option key={n} value={String(n)} selected={count === n}><div slot="headline">{n || "Automatic"}</div></md-select-option>)}
            </md-outlined-select>
          </section>}
          <section className="turns" id="text">
            {note.turns.map((t, k) => <div key={k} className={people.length > 1 ? "turn" : "turn solo"}>
              {people.length > 1 && <div className="avatar" aria-hidden="true" style={{ background: COLORS[t.who % 8] }}>{names[t.who]?.trim() ? [...names[t.who].trim()][0].toUpperCase() : t.who + 1}</div>}
              <div><p className="who">{people.length > 1 && name(t.who)}<span className="soft">{clock(t.start)}</span></p><p>{t.text}</p></div>
            </div>)}
          </section>
        </>}
        <p className="soft small">Audio stays on this device: transcription runs in your browser. Keep this page open and the screen on while recording. Ask everyone before you record them.</p>
      </main>
      <audio ref={player} id="player" />
      <md-dialog open={asking} ref={dialog}>
        <div slot="headline">Delete this recording?</div>
        <div slot="content">It has not been copied or saved. This cannot be undone.</div>
        <div slot="actions">
          <md-text-button onClick={() => setAsking(false)}>Keep it</md-text-button>
          <md-text-button onClick={async () => { setAsking(false); await rec.remove(saved.key); findSaved(); }}>Delete</md-text-button>
        </div>
      </md-dialog>
      {toast && <div className="snack" role="status">{toast}</div>}
    </>
  );
}
