// Turns mono PCM into beats, notes and playable charts. Runs in a worker; no outside references.
function analyzeSong(pcm, sr) {
  function fftPlan(N) {
    const cos = new Float32Array(N / 2), sin = new Float32Array(N / 2), rev = new Uint32Array(N), bits = Math.log2(N);
    for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = Math.sin(2 * Math.PI * i / N); }
    for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; }
    const win = new Float32Array(N); for (let i = 0; i < N; i++) win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N);
    const re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(N / 2);
    return (x, at) => {
      for (let i = 0; i < N; i++) { const j = rev[i], p = at + i; re[j] = p >= 0 && p < x.length ? x[p] * win[i] : 0; im[j] = 0; }
      for (let s = 2; s <= N; s <<= 1) {
        const h = s >> 1, st = N / s;
        for (let i = 0; i < N; i += s) for (let k = 0, w = 0; k < h; k++, w += st) {
          const a = i + k, b = a + h, tr = re[b] * cos[w] + im[b] * sin[w], ti = im[b] * cos[w] - re[b] * sin[w];
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
      for (let i = 0; i < N / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
      return mag;
    };
  }
  const N = 1024, hop = Math.round(sr / 100), fps = sr / hop, F = Math.max(8, Math.floor(pcm.length / hop));
  const dur = pcm.length / sr, fft = fftPlan(N), B = 28, edge = [];
  for (let b = 0; b <= B; b++) edge.push(Math.round((40 * Math.pow(9000 / 40, b / B)) * N / sr));
  for (let b = 1; b <= B; b++) if (edge[b] <= edge[b - 1]) edge[b] = edge[b - 1] + 1;
  const env = new Float32Array(F), low = new Float32Array(F), rms = new Float32Array(F);
  let prev = new Float32Array(B), prev2 = new Float32Array(B);
  for (let f = 0; f < F; f++) {
    const m = fft(pcm, f * hop - N / 2), cur = new Float32Array(B); let e = 0;
    for (let b = 0; b < B; b++) {
      let s = 0; for (let k = edge[b]; k < edge[b + 1] && k < N / 2; k++) s += m[k];
      cur[b] = Math.log1p(4 * s / (edge[b + 1] - edge[b])); e += s;
      const d = cur[b] - Math.max(prev[b], prev2[b] * .98);
      if (d > 0 && f > 0) { env[f] += d; if (b < 8) low[f] += d; }
    }
    rms[f] = e; prev2 = prev; prev = cur;
  }
  // local normalisation
  const o = new Float32Array(F), R = Math.round(fps * 1.5); let run = 0, sq = 0, cnt = 0, lo = 0, hi = 0, mx = 1e-6;
  for (let f = 0; f < F; f++) {
    while (hi < Math.min(F, f + R)) { run += env[hi]; sq += env[hi] ** 2; cnt++; hi++; }
    while (lo < f - R) { run -= env[lo]; sq -= env[lo] ** 2; cnt--; lo++; }
    const mean = run / cnt, sd = Math.sqrt(Math.max(0, sq / cnt - mean * mean));
    o[f] = Math.max(0, (env[f] - mean) / (sd + .25)); mx = Math.max(mx, rms[f]);
  }
  // tempo
  let best = 0, P = 50;
  const ac = l => { let s = 0; for (let f = l; f < F; f++) s += o[f] * o[f - l]; return s / (F - l); };
  const lagMax = Math.min(F - 2, Math.round(fps * 60 / 55)), acs = new Float32Array(lagMax * 2 + 3);
  for (let l = 20; l < acs.length && l < F - 1; l++) acs[l] = ac(l);
  for (let l = Math.round(fps * 60 / 190); l <= lagMax; l++) {
    const bpm = 60 * fps / l, pr = Math.exp(-.5 * (Math.log2(bpm / 118) / .75) ** 2);
    const v = (acs[l] + .5 * Math.max(acs[2 * l] || 0, acs[2 * l - 1] || 0, acs[2 * l + 1] || 0)) * pr;
    if (v > best) { best = v; P = l; }
  }
  { const a = acs[P - 1], b = acs[P], c = acs[P + 1], d = a - 2 * b + c; if (d < 0) P += Math.max(-.5, Math.min(.5, .5 * (a - c) / d)); }
  // beat tracking
  const sc = new Float32Array(F), bk = new Int32Array(F).fill(-1);
  for (let f = 0; f < F; f++) {
    let bs = 0, bi = -1;
    for (let q = Math.round(P * .6); q <= P * 1.6; q++) { const j = f - q; if (j < 0) break; const v = sc[j] - 90 / 12 * Math.log(q / P) ** 2 * 10; if (v > bs) { bs = v; bi = j; } }
    sc[f] = o[f] + bs; bk[f] = bi;
  }
  let e = F - 1; for (let f = Math.max(0, F - Math.round(P * 1.2)); f < F; f++) if (sc[f] > sc[e]) e = f;
  let beats = []; for (let f = e; f >= 0; f = bk[f]) { beats.push(f / fps); if (bk[f] < 0) break; } beats.reverse();
  const per = P / fps; if (beats.length < 2) beats = [0, per];
  beats = beats.map((b, i) => { let s = 0, n = 0; for (let k = -2; k <= 2; k++) if (beats[i + k] !== undefined) { s += beats[i + k] - k * per; n++; } return i < 2 || i > beats.length - 3 ? b : s / n; });
  while (beats[0] - per > -.02) beats.unshift(Math.max(0, beats[0] - per));
  while (beats[beats.length - 1] + per < dur) beats.push(beats[beats.length - 1] + per);
  let ph = 0, pb = -1;
  for (let p = 0; p < 4; p++) { let s = 0, n = 0; for (let i = p; i < beats.length; i += 4) { const f = Math.round(beats[i] * fps); let m = 0; for (let k = -3; k <= 3; k++) m = Math.max(m, low[f + k] || 0); s += m; n++; } if (s / n > pb) { pb = s / n; ph = p; } }
  // grid slots
  const slots = [];
  for (let i = 0; i < beats.length - 1; i++) for (let s = 0; s < 4; s++) {
    const t = beats[i] + (beats[i + 1] - beats[i]) * s / 4, f = Math.round(t * fps); let v = 0, at = f;
    for (let k = -4; k <= 4; k++) { const x = o[f + k] || 0; if (x > v && x >= (o[f + k - 1] || 0) && x >= (o[f + k + 1] || 0)) { v = x; at = f + k; } }
    slots.push({ t: v > .8 ? at / fps : t, v, beat: i, s, bar: Math.floor((i - ph + 4) / 4), down: s === 0 && (i - ph + 4) % 4 === 0, loud: (rms[f] || 0) / mx });
  }
  // pitch of whatever dominates each slot
  const NF = 4096, f2 = fftPlan(NF);
  const pitch = t => {
    const m = f2(pcm, Math.round(t * sr) - NF / 8); let bp = 67, bv = 0;
    for (let n = 57; n <= 84; n++) {
      const f0 = 440 * Math.pow(2, (n - 69) / 12); let s = 0;
      for (let h = 1; h <= 4; h++) { const k = Math.round(f0 * h * NF / sr); if (k + 1 < NF / 2) s += Math.max(m[k - 1], m[k], m[k + 1]) * Math.pow(.6, h - 1); }
      if (s > bv) { bv = s; bp = n; }
    }
    return bp;
  };
  const spec = { easy: [1.9, .3, .3], normal: [3.1, .19, .55], hard: [4.7, .115, .85] }, charts = {};
  for (const name in spec) {
    const [nps, gap, six] = spec[name], bars = {}; let pick = [];
    for (const s of slots) (bars[s.bar] = bars[s.bar] || []).push(s);
    const barV = Object.values(bars).map(b => b.reduce((a, s) => a + s.v, 0) / b.length), avg = barV.reduce((a, b) => a + b, 0) / barV.length || 1;
    for (const k in bars) {
      const b = bars[k], v = b.reduce((a, s) => a + s.v, 0) / b.length, quota = Math.max(1, Math.round(nps * per * b.length / 4 * Math.max(.55, Math.min(1.25, v / avg))));
      const w = s => s.v * (s.s === 0 ? 1.4 : s.s === 2 ? 1 : six) + (s.s === 0 ? .25 : 0); let n = 0;
      for (const s of b.slice().sort((x, y) => w(y) - w(x))) {
        if (n >= quota) break;
        if (s.loud < .015 || (s.v < .8 && s.s !== 0)) continue;
        if (pick.every(p => Math.abs(p.t - s.t) >= gap)) { pick.push(s); n++; }
      }
    }
    pick.sort((a, b) => a.t - b.t);
    const vs = pick.map(p => p.v).sort((a, b) => a - b), top = vs[Math.floor(vs.length * .86)] || 9;
    const notes = [], ps = pick.map(p => p.p || (p.p = pitch(p.t))), last = [-9, -9, -9, -9]; let pl = -1;
    pick.forEach((p, i) => {
      const loc = ps.slice(Math.max(0, i - 8), i + 9), a = Math.min(...loc), z = Math.max(...loc);
      let want = z > a ? (ps[i] - a) / (z - a) * 3 : (i * 7 + 1) % 4, L = 0, bs = 1e9;
      for (let l = 0; l < 4; l++) { const c = Math.abs(l - want) + (l === pl ? 2.2 : 0) + (p.t - last[l] < .36 ? 4 : 0) - Math.min(1.2, (p.t - last[l]) * .35); if (c < bs) { bs = c; L = l; } }
      const nx = pick[i + 1] ? pick[i + 1].t : p.t + per * 2, g = nx - p.t; let d = 0;
      if (g > per * 1.4 && g > .7) { let s = 0, n = 0; for (let f = Math.round((p.t + .1) * fps); f < (p.t + g * .7) * fps && f < F; f++) { s += rms[f]; n++; } if (n && s / n > .3 * rms[Math.min(F - 1, Math.round((p.t + .05) * fps))]) d = Math.min(g * .7, per * 3); }
      const r = x => Math.round(x * 1000) / 1000, on = p.t + .01; notes.push([r(on), L, r(d), ps[i]]); last[L] = p.t + d; pl = L;
      if (name !== 'easy' && !d && p.down && p.v >= top && g > .2) { const L2 = (L + 2) % 4; if (p.t - last[L2] > .36) { notes.push([r(on), L2, 0, ps[i] - 12]); last[L2] = p.t; } }
    });
    charts[name] = notes;
  }
  let A = 0, Z = dur;
  if (dur < 60) { let i = 0; while (beats[i] < .03) i++; const n = Math.floor((beats.length - 1 - i) / 4) * 4; if (n >= 8) { A = beats[i]; Z = beats[i + n]; } }
  return { bpm: Math.round(60 / per), dur, a: A, z: Z, beats: beats.length, charts };
}
if (typeof module !== 'undefined') module.exports = analyzeSong;
