// Isolates the singing voice of a song: the vocals network of Deezer's Spleeter "2stems" in WebAssembly.
// Network and weights: Copyright (c) 2019-present Deezer SA, MIT licence.
//
//   const voice = await loadVoice(name => fetch(name).then(r => r.arrayBuffer()))
//                 // asks for voice.bin and voice.fma.wasm (or voice.wasm, if the engine or getBytes does not have that one)
//   const vocals = voice.run(pcm, (done, ready, out) => ...)
//
// pcm: Float32Array, mono, 44100 Hz, any length. vocals: the same length, aligned to the sample.
// run() blocks its thread for a few seconds per song, so call it in a Web Worker.
// onProgress(done, ready, out): done 0..1; the first `ready` samples of `out` are final already.
//
// Or block by block, for a start before the end is done, or for several workers sharing one song:
//   voice.blocks(n)            how many blocks a song of n samples has (each about 10.4 s apart)
//   voice.block(pcm, i, out)   adds block i to out (Float32Array of pcm.length, zeros at first) and returns how many
//                              samples from the start are final once blocks 0..i are in. Any order gives the same result.
async function loadVoice(getBytes) {
  const HOP = 1024, T = 512, FADE = 16, STEP = T - 64, SPAN = (T - 1) * HOP + 4096
  const compile = async name => (await WebAssembly.instantiate(await getBytes(name), {})).instance.exports
  // voice.fma.wasm is the same program with fused multiply-add ("relaxed SIMD", Chrome 114 and later); voice.wasm runs anywhere with SIMD
  const fused = WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 19, 1, 17, 0, 65, 1, 253, 17, 65, 1, 253, 17, 65, 1, 253, 17, 253, 133, 2, 11]))
  const [data, x] = await Promise.all([getBytes('voice.bin'), fused ? compile('voice.fma.wasm').catch(() => compile('voice.wasm')) : compile('voice.wasm')])
  const p = x.alloc(data.byteLength + 16)
  if (p) new Uint8Array(x.memory.buffer).set(new Uint8Array(data), p)
  const bad = p ? x.init(p) : 2
  const pin = x.alloc(SPAN * 4), pout = x.alloc(SPAN * 4), pw = x.alloc(T * 4)
  if (bad || !pin || !pout || !pw) throw new Error(bad === 1 ? 'voice.bin is damaged' : 'voice: out of memory')
  const f32 = (at, n) => new Float32Array(x.memory.buffer, at, n)

  // Frame k of the song covers samples (k - 3) * 1024 .. + 4095, so every sample lies in four frames. A block is 512 frames.
  // Neighbours share 64 (the last one more: it ends with the song) and are cross-faded over the middle 16 of those, away
  // from the edges, where the net hears less of the music.
  const frames = n => Math.ceil(n / HOP) + 3
  const blocks = n => n > 0 ? Math.max(1, Math.ceil((frames(n) - T) / STEP) + 1) : 0
  const begin = (i, n) => i > 0 && i === blocks(n) - 1 ? Math.ceil((frames(n) - T) / 64) * 64 : i * STEP
  const fade = (k, shared) => Math.min(1, Math.max(0, (k + .5 - (shared - FADE) / 2) / FADE))

  function block(pcm, i, out) {
    const n = pcm.length, start = begin(i, n), next = i < blocks(n) - 1 ? begin(i + 1, n) : Infinity
    const before = i > 0 ? begin(i - 1, n) + T - start : 0, after = start + T - next       // frames shared with the neighbours
    const first = (start - 3) * HOP, from = Math.max(0, first), to = Math.min(n, first + SPAN)
    const a = f32(pin, SPAN), b = f32(pout, SPAN), w = f32(pw, T)
    a.fill(0); b.fill(0)
    a.set(pcm.subarray(from, to), from - first)
    for (let k = 0; k < T; k++) w[k] = (k < before ? fade(k, before) : 1) * (k >= T - after ? 1 - fade(k - T + after, after) : 1)
    x.analyse(pin)
    x.net()
    x.resynth(pout, pw)
    for (let s = from, j = from - first; s < to; s++, j++) out[s] += b[j]
    return next < Infinity ? (next + (after - FADE) / 2 - 3) * HOP : n
  }

  function run(pcm, onProgress) {
    const out = new Float32Array(pcm.length), count = blocks(pcm.length)
    for (let i = 0; i < count; i++) {
      const ready = block(pcm, i, out)
      if (onProgress) onProgress((i + 1) / count, ready, out)
    }
    return out
  }

  return { run, block, blocks, sampleRate: 44100, memory: x.memory }
}
globalThis.loadVoice = loadVoice
