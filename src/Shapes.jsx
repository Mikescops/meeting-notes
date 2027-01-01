import { useEffect, useRef } from "react";

// Material 3 Expressive shapes as one family: a circle with n lobes of depth a. Morphing blends two of them.
const radius = (th, n, a) => 1 - a + a * Math.cos(n * th);
function outline(f, size = 100, points = 180) {
  let d = "";
  for (let i = 0; i < points; i++) {
    const th = i / points * 2 * Math.PI, r = f(th) * size / 2;
    d += (i ? "L" : "M") + (size / 2 + r * Math.sin(th)).toFixed(2) + " " + (size / 2 - r * Math.cos(th)).toFixed(2);
  }
  return d + "Z";
}
const STILL = [[9, .05], [4, .13], [6, .08], [12, .04], [3, .09], [8, .1], [5, .08], [0, 0]].map(([n, a]) => outline(th => radius(th, n, a)));
export const Badge = ({ index, children }) => (
  <span className={`badge c${index % 6}`} aria-hidden="true"><svg viewBox="0 0 100 100"><path d={STILL[index % STILL.length]} /></svg><b>{children}</b></span>
);

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const LOADING = [[4, .13], [9, .05], [3, .09], [12, .04], [6, .09]];
// The living shape behind the record button. mode: idle | recording | working. level(): 0..1, the voice.
export function Blob({ mode, level }) {
  const path = useRef(null), now = useRef({ n: 9, a: .05, from: [9, .05], t: 1, v: 0, spin: 0, size: .9, sv: 0, loud: 0, k: 0, next: 0 });
  useEffect(() => {
    const s = now.current; let raf, last = performance.now();
    const go = (n, a) => { s.from = [s.n, s.a]; s.n = n; s.a = a; s.t = 0; s.v = 0; };
    go(...(mode === "recording" ? [12, .045] : mode === "working" ? LOADING[0] : [9, .05])); s.next = 0;
    const frame = time => {
      const dt = Math.min(.05, (time - last) / 1000); last = time;
      if (mode === "working" && (s.next += dt) > .75) { s.next = 0; go(...LOADING[++s.k % LOADING.length]); }
      // springs: the morph and the size overshoot a little, then settle
      s.v += ((1 - s.t) * 170 - s.v * 17) * dt; s.t += s.v * dt;
      s.loud += ((mode === "recording" ? level() : 0) - s.loud) * Math.min(1, dt * 14);
      const target = mode === "recording" ? .8 + s.loud * .2 : mode === "working" ? .72 : .9;
      s.sv += ((target - s.size) * 210 - s.sv * 16) * dt; s.size += s.sv * dt;
      s.spin += dt * (mode === "recording" ? .35 + s.loud * 2.2 : mode === "working" ? 1.9 : .16);
      const [n0, a0] = s.from, extra = 1 + s.loud * 1.3;
      path.current?.setAttribute("d", outline(th => s.size * (radius(th + s.spin, n0, a0 * extra) * (1 - s.t) + radius(th + s.spin, s.n, s.a * extra) * s.t)));
      if (!calm.matches) raf = requestAnimationFrame(frame);
    };
    if (calm.matches) { s.from = [s.n, s.a]; s.t = 1; s.size = .9; }
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [mode]);
  return <svg className="blob" viewBox="0 0 100 100" aria-hidden="true"><path ref={path} d={STILL[0]} /></svg>;
}

// Wavy progress: value 0..1, or null while unknown
const WAVE = "M0 8" + Array.from({ length: 40 }, () => "q5 -8 10 0t10 0").join("");
export function Wave({ value }) {
  return <div className={value === null ? "wave any" : "wave"} role="progressbar" aria-label="Progress" aria-valuenow={value === null ? undefined : Math.round(value * 100)}>
    <i /><div style={value === null ? undefined : { width: `${Math.max(4, value * 100)}%` }}><svg viewBox="0 0 800 16" width="800" height="16"><path d={WAVE} /></svg></div>
  </div>;
}
