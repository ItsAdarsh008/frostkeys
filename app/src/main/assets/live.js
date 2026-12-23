// Live: hears whatever is playing, locks on to the beat, and lays tiles ahead of it. Keeps only numbers, never audio.
// The phone hands over short looks at its own output, each overlapping the last. Ear joins them back into one unbroken strip,
// so timing is good to the sample and notes can be read from a long enough stretch. The strip is three seconds long and never saved.
function Ear(prior = 0) {
  const N = 1024, B = 28, CAP = 90000, SZ = 1 << 17, MK = SZ - 1, strip = new Float32Array(SZ), raw = new Uint8Array(N), old = new Uint8Array(N), fft = fftPlan(N), seg = new Float32Array(N);
  const env = new Float32Array(CAP), low = new Float32Array(CAP), rms = new Float32Array(CAP); let sr = 44100, edge = bandEdges(N, sr, B), tones = null, NT = 0, J = 0, notes = null, holes = [];
  let on = false, end = 0, off = 0, seen = 0, tn = 0, quiet = 0, q0 = 0, n = 0, p1 = new Float32Array(B), p2 = new Float32Array(B), heard = 0, frames = 0, cuts = 0, joins = 0, gaps = 0, odd = 0, ta = 0, ea = 0, jit = .011, tol = .16;
  const tune = () => { tones = Tones(sr); NT = 18000; notes = new Float32Array(NT * tones.M); };
  const put = (a, k) => { for (let i = a; i < N; i++) strip[(k + i - a) & MK] = (raw[i] - 128) / 128; };
  function join(d0) { // how far has the sound moved on since the last look? the shared part is the same to the bit, or nearly so through the microphone; the clock says roughly where to expect it
    const lim = Math.min(.06, .004 + 5 * jit) * sr, lo = Math.max(1, Math.ceil(d0 - lim)), hi = Math.min(N - 32, Math.floor(d0 + lim)); let bd = 0, bv = 1e9; for (let d = lo; d <= hi; d++) { const len = N - d, st = Math.max(1, len >> 5); let c = Math.abs(d - d0) * .004; for (let i = st >> 1; i < len && c < bv; i += st) c += Math.abs(raw[i] - old[i + d]); if (c < bv) { bv = c; bd = d; } }
    if (!bd) return 0; let c = 0, e = 0; for (let i = 0; i < N - bd; i++) { c += Math.abs(raw[i] - old[i + bd]); e += Math.abs(raw[i] - 128); } if (e < (N - bd) * .2 || c > e * tol) return 0; tol += (clamp(c / e * 3 + .01, .01, .16) - tol) * .05; return bd;
  }
  const whole = c => { // the full look nearest to c that has nothing missing in it
    let a = c - N / 2, b = c + N / 2, h = null; for (const x of holes) if (x[0] < b && x[1] > a) { h = x; break; } if (!h) return c; const l = h[0] - N / 2, r = h[1] + N / 2, ok = q => q + N / 2 <= end && q - N / 2 >= 0 && !holes.some(x => x[0] < q + N / 2 && x[1] > q - N / 2); const L = ok(l), R = ok(r); return L && (!R || c - l < r - c) ? l : R ? r : -1; };
  function measure() {
    while (n < CAP) { const c0 = Math.round(n * sr / 100); if (c0 + N / 2 > end) break; const c = holes.length ? whole(c0) : c0; let e = 0, d = 0, dl = 0;
      if (c >= 0) { for (let i = 0, s = Math.max(c - N / 2, 0); i < N; i++) { const q = c - N / 2 + i; seg[i] = q < 0 ? 0 : strip[q & MK]; } const m = fft(seg, 0), cur = new Float32Array(B); for (let b = 0; b < B; b++) { let s = 0; for (let k = edge[b]; k < edge[b + 1] && k < N / 2; k++) s += m[k]; cur[b] = Math.log1p(4 * s / (edge[b + 1] - edge[b])); e += s; const v = cur[b] - Math.max(p1[b], p2[b] * .98); if (v > 0 && n > 0) { d += v; if (b < 8) dl += v; } } if (c === c0 || d > 0 || !n) { p2 = p1; p1 = cur; } } else e = n ? rms[n - 1] : 0;
      env[n] = d; low[n] = dl; rms[n] = e; n++; }
    while (tones && J < NT && Math.round((J * .05 + tones.span / 2) * sr) + 40 < end) { notes.set(tones.at(strip, MK, Math.round(J * .05 * sr)), J * tones.M); J++; }
  }
  return {
    env, low, rms, get n() { return n; }, get t0() { return on ? off : null; }, get heard() { return heard; }, get quiet() { return quiet; }, get frames() { return frames; }, get cuts() { return cuts; }, get joined() { return joins / Math.max(1, joins + gaps); }, get sr() { return sr; }, get notes() { return notes; }, get J() { return J; }, look: j => j < 0 || j >= J ? null : notes.subarray(j * tones.M, (j + 1) * tones.M), prior,
    feed(get, t, hz) { // get(i) -> 0..255, t = seconds at the middle of the look
      let s = 0, same = true, flat = true; const v0 = get(0); for (let i = 0; i < N; i++) { const v = get(i); if (v !== old[i]) same = false; if (v !== v0) flat = false; raw[i] = v; s += (v - 128) * (v - 128); } frames++; const lv = Math.sqrt(s / N) / 128;
      if (!on) { if (lv < .004) return; if (hz && hz !== sr) { sr = hz; edge = bandEdges(N, sr, B); } on = true; put(0, 0); end = N; off = t + N / 2 / sr - end / sr; tn = t; ta = t; ea = end; seen = 1; old.set(raw); tune(); measure(); return; }
      const te = t + N / 2 / sr; if (t <= tn && !same) return;
      if (flat || (same && t - tn > .25)) { const d = Math.round((te - off) * sr) - end; if (quiet === 0) q0 = end; quiet = flat ? quiet + Math.max(0, t - tn) : t - tn; if (flat) { tn = t; old.set(raw); } if (quiet < .8 && d > 0) { for (let i = 0; i < d; i++) strip[(end + i) & MK] = 0; end += d; measure(); } return; }
      if (same) return; // nothing new yet
      if (quiet > .8) { end = q0; n = Math.min(n, Math.floor(end * 100 / sr)); J = Math.min(J, Math.floor(end / sr / .05)); holes = holes.filter(h => h[1] <= end); put(0, end); end += N; off = te - end / sr; seen = 1; cuts++; quiet = 0; tn = t; ta = t; ea = end; old.set(raw); measure(); return; }
      const d0 = (te - off) * sr - end, d = quiet ? 0 : join(d0); quiet = 0; heard += Math.min(t - tn, .1); tn = t; old.set(raw);
      if (d) { put(N - d, end); end += d; joins++; const o = te - end / sr, e = o - off; if (Math.abs(e) > .08) { if (++odd > 12) { off = o; odd = 0; } } else { odd = 0; seen++; jit += (Math.abs(e) - jit) * .02; off += e * Math.max(.006, 1 / seen); } }
      else { gaps++; const k = Math.max(1, Math.round(d0)); if (k <= N) put(N - k, end); else { holes.push([end, end + k - N]); while (holes.length && holes[0][1] < end - SZ / 2) holes.shift(); for (let i = 0; i < k - N; i++) strip[(end + i) & MK] = 0; put(0, end + k - N); } end += k; }
      if (t - ta > 3 && joins > gaps * 4) { const q = (end - ea) / (t - ta) / sr; if (Math.abs(q - 1) > .03) { const hz2 = [22050, 32000, 44100, 48000, 88200, 96000, 192000].reduce((a, b) => Math.abs(b / sr - q) < Math.abs(a / sr - q) ? b : a); if (hz2 !== sr) { sr = hz2; edge = bandEdges(N, sr, B); on = false; n = 0; J = 0; cuts++; return; } } ta = t; ea = end; }
      measure();
    }
  };
}
// Beat clock. The tempo comes from a long memory of how the song repeats, from a quarter of a beat up to four bars: a wrong tempo can match some of
// those, hardly ever all of them. Which of the possible beats is the beat is decided by what falls on it.
function BeatClock(ear) {
  const L = 900, ac = new Float32Array(L), al = new Float32Array(L), H = 2048, he = new Float32Array(H), hl = new Float32Array(H), prof = new Float32Array(8), DELAY = 40, KEEP = 1 - 1 / 2400; // remembers about 24 seconds
  let zE = 0, zL = 0, fed = 0, T = 0, tb = 0, Tl = 0, bl = 0, loose = false, lean = 0, conf = 0, last = -9, wide = -9, bad = 0, flip = 0, cand = 0, hits = 0, pf = 0;
  function feed(n) { // running autocorrelation of the onsets, evened out by their own recent level
    for (; fed < n - DELAY; fed++) { let m = 0, s = 0, ml = 0, sl = 0, c = 0; for (let i = Math.max(0, fed - 150); i <= fed + DELAY; i += 2) { const e = ear.env[i], l = ear.low[i]; m += e; s += e * e; ml += l; sl += l * l; c++; } m /= c; s = Math.sqrt(Math.max(0, s / c - m * m)); ml /= c; sl = Math.sqrt(Math.max(0, sl / c - ml * ml));
      const v = Math.max(0, (ear.env[fed] - m) / (s + .25)) - .4, w = Math.max(0, (ear.low[fed] - ml) / (sl + .25)) - .4, h = fed & H - 1; he[h] = v; hl[h] = w; zE = zE * KEEP + v * v; zL = zL * KEEP + w * w; const top = Math.min(L, fed + 1); for (let k = 0; k < top; k++) { const j = fed - k & H - 1; ac[k] = ac[k] * KEEP + v * he[j]; al[k] = al[k] * KEEP + w * hl[j]; } }
  }
  const rate = prior => { const a = new Float32Array(L), b = new Float32Array(L), top = Math.min(L, fed * .7), mem = 2400 * (1 - Math.pow(KEEP, fed)); for (let k = 0; k < top; k++) { const g = 1 / Math.max(.25, 1 - k / Math.max(1, mem) * .9 * (fed < 2400 ? 1 : .35)); a[k] = ac[k] / (zE + 1e-6) * g; b[k] = al[k] / (zL + 1e-6) * g; } return tempoScore(a, b, top, prior); };
  const score = (o, T, ph, mem = 300) => { let s = 0, w = 0; const n = o.length; for (let k = 0; ; k++) { const p = ph - k * T; if (p < 0) break; const i = Math.floor(p), f = p - i, v = (o[i] || 0) * (1 - f) + (o[i + 1] || 0) * f, g = Math.exp(-(n - p) / mem); s += v * g; w += g; } return s / (w + 1e-6); };
  const window = W => { const n = ear.n, a = Math.max(0, n - W), e = ear.env.subarray(a, n), l = ear.low.subarray(a, n), m = new Float32Array(e.length); for (let i = 0; i < e.length; i++) m[i] = e[i] + l[i]; return [normEnv(m, 160), a]; };
  const same = (a, b, e = .03) => { const q = Math.log2(a / b); return Math.abs(q - Math.round(q)) < e; }, foldP = P => { while (P > 80) P /= 2; while (P < 34) P *= 2; return P; };
  const find = (o, P, r = 6) => { let bs = -1, bT = P, bp = 0; const len = o.length; for (let q = -r; q <= r; q++) { const X = P * (1 + q * .0022); for (let p = 0; p < X; p++) { const s = score(o, X, len - 1 - p); if (s > bs) { bs = s; bT = X; bp = len - 1 - p; } } } return [bs, bT, bp]; };
  const gather = (a, b, keep) => { const X = T * 100, t0 = tb * 100; for (let i = Math.max(0, a); i < b; i++) { const u = (i - t0) / X, p = Math.floor((u - Math.floor(u)) * 8 + .5) & 7; if (keep < 1) for (let q = 0; q < 8; q++) prof[q] *= keep; prof[p] += ear.env[i]; } };
  const turn = r => { const o = Float32Array.from(prof); for (let p = 0; p < 8; p++) prof[p] = o[(p + r) % 8]; };
  function setTo(P, p, a) { T = P / 100; tb = (a + p) / 100; bad = flip = 0; prof.fill(0); gather(ear.n - 1200, ear.n - 3, 1); pf = ear.n - 3; let b = 0, bs = -1e9; for (const r of [0, 2, 4, 6]) { const s = beatness(prof, r) + (r ? 0 : .15); if (s > bs) { bs = s; b = r; } } if (b) { tb += b / 8 * T; turn(b); } while (tb > ear.n / 100) tb -= T; Tl = T; bl = tb; loose = false; lean = 0; }
  return {
    get T() { return loose ? Tl : T; }, get tb() { return loose ? bl : tb; }, get loose() { return loose; }, get conf() { return conf; }, get locked() { return T > 0; },
    update(now) { // now in ear time (s)
      const n = ear.n; if (n < fed) { fed = Math.max(0, n - DELAY); pf = Math.min(pf, n); } if (n < (ear.prior ? 330 : 480) || now - last < .24) return false; last = now; feed(n);
      if (!T) { const P = foldP(rate(ear.prior)[0]); if (!ear.prior) { hits = cand && same(P, cand, .02) ? hits + 1 : 0; cand = P; if (n < 1100 && hits < 3) return false; } const [o, a] = window(1200), [s, X, p] = find(o, P); let m = 0; for (let i = 0; i < o.length; i++) m += o[i]; if (s < m / o.length * 1.5 + .10) return false; setTo(X, p, a); conf = s; return true; }
      // Two hands on the beat. One trusts that the song keeps time: its length is read off many beats at once and it moves very little.
      // The other follows closely, for music that breathes. The close one leads only while it clearly fits the last seconds better.
      const [o, a] = window(1500), len = o.length, P0 = T * 100, top = len - 2.01, k = Math.round((n / 100 - tb) / T), kl = Math.round((n / 100 - bl) / Tl), pick = (X, p, mem, wide) => { const f = []; let bs = -1, bd = 0; for (let d = -wide - 1; d <= wide + 1; d++) f.push(score(o, X, Math.min(top, p + d), mem)); for (let d = -wide; d <= wide; d++) { const s = f[d + wide + 1] * (1 - .0045 * Math.abs(d)); if (s > bs) { bs = s; bd = d; } } const l = f[bd + wide], m = f[bd + wide + 1], r = f[bd + wide + 2], z = l - 2 * m + r; return [bs, p + bd + (z < 0 ? clamp(.5 * (l - r) / z, -.5, .5) : 0)]; };
      const v = l => ac[l] / (zE + 1e-6) + .5 * al[l] / (zL + 1e-6); let S = P0; for (const j of [16, 12, 8, 4]) { const c = P0 * j; if (c > Math.min(L - 14, fed * .6)) continue; let m = -1, q = 0; for (let l = Math.floor(c * .988); l <= c * 1.012 + 1; l++) if (v(l) > m) { m = v(l); q = l; } const x = v(q - 1), y = v(q + 1), z = x - 2 * m + y; if (m > .1 && z < 0 && q > c * .988 && q < c * 1.012) { S = (q + clamp(.5 * (x - y) / z, -.5, .5)) / j; break; } }
      const young = n < 2000, st = pick(S, (tb + k * T) * 100 - a, young ? 500 : 1000, young ? 5 : 3); T += (S / 100 - T) * (young ? .3 : .1); tb += k * T; tb += ((a + st[1]) / 100 - tb) * (young ? .35 : .1);
      { const p0 = (bl + kl * Tl) * 100 - a; let bs = -1, bT = Tl * 100, bp = p0; for (let q = -5; q <= 5; q++) { const X = Tl * 100 * (1 + q * .0014), r = pick(X, p0, 300, 6), s = r[0] * (1 - .003 * Math.abs(q)); if (s > bs) { bs = s; bT = X; bp = r[1]; } } bl += kl * Tl; bl += ((a + bp) / 100 - bl) * .5; Tl += (bT / 100 - Tl) * .3; }
      const fa = score(o, Tl * 100, Math.min(top, bl * 100 - a), 600), sl = score(o, T * 100, Math.min(top, tb * 100 - a), 600); lean = clamp(lean + (fa > sl * 1.25 ? 1 : -1), 0, 16 + 4); if (loose ? lean === 0 : lean >= 16) loose = !loose; if (!loose && lean === 0) { const d = Math.abs(((bl - tb) / T % 1 + 1.5) % 1 - .5); if (d > .1 || Math.abs(Tl / T - 1) > .02) { bl = tb; Tl = T; } }
      gather(pf, n - 3, Math.exp(-1 / (18 * P0))); pf = Math.max(pf, n - 3);
      if (now - wide > 1) { wide = now; const [P1, s1, of] = rate(ear.prior), sure = n < 2500 ? 2 : 4; let mine = -9; for (const m of [.5, 1, 2]) for (let q = -3; q <= 3; q++) { const l = P0 * m * (1 + q * .004); if (l >= 28 && l <= 110) mine = Math.max(mine, of(l)); }
        if (!same(P1, P0) && s1 > mine + .12) { if (++bad >= sure) { const [w, wa] = window(1200), [s, X, p] = find(w, foldP(P1)); setTo(X, p, wa); conf = s; return 'jump'; } }
        else { bad = Math.max(0, bad - 1); const z = beatness(prof, 0); let b = 0, bz = z; for (const r of [2, 4, 6]) { const s = beatness(prof, r); if (s > bz) { bz = s; b = r; } } if (b && bz > z + .25) { if (++flip >= sure) { tb += b / 8 * T; if (tb > n / 100) tb -= T; bl += b / 8 * T; if (bl > n / 100) bl -= Tl; turn(b); flip = 0; return 'jump'; } } else flip = Math.max(0, flip - 1); } }
      conf = sl; return true;
    }
  };
}
// What will sound next? Songs go round: the moments whose last two bars were most like the last two bars say what tends to follow.
function Harmony(M, LO) {
  const V = [], C = [], K = 8, unit = a => { let e = 1e-6; for (const v of a) e += v * v; e = Math.sqrt(e); for (let i = 0; i < a.length; i++) a[i] /= e; return a; }, W = new Float32Array(M); let cut = 0; for (let i = 0; i < M; i++) W[i] = i + LO >= 84 ? .25 : i + LO < 45 ? .6 : 1;
  const pcs = a => { const c = new Float32Array(12); for (let i = 0; i < M; i++) c[(i + LO) % 12] += a[i] * W[i]; return c; };
  return {
    get n() { return V.length - cut; }, pcs, add(a) { V.push(unit(Float32Array.from(a))); C.push(unit(pcs(a))); }, seal() { cut = V.length; },
    next(h, cur) { // h: how many half beats past the last whole one heard; cur: what is sounding at this moment, if known
      const e = V.length - 1, out = new Float32Array(M); if (e < cut) return cur; const hold = h > 3 ? .35 : .6, c = cur ? unit(Float32Array.from(cur)) : V[e]; for (let i = 0; i < M; i++) out[i] = hold * (V[e][i] + c[i]) / 2; if (e - cut < K + 1) return out;
      const S = []; let top = -1; for (let i = K - 1; i + h <= e; i++) { if (i - K + 1 < cut && i + h >= cut) continue; let s = 0; for (let k = 0; k < K; k++) { const x = C[i - k], y = C[e - k]; for (let q = 0; q < 12; q++) s += x[q] * y[q]; } s /= K; S.push(i, s); if (s > top) top = s; }
      let w = 1e-6; const p = new Float32Array(M); for (let j = 0; j < S.length; j += 2) { const g = Math.exp(18 * (S[j + 1] - top) - (S[j] < cut ? 200 : e - S[j]) / 200); if (g < .004) continue; w += g; const v = V[S[j] + h]; for (let i = 0; i < M; i++) p[i] += g * v[i]; } for (let i = 0; i < M; i++) out[i] += (1 - hold) * p[i] / w; return out;
    }
  };
}
// One note to play out of all that is expected to sound: where the song has it, close to the last one, and not the same one over and over.
function pickNote(p, LO, pc, prev, prev2, lane) { let mq = 1e-6, mp = 1e-6; for (const v of pc) mq = Math.max(mq, v); for (let m = 60; m <= 83; m++) mp = Math.max(mp, p[m - LO]); let b = 72, bs = -1e9; for (let m = 60; m <= 83; m++) { const q = pc[m % 12] / mq; if (q < .5) continue; const s = 1.6 * Math.log(q) + .5 * Math.log(p[m - LO] / mp + .15) - .035 * Math.abs(m - (prev || 71)) - (m === prev ? .45 : 0) - (m === prev2 ? .15 : 0) + .02 * (lane - 1.5) * (m - 71) / 4; if (s > bs) { bs = s; b = m; } } return b; }
// What is kept of a song that has been heard: how loud, how sudden, and the four strongest notes, twenty times a second. Never sound.
function packEar(ear) {
  const n = Math.floor(ear.n / 2), b = new Uint8Array(n * 3), J = ear.J, c = new Uint8Array(J * 4); let me = 1e-6, ml = 1e-6, mr = 1e-6; for (let i = 0; i < ear.n; i++) { me = Math.max(me, ear.env[i]); ml = Math.max(ml, ear.low[i]); mr = Math.max(mr, ear.rms[i]); }
  for (let i = 0; i < n; i++) { const a = i * 2, m = (x, k) => Math.min(255, Math.round(Math.sqrt(Math.max(x[a], x[a + 1] || 0) / k) * 255)); b[i * 3] = m(ear.env, me); b[i * 3 + 1] = m(ear.low, ml); b[i * 3 + 2] = m(ear.rms, mr); } for (let j = 0; j < J; j++) topNotes(ear.look(j), c, j * 4); return { v: 2, n, me, ml, mr, d: toText(b), k: toText(c) };
}
function unpackEar(p) {
  const s = atob(p.d), k = atob(p.k), F = p.n * 2, X = { env: new Float32Array(F), low: new Float32Array(F), rms: new Float32Array(F), dur: F / 100, lead: 0 }, seen = {}; for (let i = 0; i < p.n; i++) { const g = (q, m) => (s.charCodeAt(i * 3 + q) / 255) ** 2 * m, e = g(0, p.me), l = g(1, p.ml), r = g(2, p.mr); X.env[2 * i] = X.env[2 * i + 1] = e; X.low[2 * i] = X.low[2 * i + 1] = l; X.rms[2 * i] = X.rms[2 * i + 1] = r; }
  X.look = j => j < 0 || j * 4 + 3 >= k.length ? null : seen[j] || (seen[j] = restNotes(k, j * 4)); X.note = (t, d) => tuneAt(X.look, t, d); return X;
}
// Where in a remembered song are we? Slides the last few seconds along the stored onsets.
function Finder(X) {
  const S = normEnv(X.env, 160), hist = []; let at = null, votes = 0, cuts = 0, from = 0; const half = a => { const o = new Float32Array(a.length >> 1); for (let i = 0; i < o.length; i++) o[i] = Math.max(a[2 * i], a[2 * i + 1]); return o; }, s2 = half(S);
  return { get at() { return at; }, update(ear) { // offset in seconds: song time = ear time + at
    const n = ear.n; if (ear.cuts !== cuts) { cuts = ear.cuts; from = n; hist.length = 0; } let W = Math.min(900, n - from); W -= W & 1; if (W < 460) return at; const L = half(normEnv(ear.env.subarray(n - W, n), 160)), m = L.length; let ml = 0; for (let i = 0; i < m; i++) ml += L[i]; ml /= m; let el = 0; for (let i = 0; i < m; i++) { L[i] -= ml; el += L[i] * L[i]; } let b = -1, bi = 0, b2 = -1; const sc = []; let sum = 0, sq = 0; for (let i = 0; i < m && i < s2.length; i++) { sum += s2[i]; sq += s2[i] ** 2; }
    for (let k = 0; k + m <= s2.length; k++) { let c = 0; for (let i = 0; i < m; i += 1) c += L[i] * s2[k + i]; const v = c / Math.sqrt(el * Math.max(1e-6, sq - sum * sum / m)); sc.push(v); if (v > b) { b = v; bi = k; } sum += (s2[k + m] || 0) - s2[k]; sq += (s2[k + m] || 0) ** 2 - s2[k] ** 2; } for (let k = 0; k < sc.length; k++) if (Math.abs(k - bi) > 12 && sc[k] > b2) b2 = sc[k];
    if (b < .42 || b < b2 * 1.10) { votes = Math.max(0, votes - 1); return at; } const p = sc[bi - 1] || 0, q = sc[bi + 1] || 0, den = p - 2 * b + q, fr = den < 0 ? clamp(.5 * (p - q) / den, -.5, .5) : 0, off = ((bi + fr) * 2 - (n - W)) / 100; hist.push(off); if (hist.length > 6) hist.shift(); const near = hist.filter(x => Math.abs(x - off) < .05); if (near.length >= 2) { const a = near.reduce((x, y) => x + y, 0) / near.length; at = at === null || Math.abs(a - at) > .08 ? a : at + (a - at) * .3; } return at; } };
}
function LiveSource(o) { // {prior, dur, diff, begin, stop, end, poll, wait, known, chords}
  const ear = Ear(o.prior || 0), clk = BeatClock(ear), D = DIFF[o.diff], har = Harmony(61, 36); let sd = 1 + Math.floor(Math.random() * 1e6); const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647, lane = laner(rnd); if (o.chords) { o.chords.forEach(v => har.add(v)); har.seal(); }
  let run = false, U = -1, R = 2, ur = 0, tb = 0, T = .5, lock = false, made = 0, done = -1, P1 = null, P2 = null, lvl = 0, refE = 1e-3, m0 = 0, v0 = 1, el = 0, rate = 0, since = 0, ended = false, was = 0, avgE = .5, seen = 0, thump = 0, hs = 0, n1 = 0, n2 = 0; const out = [];
  const now = () => performance.now() / 1000 - settings.offset / 1000, et = () => now() - (ear.t0 === null ? now() : ear.t0);
  const finder = o.known ? Finder(o.known.X) : null, K = o.known ? openChart(o.known.an, o.diff) : null; let kc = null, kn = 0, ki = 0, ft = 0; const kU = t => { const r = K.rows; if (t < r[0].t) return (t - r[0].t) / r[0].d; while (ki + 1 < r.length && t >= r[ki + 1].t) ki++; while (ki > 0 && t < r[ki].t) ki--; return ki + (t - r[ki].t) / r[ki].d; };
  const LEAD = 0, uAt = t => ur + (t - tb - LEAD) / T * R, tAt = u => tb + LEAD + (u - ur) * T / R, rowAt = r => { const k = kc !== null && K.rows[Math.round(r) - kc]; return k ? k.t - finder.at : tAt(r); }; // when the song gets to a row, in ear time
  const near = (a, t, w) => { let m = 0; const c = Math.round(t * 100); for (let k = -w; k <= w; k++) if (c + k < ear.n) m = Math.max(m, a[c + k] || 0); return m; };
  // a video that is only loading is silent too, so the player's own word counts when there is one; a song of known length isn't over halfway
  const over = () => { const v = o.over ? o.over() : null; return v !== null ? v : el > 20 && ear.quiet > (o.dur && el < o.dur * .85 ? 40 : 5); };
  function hear() { o.poll((get, t, hz) => ear.feed(get, t, hz)); thump = 0; for (; seen < ear.n; seen++) { const e = ear.env[seen]; if (e > avgE * 2.6 && e > 1) thump = 1; avgE += (e - avgE) * .01; } if (seen > ear.n) seen = ear.n; }
  function relock(jump) { const t = et(), first = !lock; T = clk.T; const r = perBeat(T, D.min); if (first) { R = r; P1 = new Float32Array(4 * R).fill(.5); P2 = new Float32Array(8 * R).fill(.5); for (let i = 0; i < 8 * R; i++) { const v = i % R === 0 ? 1 : i % R * 2 === R ? .55 : .25; P2[i] = v; P1[i % (4 * R)] = v; } tb = clk.tb; ur = Math.ceil(U / R) * R; const j = uAt(t); U = j; lock = true; made = Math.ceil(U + 4.6); made += (R - made % R) % R;
        done = Math.max(Math.ceil(uAt(.3)), Math.floor(U) - 16 * R) - 1; hs = Math.ceil((done + 1) / R * 2); o.locked && o.locked(); return; } // what was heard while finding the beat counts too
    if (jump) { tb = clk.tb; ur = Math.round((U + (tb + LEAD - t) * R / T) / R) * R; done = Math.floor(U) - 1; hs = Math.floor(U / R * 2); } else { const k = Math.round((clk.tb - tb) / T); ur += k * R; tb = clk.tb; } }
  function learn(t) { // fold what was just heard into the bar pattern
    while (tAt(done + 1) < t - .07) { done++; const v = near(ear.env, tAt(done) - LEAD, 4) + .6 * near(ear.low, tAt(done) - LEAD, 4); m0 += (v - m0) * .03; v0 += (Math.abs(v - m0) - v0) * .03; const s = clamp((v - m0) / (v0 * 1.6 + .05) * .5 + .5, 0, 1.4), a = ((done % P1.length) + P1.length) % P1.length, b = ((done % P2.length) + P2.length) % P2.length; P1[a] += (s - P1[a]) * .34; P2[b] += (s - P2[b]) * .45; }
    for (let b; (b = tAt((hs + 1) * R / 2)) < ear.J * .05 - .02; hs++) { const v = looks(tAt(hs * R / 2), b); if (v) har.add(v); }
    let s = 0, c = 0; for (let i = ear.n - 130; i < ear.n; i += 5) if (i >= 0) { s += ear.rms[i]; c++; } s /= c || 1; refE = Math.max(refE * .9996, s); lvl += (clamp(s / refE, 0, 1) - lvl) * .06; }
  const looks = (a, b) => { const v = new Float32Array(61); let c = 0; for (let j = Math.max(0, Math.ceil(a / .05)); j < ear.J && (j * .05 < b || !c); j++) { const k = ear.look(j); for (let i = 0; i < 61; i++) v[i] += k[i]; c++; } return c ? v : null; };
  function expect(r) { const h = clamp(Math.floor(r / R * 2 + .02) - hs + 1, 1, 8), p = har.next(h, looks(tAt(hs * R / 2), 1e9)); return p; }
  function chunk() { // half a bar at a time
    const n = 2 * R, base = made; made += n; if (lvl < .05 || ear.quiet > .5) return; const wt = []; for (let i = 0; i < n; i++) { const r = base + i, a = ((r % P1.length) + P1.length) % P1.length, b = ((r % P2.length) + P2.length) % P2.length; wt.push([i, .45 * P1[a] + .55 * P2[b] + (i % R === 0 ? .26 : i % R * 2 === R ? .06 : -.05) + rnd() * .16]); }
    const rd = T / R; let k = Math.round(n * rd * (D.lo + (D.hi - D.lo) * Math.min(1, lvl * 1.15))); const need = Math.max(2, Math.ceil(.44 / rd)), wantHold = rnd() < (lvl < .55 ? .62 : o.diff === 'hard' ? .24 : .40); k = clamp(k - (wantHold ? need - 1 : 0), 1, n); const on = new Uint8Array(n); let must = -1; wt.slice().sort((a, b) => b[1] - a[1]).slice(0, k).forEach((w, i) => { if (!i || w[1] > -9) on[w[0]] = 1; }); if (!on[0]) on[0] = 1;
    if (wantHold) { let bi = 0, bv = 9; for (let i = 0; i + need <= n; i++) if (on[i]) { let c = rnd() * .3; for (let j = 1; j < need; j++) c += on[i + j] ? wt[i + j][1] : 0; c -= wt[i][1] * .5; if (c < bv) { bv = c; bi = i; } } must = bi; for (let j = 1; j < need; j++) on[bi + j] = 0; }
    for (let i = 0; i < n; i++) if (on[i]) { let g = 1; while (i + g < n && !on[i + g]) g++; const L = Math.min(g, D.cap), d = L * rd, h = i === must || (L > 1 && d >= .42 && rnd() < (d >= .56 ? .7 : .22)), len = h ? L : L > 1 && 2 * rd < .42 ? 2 : 1, dbl = !h && D.dbl > 0 && i === 0 && lvl > .7 && wt[0][1] > 1 && rnd() < D.dbl * 3; out.push({ r: base + i, len, m: 0, hold: h, lanes: lane({ m: 62 + rnd() * 20 }, dbl, d) }); } }
  return {
    live: true, ear, clk, get thump() { return thump; }, get pos() { return el; }, get locked() { return lock; }, get T() { return T; }, get R() { return R; }, get lvl() { return lvl; }, get known() { return kc !== null; }, get finder() { return finder; }, first: () => undefined, rowDur: () => T / R, timeOf: u => rowAt(u),
    begin() { run = true; was = 0; o.begin && o.begin(); }, stop(fail) { if (run) { run = false; o.stop && o.stop(fail); } }, end() { o.end && o.end(ear); }, seek(u) { }, kick() { },
    late: (r, p) => p - settings.offset / 1000 - ear.t0 - rowAt(r), cue: r => lock ? Heard.at(ear.t0 + rowAt(r)) : 0, // the song and the piano share one way out of the phone, so any delay there is the same for both
    u(dt, ahead = 0) { if (!run) return U; const p = performance.now() / 1000; if (was) dt = Math.min(.6, p - was); was = p; if (o.held && o.held()) return U; hear(); const t = et(), tv = t + ahead; if (ear.t0 === null) { since += dt; if (o.wait) o.wait(since); return U = Math.min(U + dt * 1.6, 3.9); } if (!el) { if (o.skip) el = o.skip(); if (o.heard) o.heard(); } el += dt; const c = clk.update(ear.n / 100); if (c && clk.locked) relock(c === 'jump');
      if (finder && (ft -= dt) < 0) { ft = kc === null ? .5 : 2; const a = finder.update(ear); if (a !== null && lock && kc === null && Math.abs(K.rows[0].d / (T / R) - 1) < .2) { const u = kU(t + a); if (u > 0 && u < K.rows.length - 12) { kc = Math.round(U - u); while (kn < K.notes.length && K.notes[kn].r + kc < made) kn++; } } } if (!lock) { if (o.wait) o.wait(ear.heard); return U = Math.min(U + dt * 1.6, 3.9); } learn(t); const calm = ear.quiet > .9; rate += ((calm ? 0 : 1) - rate) * (1 - Math.exp(-dt * (calm ? 4 : 8))); const v = R / T;
      if (kc !== null) { const w = kU(tv + finder.at) + kc; if (w - kc > K.rows.length - 6) { ur = Math.round(U); tb = tv - LEAD - (U - ur) * T / R; made = Math.max(made, Math.ceil(U + 5)); made += (R - made % R) % R; kc = null; finder.done = 1; } else { const d = K.rows[ki].d; U += rate * (dt / d + clamp((w - U - dt / d) * dt * 3.2, -.25 * dt / d, .25 * dt / d)); if (Math.abs(w - U) > 1.5) kc -= Math.round(w - U); if (over()) ended = true; return U; } }
      if (calm) { U += v * dt * rate; const w = uAt(tv); ur += Math.round((U - w) / R) * R; } else { const e = uAt(tv) - U - v * dt; U += rate * (v * dt + clamp(e * dt * 3.2, -.22 * v * dt, .22 * v * dt)); if (Math.abs(e) > 1.5) ur -= Math.round(e / R) * R; } if (over()) ended = true; return U; },
    pull(to) { if (kc !== null) { while (kn < K.notes.length && K.notes[kn].r + kc <= to) { const n = K.notes[kn++]; out.push({ ...n, r: n.r + kc }); made = Math.max(made, n.r + kc + n.len); } made += (R - made % R) % R; } else if (lock && run) while (made <= to) chunk(); const a = []; while (out.length && out[0].r <= to) a.push(out.shift()); return a; },
    play(tile, at = 0, d = .3) { if (!settings.piano || tile.i) return null; let m = tile.n.m; if (!m) { const p = expect(tile.r); if (!p) return null; m = pickNote(p, 36, har.pcs(p), n1, n2, tile.lane); } n2 = n1; n1 = m; return note(m, .36, at, tile.n.hold ? Math.max(.9, tile.len * d) : .9); },
    progress() { const e = el, p = o.dur ? clamp(e / o.dur, 0, 1) : e < 45 ? e / 135 : e < 110 ? 1 / 3 + (e - 45) / 195 : Math.min(.999, 2 / 3 + (e - 110) / 270); return { lap: 0, p: ended ? 1 : Math.min(p, .999), end: ended || (o.dur && e > o.dur - .4) }; }
  };
}
if (typeof module !== 'undefined') Object.assign(globalThis, { Ear, BeatClock, Harmony, pickNote, LiveSource, packEar, unpackEar, Finder });
