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
// Which notes are sounding. A finely resolved spectrum is explained as a sum of whole notes, each with its own overtones (36..96, C2 to C7).
function Tones(sr) {
  const D = Math.max(1, Math.round(sr / 11500)), r = sr / D, N = 2048, fft = fftPlan(N), LO = 36, M = 61, B = 3, L0 = LO - 1, K = (108 - L0) * B, H = 6 * B, taps = D > 1 ? 8 * D + 1 : 1, half = (taps - 1) >> 1, fir = new Float32Array(taps), S = N * D + taps;
  { let t = 0; for (let i = 0; i < taps; i++) { const x = i - half, c = .84 / D; fir[i] = (x ? Math.sin(Math.PI * c * x) / (Math.PI * x) : c) * (taps > 1 ? .5 + .5 * Math.cos(2 * Math.PI * x / (taps + 1)) : 1); t += fir[i]; } for (let i = 0; i < taps; i++) fir[i] /= t; }
  const ki = new Int32Array(K), kf = new Float32Array(K); for (let q = 0; q < K; q++) { const k = 440 * Math.pow(2, (L0 + q / B - 69) / 12) * N / r; ki[q] = Math.floor(k); kf[q] = k - ki[q]; } const toLog = (m, y) => { for (let q = 0; q < K; q++) { const i = ki[q]; y[q] = i + 1 < N / 2 ? m[i] * (1 - kf[q]) + m[i + 1] * kf[q] : 0; } };
  const lobe = d => { d = Math.abs(d); return d < 1e-4 ? 1 : Math.abs(d - 1) < 1e-4 ? .5 : d < 2.5 ? Math.abs(Math.sin(Math.PI * d) / (Math.PI * d) / (1 - d * d)) : 0; };
  const DI = new Float32Array(M * K), from = new Int32Array(M), tmp = new Float32Array(N / 2), y0 = new Float32Array(K); // what one note of each pitch looks like through this lens
  for (let n = 0; n < M; n++) { tmp.fill(0); const f0 = 440 * Math.pow(2, (LO + n - 69) / 12); let a = 1; for (let j = 1; j <= 20; j++, a *= .8) { const c = f0 * j * N / r; if (c > N / 2 - 4) break; for (let k = Math.max(1, Math.floor(c - 3)); k <= c + 3; k++) tmp[k] = Math.max(tmp[k], a * lobe(k - c)); } toLog(tmp, y0); let e = 0; for (let q = 0; q < K; q++) e += y0[q] * y0[q]; e = Math.sqrt(e) || 1; let s = K; for (let q = 0; q < K; q++) { const v = y0[q] / e; if (v > .004) { DI[n * K + q] = v; if (q < s) s = q; } } from[n] = s; }
  const G = new Float32Array(M * M); for (let a = 0; a < M; a++) for (let b = a; b < M; b++) { let v = 0; for (let q = from[b]; q < K; q++) v += DI[a * K + q] * DI[b * K + q]; G[a * M + b] = G[b * M + a] = v; }
  const seg = new Float32Array(S), x = new Float32Array(N), Y = new Float32Array(K), Z = new Float32Array(K), b = new Float32Array(M), A = new Float32Array(M), c1 = new Float64Array(K + 1), c2 = new Float64Array(K + 1);
  return { LO, M, span: N * D / sr,
    at(a, mask, c) { // a: samples (a ring if mask is set), c: the middle of the look, as a sample number
      const s0 = Math.round(c - N * D / 2) - half; if (mask) for (let i = 0; i < S; i++) seg[i] = s0 + i < 0 ? 0 : a[(s0 + i) & mask]; else for (let i = 0; i < S; i++) seg[i] = a[s0 + i] || 0;
      for (let i = 0; i < N; i++) { let v = 0; const p = i * D; for (let j = 0; j < taps; j++) v += fir[j] * seg[p + j]; x[i] = v; } toLog(fft(x, 0), Y);
      for (let q = 0; q < K; q++) { c1[q + 1] = c1[q] + Y[q]; c2[q + 1] = c2[q] + Y[q] * Y[q]; } for (let q = 0; q < K; q++) { const l = Math.max(0, q - H), h = Math.min(K, q + H + 1), n = h - l, u = (c1[h] - c1[l]) / n, sd = Math.sqrt(Math.max(1e-12, (c2[h] - c2[l]) / n - u * u)); Z[q] = Y[q] > u ? (Y[q] - u) / Math.sqrt(sd + 1e-4) : 0; } // evens out loud and quiet, low and high
      for (let n = 0; n < M; n++) { let v = 0; for (let q = from[n], o = n * K; q < K; q++) v += DI[o + q] * Z[q]; b[n] = v; A[n] = v * .1 + 1e-6; }
      for (let t = 0; t < 24; t++) for (let n = 0; n < M; n++) { let v = 1e-9; for (let j = 0, o = n * M; j < M; j++) v += G[o + j] * A[j]; A[n] *= b[n] / v; } return A;
    } };
}
// The note a tile should play: what starts or carries on there, leaning to the tune on top. look(j) gives the notes sounding around j * .05 s.
function tuneAt(look, t, d, last = 0) {
  const mean = (a, b) => { const p = new Float32Array(61); let c = 0; for (let j = Math.max(0, Math.round(a / .05)); j <= b / .05 + .5; j++) { const v = look(j); if (v) { c++; for (let i = 0; i < 61; i++) p[i] += v[i]; } } if (c) for (let i = 0; i < 61; i++) p[i] /= c; return p; }, fold = p => { const c = new Float32Array(12); let m = 1e-6; for (let i = 0; i < 61; i++) m = Math.max(m, c[i % 12] += p[i] * (i > 47 ? .25 : i < 9 ? .6 : 1)); return c.map(v => v / m); };
  const p = mean(t + .07, t + clamp(d, .12, .34)), q = mean(t - .10, t - .10), pc = fold(p), around = fold(mean(t - .5, t + 1.0)); let top = 1e-6; for (let i = 18; i <= 50; i++) top = Math.max(top, p[i]); let bs = -1, bm = 72; // what the notes around it agree on keeps a stray overtone out
  for (let i = 18; i <= 50; i++) { const v = (p[i] - .1 * Math.min(p[i], q[i])) / top * (1 + .004 * (i - 24)) + .8 * pc[i % 12] + 1.6 * around[i % 12] - (i + 36 === last ? .2 : 0); if (v > bs) { bs = v; bm = i + 36; } } return bm;
}
// 100 frames a second: onset strength, low-end onset, loudness.
function pcmFeatures(pcm, sr) {
  const N = 1024, hop = sr / 100, F = Math.max(8, Math.floor(pcm.length / hop)), fft = fftPlan(N), B = 28, edge = bandEdges(N, sr, B), env = new Float32Array(F), low = new Float32Array(F), rms = new Float32Array(F); let p1 = new Float32Array(B), p2 = new Float32Array(B);
  for (let f = 0; f < F; f++) { const m = fft(pcm, Math.round(f * hop) - N / 2), cur = new Float32Array(B); let e = 0; for (let b = 0; b < B; b++) { let s = 0; for (let k = edge[b]; k < edge[b + 1] && k < N / 2; k++) s += m[k]; cur[b] = Math.log1p(4 * s / (edge[b + 1] - edge[b])); e += s; const d = cur[b] - Math.max(p1[b], p2[b] * .98); if (d > 0 && f > 0) { env[f] += d; if (b < 8) low[f] += d; } } rms[f] = e; p2 = p1; p1 = cur; }
  const T = Tones(sr), seen = {}, look = j => j < 0 ? null : seen[j] || (seen[j] = Float32Array.from(T.at(pcm, 0, Math.round(j * .05 * sr)))); return { env, low, rms, dur: pcm.length / sr, lead: sr > 30000 ? 0 : .008, look, note: (t, d, last) => tuneAt(look, t, d, last) };
}
function normEnv(env, R = 150) { const F = env.length, o = new Float32Array(F); let run = 0, sq = 0, cnt = 0, lo = 0, hi = 0; for (let f = 0; f < F; f++) { while (hi < Math.min(F, f + R)) { run += env[hi]; sq += env[hi] ** 2; cnt++; hi++; } while (lo < f - R) { run -= env[lo]; sq -= env[lo] ** 2; cnt--; lo++; } const mean = run / cnt, sd = Math.sqrt(Math.max(0, sq / cnt - mean * mean)); o[f] = Math.max(0, (env[f] - mean) / (sd + .25)); } return o; }
// how well a beat length explains the way a song repeats: [multiple of the beat, weight in all onsets, weight in the low ones], learned from labelled recordings
const LEVELS = [[.25, .59, .17], [.5, .57, .25], [.75, .3, .25], [1, .89, .4], [1.5, .29, .15], [2, .68, .19], [2.5, .22, 0], [3, .48, .33], [4, .65, .07], [5, .27, -.03], [6, .4, .2], [7, .18, -.05], [8, .54, .12], [12, .44, .21], [16, .03, -.1]];
function tempoScore(a, b, len, prior) { // autocorrelations by lag in frames; returns [period, score, score at a period]
  const at = (c, t) => { let m = -1; const w = Math.max(1, Math.round(t * .006)), r = Math.round(t); for (let k = r - w; k <= r + w; k++) if (c[k] > m) m = c[k]; return m; };
  const of = l => { let s = 0; for (const [j, u, v] of LEVELS) if (l * j * 1.006 + 1 < len) s += u * at(a, l * j) + v * at(b, l * j); const q = Math.log2(6000 / l / 118); s -= .48 * q * q; if (prior) { const q = Math.log2(6000 / l / prior), k = Math.abs(q - Math.round(q)); if (k < .02) s += .6; } return s; };
  let b0 = -9, P = 50; for (let l = 28; l <= 110; l += .5) { const s = of(l); if (s > b0) { b0 = s; P = l; } } return [P, b0, of];
}
function tempoOf(e, l, prior = 0) { // whole song or clip; period in frames, to a fraction
  const F = Math.min(e.length, l.length), L = Math.min(1700, Math.floor(F * .72)), ac = o => { const c = new Float32Array(L); let m = 0, z = 1e-9; for (let i = 0; i < F; i++) m += o[i]; m /= F; for (let i = 0; i < F; i++) z += (o[i] - m) ** 2; for (let k = 0; k < L; k++) { let s = 0; for (let i = k; i < F; i++) s += (o[i] - m) * (o[i - k] - m); c[k] = s / (F - k) * F / z; } return c; };
  const a = ac(e), b = ac(l), P = tempoScore(a, b, L, prior)[0]; let best = -9, r = P; for (const j of [8, 4, 2, 1]) { if (P * j > L - 8) continue; for (let k = Math.round(P * j * .985); k <= P * j * 1.015; k++) { const v = a[k] + b[k] * .5; if (v > best && v >= a[k - 1] + b[k - 1] * .5 && v >= a[k + 1] + b[k + 1] * .5) { const x = a[k - 1] + b[k - 1] * .5, y = a[k + 1] + b[k + 1] * .5, d = x - 2 * v + y; best = v; r = (k + (d < 0 ? clamp(.5 * (x - y) / d, -.5, .5) : 0)) / j; } } if (best > .05) break; } return r;
}
function trackBeats(o, P, dur) { // dynamic programming over the whole song; times in seconds
  const F = o.length, sc = new Float32Array(F), bk = new Int32Array(F).fill(-1); for (let f = 0; f < F; f++) { let bs = 0, bi = -1; for (let q = Math.round(P * .6); q <= P * 1.6; q++) { const j = f - q; if (j < 0) break; const v = sc[j] - 400 * Math.log(q / P) ** 2; if (v > bs) { bs = v; bi = j; } } sc[f] = o[f] + bs; bk[f] = bi; }
  let e = F - 1; for (let f = Math.max(0, F - Math.round(P * 1.2)); f < F; f++) if (sc[f] > sc[e]) e = f; let b = []; for (let f = e; f >= 0; f = bk[f]) { b.push(f / 100); if (bk[f] < 0) break; } b.reverse(); const per = P / 100; if (b.length < 2) b = [0, per];
  const s = b.map((x, i) => { let a = 0, n = 0; for (let k = -4; k <= 4; k++) if (b[i + k] !== undefined) { const w = 5 - Math.abs(k); a += (b[i + k] - k * per) * w; n += w; } return i < 4 || i > b.length - 5 ? x : a / n; }); while (s[0] - per > -.02) s.unshift(Math.max(0, s[0] - per)); while (s[s.length - 1] + per < dur) s.push(s[s.length - 1] + per); return s;
}
// Is it the beat, or the space between two beats? Decided over the whole song by how the onsets fall around each.
const ONBEAT = [1, .3, -.2, -.3, -.3, -.3, -.2, .3], beatness = (E, r) => { let s = 0, t = 0; for (let p = 0; p < 8; p++) { const v = E[(p + r) % 8]; s += ONBEAT[p] * v; t += v; } return s / (t / 8 + 1e-6); };
function onBeat(beats, env, lead) {
  const n = beats.length - 1, B = 16, blocks = []; for (let a = 0; a < n; a += B) { const E = new Float32Array(8); for (let i = a; i < Math.min(n, a + B); i++) { const x = beats[i] + lead, d = (beats[i + 1] - beats[i]) / 8; for (let f = Math.ceil((x - d / 2 - lead) * 100); f < (x + 7.5 * d - lead) * 100; f++) E[Math.floor((f / 100 + lead - x) / d + .5) & 7] += env[f] || 0; } blocks.push([0, 2, 4, 6].map(r => beatness(E, r))); }
  let c = [0, -1.6, -1.2, -1.6]; const back = []; for (const z of blocks) { const w = c.indexOf(Math.max(...c)), f = c.map((v, i) => v >= c[w] - 2.5 ? i : w); back.push(f); c = c.map((v, i) => Math.max(v, c[w] - 2.5) + z[i]); } // changes its mind only for good reason
  const st = new Uint8Array(blocks.length); let s = c.indexOf(Math.max(...c)); for (let i = blocks.length - 1; i >= 0; i--) { st[i] = s; s = back[i][s]; } if (!st.some(x => x)) return beats;
  const o = []; for (let i = 0; i < n; i++) { const h = st[Math.floor(i / B)], t = beats[i] + (beats[i + 1] - beats[i]) * h / 4; if (!o.length || t - o[o.length - 1] > (beats[i + 1] - beats[i]) * .7) o.push(t); } const d = beats[n] - beats[n - 1]; while (o[o.length - 1] + d < beats[n] + d * .6) o.push(o[o.length - 1] + d); while (o[0] - d > -.02) o.unshift(Math.max(0, o[0] - d)); return o;
}
const DIFF = { easy: { min: .27, lo: 1.0, hi: 2.0, dbl: 0, cap: 4 }, normal: { min: .205, lo: 1.6, hi: 3.2, dbl: .07, cap: 5 }, hard: { min: .148, lo: 2.5, hi: 4.8, dbl: .17, cap: 5 } }; // lo..hi: taps a second, quiet..loud
const inRange = P => { while (P > 80) P /= 2; while (P < 34) P *= 2; return P; }; // 75 to 176 beats a minute
const perBeat = (T, min) => T / 4 >= min ? 4 : T / 2 >= min ? 2 : 1;
function buildSong(X, prior = 0) {
  const o = normEnv(X.env), lo = normEnv(X.low), P = inRange(tempoOf(o, lo, prior)), beats = onBeat(trackBeats(o.map((v, i) => v + lo[i] * .3), P, X.dur), X.env, X.lead), T = P / 100, F = o.length, at = (a, t) => a[Math.max(0, Math.min(F - 1, Math.round(t * 100)))] || 0, near = (a, t, w) => { let m = 0; const c = Math.round(t * 100); for (let k = -w; k <= w; k++) m = Math.max(m, a[c + k] || 0); return m; };
  const sorted = Float32Array.from(X.rms).sort(), ref = sorted[Math.floor(F * .93)] || 1, lev = t => { let s = 0, n = 0; for (let k = -60; k <= 60; k += 6) { s += at(X.rms, t + k / 100); n++; } return Math.min(1, s / n / ref); }; let ph = 0, pb = -1; for (let p = 0; p < 4; p++) { let s = 0, n = 0; for (let i = p; i < beats.length; i += 4) { s += near(X.low, beats[i], 3); n++; } if (s / n > pb) { pb = s / n; ph = p; } }
  const charts = {}; for (const name in DIFF) {
    const D = DIFF[name], R = perBeat(T, D.min), rows = []; for (let i = 0; i < beats.length - 1; i++) for (let k = 0; k < R; k++) { const d = (beats[i + 1] - beats[i]) / R; rows.push({ t: beats[i] + d * k, d, b: i - ph, k }); } const n = rows.length, w = Math.max(2, Math.round(rows[0].d * 28));
    rows.forEach(r => { r.v = near(o, r.t, w); r.L = lev(r.t); r.t += X.lead; }); const on = new Uint8Array(n), bar = 4 * R, off = ((ph * R) % bar + bar) % bar, vs = rows.map(r => r.v).filter(v => v > 0).sort((a, b) => a - b), top = vs[Math.floor(vs.length * (1 - D.dbl))] || 99;
    const sus = (i, len) => { const a = rows[i].t; let s = 0, c = 0; for (let t = a + .10; t < a + rows[i].d * len * .85; t += .03) { s += at(X.rms, t); c++; } return c ? s / c / (near(X.rms, a + .04, 3) + 1e-6) : 0; };
    for (let s = off - bar; s < n; s += bar) { const q = []; for (let i = Math.max(0, s); i < Math.min(n, s + bar); i++) q.push(i); if (!q.length) continue; const L = q.reduce((a, i) => a + rows[i].L, 0) / q.length; if (L < .035) continue; const A = q.reduce((a, i) => a + rows[i].v, 0) / q.length, quota = Math.max(1, Math.min(q.length, Math.round(q.length * rows[q[0]].d * (D.lo + (D.hi - D.lo) * Math.min(1, L * 1.2))))), wt = i => rows[i].v * (rows[i].k === 0 ? 1.35 : rows[i].k * 2 === R ? 1 : .72) + (rows[i].k === 0 ? A * .7 : A * .16); q.slice().sort((a, b) => wt(b) - wt(a)).slice(0, quota).forEach(i => { if (rows[i].L > .03) on[i] = 1; }); }
    const keep = new Set(), nextOn = i => { let j = i + 1; while (j < n && !on[j]) j++; return j; }, long = i => (nextOn(i) - i) * rows[i].d >= .42 && sus(i, nextOn(i) - i) > .34;
    for (let s = off; s < n; s += bar * (name === 'hard' ? 2 : 1)) { const q = []; for (let i = s; i < Math.min(n - 5, s + bar * (name === 'hard' ? 2 : 1)); i++) if (on[i]) q.push(i); if (q.length < 3 || q.some(long)) continue; let bi = -1, bs = .30; const need = Math.max(2, Math.ceil(.44 / rows[s].d)); for (const i of q) { let loss = 0; for (let k = 1; k < need; k++) if (on[i + k]) loss += rows[i + k].v; const v = Math.min(1.2, sus(i, need)) - loss / (rows[i].v + 1.2) * .42 + (rows[i].k === 0 ? .10 : 0); if (v > bs) { bs = v; bi = i; } } if (bi >= 0) { keep.add(bi); for (let k = 1; k < need; k++) on[bi + k] = 0; } }   // every phrase gets a held note where one really sustains
    let last = 0; const notes = [], lane = laner((() => { let sd = 77; return () => (sd = sd * 16807 % 2147483647) / 2147483647; })()), pc = {}; let r0 = 0; while (r0 < n && !on[r0]) r0++;
    for (let i = r0; i < n; i++) { if (!on[i]) continue; const gap = nextOn(i) - i, L = Math.min(gap, D.cap), d = L * rows[i].d, sv = L > 1 && d >= .42 ? sus(i, L) : 0, h = keep.has(i) || (d >= .56 ? sv > .36 : sv > .62 && (i * 7 + 3) % 5 < 2), len = h ? L : L > 1 && 2 * rows[i].d < .42 ? 2 : 1, m = last = X.note(rows[i].t, d, last), dbl = !h && D.dbl && rows[i].v >= top && rows[i].k === 0 && rows[i].L > .45; notes.push({ r: i, len, m, hold: h ? 1 : 0, lanes: lane({ m }, dbl, d) }); }
    charts[name] = { R, notes: notes.map(x => [x.r, x.len, x.m, x.hold, ...x.lanes]) };
  }
  return { v: 4, bpm: Math.round(60 / T), dur: X.dur, lead: X.lead, beats: beats.map(b => Math.round(b * 1000) / 1000), charts };
}
const openChart = (an, name) => { const c = an.charts[name], rows = []; for (let i = 0; i < an.beats.length - 1; i++) for (let k = 0; k < c.R; k++) { const d = (an.beats[i + 1] - an.beats[i]) / c.R; rows.push({ t: an.beats[i] + d * k + an.lead, d }); } return { rows, R: c.R, notes: c.notes.map(n => ({ r: n[0], len: n[1], m: n[2], hold: !!n[3], lanes: n.slice(4), t: rows[n[0]].t })) }; };
// A short clip of a song tells its tempo and which chords tend to follow which, so the first notes fit too.
const TOPN = 6, topNotes = (v, b, at) => { const a = Array.from(v).map((x, i) => [x, i]).sort((x, y) => y[0] - x[0]); for (let k = 0; k < TOPN; k++) { const q = a[k][0] / (a[0][0] + 1e-9); b[at + k * 2] = q < .08 ? 255 : a[k][1]; b[at + k * 2 + 1] = Math.round(Math.min(1, q) * 255); } }, restNotes = (s, at) => { const v = new Float32Array(61); for (let k = 0; k < TOPN; k++) { const c = s.charCodeAt(at + k * 2); if (c < 61) v[c] = s.charCodeAt(at + k * 2 + 1) / 255; } return v; };
const toText = b => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(s); };
function clipFacts(pcm, sr) {
  const X = pcmFeatures(pcm, sr), o = normEnv(X.env), P = tempoOf(o, normEnv(X.low)), b = onBeat(trackBeats(o, inRange(P), X.dur), X.env, X.lead), out = []; for (let i = 0; i < b.length - 1; i++) for (let k = 0; k < 2; k++) { const t0 = b[i] + (b[i + 1] - b[i]) * k / 2, t1 = t0 + (b[i + 1] - b[i]) / 2, v = new Float32Array(61); for (let j = Math.max(0, Math.ceil(t0 / .05)); j * .05 < t1; j++) { const q = X.look(j); for (let n = 0; n < 61; n++) v[n] += q[n]; } const c = new Uint8Array(TOPN * 2); topNotes(v, c, 0); out.push(...c); }
  return { bpm: Math.round(60000 / P) / 10, k: toText(Uint8Array.from(out)) };
}
if (typeof module !== 'undefined') Object.assign(globalThis, { TOPN, topNotes, restNotes, toText, clipFacts, fftPlan, bandEdges, Tones, tuneAt, pcmFeatures, normEnv, tempoScore, tempoOf, trackBeats, beatness, onBeat, DIFF, inRange, perBeat, buildSong, openChart });
