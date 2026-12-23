// Which way are the timed words off? Slides the lines along the singing: they should cover it, and start where phrases start.
// lines: [{t, end}], notes: [{t, d, w?}] both in song seconds, to: up to when the singing is known -> { shift, sure } or null
function matchWords(lines, notes, to, lo = -6, hi = 14) {
  const F = 25, n = Math.floor(to * F); if (n < 8 * F || notes.length < 12 || lines.length < 3) return null; const act = new Float32Array(n), up = new Float32Array(n); let heard = 0;
  notes.forEach((q, i) => { const p = notes[i - 1], a = Math.round(q.t * F), b = Math.min(n, Math.round((q.t + Math.max(q.d, .12)) * F)); for (let k = a; k < b; k++) { if (!act[k]) heard++; act[k] = 1; } const gap = p ? q.t - p.t - p.d : 9; if (gap > .16 && a < n) up[a] = Math.min(1, gap / .5); }); if (heard < 5 * F) return null;
  const fill = new Float32Array(n); { let k = 0; while (k < n) { if (act[k]) { fill[k++] = 1; continue; } let e = k; while (e < n && !act[e]) e++; const g = e - k; for (; k < e; k++) fill[k] = g < .45 * F ? 1 : 0; } } const cum = new Float32Array(n + 1); for (let k = 0; k < n; k++) cum[k + 1] = cum[k] + fill[k]; const all = cum[n], share = all / n, soft = new Float32Array(n); for (let k = 0; k < n; k++) if (up[k]) for (let j = -5; j <= 5; j++) if (k + j >= 0 && k + j < n) soft[k + j] = Math.max(soft[k + j], up[k] * Math.exp(-((j / 2.4) ** 2)));
  const S = []; let bi = -1, bs = -1e9; for (let x = Math.round(lo * F); x <= hi * F; x++) { let inside = 0, len = 0, st = 0, c = 0; for (const l of lines) { const a = Math.round(l.t * F) + x, b = Math.round(l.end * F) + x; if (a >= n) break; if (b <= 0) continue; const p = Math.max(0, a), q = Math.min(n, b); inside += cum[q] - cum[p]; len += q - p; if (a >= 0) { st += soft[a]; c++; } } const s = c < 2 ? -1 : (2 * inside / (len + all) - share * .5) + .9 * st / c * Math.min(1, c / 5); S.push(s); if (s > bs) { bs = s; bi = S.length - 1; } }
  let b2 = -1e9; S.forEach((s, i) => { if (Math.abs(i - bi) > .6 * F) b2 = Math.max(b2, s); }); const p = S[bi - 1] ?? bs, q = S[bi + 1] ?? bs, z = p - 2 * bs + q; return { shift: lo + (bi + (z < 0 ? .5 * (p - q) / z : 0)) / F, sure: bs - b2, fit: bs };
}
// What the words say about a moment: is a line being sung, how close its syllables come, and is this where it starts? d: a quarter of a beat, in seconds
function wordClue(lines, t, d) {
  let a = 0, b = lines.length - 1; if (b < 0) return null; while (a < b) { const m = a + b + 1 >> 1; if (lines[m].t - .3 <= t) a = m; else b = m - 1; } const l = lines[a]; if (t < l.t - .3 || t > l.end + .1) return [0, 0, 0]; if (l.n === undefined) l.n = typeof syllables === 'function' ? syllables(l.text) : 6;
  return [t > l.t - .1 ? 1 : 0, Math.min(1, l.n / Math.max(1, (l.end - l.t) / d)), Math.exp(-(((t - l.t) / .12) ** 2))];
}
if (typeof module !== 'undefined') Object.assign(globalThis, { matchWords, wordClue });
