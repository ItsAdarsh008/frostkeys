#!/usr/bin/env python3
"""Float32 reference for the Spleeter 2stems port (JAX, CPU).

  python3 ref.py OUTDIR a.wav [b.wav ...]

For every song it writes, as float32 wav at 44.1 kHz:
  OUTDIR/<name>.voc.wav    vocals network alone: mixture STFT x sigmoid mask (what voice.js must reproduce)
  OUTDIR/<name>.both.wav   both networks: V^2 / (V^2 + A^2), Spleeter's own final mask
Weights come from weights.npz (made from the TF checkpoint by py/dump_ckpt.py).
"""
import os, sys, time
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
N, HOP, BINS, T = 4096, 1024, 1024, 512
OVER = 64                       # frames shared by neighbouring blocks (cross-faded in the middle)
FADE = 16                       # length of the cross-fade, in frames


# ---------------------------------------------------------------- the network
def load(which, path=None):
    """which = 0: vocals network, 1: accompaniment network"""
    z = np.load(path or os.path.join(HERE, 'weights.npz'))
    nm = lambda base, i: base if i == 0 else f'{base}_{i}'
    P = {}
    for i in range(7):
        k = nm('conv2d', 7 * which + i)
        P[f'c{i}'] = (z[k + '.kernel'], z[k + '.bias'])
    for i in range(6):
        k = nm('conv2d_transpose', 6 * which + i)
        P[f'u{i}'] = (z[k + '.kernel'], z[k + '.bias'])
    for i in range(12):
        k = nm('batch_normalization', 12 * which + i)
        P[f'b{i}'] = tuple(z[f'{k}.{s}'] for s in ('gamma', 'beta', 'moving_mean', 'moving_variance'))
    return P


def net(P, x, taps=None):
    """x: (1, T, 1024, 2) magnitudes -> (1, T, 1024, 2) sigmoid mask. T a multiple of 64."""
    import jax, jax.numpy as jnp
    from jax import lax
    dn = ('NHWC', 'HWIO', 'NHWC')

    def conv(x, p):             # 5x5, stride 2, TF 'same': 1 before, 2 after
        return lax.conv_general_dilated(x, p[0], (2, 2), ((1, 2), (1, 2)), dimension_numbers=dn) + p[1]

    def up(x, p):               # gradient of the conv above; TF kernel is (h, w, out, in)
        k = jnp.transpose(p[0][::-1, ::-1], (0, 1, 3, 2))
        return lax.conv_general_dilated(x, k, (1, 1), ((3, 2), (3, 2)), lhs_dilation=(2, 2), dimension_numbers=dn) + p[1]

    def bn(x, p):
        g, b, m, v = p
        return (x - m) * (g / jnp.sqrt(v + 1e-3)) + b

    lrelu = lambda x: jnp.where(x > 0, x, 0.2 * x)
    raw, h = [], x
    for i in range(6):
        c = conv(h, P[f'c{i}'])
        raw.append(c)
        h = lrelu(bn(c, P[f'b{i}']))
    if taps is not None: taps.extend(raw)
    u = bn(jax.nn.relu(up(raw[5], P['u0'])), P['b6'])
    if taps is not None: taps.append(u)
    for i in range(1, 6):
        u = bn(jax.nn.relu(up(jnp.concatenate([raw[5 - i], u], -1), P[f'u{i}'])), P[f'b{6 + i}'])
        if taps is not None: taps.append(u)
    k, b = P['c6']
    y = lax.conv_general_dilated(u, k, (1, 1), ((3, 3), (3, 3)), rhs_dilation=(2, 2), dimension_numbers=dn) + b
    if taps is not None: taps.append(y)
    return jax.nn.sigmoid(y)


_jit = None
def mono_mask(P, mag):
    """mag (T, 1024) -> mask (T, 1024): same input on both channels, outputs averaged"""
    global _jit
    import jax, jax.numpy as jnp
    if _jit is None: _jit = jax.jit(lambda P, x: net(P, x))
    x = jnp.asarray(np.repeat(mag[None, :, :, None], 2, -1), jnp.float32)
    return np.asarray(_jit(P, x))[0].mean(-1)


# ---------------------------------------------------------------- STFT, blocks, inverse
WIN = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(N) / N)


def stft(x):
    """Frame k covers samples (k-3)*1024 .. (k-3)*1024+4095; every sample is inside 4 frames."""
    K = (len(x) + HOP - 1) // HOP + 3
    p = np.concatenate([np.zeros(3 * HOP), x, np.zeros(K * HOP + N - 3 * HOP - len(x))])
    f = np.lib.stride_tricks.sliding_window_view(p, N)[::HOP][:K]
    return np.fft.rfft(f * WIN, axis=-1)


def istft(S, n):
    f = np.fft.irfft(S, N, axis=-1) * WIN / 1.5
    y = np.zeros(len(S) * HOP + N)
    for k in range(len(S)): y[k * HOP:k * HOP + N] += f[k]
    return y[3 * HOP:3 * HOP + n]


def starts(K, over=OVER):
    """First frame of each 512-frame block. The last one moves back, in steps of 64 (the net's own grid), so that it is not mostly silence"""
    s, h = [0], T - over
    while s[-1] + T < K: s.append(s[-1] + h)
    if len(s) > 1: s[-1] = -(-(K - T) // 64) * 64
    return s


def ramp(n, fade=FADE):
    """Weight of the later block over n shared frames: 0, then a short linear fade in the middle, then 1"""
    return np.clip((np.arange(n) + 0.5 - (n - fade) / 2) / fade, 0, 1)[:, None]


def song_mask(fn, mag, over=OVER, fade=FADE):
    """fn: list of functions (512, 1024) -> (512, 1024); returns one cross-faded output for each"""
    K = len(mag)
    out = [np.zeros((K, BINS)) for _ in fn]
    s = starts(K, over)
    for i, a in enumerate(s):
        x = np.zeros((T, BINS), np.float32)
        x[:max(0, min(T, K - a))] = mag[a:a + T]
        w = np.ones((T, 1))
        if i > 0: n = s[i - 1] + T - a; w[:n] *= ramp(n, fade)
        if i < len(s) - 1: n = a + T - s[i + 1]; w[T - n:] *= 1 - ramp(n, fade)
        for o, f in zip(out, fn):
            m = f(x) * w
            o[a:a + T] += m[:max(0, min(T, K - a))]
    return out


def separate(x, PV, PA=None, over=OVER, fade=FADE):
    """x: mono float in [-1, 1]. Returns (vocals-only-network vocals, both-network vocals or None)"""
    S = stft(np.asarray(x, np.float64))
    mag = np.abs(S[:, :BINS]).astype(np.float32)
    fn = [lambda m: mono_mask(PV, m)]
    if PA is not None: fn.append(lambda m: mono_mask(PA, m))
    M = song_mask(fn, mag, over, fade)

    def back(mask):
        Y = np.zeros_like(S)
        Y[:, :BINS] = S[:, :BINS] * mask
        return istft(Y, len(x)).astype(np.float32)

    voc = back(M[0])
    if PA is None: return voc, None
    v2, a2 = (M[0] * mag) ** 2, (M[1] * mag) ** 2
    return voc, back((v2 + 5e-11) / (v2 + a2 + 1e-10))


def main():
    import soundfile as sf
    out, songs = sys.argv[1], sys.argv[2:]
    os.makedirs(out, exist_ok=True)
    PV, PA = load(0), load(1)
    for p in songs:
        x, sr = sf.read(p, dtype='float32', always_2d=True)
        assert sr == 44100, sr
        x = x.mean(1)
        name = os.path.splitext(os.path.basename(p))[0]
        t = time.time()
        v, b = separate(x, PV, PA)
        for s, y in (('voc', v), ('both', b)): sf.write(f'{out}/{name}.{s}.wav', y, sr, subtype='FLOAT')
        db = lambda a: 10 * np.log10(np.mean(a.astype(np.float64) ** 2) + 1e-20)
        c = np.corrcoef(v, b)[0, 1]
        print(f'{name}: {len(x) / sr:.1f} s, mix {db(x):.1f} dB, vocals {db(v):.1f} dB (both nets {db(b):.1f} dB, corr {c:.4f}), took {time.time() - t:.1f} s', flush=True)


if __name__ == '__main__': main()
