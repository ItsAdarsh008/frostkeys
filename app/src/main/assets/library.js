// Link reading, song lookup, storage. All network goes through the native side, which only allows a short list of hosts.
const N = window.Native; let rid = 0; const waits = {};
window.__native = (id, ok, v) => { const w = waits[id]; delete waits[id]; if (w) ok ? w[0](v) : w[1](new Error(v || 'failed')); };
const call = (op, a, b) => new Promise((ok, no) => { if (!N) return no(new Error('Only available in the installed app')); const id = ++rid; waits[id] = [ok, no]; N.request(id, op, String(a || ''), String(b || '')); });
const getUrl = async u => JSON.parse(await call('get', u));
const kv = { get(k, d) { try { const v = N ? N.kvGet(k) : localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { const s = JSON.stringify(v); try { N ? N.kvPut(k, s) : localStorage.setItem(k, s); } catch (e) { } } };
const settings = Object.assign({ lives: 3, piano: true, vibrate: true, offset: 0, diff: 'normal' }, kv.get('settings', {}));
const buzz = ms => { if (settings.vibrate && N) N.buzz(ms); };
let songs = kv.get('songs', []);
const saveSongs = () => kv.set('songs', songs.map(({ an, ...s }) => s));
const norm = s => (s || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const bare = s => (s || '').replace(/[([][^)\]]*(official|video|audio|lyric|visuali[sz]er|remaster|hd|4k|mv|m\/v|explicit|clean|feat\.?|ft\.?|with|prod)[^)\]]*[)\]]/gi, ' ').replace(/\s[-|]\s*(official|lyric|remaster|visuali|\d{4} remaster).*$/i, ' ').replace(/\b(feat\.?|ft\.)\s.*$/i, ' ').replace(/\b(official (music )?(video|audio)|lyrics?( video)?)\b/gi, ' ').replace(/["“”]/g, ' ').replace(/\s+/g, ' ').trim();
const words = s => new Set(norm(s).split(' ').filter(Boolean));
const overlap = (a, b) => { const x = words(a), y = words(b); if (!x.size || !y.size) return 0; let n = 0; x.forEach(w => y.has(w) && n++); return 2 * n / (x.size + y.size); };
function linkIn(text) {
  const u = (String(text).match(/https?:\/\/[^\s"'<>]+/) || [])[0]; if (!u) return null; let p; try { p = new URL(u); } catch (e) { return null; }
  const h = p.hostname.replace(/^(www|m|music)\./, ''), sp = p.pathname.match(/\/(track|album|playlist|artist|episode)\/(\w+)/);
  if (h === 'open.spotify.com' && sp) return { kind: 'spotify', type: sp[1], id: sp[2] };
  if (h === 'spotify.link' || h === 'spotify.app.link') return { kind: 'short', url: p.href };
  if (h === 'youtu.be') return { kind: 'youtube', id: p.pathname.slice(1, 12) };
  if (h === 'youtube.com') { const id = p.searchParams.get('v') || (p.pathname.match(/\/(?:shorts|embed|live)\/([\w-]{11})/) || [])[1]; return id ? { kind: 'youtube', id } : { kind: 'other' }; }
  return { kind: 'other' };
}
function splitTitle(title, author) {
  const t = bare(title), who = (author || '').replace(/\s*-\s*Topic$/i, '').replace(/VEVO$/i, '').trim(), m = t.split(/\s+[-–—|]\s+/);
  if (m.length > 1 && !/ - Topic$/i.test(author || '')) { if (overlap(m[1], who) > .6 && overlap(m[0], who) < .3) return { title: m[0], artist: m[1] }; return { title: m[1], artist: m[0] }; } return { title: t, artist: who };
}
async function readLink(l) {
  if (l.kind === 'short') { const r = await getUrl(l.url), m = (r.url + ' ' + r.body).match(/open\.spotify\.com\/(?:intl-\w+\/)?(track|album|playlist)\/(\w+)/); if (!m) throw new Error('Couldn’t open that Spotify link'); l = { kind: 'spotify', type: m[1], id: m[2] }; }
  if (l.kind === 'spotify') {
    if (l.type !== 'track') throw new Error('Share a single song, not a' + (/^[aeiou]/.test(l.type) ? 'n ' : ' ') + l.type);
    let title = '', artist = '', dur = 0;
    try { const b = (await getUrl('https://open.spotify.com/embed/track/' + l.id)).body, doc = new DOMParser().parseFromString(b, 'text/html'), nd = doc.querySelector('#__NEXT_DATA__');
      if (nd) { const e = JSON.parse(nd.textContent).props.pageProps.state.data.entity; title = e.name || e.title; artist = (e.artists || []).map(a => a.name).join(', '); dur = (e.duration || 0) / 1000; }
      if (!title) { const m = doc.title.replace(/\s*\|\s*Spotify$/, '').match(/^(.*) - (.*)$/); if (m) { title = m[1]; artist = m[2]; } } } catch (e) { }
    if (!title) title = JSON.parse((await getUrl('https://open.spotify.com/oembed?url=' + encodeURIComponent('https://open.spotify.com/track/' + l.id))).body).title;
    return { title: bare(title), raw: title, artist, dur };
  }
  if (l.kind === 'youtube') { const j = JSON.parse((await getUrl('https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent('https://www.youtube.com/watch?v=' + l.id))).body); return { ...splitTitle(j.title, j.author_name), raw: j.title, dur: 0 }; }
  throw new Error('Use a Spotify or YouTube link');
}
async function lookup(q) { // [{title, artist, art, preview, dur}]
  const e = encodeURIComponent(q), cc = N ? N.country() : 'CA';
  const a = getUrl(`https://itunes.apple.com/search?media=music&entity=song&limit=15&country=${cc}&term=${e}`).then(r => JSON.parse(r.body).results.filter(x => x.previewUrl).map(x => ({ title: x.trackName, artist: x.artistName, art: (x.artworkUrl100 || '').replace('100x100', '400x400'), preview: x.previewUrl, dur: x.trackTimeMillis / 1000 })));
  const b = getUrl(`https://api.deezer.com/search?limit=15&q=${e}`).then(r => (JSON.parse(r.body).data || []).filter(x => x.preview).map(x => ({ title: x.title, artist: x.artist.name, art: x.album.cover_big, preview: x.preview, dur: x.duration })));
  const r = await Promise.allSettled([a, b]); if (r.every(x => x.status === 'rejected')) throw new Error('No connection'); return r.flatMap(x => x.status === 'fulfilled' ? x.value : []);
}
const odd = /\b(karaoke|tribute|cover|instrumental|live|remix|sped up|slowed|nightcore|8 bit|lullaby|made famous|acoustic)\b/i;
function rank(list, w) {
  const q = w.raw || w.title + ' ' + w.artist;
  return list.map((c, i) => { let s = .6 * Math.max(overlap(bare(c.title), w.title), w.artist ? 0 : overlap(c.title + ' ' + c.artist, w.title)) + (w.artist ? .4 * Math.max(overlap(c.artist, w.artist), [...words(c.artist)].every(x => words(w.artist).has(x)) ? 1 : 0) : .25); if (odd.test(c.title + ' ' + c.artist) && !odd.test(q)) s -= .3; if (w.dur) s -= Math.min(.2, Math.abs(c.dur - w.dur) / 60); return { ...c, s: s - i * .001 }; }).sort((a, b) => b.s - a.s);
}
function analyzeInWorker(pcm, sr) {
  return new Promise((ok, no) => { const u = URL.createObjectURL(new Blob([analyzeSong.toString() + ';onmessage=e=>{try{postMessage({r:analyzeSong(e.data[0],e.data[1])})}catch(x){postMessage({e:String(x)})}}'], { type: 'text/javascript' })), w = new Worker(u); w.onmessage = e => { w.terminate(); URL.revokeObjectURL(u); e.data.r ? ok(e.data.r) : no(new Error(e.data.e)); }; w.onerror = () => { w.terminate(); no(new Error('Couldn’t read that audio')); }; w.postMessage([pcm, sr], [pcm.buffer]); });
}
async function chartFor(buf) { // worker first, main thread if workers are unavailable
 const sr = 22050, o = new OfflineAudioContext(1, Math.ceil(buf.duration * sr), sr), s = o.createBufferSource(); s.buffer = buf; s.connect(o.destination); s.start(); const r = await o.startRendering(); const pcm = r.getChannelData(0); try { return await analyzeInWorker(new Float32Array(pcm), sr); } catch (e) { return analyzeSong(new Float32Array(pcm), sr); } }
const bufs = new Map();
async function loadAudio(song) {
  if (bufs.has(song.id)) return bufs.get(song.id); let b; audio();
  if (song.id === 'first-snow') b = firstSnow(); else { const r = await fetch('/media/' + song.key); if (!r.ok) throw new Error('Audio file is missing'); b = await ctx.decodeAudioData(await r.arrayBuffer()); }
  bufs.clear(); bufs.set(song.id, b); return b;
}
function firstSnow() { // original built-in piece, rendered once
  const sr = ctx.sampleRate, spb = 60 / 104, bars = 16, len = Math.ceil((bars * 4 + 3) * spb * sr), L = new Float32Array(len), R = new Float32Array(len), cache = {};
  const put = (b, m, v, pan = 0) => { const d = cache[m] || (cache[m] = pianoWave(m, sr, 2.4)), s = Math.floor((b * spb + .12) * sr); for (let i = 0; i < d.length && s + i < len; i++) { L[s + i] += d[i] * v * (1 - pan); R[s + i] += d[i] * v * (1 + pan); } };
  const ch = [[45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [48, 55, 60, 64, 67], [43, 50, 55, 59, 62], [45, 52, 57, 60, 64], [41, 48, 53, 57, 60], [50, 57, 62, 65, 69], [40, 47, 56, 59, 64]];
  const mel = [[0, 76], [1.5, 74], [2, 72], [3, 71], [4, 69], [5.5, 72], [6, 77], [7, 76], [8, 79], [9, 76], [9.5, 74], [10, 72], [11, 74], [12, 74], [13.5, 71], [14, 67], [16, 76], [17, 81], [17.5, 79], [18, 76], [19, 72], [20, 77], [21, 76], [21.5, 74], [22, 72], [23, 69], [24, 74], [25, 77], [25.5, 76], [26, 74], [27, 72], [28, 71], [29, 74], [30, 76], [31, 80]];
  for (let r = 0; r < 2; r++) { for (let k = 0; k < 8; k++) { const c = ch[k], b = (r * 8 + k) * 4; put(b, c[0], .2); put(b, c[0] - 12 < 28 ? c[0] : c[0] - 12, .1); [1, 2, 3, 4, 3, 2, 3, 2].forEach((n, i) => (r || i % 2 === 0) && put(b + i / 2, c[n], .055 + (i === 0) * .03, (i % 4 - 1.5) * .25)); } for (const [t, m] of mel) { put(r * 32 + t, m, .19, .08); if (r) put(r * 32 + t, m - 12, .07, -.1); } }
  const dl = Math.floor(spb * .75 * sr); for (let i = dl; i < len; i++) { const a = L[i - dl]; L[i] += R[i - dl] * .2; R[i] += a * .2; }
  const b = ctx.createBuffer(2, len, sr); b.copyToChannel(L, 0); b.copyToChannel(R, 1); return b;
}
