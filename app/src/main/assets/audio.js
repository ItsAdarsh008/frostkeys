// Sound: recorded grand piano, a small hall, and the song bus.
const $ = s => document.querySelector(s), clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, sstep = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
let ctx, out, songBus, pianoBus, hall;
const samples = {}, KEYS = []; for (let m = 30; m <= 96; m += 3) KEYS.push(m);
function audio() {
  if (ctx) return ctx;
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  out = ctx.createDynamicsCompressor(); out.threshold.value = -10; out.knee.value = 14; out.ratio.value = 5; out.attack.value = .003; out.release.value = .2; out.connect(ctx.destination);
  songBus = ctx.createGain(); songBus.connect(out); pianoBus = ctx.createGain(); pianoBus.connect(out);
  hall = ctx.createConvolver(); const sr = ctx.sampleRate, n = Math.floor(sr * 2.3), ir = ctx.createBuffer(2, n, sr);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < n; i++) { const t = i / sr, k = .16 + .5 * Math.min(1, t * 1.1); lp += ((Math.random() * 2 - 1) - lp) * (1 - k * .9); d[i] = lp * Math.exp(-t * 3.1) * Math.min(1, t / .018); } }
  hall.buffer = ir; const send = ctx.createGain(); send.gain.value = .22; pianoBus.connect(send); send.connect(hall); hall.connect(out); return ctx;
}
// When will a sound really be heard? Ties the page's clock to the audio clock at the speaker, so a note can be set to land on a beat.
const Heard = {
  co: null, off: 0, lat: .05, // lat: how long a sound takes from here to the speaker
  read() { const p = performance.now() / 1000, now = ctx.currentTime - p, g = clamp(ctx.outputLatency || ctx.baseLatency || .04, 0, .4); let s = null; try { s = ctx.getOutputTimestamp ? ctx.getOutputTimestamp() : null; } catch (e) { } const o = s && s.performanceTime > 0 && s.contextTime > 0 ? s.contextTime - s.performanceTime / 1000 : now - g; return now - o >= -.01 && now - o < .5 ? o : now - g; },
  tick() { if (!ctx || ctx.state !== 'running') { this.co = null; return; } const o = this.read(); if (this.co !== null) this.lat += (clamp(ctx.currentTime - performance.now() / 1000 - this.co, 0, .4) - this.lat) * .05; if (this.co === null) this.co = o; else if (Math.abs(o - this.co) > .05) { if (++this.off > 6) { this.co = o; this.off = 0; } } else { this.off = 0; this.co += (o - this.co) * .04; } },
  at(p) { if (this.co === null) this.tick(); return this.co === null ? 0 : p + this.co; } // p: seconds on the page's clock; gives audio-clock time
};
let pianoReady = null;
function loadPiano() {
  audio(); return pianoReady = pianoReady || Promise.all(['h', 's'].flatMap(l => KEYS.map(async m => {
    try { const b = await ctx.decodeAudioData(await asset(`piano/${l}${m}.ogg`)), d = b.getChannelData(0); let i = 0; while (i < 4000 && Math.abs(d[i]) < .012) i++; samples[l + m] = { b, at: Math.max(0, i / b.sampleRate - .001) }; } catch (e) { }
  })));
}
// midi, velocity 0..1, start (ctx time, 0 = now), seconds held (0 = ring out)
const live = new Set();
function note(m, v, at = 0, hold = 0, bus = pianoBus) {
  if (!ctx) return; const lay = v > .56 ? 'h' : 's', k = KEYS[clamp(Math.round((m - 30) / 3), 0, KEYS.length - 1)], s = samples[lay + k]; if (!s) return;
  const src = ctx.createBufferSource(), g = ctx.createGain(), f = ctx.createBiquadFilter(), t = Math.max(at, ctx.currentTime), a = (lay === 'h' ? .30 + v * .62 : .20 + v * .85) * (m < 50 ? .86 : 1);
  src.buffer = s.b; src.playbackRate.value = Math.pow(2, (m - k) / 12); f.type = 'lowpass'; f.frequency.value = Math.min(18000, 900 + 440 * Math.pow(2, (m - 69) / 12) * (2.5 + v * 14)); f.Q.value = .2;
  g.gain.setValueAtTime(a, t); src.connect(f); f.connect(g); g.connect(bus); src.start(t, s.at);
  if (hold) { const e = t + Math.max(.12, hold); g.gain.setValueAtTime(a, e); g.gain.setTargetAtTime(.0001, e, m < 55 ? .22 : .15); src.stop(e + 1.3); } const h = { src, g, t }; live.add(h); src.onended = () => live.delete(h); return h;
}
function hush(h, r = .12) { if (h) { const t = ctx.currentTime; try { h.g.gain.cancelScheduledValues(t); h.g.gain.setTargetAtTime(.0001, t, r); h.src.stop(t + r * 6); } catch (e) { } } }
function hushAll(r = .25) { live.forEach(h => hush(h, r)); }
function wrongSound() { [38, 39, 45].forEach((m, i) => note(m, .5 - i * .08, 0, .5)); }
function chime(n) { const t = ctx.currentTime; [0, 4, 7, 12].slice(0, 2 + n).forEach((k, i) => note(79 + k, .42, t + i * .075, .9)); }
