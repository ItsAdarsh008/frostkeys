const BLANK = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><defs><linearGradient id="a" x2="0" y2="1"><stop stop-color="#6d9cc2"/><stop offset="1" stop-color="#eef5fa"/></linearGradient></defs><path fill="url(#a)" d="M0 0h60v60H0z"/><path d="M12 10h9v22h-9zM39 26h9v22h-9z" fill="#10233c" opacity=".8"/><path d="M25.500 18h9v22h-9z" fill="#fff" opacity=".85"/></svg>');
const show = (id, on = true) => $('#' + id).classList.toggle('on', on), artOf = s => s.artKey ? '/media/' + s.artKey : s.art || BLANK;
const setArt = (im, src) => { im.onerror = () => { im.onerror = null; im.src = BLANK; }; im.src = src || BLANK; };
let cur = null, toastT, busyTok = 0;
function toast(m) { const t = $('#toast'); t.textContent = m; show('toast'); clearTimeout(toastT); toastT = setTimeout(() => show('toast', false), 4200); }
const starRow = (n, el = document.createElement('div')) => { el.className = 'stars'; el.replaceChildren(...[1, 2, 3].map(i => { const x = document.createElement('i'); if (i <= n) x.className = 'y'; return x; })); return el; };
function sheet(id) { document.querySelectorAll('.sheet').forEach(s => s.classList.toggle('on', s.id === id)); show('dim', !!id); }
function item(s, cls, right) { const b = document.createElement('button'), im = document.createElement('img'), t = document.createElement('div'), n = document.createElement('b'), a = document.createElement('span'); b.className = cls; im.className = 'art'; im.alt = ''; setArt(im, artOf(s)); t.className = 'tx'; n.textContent = s.title; a.textContent = s.artist; t.append(n, a); b.append(im, t); if (right) b.append(right); return b; }
function renderList() {
  if (!songs.some(s => s.id === 'first-snow')) songs.push({ id: 'first-snow', title: 'First Snow', artist: 'Frostkeys', best: {} });
  $('#list').replaceChildren(...songs.map(s => { const m = Object.values(s.best || {}).sort((a, b) => b.score - a.score)[0]; let r = null; if (m) { r = document.createElement('div'); r.className = 'sc'; r.append(m.score.toLocaleString(), starRow(m.stars)); } const b = item(s, 'song glass', r); b.onclick = () => openSong(s); return b; }));
}
function openSong(s) { cur = s; $('#sn').textContent = s.title; $('#sp').textContent = s.artist; setArt($('#sa'), artOf(s)); $('#sx').style.display = s.id === 'first-snow' ? 'none' : ''; $('#swap').style.display = s.file ? 'none' : ''; segs(); sheet('song'); }
function segs() {
  document.querySelectorAll('#diff button').forEach(b => b.classList.toggle('on', b.dataset.v === settings.diff)); document.querySelectorAll('#lv button').forEach(b => b.classList.toggle('on', +b.dataset.v === settings.lives));
  [['s1', 'piano'], ['s2', 'vibrate']].forEach(([i, k]) => { show(i, settings[k]); $('#' + i).setAttribute('aria-checked', settings[k]); }); $('#off').value = settings.offset; $('#ov').textContent = settings.offset + ' ms';
  if (cur) { const b = (cur.best || {})[settings.diff], len = cur.len ? `${Math.floor(cur.len / 60)}:${String(Math.round(cur.len % 60)).padStart(2, '0')}` : ''; $('#sb').textContent = [cur.bpm && cur.bpm + ' BPM', len, b && 'Best ' + b.score.toLocaleString()].filter(Boolean).join('  ·  '); }
  kv.set('settings', settings);
}
function busy(title, art) { $('#bt').textContent = title; setArt($('#ba'), art); show('busy'); }
async function work(fn) { const tok = ++busyTok; try { await fn(() => { if (tok !== busyTok) throw new Error('cancelled'); }); } catch (e) { if (tok === busyTok && e.message !== 'cancelled') toast(/^(HTTP|java|Unable|failed|timeout|Unexpected|Cannot)/i.test(e.message) ? 'Couldn’t load that song' : e.message); } finally { if (tok === busyTok) show('busy', false); } }
async function addSong(c, alive, replaces) {
  const have = !replaces && !c.key && songs.find(s => norm(s.title) === norm(c.title) && norm(s.artist) === norm(c.artist)); if (have) return openSong(have);
  busy(c.title, c.art); const id = 's' + Date.now().toString(36), key = c.key || id + (/\.mp3|dzcdn/.test(c.preview) ? '.mp3' : '.m4a'); if (!c.key) await call('save', c.preview, key); alive();
  let artKey = ''; if (c.art) { try { artKey = id + '.jpg'; await call('save', c.art, artKey); } catch (e) { artKey = ''; } } alive();
  const s = { id, key, artKey, title: c.title, artist: c.artist || '', file: !!c.key, best: {} };
  try { const b = await loadAudio(s); if (b.duration > 900) throw new Error('Use a song under 15 minutes'); s.an = await chartFor(b); if (s.an.charts.easy.length < 4) throw new Error('No beat found in that audio'); } catch (e) { if (N) { N.del(key); if (artKey) N.del(artKey); } throw e; } alive();
  s.bpm = s.an.bpm; s.len = Math.round(s.an.z - s.an.a); kv.set('an-' + id, s.an); if (replaces) removeSong(replaces); songs.unshift(s); saveSongs(); renderList(); openSong(s);
}
function removeSong(s) { songs = songs.filter(x => x !== s); if (N) { N.del(s.key); if (s.artKey) N.del(s.artKey); N.kvDel('an-' + s.id); } saveSongs(); renderList(); }
function choose(list, title, replaces) { if (!list.length) throw new Error('No playable version of that song'); $('#ph').textContent = title; $('#pl').replaceChildren(...list.slice(0, 12).map(c => { const b = item({ ...c, artKey: '' }, 'res'); b.onclick = () => { sheet(); work(a => addSong(c, a, replaces)); }; return b; })); sheet('pick'); }
function add(text) {
  text = String(text || '').trim(); if (!text) return; const l = linkIn(text); sheet();
  work(async alive => {
    busy(l ? '' : text); if (!l) { const r = await lookup(text); alive(); return choose(r, text); }
    const w = await readLink(l); alive(); busy(w.title); let r = rank(await lookup((w.artist.split(',')[0] + ' ' + w.title).trim()), w); if (!r.length || r[0].s < .6) { r = rank([...r, ...await lookup(w.title)], w); } alive();
    const q = r[0]; if (q && q.s >= .6) await addSong(q, alive); else choose(r, w.title);
  });
}
function addFile(f) { sheet(); work(a => addSong({ title: (f.name || 'Audio').replace(/\.\w{2,4}$/, '').replace(/_/g, ' '), artist: '', key: f.key }, a)); }
function play(s = cur) {
  work(async alive => { audio(); ctx.resume(); if (!s.an) s.an = kv.get('an-' + s.id, null); if (!s.an || !bufs.has(s.id)) busy(s.title, artOf(s)); await new Promise(r => setTimeout(r, 30)); const b = await loadAudio(s); if (!s.an) { s.an = await chartFor(b); if (s.id !== 'first-snow') kv.set('an-' + s.id, s.an); } alive(); sheet(); ['home', 'result', 'paused'].forEach(v => show(v, false)); if (N) N.game(true); cur = s; startGame(s, b, settings.diff); $('#lives').style.display = settings.lives > 3 ? 'none' : ''; $('#lives').replaceChildren(...Array.from({ length: Math.min(3, settings.lives) }, () => document.createElement('i'))); hud(); show('hud'); });
}
function hud() { if (!G) return; $('#score').textContent = G.score.toLocaleString(); [...$('#lives').children].forEach((x, i) => x.className = i < G.lives ? '' : 'no'); }
function showResult() {
  show('hud', false); if (N) N.game(false); const s = G.song, o = (s.best = s.best || {})[G.diff], rec = G.score > (o ? o.score : 0); if (rec) s.best[G.diff] = { score: G.score, stars: Math.max(G.stars, o ? o.stars : 0) }; else if (o && G.stars > o.stars) o.stars = G.stars; saveSongs(); renderList();
  starRow(G.stars, $('#rs')); $('#rn').textContent = G.score.toLocaleString(); $('#nb').textContent = rec && o ? 'New best' : ''; $('#r1').textContent = G.best; const p = (a, b) => (b ? Math.round(100 * a / b) : 0) + '%'; $('#r2').textContent = p(G.hits, G.total); $('#r3').textContent = p(G.perfect, G.hits); G.hidden = true; show('result');
}
function pause() { if (!G || G.over || G.paused || !$('#hud').classList.contains('on')) return; G.paused = true; for (const k in G.held) release(k); ctx.suspend(); $('#pt').textContent = G.song.title; show('paused'); }
function resume() { if (!G || !G.paused || G.counting) return; show('paused', false); G.counting = true; const me = G, c = $('#count'); let n = 3; c.style.display = 'grid'; const tick = () => { if (G !== me || !me.counting) { c.style.display = 'none'; return; } if (n) { c.textContent = n--; setTimeout(tick, 550); } else { c.style.display = 'none'; me.counting = false; ctx.resume().then(() => { clockOff = null; me.paused = false; }); } }; tick(); }
function leave() { if (G) { stopMusic(); G.over = 1; G.counting = false; G = null; } if (ctx) ctx.resume(); if (N) N.game(false); ['hud', 'paused', 'result'].forEach(v => show(v, false)); show('home'); setPal(0); renderList(); }
$('#find').onsubmit = e => { e.preventDefault(); const v = $('#q').value; $('#q').blur(); $('#q').value = ''; add(v); };
$('#file').onclick = () => work(async () => { const r = await call('pick'); if (r) addFile(JSON.parse(r)); });
$('#cog').onclick = () => { cur = null; segs(); sheet('opts'); }; $('#dim').onclick = () => sheet();
$('#diff').onclick = e => { if (e.target.dataset.v) { settings.diff = e.target.dataset.v; segs(); } }; $('#lv').onclick = e => { if (e.target.dataset.v) { settings.lives = +e.target.dataset.v; segs(); } };
$('#s1').onclick = () => { settings.piano = !settings.piano; segs(); }; $('#s2').onclick = () => { settings.vibrate = !settings.vibrate; segs(); buzz(20); }; $('#off').oninput = e => { settings.offset = +e.target.value; segs(); };
$('#play').onclick = () => play(); $('#del').onclick = () => { removeSong(cur); sheet(); }; $('#swap').onclick = () => { const s = cur; sheet(); work(async a => { busy(s.title, artOf(s)); const r = await lookup((s.artist + ' ' + s.title).trim()); a(); choose(r, s.title, s); }); };
$('#pause').onclick = pause; $('#resume').onclick = resume; $('#restart').onclick = () => { const s = G.song; leave(); play(s); }; $('#again').onclick = () => play(G.song); $('#quit').onclick = $('#done').onclick = leave;
window.__back = () => { if ($('#busy').classList.contains('on')) { busyTok++; show('busy', false); return true; } if ($('#dim').classList.contains('on')) { sheet(); return true; } if ($('#result').classList.contains('on')) { leave(); return true; } if (G) { G.paused && !G.counting ? resume() : pause(); return true; } return false; };
window.__hide = () => { if (G && G.counting) { G.counting = false; show('paused'); } else pause(); };
window.__insets = (t, b) => { document.documentElement.style.setProperty('--top', t + 'px'); document.documentElement.style.setProperty('--bot', Math.max(12, b) + 'px'); };
window.__share = () => { const v = N && N.takeShare(); if (!v) return; const s = JSON.parse(v); if (G) leave(); s.key ? addFile(s) : add(s.text); };
document.addEventListener('visibilitychange', () => { if (document.hidden) __hide(); }); addEventListener('resize', resize);
resize(); renderList(); segs(); document.fonts.load('300 76px Urbanist'); requestAnimationFrame(frame); setTimeout(() => window.__share(), 60);
