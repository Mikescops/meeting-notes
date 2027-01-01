import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "@material/web/button/text-button.js";
import "@material/web/dialog/dialog.js";
import "@material/web/ripple/ripple.js";
import "@material/web/switch/switch.js";
import micSvg from "@material-symbols/svg-400/rounded/mic-fill.svg?raw";
import stopSvg from "@material-symbols/svg-400/rounded/stop-fill.svg?raw";
import fileSvg from "@material-symbols/svg-400/rounded/upload_file.svg?raw";
import copySvg from "@material-symbols/svg-400/rounded/content_copy.svg?raw";
import shareSvg from "@material-symbols/svg-400/rounded/share.svg?raw";
import saveSvg from "@material-symbols/svg-400/rounded/download.svg?raw";
import pauseSvg from "@material-symbols/svg-400/rounded/pause-fill.svg?raw";
import playSvg from "@material-symbols/svg-400/rounded/play_arrow-fill.svg?raw";
import doneSvg from "@material-symbols/svg-400/rounded/check.svg?raw";
import listenSvg from "@material-symbols/svg-400/rounded/volume_up.svg?raw";
import { Badge, Blob, Wave } from "./Shapes.jsx";
import { clock, freeSpeech, freeVoices, livePreview, separate, toTurns, transcribe } from "./engine.js";
import { keepAwake, startRecording } from "./recorder.js";
import * as rec from "./recordings.js";

// the SVG files come from the icon package, not from anything a person typed
const Icon = ({ svg }) => <span className="ico" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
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
  const [live, setLive] = useState({ seconds: 0, paused: false });
  const [lang, setLang] = useState(firstLang);
  const [withTab, setWithTab] = useState(false);
  const [saved, setSaved] = useState(null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState(null);      // the transcript: { words, turns, seconds, date, blob, lang, key, voices }
  const [names, setNames] = useState({});
  const [count, setCount] = useState(0);
  const [copied, setCopied] = useState("");
  const [heard, setHeard] = useState({ text: "", open: "" });  // live preview
  const [hint, setHint] = useState("");
  const [held, setHeld] = useState(false);     // paused by hand
  const [playing, setPlaying] = useState(-1);  // the turn being played
  const dialog = useRef(null), scroll = useRef(null), tape = useRef(null), preview = useRef(null), file = useRef(null), player = useRef(null), stopAt = useRef(Infinity), langNow = useRef(lang);
  langNow.current = lang;

  const say = (text, progress = null) => setStatus({ text, progress });
  const name = i => names[i]?.trim() || `Speaker ${i + 1}`;
  const initial = i => names[i]?.trim() ? [...names[i].trim()][0].toUpperCase() : i + 1;
  const findSaved = () => rec.pending().then(setSaved).catch(() => {});
  useEffect(() => { findSaved(); const d = dialog.current, f = () => setAsking(false); d.addEventListener("closed", f); return () => d.removeEventListener("closed", f); }, []);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(""), 2500); return () => clearTimeout(t); }, [copied]);
  useLayoutEffect(() => { const e = scroll.current; if (e) e.scrollTop = e.scrollHeight; }, [heard, phase]);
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
    if (!preview.current) setHeard({ text: "", open: "" });
    preview.current?.stop(); preview.current = null;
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
    setPhase("starting"); setHeld(false); setError(""); setLive({ seconds: 0, paused: false }); setHeard({ text: "", open: "" }); setHint("Listening…");
    try {
      tape.current = await startRecording({ withTab, onDone: process, onPcm: c => preview.current?.push(c),
        onTick: t => setLive(o => o.seconds === t.seconds && o.paused === t.paused ? o : t) });
      preview.current = livePreview(langNow.current, setHeard, (t, p) => setHint(t && p !== undefined && p !== null ? `${t}. Already recording.` : t || "Listening…"));
      setNote(null); setSaved(null); setPhase("recording"); scrollTo(0, 0);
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
  const copy = async () => { try { await navigator.clipboard.writeText(textForClaude(note, name)); dealt(); setCopied("Copied"); } catch { setCopied("Could not copy"); } };
  const share = () => navigator.share({ text: textForClaude(note, name) }).then(dealt).catch(() => {});
  const saveAudio = () => {
    const a = document.createElement("a"); a.href = URL.createObjectURL(note.blob);
    a.download = note.blob.name || `meeting-${note.date.toISOString().slice(0, 10)}.${note.blob.type.includes("mp4") ? "m4a" : "webm"}`;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000); dealt();
  };
  // plays from a turn and carries on; until: where to stop
  const play = (from, until = Infinity) => { const a = player.current; stopAt.current = until; a.currentTime = from + .01; a.play().catch(() => {}); };
  const listen = i => { const t = note.turns.filter(t => t.who === i).sort((a, b) => b.end - b.start - a.end + a.start)[0]; play(t.start, Math.min(t.end, t.start + 6)); };
  const follow = () => {
    const a = player.current; if (a.paused || !note) return setPlaying(-1);
    if (a.currentTime >= stopAt.current) return a.pause();
    setPlaying(note.turns.findLastIndex(t => t.start <= a.currentTime));
  };
  const again = () => { player.current.pause(); setNote(null); setError(""); findSaved(); scrollTo(0, 0); };
  const hold = () => { tape.current.hold(!held); setHeld(!held); };

  const idle = phase === "idle", recording = phase === "recording";
  const people = note ? [...new Set(note.turns.map(t => t.who))].sort((a, b) => a - b) : [];
  const voicesPending = phase === "working" && !!note;
  const view = recording ? "recording" : note ? "results" : phase === "working" ? "working" : "idle";
  const message = recording ? (live.paused ? "Interrupted by a call or another app. Stay on this page." : held ? "Paused" : heard.text && hint !== "Listening…" ? hint : "Recording. Keep this page open.") : status?.text;
  const alerts = <>
    {error && <div className="banner" role="alert"><p>{error}</p><div className="row"><button className="btn plain" onClick={() => setError("")}><md-ripple />Dismiss</button></div></div>}
    {saved && idle && !note && <div className="banner" id="saved">
      <p>You have a recording from {new Date(saved.key).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })} that you haven't copied.</p>
      <div className="row"><button className="btn plain" onClick={() => setAsking(true)}><md-ripple />Delete</button>
        <button className="btn plain" onClick={async () => process(await rec.load(saved), new Date(saved.key), saved.key)}><md-ripple />Transcribe</button></div>
    </div>}
  </>;
  return (
    <>
      {view !== "results" && <main className={`stage ${view}`}>
        <header>
          {recording ? <p className={held ? "time held" : "time"} role="timer">{clock(live.seconds)}</p> : <h1>{view === "working" ? "One moment" : "Meeting notes"}</h1>}
          {view === "idle" && <p>Everything stays on this device. Let people know before you record them.</p>}
        </header>
        <div className="middle">
          {view === "idle" ? alerts : (heard.text || heard.open || recording) && <div className="live" ref={scroll} aria-live="off">
            {heard.text || heard.open ? <p>{heard.text.slice(-6000)} <em>{heard.open}</em></p> : <p>{hint}</p>}
          </div>}
        </div>
        {view === "idle" && <div className="options">
          {canShareTab && <label className="switch"><md-switch selected={withTab} disabled={!idle} onInput={e => setWithTab(e.target.selected)} />Online meeting: also record a browser tab</label>}
          <div className="group" role="group" aria-label="Language spoken">
            {[["fr", "Français"], ["en", "English"]].map(([v, t]) => <button key={v} aria-pressed={lang === v} disabled={!idle} onClick={() => { setLang(v); try { localStorage.setItem("lang", v); } catch {} }}><md-ripple />{t}</button>)}
          </div>
        </div>}
        <div className="controls">
          {recording ? <button className="side" aria-label={held ? "Resume" : "Pause"} onClick={hold}><md-ripple /><Icon svg={held ? playSvg : pauseSvg} /></button>
            : view === "idle" && <button className="side" aria-label="Open an audio file" title="Open an audio file" disabled={!idle} onClick={() => file.current.click()}><md-ripple /><Icon svg={fileSvg} /></button>}
          <button className="rec" aria-label={recording ? "Stop" : "Record"} disabled={!canRecord || !(idle || recording)} onClick={() => recording ? tape.current.stop() : record()}>
            <Blob mode={recording && held ? "idle" : view} level={() => tape.current?.level() ?? 0} />
            {view !== "working" && <Icon svg={recording ? stopSvg : micSvg} />}
          </button>
        </div>
        <div className="status" role="status">{message || "Tap to record"}</div>
        {view === "working" && status && <Wave value={status.progress} />}
      </main>}
      <input ref={file} id="file" type="file" accept="audio/*,video/*" hidden onChange={e => { const f = e.target.files[0]; e.target.value = ""; if (f) process(f, new Date(f.lastModified), null); }} />

      {view === "results" && <main className="results">
        <header>
          <h1>{voicesPending ? "Almost there" : "All done"}</h1>
          <p>{note.date.toLocaleString([], { dateStyle: "long", timeStyle: "short" })}, {clock(note.seconds)} long</p>
          {voicesPending && <div className="pending" role="status"><p>{status?.text}</p><p>You can already read and copy.</p><Wave value={status?.progress ?? null} /></div>}
        </header>
        {alerts}
        {note.voices && <section className="people" id="who">
          <h2>Who spoke?</h2>
          {people.map(i => <div className={`person c${i % 6}`} key={i}>
            <Badge index={i}>{initial(i)}</Badge>
            <input id={`name-${i}`} value={names[i] || ""} placeholder={`Name speaker ${i + 1}`} aria-label={`Name of speaker ${i + 1}`} enterKeyHint="next" autoComplete="off"
              onKeyDown={e => { if (e.key === "Enter") (document.getElementById(`name-${i + 1}`) || e.target)[i + 1 < people.length ? "focus" : "blur"](); }}
              onChange={e => { const v = e.target.value; setNames(o => ({ ...o, [i]: v })); }} />
            <button className="round" aria-label={`Listen to speaker ${i + 1}`} onClick={() => listen(i)}><md-ripple /><Icon svg={listenSvg} /></button>
          </div>)}
          <details><summary>Wrong number of people?</summary>
            <div className="group" role="group" aria-label="Number of people">
              {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => <button key={n} aria-pressed={count === n} disabled={!idle} onClick={() => n !== count && recount(n)}><md-ripple />{n || "Auto"}</button>)}
            </div>
          </details>
        </section>}
        <section className="turns" id="text" aria-label="Transcript">
          {note.turns.map((t, k) => <article key={k} style={{ "--i": k }} className={`turn c${t.who % 6}${playing === k ? " on" : ""}`}>
            <div className="top">
              {people.length > 1 && <button className="name" onClick={() => document.getElementById(`name-${t.who}`)?.focus()} title="Change the name"><Badge index={t.who}>{initial(t.who)}</Badge>{name(t.who)}</button>}
              <button className="play" aria-label={`${playing === k ? "Pause" : "Play from"} ${clock(t.start)}`} onClick={() => playing === k ? player.current.pause() : play(t.start)}><md-ripple />{clock(t.start)}<Icon svg={playing === k ? pauseSvg : playSvg} /></button>
            </div>
            <p>{t.text}</p>
          </article>)}
        </section>
        <div className="bar" role="toolbar" aria-label="Transcript">
          <button className="round" aria-label="New recording" title="New recording" disabled={!idle} onClick={again}><md-ripple /><Icon svg={micSvg} /></button>
          <button className={copied ? "btn done" : "btn"} id="copy" onClick={copy}><md-ripple /><Icon svg={copied === "Copied" ? doneSvg : copySvg} /><span aria-live="polite">{copied || "Copy for Claude"}</span></button>
          {navigator.share && <button className="round" aria-label="Share" title="Share" onClick={share}><md-ripple /><Icon svg={shareSvg} /></button>}
          <button className="round" aria-label="Save the audio" title="Save the audio" onClick={saveAudio}><md-ripple /><Icon svg={saveSvg} /></button>
        </div>
      </main>}
      <audio ref={player} id="player" onTimeUpdate={follow} onPlay={follow} onPause={() => setPlaying(-1)} />
      <md-dialog open={asking} ref={dialog}>
        <div slot="headline">Delete this recording?</div>
        <div slot="content">It has not been copied or saved. This cannot be undone.</div>
        <div slot="actions">
          <md-text-button onClick={() => setAsking(false)}>Keep it</md-text-button>
          <md-text-button onClick={async () => { setAsking(false); await rec.remove(saved.key); findSaved(); }}>Delete</md-text-button>
        </div>
      </md-dialog>
    </>
  );
}
