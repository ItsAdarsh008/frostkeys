#!/usr/bin/env python3
"""weights.npz (official Spleeter 2stems checkpoint) -> voice.bin: vocals network only.

  python3 pack.py [voice.bin] [--float]     (--float also returns the exact weights, for tests)

Layout, little endian, no padding except where noted (every block is a multiple of 4 bytes):
  u32 magic 'VOC1'
  12 layers  c0..c5 (conv), u0..u5 (transposed conv), each:
      f32 scale[out], f32 bias[out], f32 gain[out], f32 offset[out]
      weights: c0 int16 [25 taps][16 out] (the two input channels already added up);
               others [out][in/4][25 taps][4 in] (taps of the transposed convs in reverse order), int8 for c3 c4 c5 u0 u1 u2, int16 for the small layers c1 c2 u3 u4 u5
  c6: f32 scale[2], f32 bias[2], int16 [16 taps][2 out]
conv: raw = scale * sum(w * x) + bias;  next layer sees leaky_relu(raw * gain + offset); the skip link sees raw
up:   raw = scale * sum(w * x) + bias;  next layer sees relu(raw) * gain + offset
"""
import os, sys
import numpy as np
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ref

INT8 = ('c3', 'c4', 'c5', 'u0', 'u1', 'u2')


def quant(K, bits, mean=None):
    """K [out, taps, in] -> integers and one scale per output (the one with the least squared error; a few outliers clip).
    With mean (mean input per channel in real music, from py/moments.py) some int8 weights are then rounded the other way, so that
    every 5x5 kernel keeps its sum and every output its mean. Free at run time, and 2 to 10 dB better, most in quiet passages."""
    m = 2 ** (bits - 1) - 1
    K = K.astype(np.float64)
    s0 = np.abs(K).max((1, 2)) / m + 1e-30
    if bits > 8: return np.round(K / s0[:, None, None]).astype(np.int16), s0
    be, s = np.full(len(K), np.inf), s0.copy()
    for f in np.linspace(.3, 1, 71):
        t = (s0 * f)[:, None, None]
        e = ((np.clip(np.round(K / t), -m, m) * t - K) ** 2).sum((1, 2))
        s = np.where(e < be, s0 * f, s); be = np.minimum(e, be)
    R = K / s[:, None, None]
    q = np.clip(np.round(R), -m, m)
    if mean is not None:
        free = np.abs(R) < m                             # clipped weights stay
        d = q - R                                        # error in steps
        n = np.round(d.sum(1)).astype(int)               # steps each kernel sum is off
        for sign in (1, -1):
            k = np.maximum(n * sign, 0)
            key = np.where(free & (d * sign > 0), d * sign, -1)
            order = np.argsort(-key, axis=1)             # largest errors of that sign first
            rank = np.empty_like(order)
            np.put_along_axis(rank, order, np.broadcast_to(np.arange(K.shape[1])[None, :, None], order.shape), 1)
            q -= sign * ((rank < k[:, None, :]) & (key > 0))
        d = q - R
        e = d.sum(1)
        loud = np.argsort(-np.abs(mean))[:64]
        for o in range(len(q)):                          # what is left of the output's mean: one more step for loud inputs, if it helps
            E = (e[o] * mean).sum()
            for i in loud:
                if abs(E) <= abs(mean[i]) / 2: continue
                sg = np.sign(E * mean[i])
                if abs(e[o, i] - sg) > .8: continue
                t = np.argmax(np.where(free[o, :, i], d[o, :, i] * sg, -9))
                if d[o, t, i] * sg > .1: q[o, t, i] -= sg; d[o, t, i] -= sg; e[o, i] -= sg; E -= sg * mean[i]
        q = np.clip(q, -m, m)
    return q.astype(np.int8), s


def build(P):
    """returns bytes, and the same network with rounded weights (for ref.net)"""
    out, Q = [np.frombuffer(b'VOC1', np.uint8)], dict(P)
    M = np.load(os.path.join(HERE, 'moments.npz'))
    f32 = lambda a: np.asarray(a, np.float32)
    def bn(k):
        g, b, m, v = P[k]
        gain = g / np.sqrt(v + 1e-3)
        return f32(gain), f32(b - m * gain)
    for k in [f'c{i}' for i in range(6)] + [f'u{i}' for i in range(6)]:
        W, b = P[k]                                  # conv (h, w, in, out); up (h, w, out, in)
        conv = k[0] == 'c'
        i = int(k[1])
        if not conv: W = W.transpose(0, 1, 3, 2)     # -> (h, w, in, out)
        nin, nout = W.shape[2:]
        A = W.transpose(3, 0, 1, 2)                  # out, h, w, in
        if k == 'c0': A = A.sum(-1, keepdims=True); nin = 1
        q, s = quant(A.reshape(nout, 25, nin), 8, M[k + '.m']) if k in INT8 else quant(A.reshape(nout, 25, nin), 16)
        R = (q * s[:, None, None]).reshape(nout, 5, 5, nin).transpose(1, 2, 3, 0).astype(np.float32)
        if k == 'c0': R = np.repeat(R / 2, 2, 2)
        Q[k] = (R if conv else R.transpose(0, 1, 3, 2), b)
        out += [f32(s), f32(b), *bn(f'b{i if conv else 6 + i}')]
        if not conv: q = q[:, ::-1]
        if k == 'c0': out.append(np.ascontiguousarray(q[:, :, 0].T))
        else: out.append(np.ascontiguousarray(q.reshape(nout, 25, nin // 4, 4).transpose(0, 2, 1, 3)))
    W, b = P['c6']                                   # 4, 4, 1, 2
    q, s = quant(W.reshape(16, 2).T[:, :, None], 16); q = q[:, :, 0]
    Q['c6'] = ((q * s[:, None]).T.reshape(4, 4, 1, 2).astype(np.float32), b)
    out += [f32(s), f32(b), np.ascontiguousarray(q.T)]
    return b''.join(a.tobytes() for a in out), Q


if __name__ == '__main__':
    data, _ = build(ref.load(0))
    path = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'voice.bin')
    open(path, 'wb').write(data)
    print(path, len(data), 'bytes')
