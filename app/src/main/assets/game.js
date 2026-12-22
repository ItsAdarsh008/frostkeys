// Rules, motion and touch. Sources (piece, song file, live) supply the clock and the tiles; this file plays them.
const WORLD = { lant: [.44, 1, 1.25, .58, .06], base: [.03, .15, .26, .08, 0], amp: [.50, .62, .72, .55, .42], night: [.30, .72, 1, .45, 0], ink: [[.040, .022, .062], [.020, .024, .074], [.010, .020, .052], [.044, .024, .066], [.012, .034, .082]], petal: [[1, .80, .80], [.92, .80, .95], [.86, .82, 1], [1, .82, .87], [1, .95, .97]] };
const at5 = (a, t) => { t = ((t % 5) + 5) % 5; const i = Math.floor(t), j = (i + 1) % 5, f = t - i; return Array.isArray(a[0]) ? a[i].map((v, k) => mix(v, a[j][k], f)) : mix(a[i], a[j], f); };
const nightPath = p => p < .10 ? 0 : p < .24 ? sstep(.10, .24, p) : p < .40 ? 1 + sstep(.24, .40, p) : p < .74 ? 2 : p < .88 ? 2 + sstep(.74, .88, p) : 3 + sstep(.88, 1, p);
const clockTod = () => { const d = new Date(), h = d.getHours() + d.getMinutes() / 60; return h < 5.5 ? 2 : h < 7.2 ? 2 + (h - 5.5) / 1.7 : h < 8.6 ? 3 + (h - 7.2) / 1.4 : h < 14.5 ? 4 : h < 16 ? 4 + (h - 14.5) / 1.5 : h < 17.2 ? 0 : h < 18.4 ? (h - 17.2) / 1.2 : h < 20 ? 1 + (h - 18.4) / 1.6 : 2; };
const Game = (() => {
  let G = null, last = 0, T = 0; const V = { tod: clockTod(), pulse: 0, sway: 0, lanes: 0, dof: 0, tilt: [0, 0], tt: [0, 0], lit: [0, 0, 0, 0], flash: 0, shoot: 0, sh: [0, 0, 1, 0], next: 6, shake: 0, lift: 0 }, parts = [], reds = [];
  const geo = () => { const W = Stage.w, H = Stage.h, top = G ? G.top : 0, f = H - top, rowH = clamp(f / 4.35, 96, W / 4 * 1.95); return { W, H, top, lw: W / 4, rowH, yb: top + f * (top ? .84 : .815) }; };
  // ---- light and petals
  const rnd = (a, b) => a + Math.random() * (b - a);
  const drift = Array.from({ length: 54 }, (_, i) => ({ k: i < 30 ? 0 : 1, x: Math.random(), y: Math.random(), z: rnd(.45, 1.25), r: rnd(0, 6.3), f: rnd(0, 6.3), s: rnd(.6, 1.4) }));
  function spark(x, y, n, col, pow = 1) { for (let i = 0; i < n; i++) { const a = rnd(-Math.PI, 0), v = rnd(60, 270) * pow; parts.push({ k: 0, x: x + rnd(-26, 26), y: y + rnd(-34, 34), vx: Math.cos(a) * v, vy: Math.sin(a) * v - 40, r: rnd(0, 6), vr: rnd(-5, 5), f: rnd(0, 6), z: rnd(5, 10.5), a: 1, l: rnd(.8, 1.5), c: col }); } for (let i = 0; i < n * .8; i++) { const a = rnd(0, 6.3), v = rnd(30, 210) * pow; parts.push({ k: 1, x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r: 0, vr: 0, f: 0, z: rnd(2.5, 6.5), a: .9, l: rnd(.35, .8), c: [.9, .96, 1], b: 1 }); } }
  const ring = (x, y, z, a = .8) => parts.push({ k: 2, x, y, vx: 0, vy: 0, r: 0, vr: 0, f: 0, z, z1: z * 2.1, a, l: .55, c: [.88, .95, 1], b: 1 }), glow = (x, y, z, a, c = [.62, .78, 1]) => parts.push({ k: 1, x, y, vx: 0, vy: 0, r: 0, vr: 0, f: 0, z, a, l: .38, c, b: 1 });
  // ---- game state
  function open(src, o = {}) { // shows the lanes with a start tile
    const n0 = src.first(); G = { src, o, st: 'ready', u: -1, tiles: [], head: 0, got: 0, score: 0, hits: 0, perfect: 0, streak: 0, best: 0, run: 0, stars: 0, crowns: 0, hold: new Map(), top: o.top || 0, conts: 0, relax: settings.relax, t0: 0, lastLane: -1, lastT: 0, el: 0, lag: 0 };
    G.start = { r: -1, len: 1, lane: n0 === undefined ? 1 : [0, 1, 2, 3].filter(l => l !== n0)[Math.floor(Math.random() * 3)], st: 0, kind: 2, seed: .3, th: 0, n: { ev: [] } }; G.tiles.push(G.start); fill(); reds.length = 0; const g = geo(); hud.reset(G, (G.start.lane + .5) * g.lw, g.yb - g.rowH / 2); return G;
  }
  function fill() { const g = G.src.pull(G.u + 5.5); for (const n of g) n.lanes.forEach((l, i) => G.tiles.push({ r: n.r, len: n.len, lane: l, n, i, st: 0, kind: n.hold ? 1 : 0, seed: Math.random(), th: 0, f: 0 })); }
  const visTop = (t, g) => g.yb + (G.u - t.r - t.len) * g.rowH, visBot = (t, g) => g.yb + (G.u - t.r) * g.rowH;
  function begin(t) { t.st = 2; t.th = T; G.st = 'play'; G.t0 = T; G.src.begin(); G.src.kick && G.src.kick(); buzz(12); const g = geo(); ring((t.lane + .5) * g.lw, visBot(t, g) - g.rowH / 2, g.lw * .5); spark((t.lane + .5) * g.lw, visBot(t, g) - g.rowH / 2, 10, at5(WORLD.petal, V.tod)); V.pulse = Math.min(1.4, V.pulse + .8); hud.go(); }
  function down(id, x, y) {
    if (!G) return; const g = geo(); if (y < g.top) return; const lane = clamp(Math.floor(x / g.lw), 0, 3);
    if (G.st === 'ready') { if (lane === G.start.lane && y > visTop(G.start, g) - 20 && y < visBot(G.start, g) + 30) begin(G.start); return; } if (G.st !== 'play') return;
    let first = null, hit = null, over = false;
    for (let i = G.head; i < G.tiles.length; i++) { const t = G.tiles[i], a = visTop(t, g), b = visBot(t, g); if (b < g.top + 14) break; if (t.st === 0) { if (!first) first = t; if (!hit && t.lane === lane && t.r <= first.r + 1.01) hit = t; if (t.lane === lane && y > a - 8 && y < b + 8) over = true; } else if (t.lane === lane && y > a - 12 && y < b + 12 && T - t.th < 1.2) over = true; }
    if (hit) return tap(hit, id, x, y, g); if (!first || over || (lane === G.lastLane && T - G.lastT < .13)) { V.lit[lane] = Math.max(V.lit[lane], .4); return; } wrong(lane, y, g);
  }
  function tap(t, id, x, y, g) {
    t.th = T; G.lastLane = t.lane; G.lastT = T; const d = G.src.rowDur(), late = (G.u - t.r) * d, P = G.hits > 1 && Math.abs(late - G.lag) < Math.max(.055, d * .22); G.lag = clamp(G.hits ? G.lag + (late - G.lag) * .16 : late, -.5, .4); G.hits++; G.got += t.len; G.streak++; G.best = Math.max(G.best, G.streak); if (P) { G.perfect++; G.run++; } else G.run = 0;
    G.score += P ? 2 : 1; hud.score(G.score); hud.word(P ? 'Perfect' : '', G.run); const cx = (t.lane + .5) * g.lw, cy = clamp(y, visTop(t, g) + 24, visBot(t, g) - 24), col = at5(WORLD.petal, V.tod);
    V.lit[t.lane] = 1; V.pulse = Math.min(1.6, V.pulse + (t.kind === 1 ? .62 : .46)); glow(cx, cy, g.lw * 1.05, .55); ring(cx, cy, g.lw * .34, P ? .95 : .55); spark(cx, cy, P ? 6 : 3, col); buzz(t.kind === 1 ? 14 : 8); G.src.play(t, d);
    if (t.kind === 1) { t.st = 1; t.u0 = G.u; t.u1 = Math.max(t.r + t.len - .22, G.u + t.len * .45); t.y0 = clamp(y - visTop(t, g), 30, t.len * g.rowH); G.hold.set(id, t); } else t.st = 2;
    if (G.streak % 50 === 0) { V.flash = .10; for (let i = 0; i < 22; i++) parts.push({ k: 0, x: rnd(0, g.W), y: g.H + rnd(0, 60), vx: rnd(-50, 50), vy: rnd(-520, -220), r: rnd(0, 6), vr: rnd(-4, 4), f: rnd(0, 6), z: rnd(6, 13), a: 1, l: rnd(1.6, 2.6), c: col }); }
  }
  function lift(id) { const t = G && G.hold.get(id); if (t) { G.hold.delete(id); if (t.f > .80) done(t); else { t.st = 2; t.part = 1; t.tr = T; G.src.release(t); } } }
  function done(t) { const g = geo(); t.st = 2; t.full = 1; t.tr = T; G.score += t.len; hud.score(G.score); const x = (t.lane + .5) * g.lw, y = Math.max(visTop(t, g), g.top) + 26; hud.plus(x, y, t.len); ring(x, y, g.lw * .42, 1); spark(x, y, 9, at5(WORLD.petal, V.tod), 1.15); V.pulse = Math.min(1.6, V.pulse + .4); buzz(10); }
  function wrong(lane, y, g) { const r = Math.floor((g.yb - y) / g.rowH + G.u); reds.push({ lane, r, t: T }); V.shake = 1; buzz(60); G.streak = G.run = 0; if (G.relax) { hud.word('', 0); return; } fail(null); }
  function miss(t) { t.th = T; G.streak = G.run = 0; if (G.relax) { t.st = 3; V.shake = .4; buzz(30); return; } fail(t); }
  function fail(t) { G.st = 'fail'; G.tf = T; G.bad = t; G.hold.clear(); G.src.stop(true); wrongSound(); hushAll(.35); if (t) { t.st = 3; t.th = T; const g = geo(); G.uf = G.u; G.ub = t.r + (g.H - g.yb) / g.rowH - .35; } else { G.uf = G.ub = G.u; } setTimeout(() => G && G.st === 'fail' && over(false), 1350); }
  function over(win) { G.win = win; G.st = 'over'; hud.over(G); }
  function win() { if (G.st !== 'play') return; if (G.src.live) G.src.stop(false); G.st = 'won'; G.stars = 3; hud.stars(G); V.flash = .16; chime(3); V.pulse = 1.6; setTimeout(() => G && G.st === 'won' && over(true), 1500); }
  function again() { // carry on from the mistake
    if (!G || G.st !== 'over' || G.win) return; G.conts++; const f = G.bad || G.tiles.slice(G.head).find(t => t.st === 0), r = f ? f.r : G.u; if (G.bad) { G.bad.st = 0; G.bad = null; } reds.length = 0; G.lag = 0; if (G.src.live) { G.u = G.src.u(0); const g = geo(); for (const t of G.tiles) if (t.st === 0 && visBot(t, g) > g.yb - g.rowH * 1.2) { t.st = 2; t.th = -9; } } else { G.u = r - 2.3; G.src.seek(G.u); } G.st = 'count'; count(() => { G.st = 'play'; G.src.begin(); });
  }
  function count(fn) { const me = G; let n = 3; const tick = () => { if (G !== me || me.st !== 'count') return hud.count(''); if (n) { hud.count(n--); setTimeout(tick, 520); } else { hud.count(''); fn(); } }; tick(); }
  function pause() { if (!G || (G.st !== 'play' && G.st !== 'count')) return false; G.hold.forEach((t, id) => lift(id)); if (G.st === 'play') G.src.stop(false); G.st = 'pause'; hud.pause(G); return true; }
  function resume() { if (!G || G.st !== 'pause') return; G.st = 'count'; count(() => { G.st = 'play'; G.src.begin(); }); }
  function close() { if (G) { G.src.stop(true); G.src.end && G.src.end(); hushAll(.2); G = null; } }
  function step(dt) {
    const g = geo(); G.el += dt; const u = G.src.u(dt); if (u !== null) G.u = u; fill(); if (G.src.R) { const b = Math.floor(G.u / G.src.R + .04); if (G.src.live && !G.src.locked ? G.src.thump : b !== G.bt) V.pulse = Math.max(V.pulse, .44); G.bt = b; } // the lake keeps time with the song
    while (G.head < G.tiles.length && G.tiles[G.head].st >= 2 && visTop(G.tiles[G.head], g) > g.H + 30) G.head++;
    for (let i = G.head; i < G.tiles.length; i++) { const t = G.tiles[i]; if (visBot(t, g) < 0) break; if (t.st === 0 && visTop(t, g) > g.H) { miss(t); if (G.st !== 'play') return; } }
    G.hold.forEach((t, id) => { t.f = clamp((G.u - t.u0) / (t.u1 - t.u0), 0, 1); if (Math.random() < dt * 34) { const x = (t.lane + .5) * g.lw + rnd(-g.lw * .38, g.lw * .38), y = visTop(t, g) + t.y0 * (1 - t.f); parts.push({ k: 1, x, y, vx: rnd(-20, 20), vy: rnd(-130, -40), r: 0, vr: 0, f: 0, z: rnd(2, 5), a: .9, l: rnd(.4, .9), c: [1, .90, .95], b: 1 }); } V.pulse = Math.max(V.pulse, .55); V.lit[t.lane] = Math.max(V.lit[t.lane], .75); if (t.f >= 1) { G.hold.delete(id); done(t); } });
    const p = G.src.progress(); if (p) { const s = Math.min(3, Math.floor(p.p * 3 + 1e-4)), st = p.lap > 0 ? 3 : s, c = Math.min(3, Math.max(0, p.lap - 1 + (p.lap ? 0 : 0))); if (st > G.stars || c > G.crowns) { G.stars = Math.max(st, G.stars); G.crowns = Math.max(c, G.crowns); hud.stars(G); chime(G.crowns ? 2 : 1); V.flash = .07; V.pulse = 1.4; } hud.progress(p); if (p.end) win(); }
  }
  // ---- picture
  function frame(ts) {
    requestAnimationFrame(frame); const dt = Math.min(.05, (ts - last) / 1000 || 0); last = ts; T += dt; if (!Stage.ok) return; if (G && G.st === 'play') step(dt);
    if (G && G.st === 'fail') G.u = mix(G.uf, G.ub, sstep(.12, .62, T - G.tf)); const g = geo(), inG = !!G;
    let want = inG ? (() => { const p = G.src.progress(); return p ? p.lap * 5 + nightPath(p.p) : 0; })() : clockTod(); if (settings.sky >= 0 && !inG) want = settings.sky; let d = ((want - V.tod) % 5 + 7.5) % 5 - 2.5; V.tod = ((V.tod + clamp(d * (1 - Math.exp(-dt * 1.1)), -dt * .9, dt * .9)) % 5 + 5) % 5;
    V.pulse *= Math.exp(-dt * 2.7); V.flash *= Math.exp(-dt * 5); V.shake *= Math.exp(-dt * 8); V.lit = V.lit.map(v => v * Math.exp(-dt * 6)); V.lanes += ((inG ? G.st === 'over' ? 0 : G.st === 'pause' ? .35 : 1 : 0) - V.lanes) * (1 - Math.exp(-dt * 4)); const stop = G && (G.st === 'pause' || G.st === 'over'); V.dof += ((stop ? .92 : inG ? .10 : V.blur || 0) - V.dof) * (1 - Math.exp(-dt * 5)); V.tilt[0] += (V.tt[0] - V.tilt[0]) * (1 - Math.exp(-dt * 5)); V.tilt[1] += (V.tt[1] - V.tilt[1]) * (1 - Math.exp(-dt * 5)); if (!Number.isFinite(V.tilt[0] + V.tilt[1])) { V.tilt = [0, 0]; V.tt = [0, 0]; }
    if ((V.next -= dt) < 0) { V.shoot = .001; V.next = rnd(7, 19); const s = Math.random() < .5 ? 1 : -1; V.sh = [-s * rnd(.02, .24), rnd(.42, .66), s * rnd(.7, 1), -rnd(.35, .6)]; } if (V.shoot > 0) { V.shoot += dt * 1.5; if (V.shoot >= 1) V.shoot = 0; }
    const breathe = inG ? 0 : .10 + .10 * Math.sin(T * .8), petal = at5(WORLD.base, V.tod) + (V.pulse + breathe * at5(WORLD.night, V.tod)) * at5(WORLD.amp, V.tod), sx = V.shake > .02 ? Math.sin(T * 62) * 7 * V.shake : 0, pc = at5(WORLD.petal, V.tod), nt = at5(WORLD.night, V.tod);
    Stage.draw({ t: T, tod: V.tod, lant: at5(WORLD.lant, V.tod), petal, tilt: V.tilt, dof: V.dof, veil: .55, lanes: V.lanes, top: G ? G.top : 0, lit: V.lit, flash: V.flash, shoot: V.shoot, sh: V.sh, night: nt, ink: at5(WORLD.ink, V.tod), unit: g.rowH,
      tiles: push => {
        if (!G) return; for (const r of reds) { const a = G.st === 'play' ? Math.exp(-(T - r.t) * 3) : .5 + .5 * Math.cos((T - r.t) * 17); if (a > .02) push(r.lane * g.lw + sx, g.yb + (G.u - r.r - 1) * g.rowH, g.lw, g.rowH, 0, 0, 0, .1, 0, 0, 1, Math.min(1, a) * .95); }
        for (let i = G.tiles.length - 1; i >= G.head; i--) { const t = G.tiles[i], y = visTop(t, g), h = t.len * g.rowH; if (y > g.H + 40 || y + h < g.top - 40) continue; let hit = 0, hold = 0, ms = 0, a = 1, fy = 0; const e = T - t.th;
          if (t.st === 1) { hold = 1; fy = t.y0 * (1 - t.f); } else if (t.st === 2) { const q = T - (t.tr || t.th); if (t.part) { hold = 1; fy = t.y0 * (1 - t.f); a = Math.max(.16, 1 - q * 2.2) * .8; } else { hit = Math.min(1, q * 7); a = Math.max(0, 1 - q * 4.6); if (t.full) { hold = 1; fy = 0; } } if (a <= .01) continue; } else if (t.st === 3) { ms = G.st === 'play' ? 1 : .35 + .65 * (Math.sin(e * 15) * .5 + .5); if (G.st === 'play') a = Math.max(0, 1 - e * 2); }
          if (G.st === 'over') a = 0; else if (G.st === 'pause') a *= .18; const cl = G.st === 'ready' ? 1 : 1 - (T - G.t0) * 2.5; if (cl > 0) a *= mix(1, sstep(G.clear - 6, G.clear + 44, y), Math.min(1, cl)); // keeps the title readable
          if (a > .01) push(t.lane * g.lw + sx, y, g.lw, h, t.kind, e, fy, t.seed, hit, hold, ms, a); }
      },
      parts: push => {
        const wind = .5 + .5 * Math.sin(T * .31), gl = Math.min(1, V.pulse) * nt; for (const f of drift) { f.y += dt * (f.k ? .030 : .046) * f.z; f.x += dt * (.012 + .026 * wind) * f.z + Math.sin(T * .9 + f.r) * dt * .012; f.r += dt * .7 * f.s; f.f += dt * 1.9 * f.s; if (f.y > 1.04) { f.y = -.04; f.x = rnd(-.2, 1); } if (f.x > 1.05) f.x = -.05; const x = (f.x + V.tilt[0] * .05 * f.z) * g.W, y = f.y * g.H; if (f.k) push(x, y, 2.6 * f.z, 0, 1, (inG ? .35 : .55) * (.5 + .5 * f.z), 1, 0, .9, .95, 1, .4); else push(x, y, 7.6 * f.z, f.r, 0, (inG ? .55 : .88), .25 + .75 * Math.abs(Math.cos(f.f)), 0, pc[0] * (.82 + .3 * gl), pc[1] * (.82 + .3 * gl), pc[2] * (.84 + .3 * gl), 0); }
        for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.a -= dt / p.l * (p.a0 || (p.a0 = p.a)); if (p.a <= 0) { parts.splice(i, 1); continue; } p.x += p.vx * dt; p.y += p.vy * dt; if (p.k === 0) { p.vy += 190 * dt; p.vx *= Math.exp(-dt * 1.1); p.vy *= Math.exp(-dt * .9); } else if (p.k === 1 && (p.vx || p.vy)) { p.vx *= Math.exp(-dt * 2.4); p.vy *= Math.exp(-dt * 2.4); } p.r += p.vr * dt; p.f += dt * 5; const z = p.z1 ? mix(p.z1, p.z, p.a / p.a0) : p.z; push(p.x + sx, p.y, z, p.r, p.k, Math.min(1, p.a * 1.3), .25 + .75 * Math.abs(Math.cos(p.f)), 0, p.c[0], p.c[1], p.c[2], p.b ? .85 : 0); }
        if (parts.length > 260) parts.splice(0, parts.length - 260);
      } });
    if (window.__auto && G && G.st === 'play') { for (let i = G.head; i < G.tiles.length; i++) { const t = G.tiles[i]; if (t.r > G.u + .02) break; if (t.st === 0 && G.u >= t.r) { const id = 900 + i; down(id, (t.lane + .5) * g.lw, clamp(visBot(t, g) - g.rowH * .5, 0, g.H - 4)); } } }
  }
  const cv = document.getElementById('cv'); cv.addEventListener('pointerdown', e => { e.preventDefault(); down(e.pointerId, e.clientX, e.clientY); }, { passive: false }); addEventListener('pointerup', e => lift(e.pointerId)); addEventListener('pointercancel', e => lift(e.pointerId)); cv.addEventListener('contextmenu', e => e.preventDefault());
  let g0 = null; addEventListener('deviceorientation', e => { if (!settings.tilt || !Number.isFinite(e.beta) || !Number.isFinite(e.gamma)) return; const b = clamp(e.beta, -80, 80), c = clamp(e.gamma, -60, 60); if (!g0) g0 = [c, b]; g0[0] += (c - g0[0]) * .012; g0[1] += (b - g0[1]) * .012; V.tt = [clamp((c - g0[0]) / 22, -1, 1), clamp((b - g0[1]) / 26, -1, 1)]; });
  return { open, pause, resume, again, close, V, frame, start: () => requestAnimationFrame(frame), get g() { return G; }, press: down, lift };
})();
// ---- A written piece: the scroll runs on its own clock and your taps make the music.
function PieceSource(chart, speed) {
  const rows = [], N = chart.rows.length, notes = chart.notes; let lap = 0, k = 1 / speed, next = 0, end = 0, t = 0, i = 0, run = false; const laps = [1, 1.13, 1.27, 1.42, 1.56, 1.7, 1.84];
  const addLap = () => { const q = k / laps[Math.min(lap, laps.length - 1)]; for (const r of chart.rows) { rows.push({ t: end, d: r.d * q, q }); end += r.d * q; } lap++; }; addLap(); t = -rows[0].d;
  const U = () => { if (t < 0) return t / rows[0].d; while (i + 1 < rows.length && t >= rows[i + 1].t) i++; while (i > 0 && t < rows[i].t) i--; return i + (t - rows[i].t) / rows[i].d; }, sched = new Map();
  return { first: () => notes[0].lanes[0], rowDur: () => rows[Math.max(0, i)].d, begin() { run = true; }, stop() { run = false; }, seek(u) { if (u < 0) { t = u * rows[0].d; i = 0; } else { i = Math.floor(u); t = rows[i].t + (u - i) * rows[i].d; } }, u(dt) { if (run) t += dt; return U(); },
    pull(to) { const o = []; while (rows.length < to + 2) addLap(); while (true) { const L = Math.floor(next / notes.length), n = notes[next % notes.length], r = n.r + L * N; if (r > to) break; while (r + n.len >= rows.length) addLap(); let d = 0; for (let j = 0; j < n.len; j++) d += rows[r + j].d; o.push({ r, len: n.len, lanes: n.lanes, ev: n.ev, m: n.m, q: rows[r].q, hold: n.len > 1 && d >= .42 }); next++; } return o; },
    play(tile) { const n = tile.n, two = n.lanes.length > 1, hs = []; n.ev.forEach((e, j) => { if (two && (j % 2) !== tile.i && n.ev.length > 1) return; const h = note(e[1], e[2], e[0] > .002 ? ctx.currentTime + e[0] * n.q : 0, Math.max(e[3] * n.q * 1.25, .5)); if (h && e[0] > .05) hs.push(h); }); if (hs.length) sched.set(tile, hs); }, release(tile) { (sched.get(tile) || []).forEach(h => { if (h.t > ctx.currentTime) hush(h, .02); }); },
    progress() { const u = Math.max(0, i + (t - rows[i].t) / rows[i].d), L = Math.floor(u / N); return { lap: L, p: (u - L * N) / N }; } };
}
// ---- A song file: exact chart, audio clock.
function SongSource(buf, chart) {
  const rows = chart.rows, notes = chart.notes; let i = 0, next = 0, src = null, g = null, at = 0, off = -rows[0].d + rows[0].t, run = false, co = null; const lat = () => clamp(ctx.outputLatency || ctx.baseLatency || 0, 0, .4) + settings.offset / 1000;
  const clock = () => { const p = performance.now() / 1000, raw = ctx.currentTime; if (co === null || Math.abs(raw - p - co) > .05) co = raw - p; else co += (raw - p - co) * .03; return p + co; }, now = () => run ? off + clock() - at - lat() : off;
  const U = t => { if (t < rows[0].t) return (t - rows[0].t) / rows[0].d; while (i + 1 < rows.length && t >= rows[i + 1].t) i++; while (i > 0 && t < rows[i].t) i--; return i + (t - rows[i].t) / rows[i].d; };
  return { R: chart.R, first: () => notes[0].lanes[0], rowDur: () => rows[i].d, kick() { }, begin() { if (run) return; co = null; const t = ctx.currentTime + .05; src = ctx.createBufferSource(); g = ctx.createGain(); src.buffer = buf; src.connect(g); g.connect(songBus); const s = Math.max(0, off); g.gain.setValueAtTime(s > .1 ? .0001 : 1, t); if (s > .1) g.gain.linearRampToValueAtTime(1, t + .25); src.start(t + Math.max(0, -off), s); at = t; run = true; },
    stop(tape) { if (!run) return; off = now(); run = false; const t = ctx.currentTime; try { if (tape) { src.playbackRate.setValueAtTime(1, t); src.playbackRate.exponentialRampToValueAtTime(.12, t + .7); } g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(1, t); g.gain.linearRampToValueAtTime(.0001, t + (tape ? .75 : .12)); src.stop(t + .8); } catch (e) { } },
    seek(u) { const r = clamp(Math.floor(u), 0, rows.length - 1); off = rows[r].t + (u - r) * rows[r].d; i = r; }, u() { return U(now()); }, pull(to) { const o = []; while (next < notes.length && notes[next].r <= to) { const n = notes[next++]; o.push(n); } return o; },
    play(tile) { if (settings.piano && tile.i === 0) note(tile.n.m, .42, 0, 1.1); }, release() { }, progress() { const t = clamp(now(), 0, buf.duration); return { lap: 0, p: t / buf.duration, end: run && (t >= buf.duration - .15 || (next >= notes.length && t > notes[notes.length - 1].t + 4)) }; } };
}
