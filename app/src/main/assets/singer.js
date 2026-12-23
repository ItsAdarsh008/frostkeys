// The singer of a song. A worker takes the voice out of the music (voice.js) and writes down the notes that are sung.
// It all happens on the phone, and only the notes are kept, never sound.
const Singer = (() => {
  let w = null, up = null, id = 0, rest = 0; const wait = {};
  function to441(x, sr) { // any rate to 44100
    if (sr === 44100) return x; const k = sr / 44100, n = Math.floor(x.length / k), y = new Float32Array(n), H = 8, P = 128, cut = Math.min(1, 1 / k) * .94, tab = new Float32Array((P + 1) * H * 2); for (let p = 0; p <= P; p++) { let s = 0; for (let i = 0; i < H * 2; i++) { const d = i - H + 1 - p / P, v = (Math.abs(d) < 1e-6 ? cut : Math.sin(Math.PI * cut * d) / (Math.PI * d)) * (.5 + .5 * Math.cos(Math.PI * d / (H + .5))); tab[p * H * 2 + i] = v; s += v; } for (let i = 0; i < H * 2; i++) tab[p * H * 2 + i] /= s; }
    for (let i = 0; i < n; i++) { const q = i * k, a = Math.floor(q), p = Math.round((q - a) * P) * H * 2; let s = 0; for (let j = 0; j < H * 2; j++) s += (x[a - H + 1 + j] || 0) * tab[p + j]; y[i] = s; } return y;
  }
  const BODY = `let V=null;onmessage=async e=>{const m=e.data;try{if(m.files){V=await loadVoice(async n=>m.files[n]);postMessage({id:m.id,r:1});return}
const t=performance.now(),x=to441(m.pcm,m.sr),L=singNotes(V.run(x),44100,Math.max((m.lev||-99)-10,loudness(x,44100)-18));postMessage({id:m.id,r:L.map(q=>({t:q.t,d:q.d,m:q.m,s:q.s,v:q.v})),lev:L.lev,ms:performance.now()-t})}catch(x){postMessage({id:m.id,e:String(x)})}};`;
  const send = (m, move) => new Promise(ok => { m.id = ++id; wait[m.id] = ok; w.postMessage(m, move); });
  const fail = () => { if (w) w.terminate(); w = null; up = Promise.resolve(false); for (const k in wait) { wait[k](null); delete wait[k]; } };
  const start = () => up || (up = (async () => { try {
    const names = ['voice.wasm', 'voice.fma.wasm', 'voice.bin'], [code, ...got] = await Promise.all([asset('voice.js').then(b => new TextDecoder().decode(b)), ...names.map(asset)]), files = {}; names.forEach((n, i) => files[n] = got[i]);
    const u = URL.createObjectURL(new Blob([code + '\n' + ENGINE() + '\n' + loudness + '\n' + to441 + '\n' + BODY], { type: 'text/javascript' })); w = new Worker(u); w.onerror = fail; w.onmessage = e => { const m = e.data, f = wait[m.id]; delete wait[m.id]; if (!f) return; if (m.e) { console.warn('singer', m.e); f(null); } else { if (m.r && m.r !== 1) { m.r.lev = m.lev; api.ms = m.ms; } f(m.r); } };
    if (!await send({ files }, got)) throw new Error('voice'); return true;
  } catch (e) { console.warn(e); fail(); return false; } })());
  const api = { ms: 0, start, get on() { return !!w; },
    async hear(pcm, sr, lev) { clearTimeout(rest); if (!await start()) return null; const r = await send({ pcm, sr, lev }, [pcm.buffer]); clearTimeout(rest); rest = setTimeout(() => { if (w && !Object.keys(wait).length) { w.terminate(); w = null; up = null; } }, 45e3); return r; } }; // notes [{t, d, m, s, v}] with .lev, or null
  return api;
})();
