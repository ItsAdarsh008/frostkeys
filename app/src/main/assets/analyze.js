// Listening: spectral features, tempo and beats, and turning a whole song into rows of tiles.
function fftPlan(N) {
  const cos = new Float32Array(N / 2), sin = new Float32Array(N / 2), rev = new Uint32Array(N), bits = Math.log2(N), win = new Float32Array(N), re = new Float32Array(N), im = new Float32Array(N), mag = new Float32Array(N / 2);
  for (let i = 0; i < N / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = Math.sin(2 * Math.PI * i / N); }
  for (let i = 0; i < N; i++) { let r = 0; for (let b = 0; b < bits; b++) if (i >> b & 1) r |= 1 << (bits - 1 - b); rev[i] = r; win[i] = .5 - .5 * Math.cos(2 * Math.PI * i / N); }
  return (x, at) => {
    for (let i = 0; i < N; i++) { const j = rev[i], p = at + i; re[j] = p >= 0 && p < x.length ? x[p] * win[i] : 0; im[j] = 0; }
    for (let s = 2; s <= N; s <<= 1) { const h = s >> 1, st = N / s; for (let i = 0; i < N; i += s) for (let k = 0, w = 0; k < h; k++, w += st) { const a = i + k, b = a + h, tr = re[b] * cos[w] + im[b] * sin[w], ti = im[b] * cos[w] - re[b] * sin[w]; re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti; } }
    for (let i = 0; i < N / 2; i++) mag[i] = Math.sqrt(re[i] * re[i] + im[i] * im[i]); return mag;
  };
}
function bandEdges(N, sr, B = 28) { const e = []; for (let b = 0; b <= B; b++) e.push(Math.round((40 * Math.pow(9000 / 40, b / B)) * N / sr)); for (let b = 1; b <= B; b++) if (e[b] <= e[b - 1]) e[b] = e[b - 1] + 1; return e; }
function pitchOf(m, N, sr, lo = 57, hi = 84) { // strongest harmonic series
  let bp = 67, bv = 0; for (let n = lo; n <= hi; n++) { const f0 = 440 * Math.pow(2, (n - 69) / 12); let s = 0; for (let h = 1; h <= 4; h++) { const k = Math.round(f0 * h * N / sr); if (k > 0 && k + 1 < N / 2) s += Math.max(m[k - 1], m[k], m[k + 1]) * Math.pow(.6, h - 1); } if (s > bv) { bv = s; bp = n; } } return bp;
}
// 100 frames a second: onset strength, low-end onset, loudness.
function pcmFeatures(pcm, sr) {
  const N = 1024, hop = sr / 100, F = Math.max(8, Math.floor(pcm.length / hop)), fft = fftPlan(N), B = 28, edge = bandEdges(N, sr, B), env = new Float32Array(F), low = new Float32Array(F), rms = new Float32Array(F); let p1 = new Float32Array(B), p2 = new Float32Array(B);
  for (let f = 0; f < F; f++) { const m = fft(pcm, Math.round(f * hop) - N / 2), cur = new Float32Array(B); let e = 0; for (let b = 0; b < B; b++) { let s = 0; for (let k = edge[b]; k < edge[b + 1] && k < N / 2; k++) s += m[k]; cur[b] = Math.log1p(4 * s / (edge[b + 1] - edge[b])); e += s; const d = cur[b] - Math.max(p1[b], p2[b] * .98); if (d > 0 && f > 0) { env[f] += d; if (b < 8) low[f] += d; } } rms[f] = e; p2 = p1; p1 = cur; }
  const g = fftPlan(4096); return { env, low, rms, dur: pcm.length / sr, lead: .01, pitch: t => pitchOf(g(pcm, Math.round(t * sr) - 512), 4096, sr) };
}
function normEnv(env, R = 150) { const F = env.length, o = new Float32Array(F); let run = 0, sq = 0, cnt = 0, lo = 0, hi = 0; for (let f = 0; f < F; f++) { while (hi < Math.min(F, f + R)) { run += env[hi]; sq += env[hi] ** 2; cnt++; hi++; } while (lo < f - R) { run -= env[lo]; sq -= env[lo] ** 2; cnt--; lo++; } const mean = run / cnt, sd = Math.sqrt(Math.max(0, sq / cnt - mean * mean)); o[f] = Math.max(0, (env[f] - mean) / (sd + .25)); } return o; }
function tempoOf(o, prior = 0, from = 0, to = o.length) { // period in frames; a real beat also repeats at two beats and at the bar
  const F = to - from, top = Math.min(F - 2, 110), ac = new Float32Array(top * 4 + 6); for (let l = 20; l < ac.length && l < F - 1; l++) { let s = 0; for (let f = from + l; f < to; f++) s += o[f] * o[f - l]; ac[l] = s / (F - l) * (F - l < 150 ? (F - l) / 150 : 1); }
  const pk = (l, w) => { let m = 0; for (let k = -w; k <= w; k++) m = Math.max(m, ac[l + k] || 0); return m; };
  let best = -1, P = 50; for (let l = 31; l <= top; l++) { const bpm = 6000 / l; let pr = Math.exp(-.5 * (Math.log2(bpm / 118) / .75) ** 2); if (prior) { const q = Math.log2(bpm / prior), k = Math.abs(q - Math.round(q)); pr = Math.exp(-.5 * (k / .025) ** 2) * (Math.round(q) === 0 ? 1 : .55); } const v = (ac[l] + .5 * pk(2 * l, 1) + .4 * pk(4 * l, 2)) * pr; if (v > best) { best = v; P = l; } }
  const a = ac[P - 1], b = ac[P], c = ac[P + 1], d = a - 2 * b + c; return d < 0 ? P + Math.max(-.5, Math.min(.5, .5 * (a - c) / d)) : P;
}
function trackBeats(o, P, dur) { // dynamic programming over the whole song; times in seconds
  const F = o.length, sc = new Float32Array(F), bk = new Int32Array(F).fill(-1); for (let f = 0; f < F; f++) { let bs = 0, bi = -1; for (let q = Math.round(P * .6); q <= P * 1.6; q++) { const j = f - q; if (j < 0) break; const v = sc[j] - 75 * Math.log(q / P) ** 2; if (v > bs) { bs = v; bi = j; } } sc[f] = o[f] + bs; bk[f] = bi; }
  let e = F - 1; for (let f = Math.max(0, F - Math.round(P * 1.2)); f < F; f++) if (sc[f] > sc[e]) e = f; let b = []; for (let f = e; f >= 0; f = bk[f]) { b.push(f / 100); if (bk[f] < 0) break; } b.reverse(); const per = P / 100; if (b.length < 2) b = [0, per];
  const s = b.map((x, i) => { let a = 0, n = 0; for (let k = -4; k <= 4; k++) if (b[i + k] !== undefined) { const w = 5 - Math.abs(k); a += (b[i + k] - k * per) * w; n += w; } return i < 4 || i > b.length - 5 ? x : a / n; }); while (s[0] - per > -.02) s.unshift(Math.max(0, s[0] - per)); while (s[s.length - 1] + per < dur) s.push(s[s.length - 1] + per); return s;
}
const DIFF = { easy: { min: .27, lo: 1.0, hi: 2.0, dbl: 0, cap: 4 }, normal: { min: .205, lo: 1.6, hi: 3.2, dbl: .07, cap: 5 }, hard: { min: .148, lo: 2.5, hi: 4.8, dbl: .17, cap: 5 } }; // lo..hi: taps a second, quiet..loud
const perBeat = (T, min) => T / 4 >= min ? 4 : T / 2 >= min ? 2 : 1;
function buildSong(X, prior = 0) {
  const o = normEnv(X.env), P = tempoOf(o, prior), beats = trackBeats(o, P, X.dur), T = P / 100, F = o.length, at = (a, t) => a[Math.max(0, Math.min(F - 1, Math.round(t * 100)))] || 0, near = (a, t, w) => { let m = 0; const c = Math.round(t * 100); for (let k = -w; k <= w; k++) m = Math.max(m, a[c + k] || 0); return m; };
  const sorted = Float32Array.from(X.rms).sort(), ref = sorted[Math.floor(F * .93)] || 1, lev = t => { let s = 0, n = 0; for (let k = -60; k <= 60; k += 6) { s += at(X.rms, t + k / 100); n++; } return Math.min(1, s / n / ref); }; let ph = 0, pb = -1; for (let p = 0; p < 4; p++) { let s = 0, n = 0; for (let i = p; i < beats.length; i += 4) { s += near(X.low, beats[i], 3); n++; } if (s / n > pb) { pb = s / n; ph = p; } }
  const charts = {}; for (const name in DIFF) {
    const D = DIFF[name], R = perBeat(T, D.min), rows = []; for (let i = 0; i < beats.length - 1; i++) for (let k = 0; k < R; k++) { const d = (beats[i + 1] - beats[i]) / R; rows.push({ t: beats[i] + d * k, d, b: i - ph, k }); } const n = rows.length, w = Math.max(2, Math.round(rows[0].d * 28));
    rows.forEach(r => { r.v = near(o, r.t, w); r.L = lev(r.t); r.t += X.lead; }); const on = new Uint8Array(n), bar = 4 * R, off = ((ph * R) % bar + bar) % bar, vs = rows.map(r => r.v).filter(v => v > 0).sort((a, b) => a - b), top = vs[Math.floor(vs.length * (1 - D.dbl))] || 99;
    const sus = (i, len) => { const a = rows[i].t; let s = 0, c = 0; for (let t = a + .10; t < a + rows[i].d * len * .85; t += .03) { s += at(X.rms, t); c++; } return c ? s / c / (near(X.rms, a + .04, 3) + 1e-6) : 0; };
    for (let s = off - bar; s < n; s += bar) { const q = []; for (let i = Math.max(0, s); i < Math.min(n, s + bar); i++) q.push(i); if (!q.length) continue; const L = q.reduce((a, i) => a + rows[i].L, 0) / q.length; if (L < .035) continue; const A = q.reduce((a, i) => a + rows[i].v, 0) / q.length, quota = Math.max(1, Math.min(q.length, Math.round(q.length * rows[q[0]].d * (D.lo + (D.hi - D.lo) * Math.min(1, L * 1.2))))), wt = i => rows[i].v * (rows[i].k === 0 ? 1.35 : rows[i].k * 2 === R ? 1 : .72) + (rows[i].k === 0 ? A * .7 : A * .16); q.slice().sort((a, b) => wt(b) - wt(a)).slice(0, quota).forEach(i => { if (rows[i].L > .03) on[i] = 1; }); }
    const keep = new Set(), nextOn = i => { let j = i + 1; while (j < n && !on[j]) j++; return j; }, long = i => (nextOn(i) - i) * rows[i].d >= .42 && sus(i, nextOn(i) - i) > .34;
    for (let s = off; s < n; s += bar * (name === 'hard' ? 2 : 1)) { const q = []; for (let i = s; i < Math.min(n - 5, s + bar * (name === 'hard' ? 2 : 1)); i++) if (on[i]) q.push(i); if (q.length < 3 || q.some(long)) continue; let bi = -1, bs = .30; const need = Math.max(2, Math.ceil(.44 / rows[s].d)); for (const i of q) { let loss = 0; for (let k = 1; k < need; k++) if (on[i + k]) loss += rows[i + k].v; const v = Math.min(1.2, sus(i, need)) - loss / (rows[i].v + 1.2) * .42 + (rows[i].k === 0 ? .10 : 0); if (v > bs) { bs = v; bi = i; } } if (bi >= 0) { keep.add(bi); for (let k = 1; k < need; k++) on[bi + k] = 0; } }   // every phrase gets a held note where one really sustains
    const notes = [], lane = laner((() => { let sd = 77; return () => (sd = sd * 16807 % 2147483647) / 2147483647; })()), pc = {}; let r0 = 0; while (r0 < n && !on[r0]) r0++;
    for (let i = r0; i < n; i++) { if (!on[i]) continue; const gap = nextOn(i) - i, L = Math.min(gap, D.cap), d = L * rows[i].d, sv = L > 1 && d >= .42 ? sus(i, L) : 0, h = keep.has(i) || (d >= .56 ? sv > .36 : sv > .62 && (i * 7 + 3) % 5 < 2), len = h ? L : L > 1 && 2 * rows[i].d < .42 ? 2 : 1, m = X.pitch(rows[i].t), dbl = !h && D.dbl && rows[i].v >= top && rows[i].k === 0 && rows[i].L > .45; notes.push({ r: i, len, m, hold: h ? 1 : 0, lanes: lane({ m }, dbl, d) }); }
    charts[name] = { R, notes: notes.map(x => [x.r, x.len, x.m, x.hold, ...x.lanes]) };
  }
  return { v: 2, bpm: Math.round(60 / T), dur: X.dur, lead: X.lead, beats: beats.map(b => Math.round(b * 1000) / 1000), charts };
}
const openChart = (an, name) => { const c = an.charts[name], rows = []; for (let i = 0; i < an.beats.length - 1; i++) for (let k = 0; k < c.R; k++) { const d = (an.beats[i + 1] - an.beats[i]) / c.R; rows.push({ t: an.beats[i] + d * k + an.lead, d }); } return { rows, R: c.R, notes: c.notes.map(n => ({ r: n[0], len: n[1], m: n[2], hold: !!n[3], lanes: n.slice(4), t: rows[n[0]].t })) }; };
if (typeof module !== 'undefined') Object.assign(globalThis, { fftPlan, bandEdges, pitchOf, pcmFeatures, normEnv, tempoOf, trackBeats, DIFF, perBeat, buildSong, openChart });
