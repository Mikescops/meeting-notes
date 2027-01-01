import { useEffect, useLayoutEffect, useRef, useState } from "react";
import "@material/web/button/text-button.js";
import "@material/web/dialog/dialog.js";
import "@material/web/ripple/ripple.js";
import micSvg from "@material-symbols/svg-400/rounded/mic-fill.svg?raw";
import stopSvg from "@material-symbols/svg-400/rounded/stop-fill.svg?raw";
import pauseSvg from "@material-symbols/svg-400/rounded/pause-fill.svg?raw";
import playSvg from "@material-symbols/svg-400/rounded/play_arrow-fill.svg?raw";
import fileSvg from "@material-symbols/svg-400/rounded/upload_file.svg?raw";
import copySvg from "@material-symbols/svg-400/rounded/content_copy.svg?raw";
import doneSvg from "@material-symbols/svg-400/rounded/check.svg?raw";
import shareSvg from "@material-symbols/svg-400/rounded/share.svg?raw";
import saveSvg from "@material-symbols/svg-400/rounded/download.svg?raw";
import binSvg from "@material-symbols/svg-400/rounded/delete.svg?raw";
import listenSvg from "@material-symbols/svg-400/rounded/volume_up.svg?raw";
import { Badge, Blob as Shape, Wave } from "./Shapes.jsx";
import { clock, freeSpeech, freeVoices, livePreview, separate, toTurns, transcribe, whoseWords } from "./engine.js";
import { keepAwake, linux, LINUX_SETUP, sharesSound, startRecording } from "./recorder.js";
import * as rec from "./recordings.js";
import { tr } from "./text.js";

// the SVG files come from the icon package, not from anything a person typed
const Icon = ({ svg }) => <span className="ico" aria-hidden="true" dangerouslySetInnerHTML={{ __html: svg }} />;
const canRecord = !!navigator.mediaDevices?.getUserMedia && !!window.MediaRecorder;
const desktop = matchMedia("(hover: hover) and (pointer: fine)").matches;
const canShareTab = desktop && !!navigator.mediaDevices?.getDisplayMedia;
const remembered = (k, other) => { try { return localStorage.getItem(k) || other; } catch { return other; } };
const remember = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const when = (d, dateStyle = "medium") => new Date(d).toLocaleString([], { dateStyle, timeStyle: "short" });
const voicesIn = turns => [...new Set(turns.map(t => t.who))].sort((a, b) => a - b);
const headcount = n => n === 1 ? tr("1 person") : tr("{0} people", n);

// split: microphone left, meeting right. Gives { pcm } to transcribe, { far } to find voices in, and mine(word) for your own words.
async function readAudio(blob, split) {
  let a;
  try { a = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await blob.arrayBuffer()); }
  catch { throw new Error(tr("This browser can't read that audio file. Try M4A, MP3 or WAV.")); }
  const left = a.getChannelData(0), right = a.numberOfChannels > 1 ? a.getChannelData(1) : null, pcm = left.slice();
  if (right) for (let i = 0; i < pcm.length; i++) pcm[i] = split ? Math.max(-1, Math.min(1, left[i] + right[i])) : (left[i] + right[i]) / 2;
  const sides = split && right ? whoseWords(left, right) : {};
  return { pcm, seconds: a.duration, far: sides.mine && !sides.silent ? right.slice() : null, ...sides };
}
const named = (turns, me) => me && turns.some(t => t.who === 0) ? { 0: tr("Me") } : {};

// the prompt follows the language that was spoken, not the interface
function textForClaude({ lang, seconds, turns, names }, { title, date }) {
  const fr = lang === "fr", several = voicesIn(turns).length > 1, name = i => names[i]?.trim() || `${fr ? "Personne" : "Speaker"} ${i + 1}`;
  const intro = fr ? "Voici la transcription automatique d'une conversation (elle peut contenir des erreurs de mots ou de personne). Fais-en des notes : résumé, décisions, actions avec responsables, questions ouvertes. Signale les passages douteux au lieu de deviner."
    : "This is an automatic transcript of a conversation (words or speakers may be wrong). Turn it into notes: summary, decisions, action items with owners, open questions. Flag doubtful passages instead of guessing.";
  return `${intro}\n\n${title ? title + "\n" : ""}${new Date(date).toLocaleString(fr ? "fr-FR" : "en-GB", { dateStyle: "long", timeStyle: "short" })}, ${clock(seconds)}\n\n` +
    turns.map(t => `[${clock(t.start)}] ${several ? name(t.who) + (fr ? " : " : ": ") : ""}${t.text}`).join("\n\n");
}

function Choice({ label, value, options, onPick, disabled }) {
  return <div className="group" role="group" aria-label={label}>
    {options.map(([v, t]) => <button key={v} aria-pressed={value === v} disabled={disabled} onClick={() => value !== v && onPick(v)}><md-ripple />{t}</button>)}
  </div>;
}
function Dialog({ open, onClose, title, children, actions }) {
  const ref = useRef(null), close = useRef(onClose); close.current = onClose;
  useEffect(() => { const d = ref.current, f = e => e.target === d && close.current(); d.addEventListener("closed", f); return () => d.removeEventListener("closed", f); }, []);
  return <md-dialog ref={ref} open={open}><div slot="headline">{title}</div><div slot="content">{children}</div><div slot="actions">{actions}</div></md-dialog>;
}
// what each side is giving while an online meeting is recorded, with advice when the meeting stays silent
function Meters({ levels }) {
  const bars = useRef([]), quiet = useRef(0), [silent, setSilent] = useState(false);
  useEffect(() => {
    const iv = setInterval(() => {
      const now = levels();
      now.forEach((v, i) => { const b = bars.current[i]; if (b) b.style.transform = `scaleX(${Math.min(1, Math.sqrt(v) * 1.15).toFixed(3)})`; });
      quiet.current = now[1] > .003 ? 0 : quiet.current + 1; setSilent(quiet.current > 100);
    }, 100);
    return () => clearInterval(iv);
  }, []);
  return <div className="meters">
    {[tr("Me"), tr("Meeting")].map((t, i) => <div key={t}><span>{t}</span><i><b ref={e => { bars.current[i] = e; }} /></i></div>)}
    {silent && <p>{tr("Nothing heard from the meeting for 10 seconds. If people are talking, check that the meeting app plays on the computer's default output. In Discord: Settings, Voice & Video, Output device.")}</p>}
  </div>;
}
function CopyButton({ label, text }) {
  const [done, setDone] = useState("");
  return <button className="btn" onClick={() => navigator.clipboard.writeText(text).then(() => setDone("Copied"), () => setDone("Could not copy"))}><md-ripple /><Icon svg={done === "Copied" ? doneSvg : copySvg} />{done ? tr(done) : label}</button>;
}
function Library({ items, current, disabled, onOpen }) {
  return <nav className="library" aria-label={tr("Recordings")}>
    {items.map(i => <button key={i.key} disabled={disabled} aria-current={i.key === current ? "true" : undefined} onClick={() => onOpen(i)}><md-ripple />
      <b>{i.title || when(i.date || i.key)}</b>
      <small>{i.ready ? [i.title && new Date(i.date).toLocaleDateString([], { day: "numeric", month: "short" }), clock(i.seconds), i.people > 1 && headcount(i.people)].filter(Boolean).join(" · ") : tr("Not transcribed yet")}</small>
    </button>)}
  </nav>;
}

export default function App() {
  const [phase, setPhase] = useState("idle");  // idle | starting | recording | working
  const [status, setStatus] = useState(null);  // { text, progress }
  const [error, setError] = useState(canRecord ? "" : tr("This browser can't record. You can still open an audio file."));
  const [live, setLive] = useState({ seconds: 0, paused: false });
  const [lang, setLang] = useState(() => remembered("lang", navigator.language.startsWith("fr") ? "fr" : "en"));
  const [place, setPlace] = useState(() => canShareTab ? remembered("place", "room") : "room");
  const [from, setFrom] = useState(() => sharesSound ? remembered("from", "tab") : "app");  // online: tab | app
  const [setup, setSetup] = useState(false);   // the one-time Linux step
  const [items, setItems] = useState([]);      // saved recordings, newest first
  const [item, setItem] = useState(null);      // the open one's entry
  const [note, setNote] = useState(null);      // its transcript: { words, turns, names, seconds, lang, voices, count }
  const [audio, setAudio] = useState(null);
  const [asking, setAsking] = useState(false);
  const [moving, setMoving] = useState(-1);    // the turn whose speaker is being changed
  const [copied, setCopied] = useState("");
  const [heard, setHeard] = useState({ text: "", open: "" });  // live preview
  const [hint, setHint] = useState("");
  const [held, setHeld] = useState(false);     // paused by hand
  const [playing, setPlaying] = useState(-1);  // the turn being played
  const [dropping, setDropping] = useState(false);
  const scroll = useRef(null), tape = useRef(null), preview = useRef(null), file = useRef(null), player = useRef(null), mono = useRef(null), stopAt = useRef(Infinity), langNow = useRef(lang), act = useRef({});
  langNow.current = lang;

  const say = (text, progress = null) => setStatus({ text, progress });
  const name = i => note.names[i]?.trim() || tr("Speaker {0}", i + 1);
  const initial = i => note.names[i]?.trim() ? [...note.names[i].trim()][0].toUpperCase() : i + 1;
  const refresh = () => rec.list().then(setItems).catch(() => {});
  useEffect(() => { refresh(); }, []);
  useEffect(() => { if (!copied) return; const t = setTimeout(() => setCopied(""), 2500); return () => clearTimeout(t); }, [copied]);
  useLayoutEffect(() => { const e = scroll.current; if (e) e.scrollTop = e.scrollHeight; }, [heard, phase]);
  useEffect(() => {
    window.appBusy = phase !== "idle";
    const warn = e => { if (phase !== "idle") e.preventDefault(); };
    addEventListener("beforeunload", warn); return () => removeEventListener("beforeunload", warn);
  }, [phase]);
  useEffect(() => { if (!audio) return; const u = URL.createObjectURL(audio); player.current.src = u; return () => { player.current?.removeAttribute("src"); URL.revokeObjectURL(u); }; }, [audio]);
  // every change to the transcript, names or title is kept
  useEffect(() => {
    if (!note || !item || item.unsaved) return;
    const t = setTimeout(() => {
      const entry = { ...item, ready: true, seconds: note.seconds, people: voicesIn(note.turns).length };
      rec.save(entry, note).then(refresh).catch(() => { setItem(i => i && { ...i, unsaved: true }); setError(tr("This recording could not be saved on the device. Copy it before you leave.")); });
    }, 300);
    return () => clearTimeout(t);
  }, [note, item]);

  async function voices(pcm, people) {
    const t0 = Date.now(), tick = () => say(tr("Working out who is speaking… {0}", clock((Date.now() - t0) / 1000)));
    let iv;
    try { return await separate(pcm, people, say, () => { tick(); iv = setInterval(tick, 1000); }); } finally { clearInterval(iv); }
  }
  async function process(blob, entry, kept = true) {
    setPhase("working"); setError(""); setNote(null); setItem(null); setAudio(null); setPlaying(-1);
    if (!preview.current) setHeard({ text: "", open: "" });
    preview.current?.stop(); preview.current = null;
    const lock = await keepAwake(), l = langNow.current;
    try {
      say(tr("Reading the audio…"));
      let { pcm, seconds, far, mine, silent } = await readAudio(blob, entry.split);
      const r = await transcribe(pcm, l, say);
      pcm = r.pcm; freeSpeech();
      if (!r.words.length) { setError(tr("No speech found in this recording.")); return false; }
      const base = { words: r.words, names: {}, seconds, lang: l, voices: false, count: 0, turns: toTurns(r.words, [], mine) };
      setItem({ ...entry, unsaved: !kept }); setNote(base); setAudio(blob); scrollTo(0, 0);
      if (!kept) setError(tr("This recording could not be saved on the device. Copy it before you leave."));
      if (silent) setError(tr("No sound came from the meeting, only your microphone was recorded. Check that the meeting app plays on the computer's default output."));
      try {
        // on separate channels only the meeting's side needs sorting; with a silent meeting there is only you
        const segs = silent ? [] : await voices(far || pcm, 0), turns = toTurns(r.words, segs, silent ? () => true : mine);
        setNote(o => ({ ...o, voices: true, names: { ...named(turns, silent || (mine && r.words.some(mine))), ...o.names }, turns }));
      }
      catch (e) { console.error(e); freeVoices(); setError(tr("The transcript is ready, but the voices could not be separated: {0}", e.message)); }
      return true;
    } catch (e) { console.error(e); freeSpeech(); setError(e.message); return false; }
    finally { lock?.release?.().catch?.(() => {}); setStatus(null); setPhase("idle"); refresh(); }
  }
  async function openFile(f) {
    if (!f || phase !== "idle") return;
    const key = Date.now(), entry = { key, date: f.lastModified || key, type: f.type, title: f.name.replace(/\.[^.]+$/, "") };
    let kept = true;
    try { if (f.size > 500e6) throw new Error("too large to keep"); await rec.begin(entry); await rec.addChunk(key, 1, f); } catch { kept = false; await rec.remove(key).catch(() => {}); }
    if (!await process(f, entry, kept)) { await rec.remove(key).catch(() => {}); refresh(); }
  }
  async function openItem(i) {
    setError("");
    try {
      const [n, blob] = await Promise.all([i.ready ? rec.loadNote(i.key) : null, rec.loadAudio(i)]);
      if (n) { player.current.pause(); setItem(i); setNote(n); setAudio(blob); setPlaying(-1); scrollTo(0, 0); }
      else if (blob) await process(blob, { ...i, date: i.date || i.key });
      else setError(tr("The audio of this recording is missing."));
    } catch (e) { setError(e.message); }
  }
  async function record() {
    setPhase("starting"); setHeld(false); setError(""); setLive({ seconds: 0, paused: false }); setHeard({ text: "", open: "" }); setHint(tr("Listening…"));
    try {
      tape.current = await startRecording({ source: place === "online" ? from : "room", onDone: process, onPcm: c => preview.current?.push(c),
        onTick: t => setLive(o => o.seconds === t.seconds && o.paused === t.paused ? o : t) });
      preview.current = livePreview(langNow.current, setHeard, (t, p) => setHint(t && typeof p === "number" ? tr("{0}. Already recording.", t) : t || tr("Listening…")));
      setSetup(false); setPhase("recording"); scrollTo(0, 0);
    } catch (e) {
      setPhase("idle");
      if (e.name === "NeedsSetup") { setSetup(true); if (!linux) setError(tr("This browser can't record the sound of a meeting.")); return; }
      console.error(e);
      setError(e.name === "NotFoundError" ? tr("No microphone was found.") : e.name === "NotAllowedError" ? tr("Access was refused. Allow the microphone for this site in your browser settings.") : e.message);
    }
  }
  async function recount(n) {
    setPhase("working"); setError(""); player.current.pause();
    try {
      let segs = [], mine;
      if (n !== 1) {
        const a = await readAudio(audio, item.split); mine = a.far && a.mine;
        const others = mine && n ? n - 1 : n;  // you are already known
        if (!(mine && others === 1)) segs = await voices(a.far || a.pcm, others);
      }
      const turns = toTurns(note.words, segs, mine);
      setNote(o => ({ ...o, count: n, names: named(turns, mine && o.words.some(mine)), turns }));
    } catch (e) { console.error(e); freeVoices(); setError(tr("The transcript is ready, but the voices could not be separated: {0}", e.message)); }
    finally { setStatus(null); setPhase("idle"); }
  }
  const copy = async () => { try { await navigator.clipboard.writeText(textForClaude(note, item)); setCopied("Copied"); } catch { setCopied("Could not copy"); } };
  const share = () => navigator.share({ text: textForClaude(note, item) }).catch(() => {});
  const saveAudio = () => {
    const a = document.createElement("a"), ext = audio.name?.match(/\.[^.]+$/)?.[0] || (/mp4|m4a/.test(audio.type) ? ".m4a" : /webm/.test(audio.type) ? ".webm" : /mpeg/.test(audio.type) ? ".mp3" : /wav/.test(audio.type) ? ".wav" : "");
    a.href = URL.createObjectURL(audio); a.download = (item.title || `meeting-${new Date(item.date).toISOString().slice(0, 10)}`).replace(/[\\/:*?"<>|]/g, " ") + ext;
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  const close = () => { player.current.pause(); setNote(null); setItem(null); setAudio(null); setError(""); setHeard({ text: "", open: "" }); scrollTo(0, 0); };
  const erase = async () => { setAsking(false); const k = item.key; close(); await rec.remove(k).catch(() => {}); refresh(); };
  const moveTo = who => { const k = moving; setMoving(-1); setNote(o => ({ ...o, turns: o.turns.map((t, i) => i === k ? { ...t, who } : t) })); };
  const hold = () => { tape.current.hold(!held); setHeld(!held); };
  // plays from a turn and carries on; until: where to stop
  const play = (from, until = Infinity) => { const a = player.current;
    // a split recording is heard in both ears
    if (item.split && !mono.current) try { const c = mono.current = new AudioContext(), g = c.createGain(); g.channelCount = 1; g.channelCountMode = "explicit"; c.createMediaElementSource(a).connect(g).connect(c.destination); } catch (e) { console.warn(e); }
    mono.current?.resume?.(); stopAt.current = until; a.currentTime = from + .01; a.play().catch(() => {}); };
  const listen = i => { const t = note.turns.filter(t => t.who === i).sort((a, b) => b.end - b.start - a.end + a.start)[0]; play(t.start, Math.min(t.end, t.start + 6)); };
  const follow = () => {
    const a = player.current; if (a.paused || !note) return setPlaying(-1);
    if (a.currentTime >= stopAt.current) return a.pause();
    setPlaying(note.turns.findLastIndex(t => t.start <= a.currentTime));
  };

  const idle = phase === "idle", recording = phase === "recording", people = note ? voicesIn(note.turns) : [];
  const view = recording ? "recording" : note ? "results" : phase === "working" ? "working" : "idle", finding = phase === "working" && !!note;

  // Space: record, stop, play or pause. Files can be dropped anywhere.
  act.current = { openFile, space() {
    if (view === "recording") tape.current.stop();
    else if (view === "idle" && idle && canRecord) record();
    else if (view === "results" && audio) { const a = player.current; if (a.paused) play(a.ended ? 0 : a.currentTime); else a.pause(); }
  } };
  useEffect(() => {
    const key = e => {
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("md-dialog[open]") || /^(INPUT|BUTTON|SUMMARY|TEXTAREA|MD-)/.test(document.activeElement?.tagName || "")) return;
      e.preventDefault(); act.current.space();
    };
    let depth = 0;
    const has = e => e.dataTransfer?.types.includes("Files");
    const enter = e => { if (has(e)) { depth++; setDropping(true); } }, leave = e => { if (has(e) && --depth <= 0) { depth = 0; setDropping(false); } };
    const over = e => { if (has(e)) e.preventDefault(); }, drop = e => { if (!has(e)) return; e.preventDefault(); depth = 0; setDropping(false); act.current.openFile(e.dataTransfer.files[0]); };
    const on = [["keydown", key], ["dragenter", enter], ["dragleave", leave], ["dragover", over], ["drop", drop]];
    on.forEach(([n, f]) => addEventListener(n, f)); return () => on.forEach(([n, f]) => removeEventListener(n, f));
  }, []);
  useEffect(() => { document.title = recording ? `● ${clock(live.seconds)}` : item?.title || tr("Meeting notes"); }, [recording, live.seconds, item?.title]);

  const message = recording ? (live.paused ? tr("Interrupted by a call or another app. Stay on this page.") : held ? tr("Paused") : heard.text && hint !== tr("Listening…") ? hint : tr(desktop ? "Recording. Space to stop." : "Recording. Keep this page open."))
    : status?.text || tr(desktop ? "Click, or press Space, to record" : "Tap to record");
  const alert = error && <div className="banner" role="alert"><p>{error}</p><button className="btn plain" onClick={() => setError("")}><md-ripple />{tr("Close")}</button></div>;
  const library = <Library items={items} current={item?.key} disabled={!idle} onOpen={openItem} />;
  return (
    <div className={`shell at-${view}`}>
      <aside className="rail">
        <p className="brand">{tr("Meeting notes")}</p>
        <button className="btn" disabled={!idle} onClick={close}><md-ripple /><Icon svg={micSvg} />{tr("New recording")}</button>
        {items.length ? library : <p className="soft">{tr("Nothing here yet. Your recordings will appear here.")}</p>}
      </aside>

      {view !== "results" && <main className="stage">
        <header>
          {recording ? <p className={held ? "time held" : "time"} role="timer">{clock(live.seconds)}</p> : <h1>{view === "working" ? tr("One moment") : <><span className="only-phone">{tr("Meeting notes")}</span><span className="only-desk">{tr("New recording")}</span></>}</h1>}
          {view === "idle" && <p>{tr("Everything stays on this device. Let people know before you record them.")}</p>}
        </header>
        <div className="middle">
          {view === "idle" ? <>{alert}<div className="only-phone">{library}</div></> : (heard.text || heard.open || recording) && <div className="live" ref={scroll} aria-live="off">
            {heard.text || heard.open ? <p>{heard.text.slice(-6000)} <em>{heard.open}</em></p> : <p>{hint}</p>}
          </div>}
        </div>
        {recording && place === "online" && <Meters levels={() => tape.current?.levels() ?? [0, 0]} />}
        {view === "idle" && <div className="options">
          <div className="row">
            {canShareTab && <Choice label={tr("Where")} value={place} disabled={!idle} options={[["room", tr("In person")], ["online", tr("Online meeting")]]} onPick={v => { setPlace(v); remember("place", v); }} />}
            <Choice label={tr("Language spoken")} value={lang} disabled={!idle} options={[["fr", "Français"], ["en", "English"]]} onPick={v => { setLang(v); remember("lang", v); }} />
          </div>
          {place === "online" && <>
            {sharesSound && <Choice label={tr("Where the meeting is")} value={from} disabled={!idle} options={[["tab", tr("In a browser tab")], ["app", tr("In an app, like Discord or Zoom")]]} onPick={v => { setFrom(v); setSetup(false); setError(""); remember("from", v); }} />}
            {linux && setup ? <div className="setup" id="setup">
              <p>{tr("Your browser can't hear other apps yet. Run this in a terminal, then record again:")}</p>
              <code>{LINUX_SETUP}</code>
              <CopyButton label={tr("Copy the command")} text={LINUX_SETUP} />
              <p>{tr("It changes nothing permanently. Run it again after a restart, or if you switch to other headphones or speakers.")}</p>
            </div> : !linux && !sharesSound ? <div className="setup" id="setup">
              <p><b>{tr("This browser can't record the sound of a meeting.")}</b> {tr("It would only record your microphone. Open this page in Chrome or Edge for online meetings.")}</p>
              <CopyButton label={tr("Copy the link")} text={location.href} />
            </div> : <p>{from === "tab" ? tr("You'll choose the meeting's browser tab next. Turn on its audio.") : linux ? tr("Records your microphone and everything this computer plays. Use headphones.") : tr("Next, choose Entire screen and turn on the audio switch. Only the sound is kept. Use headphones.")}</p>}
          </>}
        </div>}
        <div className="controls">
          {recording ? <button className="side" aria-label={held ? tr("Resume") : tr("Pause")} title={held ? tr("Resume") : tr("Pause")} onClick={hold}><md-ripple /><Icon svg={held ? playSvg : pauseSvg} /></button>
            : view === "idle" && <button className="side" aria-label={tr("Open an audio file")} title={tr("Open an audio file")} disabled={!idle} onClick={() => file.current.click()}><md-ripple /><Icon svg={fileSvg} /></button>}
          <button className="rec" aria-label={recording ? tr("Stop") : tr("Record")} disabled={!canRecord || !(idle || recording)} onClick={() => recording ? tape.current.stop() : record()}>
            <Shape mode={recording && held ? "idle" : view} level={() => tape.current?.level() ?? 0} />
            {view !== "working" && <Icon svg={recording ? stopSvg : micSvg} />}
          </button>
        </div>
        <div className="status" role="status">{message}{view === "idle" && desktop && <small>{tr("or drop an audio file anywhere")}</small>}</div>
        {view === "working" && status && <Wave value={status.progress} />}
      </main>}

      {view === "results" && <main className="results">
        <header>
          <input className="title" aria-label={tr("Title")} placeholder={tr("Conversation")} value={item.title || ""} autoComplete="off" enterKeyHint="done"
            onKeyDown={e => e.key === "Enter" && e.target.blur()} onChange={e => { const v = e.target.value; setItem(o => ({ ...o, title: v })); }} />
          <p>{[when(item.date, "long"), clock(note.seconds), people.length > 1 && headcount(people.length)].filter(Boolean).join(" · ")}</p>
        </header>
        <div className="aside">
          <div className="bar" role="toolbar" aria-label={tr("Transcript")}>
            <button className="round only-phone" aria-label={tr("New recording")} disabled={!idle} onClick={close}><md-ripple /><Icon svg={micSvg} /></button>
            <button className={copied ? "btn done" : "btn"} id="copy" onClick={copy}><md-ripple /><Icon svg={copied === "Copied" ? doneSvg : copySvg} /><span aria-live="polite">{tr(copied || "Copy for Claude")}</span></button>
            {navigator.share && !desktop && <button className="round" aria-label={tr("Share")} onClick={share}><md-ripple /><Icon svg={shareSvg} /></button>}
            {audio && <button className="round only-desk" aria-label={tr("Save the audio")} title={tr("Save the audio")} onClick={saveAudio}><md-ripple /><Icon svg={saveSvg} /></button>}
            <button className="round" aria-label={tr("Delete")} title={tr("Delete")} disabled={!idle} onClick={() => setAsking(true)}><md-ripple /><Icon svg={binSvg} /></button>
          </div>
          {alert}
          {finding && <div className="pending" role="status"><p>{status?.text}</p><p>{tr("You can already read and copy.")}</p><Wave value={status?.progress ?? null} /></div>}
          {note.voices && <section className="people" id="who">
            <h2>{tr("Who spoke?")}</h2>
            {people.map((i, at) => <div className={`person c${i % 6}`} key={i}>
              <Badge index={i}>{initial(i)}</Badge>
              <input id={`name-${i}`} value={note.names[i] || ""} placeholder={tr("Add a name")} aria-label={tr("Name speaker {0}", i + 1)} enterKeyHint={at + 1 < people.length ? "next" : "done"} autoComplete="off"
                onKeyDown={e => { if (e.key === "Enter") at + 1 < people.length ? document.getElementById(`name-${people[at + 1]}`).focus() : e.target.blur(); }}
                onChange={e => { const v = e.target.value; setNote(o => ({ ...o, names: { ...o.names, [i]: v } })); }} />
              {audio && <button className="round" aria-label={tr("Listen to speaker {0}", i + 1)} title={tr("Listen to speaker {0}", i + 1)} onClick={() => listen(i)}><md-ripple /><Icon svg={listenSvg} /></button>}
            </div>)}
            {audio && <details><summary>{tr("Wrong number of people?")}</summary>
              <p>{tr("Choose how many spoke. This sorts the voices again and clears the names.")}</p>
              <Choice label={tr("Number of people")} value={note.count} disabled={!idle} options={[0, 1, 2, 3, 4, 5, 6, 7, 8].map(n => [n, n || tr("Auto")])} onPick={recount} />
            </details>}
          </section>}
        </div>
        <section className="turns" id="text" aria-label={tr("Transcript")}>
          {note.turns.map((t, k) => <article key={k} style={{ "--i": k }} className={`turn c${t.who % 6}${playing === k ? " on" : ""}`}>
            <div className="top">
              {note.voices && <button className="name" onClick={() => setMoving(k)} title={tr("Change who said this")}><Badge index={t.who}>{initial(t.who)}</Badge>{name(t.who)}</button>}
              {audio && <button className="play" aria-label={playing === k ? tr("Pause") : tr("Play from {0}", clock(t.start))} onClick={() => playing === k ? player.current.pause() : play(t.start)}><md-ripple />{clock(t.start)}<Icon svg={playing === k ? pauseSvg : playSvg} /></button>}
            </div>
            <p>{t.text}</p>
          </article>)}
          {audio && <button className="btn plain only-phone" onClick={saveAudio}><md-ripple /><Icon svg={saveSvg} />{tr("Save the audio")}</button>}
        </section>
      </main>}

      {dropping && idle && <div className="drop"><Icon svg={fileSvg} />{tr("Drop the audio file here")}</div>}
      <input ref={file} id="file" type="file" accept="audio/*,video/*" hidden onChange={e => { const f = e.target.files[0]; e.target.value = ""; openFile(f); }} />
      <audio ref={player} id="player" onTimeUpdate={follow} onPlay={follow} onPause={() => setPlaying(-1)} />
      <Dialog open={asking} onClose={() => setAsking(false)} title={tr("Delete this recording?")} actions={<>
        <md-text-button onClick={() => setAsking(false)}>{tr("Cancel")}</md-text-button><md-text-button id="erase" onClick={erase}>{tr("Delete")}</md-text-button></>}>
        {tr("Its audio and transcript will be removed from this device. This cannot be undone.")}
      </Dialog>
      <Dialog open={moving >= 0} onClose={() => setMoving(-1)} title={tr("Who said this?")} actions={<md-text-button onClick={() => setMoving(-1)}>{tr("Cancel")}</md-text-button>}>
        <div className="people" id="movers">
          {moving >= 0 && people.map(i => <button key={i} className={`person c${i % 6}`} aria-current={note.turns[moving]?.who === i ? "true" : undefined} onClick={() => moveTo(i)}><md-ripple /><Badge index={i}>{initial(i)}</Badge>{name(i)}</button>)}
          {moving >= 0 && <button className="person" onClick={() => moveTo(Math.max(...people) + 1)}><md-ripple />{tr("Someone else")}</button>}
        </div>
      </Dialog>
    </div>
  );
}
