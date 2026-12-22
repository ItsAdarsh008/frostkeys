// Canvas, audio and play.
const $ = s => document.querySelector(s), clamp = (x, a, b) => Math.max(a, Math.min(b, x));
let ctx, master, musicBus, keyBus;
function audio() {
  if (!ctx) { ctx = new (window.AudioContext || webkitAudioContext)({ latencyHint: 'interactive' }); master = ctx.createDynamicsCompressor(); master.threshold.value = -8; master.connect(ctx.destination); musicBus = ctx.createGain(); musicBus.connect(master); keyBus = ctx.createGain(); keyBus.connect(master); }
  return ctx;
}
function pianoWave(midi, sr, len = 1.7) {
  const f = 440 * Math.pow(2, (midi - 69) / 12), d = new Float32Array(Math.floor(sr * len));
  [1, .5, .26, .13, .07, .035].forEach((a, k) => { const h = k + 1, w = 2 * Math.PI * f * h * Math.sqrt(1 + .0004 * h * h) / sr; if (f * h > sr * .45) return; const dec = 1 / (sr * (1.0 * Math.pow(65 / midi, 2) / (1 + k * .7)));
    const c = 2 * Math.cos(w); let y1 = -Math.sin(w), y2 = -Math.sin(2 * w), e = a, m = Math.exp(-dec); for (let i = 0; i < d.length; i++) { const y = c * y1 - y2; y2 = y1; y1 = y; d[i] += y * e; e *= m; } });
  const at = sr * .003, rel = sr * .12; for (let i = 0; i < at; i++) d[i] *= i / at; for (let i = 0; i < rel; i++) d[d.length - 1 - i] *= i / rel; return d;
}
const keyCache = {};
function keyBuf(m) { if (!keyCache[m]) { const d = pianoWave(m, ctx.sampleRate), b = ctx.createBuffer(1, d.length, ctx.sampleRate); b.copyToChannel(d, 0); keyCache[m] = b; } return keyCache[m]; }
function playKey(m, v = .3) { if (!settings.piano) return; const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = keyBuf(m); g.gain.value = v; s.connect(g); g.connect(keyBus); s.start(); }
function thud() { const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(48, t + .2); g.gain.setValueAtTime(.4, t); g.gain.exponentialRampToValueAtTime(.001, t + .24); o.connect(g); g.connect(master); o.start(t); o.stop(t + .25); }

const cv = $('#cv'), g = cv.getContext('2d', { alpha: false });
let W = 0, H = 0, D = 1, scenes = [], pal = 0, palMix = 1, palFrom = 0;
function resize() {
  const w = innerWidth, h = innerHeight; if (!w || !h) return; const d = Math.min(devicePixelRatio || 1, 2.5);
  if (w === W && Math.abs(h - H) < 1 && d === D) return; W = w; H = h; D = d; cv.width = W * D; cv.height = H * D; scenes = [];
  getScene(pal); for (let i = 1; i < PALETTES.length; i++) setTimeout(() => getScene(i), 250 * i);
}
function getScene(i) { if (!scenes[i]) { const s = paintScene(cv.width, cv.height, PALETTES[i]); scenes[i] = { sharp: s, blur: blurCopy(s, cv.width, cv.height, 26) }; } return scenes[i]; }
const flakes = Array.from({ length: 46 }, (_, i) => ({ x: Math.random(), y: Math.random(), z: .3 + Math.random() * .7, r: Math.random() * 6, s: Math.random() * 2 - 1, p: i % 3 === 0 }));
let G = null, shards = [], rings = [], flash = [0, 0, 0, 0], T0 = performance.now(), clockOff = null;
function clock(now) { // smoothed audio time in seconds, shifted to what is heard
  const raw = ctx.currentTime, p = now / 1000; if (clockOff === null || Math.abs(raw - p - clockOff) > .06) clockOff = raw - p; else clockOff += (raw - p - clockOff) * .04;
  return p + clockOff - clamp(ctx.outputLatency || ctx.baseLatency || 0, 0, .35) - settings.offset / 1000;
}
const pace = { easy: 1.5, normal: 1.25, hard: 1.02 };
function startGame(song, buffer, diff) {
  audio(); ctx.resume(); stopMusic(); clockOff = null; shards = []; rings = []; keyBus.gain.value = 1; musicBus.gain.cancelScheduledValues(0); musicBus.gain.value = settings.piano ? .8 : .95;
  const an = song.an, full = an.z - an.a > 60, notes = an.charts[diff].filter(n => n[0] >= an.a - .01 && n[0] < an.z - .05); [...new Set(notes.map(n => n[3]))].forEach(m => keyBuf(m));
  G = { song, buffer, diff, an, full, notes, laps: [], tiles: [], srcs: [], next: 0, score: 0, combo: 0, best: 0, hits: 0, total: 0, perfect: 0, lives: settings.lives, stars: 0, over: 0, paused: false, held: {}, lastHit: 0, label: '', labelT: 0, shake: 0, lapN: 0 };
  addLap(ctx.currentTime + 1.7); setPal(0);
}
function addLap(at) {
  const k = G.laps.length, r = G.full ? 1 : Math.min(1.6, Math.pow(1.07, k)), L = { k, at, r, end: at + (G.an.z - G.an.a) / r }; G.laps.push(L);
  const s = ctx.createBufferSource(), v = ctx.createGain(); s.buffer = G.buffer; s.playbackRate.value = r; s.connect(v); v.connect(musicBus);
  v.gain.setValueAtTime(k ? .0001 : 1, at); if (k) v.gain.linearRampToValueAtTime(1, at + .008); v.gain.setValueAtTime(1, L.end); v.gain.linearRampToValueAtTime(.0001, L.end + (G.full ? .001 : .008));
  s.start(at, G.an.a); s.stop(L.end + .02); G.srcs.push(s);
  for (const n of G.notes) G.tiles.push({ t: at + (n[0] - G.an.a) / r, lane: n[1], d: n[2] / r, m: n[3], r, st: 0, lap: k });
}
function stopMusic() { if (G) G.srcs.forEach(s => { try { s.stop(); } catch (e) { } }); }
function setPal(i) { if (i === pal) return; palFrom = pal; pal = i; palMix = 0; }
const hitY = () => H * .76, speed = r => hitY() / pace[G.diff] * r, tileH = () => Math.min(W / 4 * 1.42, H * .19);
function rect(t, now) { const h = tileH() + t.d * speed(t.r), y = hitY() + tileH() / 2 - (t.t - now) * speed(t.r); return { x: t.lane * W / 4 + 4, y: y - h, w: W / 4 - 8, h, b: y }; }
function lose(lane, now, tile) {
  G.combo = 0; flash[lane] = -1; G.shake = 1; thud(); buzz(45); if (tile) tile.st = 3;
  if (G.lives < 90 && --G.lives <= 0) endGame(false); hud();
}
function press(id, x, y) {
  if (!G || G.paused || G.over) return; const pnow = performance.now(), now = clock(pnow), lane = clamp(Math.floor(x / (W / 4)), 0, 3); let c = null, near = false;
  for (let i = G.next; i < G.tiles.length; i++) { const t = G.tiles[i]; if (t.t - now > .6) break; if (t.st) continue; const q = rect(t, now), on = y > q.y - 14 && y < q.b + 14; if (Math.abs(t.t - now) < .2) near = true; if (t.lane === lane && (t.t - now < .2 || on && t.t - now < .5)) { c = t; break; } }
  if (!c) { if (near && pnow - G.lastHit > 170) lose(lane, now); else flash[lane] = Math.max(flash[lane], .35); return; }
  G.lastHit = pnow; const e = Math.abs(c.t - now), j = e < .065 ? 2 : e < .13 ? 1 : 0; c.st = c.d ? 2 : 1; c.hitAt = now; c.q = j; G.total++; G.hits++; G.combo++; G.best = Math.max(G.best, G.combo); if (j === 2) G.perfect++;
  G.score += [50, 80, 100][j] * (1 + Math.min(3, Math.floor(G.combo / 25))); G.label = ['Good', 'Great', 'Perfect'][j]; G.labelT = 1; flash[lane] = 1; playKey(c.m); buzz(8);
  const q = rect(c, now); if (c.d) G.held[id] = c; else burst(q); rings.push({ x: q.x + q.w / 2, y: clamp(q.b - tileH() / 2, 0, H), a: 1, big: j === 2 }); hud();
}
function release(id) { const t = G && G.held[id]; if (!t) return; delete G.held[id]; const n = clock(performance.now()); t.st = 1; t.gone = 1; const f = clamp((n - t.t) / t.d, 0, 1); G.score += Math.round(100 * f); burst({ ...rect(t, n), b: hitY() + tileH() / 2, h: tileH(), y: hitY() - tileH() / 2 }); hud(); }
function burst(q) { for (let i = 0; i < 13; i++) { const a = Math.random() * 6.28, v = 60 + Math.random() * 230; shards.push({ x: q.x + Math.random() * q.w, y: q.b - Math.random() * Math.min(q.h, tileH()), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 90, r: Math.random() * 6, s: (Math.random() - .5) * 12, z: 3 + Math.random() * 9, a: 1 }); } }
function endGame(win) { if (G.over) return; G.over = performance.now(); G.win = win; const t = ctx.currentTime; musicBus.gain.setValueAtTime(musicBus.gain.value, t); musicBus.gain.linearRampToValueAtTime(.0001, t + (win ? 1.4 : .5)); const me = G; setTimeout(() => { stopMusic(); if (G === me) showResult(); }, win ? 1400 : 850); }
function progress(now) { const L = G.laps.filter(l => l.at <= now).pop(); return L ? L.k + clamp((now - L.at) / (L.end - L.at), 0, 1) : 0; }
function step(now, dt) {
  const last = G.laps[G.laps.length - 1]; if (!G.full && !G.over && last.end - ctx.currentTime < 3) addLap(last.end);
  while (G.next < G.tiles.length && (G.tiles[G.next].st === 1 || G.tiles[G.next].st === 3) && G.tiles[G.next].t + G.tiles[G.next].d < now - 1) G.next++;
  for (let i = G.next; i < G.tiles.length; i++) { const t = G.tiles[i]; if (t.t > now) break; if (!t.st && now - t.t > .27) { G.total++; lose(t.lane, now, t); if (G.over) return; } if (t.st === 2 && now > t.t + t.d) { for (const id in G.held) if (G.held[id] === t) delete G.held[id]; t.st = 1; t.gone = 1; G.score += 100; hud(); burst({ ...rect(t, now), b: hitY() + tileH() / 2, h: tileH() }); } }
  const p = progress(now), n = G.full ? (p >= .33) + (p >= .66) + (p >= .995) : Math.min(3, Math.floor(p)); if (n > G.stars) { G.stars = n; hud(true); }
  const lap = Math.floor(p); setPal(G.full ? Math.min(2, Math.floor(p * 3)) : lap % 3); if (!G.full && lap > G.lapN) { G.lapN = lap; if (G.lives >= 90 && lap >= 3) endGame(true); }
  if (G.full && now > last.end - .05) endGame(true);
  $('#bar').style.transform = `scaleX(${G.full ? p : p % 1})`;
}
function rr(x, y, w, h, r) { g.beginPath(); g.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); }
function drawTile(t, now) {
  const q = rect(t, now); if (q.b < -5 || q.y > H + 5) return; let a = 1; if (t.st === 1) { if (!t.d || t.gone) return; }
  const col = PALETTES[pal].tile, r = 17; let { x, y, w, h } = q, b = q.b; if (t.st === 2) { b = Math.min(b, hitY() + tileH() / 2); h = b - y; if (h < 8) return; }
  g.save(); rr(x, y, w, h, r); g.clip(); const s = getScene(pal).blur, m = 16; g.drawImage(s, clamp((x + m) * D / 2, 0, s.width - 2), clamp((y + m) * D / 2, 0, s.height - 2), Math.max(1, (w - 2 * m) * D / 2), Math.max(1, (h - 2 * m) * D / 2), x, y, w, h);
  g.fillStyle = t.st === 3 ? 'rgba(160,30,48,.78)' : `rgba(${col},${t.st === 2 ? .42 : .6})`; g.fillRect(x, y, w, h);
  let l = g.createLinearGradient(x, y, x + w, y + Math.min(h, w * 1.5)); l.addColorStop(0, 'rgba(255,255,255,.42)'); l.addColorStop(.36, 'rgba(255,255,255,.1)'); l.addColorStop(.37, 'rgba(255,255,255,.02)'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = l; g.fillRect(x, y, w, h);
  if (t.d) { const cx = x + w / 2, by = b - tileH() / 2, ty = y + 26; if (by > ty) { g.strokeStyle = 'rgba(255,255,255,.28)'; g.lineWidth = 3; g.lineCap = 'round'; g.beginPath(); g.moveTo(cx, ty); g.lineTo(cx, by); g.stroke(); } if (t.st === 2) { const f = g.createLinearGradient(0, b, 0, b - Math.min(h, tileH() * 1.6)); f.addColorStop(0, 'rgba(226,72,72,.75)'); f.addColorStop(1, 'rgba(226,72,72,0)'); g.fillStyle = f; g.fillRect(x, y, w, h); } g.fillStyle = '#fff'; g.beginPath(); g.arc(cx, Math.max(by, ty), 7, 0, 7); g.fill(); }
  g.restore(); rr(x + .6, y + .6, w - 1.2, h - 1.2, r); l = g.createLinearGradient(x, y, x + w * .6, y + h); l.addColorStop(0, 'rgba(255,255,255,.95)'); l.addColorStop(.45, 'rgba(255,255,255,.22)'); l.addColorStop(1, 'rgba(255,255,255,.5)'); g.strokeStyle = l; g.lineWidth = 1.3; g.stroke();
}
let lastF = 0;
function frame(ts) {
  requestAnimationFrame(frame); if (!W) return; const dt = Math.min(.05, (ts - lastF) / 1000 || 0); lastF = ts; const playing = G && !G.hidden, now = playing ? clock(performance.now()) : 0;
  if (playing && !G.paused && !G.over) step(now, dt);
  g.setTransform(D, 0, 0, D, 0, 0); palMix = Math.min(1, palMix + dt / 1.6);
  if (palMix < 1) { g.drawImage(getScene(palFrom).sharp, 0, 0, W, H); g.globalAlpha = palMix; } g.drawImage(getScene(pal).sharp, 0, 0, W, H); g.globalAlpha = 1;
  if (playing) {
    G.shake *= Math.exp(-dt * 9); g.save(); if (G.shake > .02) g.translate(Math.sin(ts * .07) * 7 * G.shake, 0);
    const lw = W / 4, hy = hitY();
    for (let i = 0; i < 4; i++) { g.fillStyle = `rgba(255,255,255,${i % 2 ? .1 : .17})`; g.fillRect(i * lw, 0, lw, H); const f = flash[i]; if (Math.abs(f) > .02) { const l = g.createLinearGradient(0, H, 0, H * .3); const c = f > 0 ? '255,255,255' : '226,60,70'; l.addColorStop(0, `rgba(${c},${Math.abs(f) * .55})`); l.addColorStop(1, `rgba(${c},0)`); g.fillStyle = l; g.fillRect(i * lw, 0, lw, H); } flash[i] *= Math.exp(-dt * 6); if (i) { g.fillStyle = 'rgba(255,255,255,.38)'; g.fillRect(i * lw - .5, 0, 1, H); } }
    const l = g.createLinearGradient(0, 0, W, 0); l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(.5, 'rgba(255,255,255,.95)'); l.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = l; g.fillRect(0, hy + tileH() / 2 + 3, W, 1.5);
    for (let i = G.tiles.length - 1; i >= G.next; i--) { const t = G.tiles[i]; if (t.t - now < 3.2) drawTile(t, now); }
    for (const id in G.held) { const t = G.held[id]; if (Math.random() < .5) shards.push({ x: t.lane * lw + lw / 2 + (Math.random() - .5) * lw * .6, y: hy, vx: (Math.random() - .5) * 60, vy: -120 - Math.random() * 120, r: 0, s: 4, z: 2 + Math.random() * 4, a: .9 }); }
    rings = rings.filter(r => (r.a -= dt * 2.6) > 0); for (const r of rings) { g.strokeStyle = `rgba(255,255,255,${r.a})`; g.lineWidth = r.big ? 3 : 1.5; g.beginPath(); g.arc(r.x, r.y, (1 - r.a) * lw * (r.big ? .95 : .7) + 12, 0, 7); g.stroke(); }
    shards = shards.filter(s => (s.a -= dt * 1.7) > 0); for (const s of shards) { s.x += s.vx * dt; s.y += s.vy * dt; s.vy += 420 * dt; s.r += s.s * dt; g.save(); g.translate(s.x, s.y); g.rotate(s.r); g.fillStyle = `rgba(240,248,255,${s.a * .85})`; g.beginPath(); g.moveTo(0, -s.z); g.lineTo(s.z * .6, s.z * .5); g.lineTo(-s.z * .45, s.z * .35); g.fill(); g.restore(); }
    g.restore();
    if (G.combo > 2) { const s = 1 + G.labelT * .1, y = H * .235; g.save(); g.translate(W / 2, y); g.scale(s, s); g.textAlign = 'center'; g.shadowColor = `rgba(${PALETTES[pal].tile},.55)`; g.shadowBlur = 16 * D; g.fillStyle = '#fff'; g.font = '300 76px Urbanist'; g.fillText(G.combo, 0, 0); g.restore(); }
    if (G.labelT > .02) { g.save(); g.globalAlpha = Math.min(1, G.labelT * 1.6); g.textAlign = 'center'; g.shadowColor = `rgba(${PALETTES[pal].tile},.6)`; g.shadowBlur = 10 * D; g.fillStyle = '#fff'; g.font = '600 18px Urbanist'; g.fillText(G.label, W / 2, H * .235 + 30); g.restore(); G.labelT *= Math.exp(-dt * 3.2); }
  }
  for (const f of flakes) { f.y += dt * .05 * f.z * (playing ? 1.5 : 1); f.x += dt * (.018 * f.z + Math.sin(ts / 1700 + f.r) * .012); f.r += f.s * dt; if (f.y > 1.03) { f.y = -.03; f.x = Math.random(); } if (f.x > 1.03) f.x = -.03; g.save(); g.translate(f.x * W, f.y * H); if (f.p) { g.rotate(f.r); g.fillStyle = 'rgba(255,255,255,.82)'; g.beginPath(); g.ellipse(0, 0, 5.5 * f.z, 2.6 * f.z * Math.abs(Math.cos(ts / 900 + f.s * 9)) + .7, 0, 0, 7); g.fill(); } else { g.fillStyle = `rgba(255,255,255,${.35 + f.z * .4})`; g.beginPath(); g.arc(0, 0, 1.7 * f.z, 0, 7); g.fill(); } g.restore(); }
}
cv.addEventListener('pointerdown', e => { e.preventDefault(); press(e.pointerId, e.clientX, e.clientY); });
addEventListener('pointerup', e => release(e.pointerId)); addEventListener('pointercancel', e => release(e.pointerId));
