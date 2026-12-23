// voice.c - the vocals network of Deezer's Spleeter "2stems" with its STFT and inverse STFT, for WebAssembly SIMD.
// No imports, no libc, one thread. Network and weights: Copyright (c) 2019-present Deezer SA, MIT licence.
//
// How it is made fast
//   The network is a U-Net of 5x5 convolutions with stride 2. A stride-2 convolution is a sum of four ordinary
//   ones, over the odd / even rows and columns of the input, with 3 or 2 taps per direction. Each is done with
//   Winograd's F(4,3) in both directions, on tiles of 4x4 outputs: 121 products per 16 outputs instead of 400.
//   The transposed convolutions are the mirror image (one input transform, four output phases).
//   In the transformed domain every one of the 36 points is a plain matrix product, tiles x channels, done by
//   one register-blocked kernel (gemm): 2 tiles by 4 outputs.
//   The big layers keep their weights as int8 and transform them a few outputs at a time while running, which
//   costs about 4 % of the time and saves some 200 MB.
#include <wasm_simd128.h>
#include <stdint.h>
#include <stddef.h>

typedef v128_t V;
#define INL static inline __attribute__((always_inline))
#define NOI static __attribute__((noinline))
#define API(n) __attribute__((export_name(#n)))
#define LD(p) wasm_v128_load(p)
#define ST(p, v) wasm_v128_store(p, v)
#define ADD wasm_f32x4_add
#define SUB wasm_f32x4_sub
#define MUL wasm_f32x4_mul
#define SPL wasm_f32x4_splat
#define LDS(p) wasm_v128_load32_splat(p)
#define ZERO wasm_f32x4_const_splat(0.0f)
#ifdef __wasm_relaxed_simd__
#define MADD(a, b, c) wasm_f32x4_relaxed_madd(a, b, c)   // a * b + c, fused where the CPU can
#else
#define MADD(a, b, c) ADD(MUL(a, b), c)
#endif
#define MAX(a, b) wasm_f32x4_pmax(b, a)
#define HOLD(v) __asm__("" : "+r"(v))                    // no code; keeps the compiler from regrouping a kernel, which costs registers
// load from p + a fixed number of floats, with the offset inside the instruction (clang would add it separately)
#define LO(p, i) ({ V v_; __asm__("local.get %1\n\tv128.load %2:p2align=0\n\tlocal.set %0" : "=r"(v_) : "r"(p), "i"((i) * 4)); v_; })

enum { T = 512, F = 1024, N = 4096, HOP = 1024, SPAN = (T - 1) * HOP + N };

// ------------------------------------------------------------------------------------------------ memory
extern uint8_t __heap_base;
static uintptr_t top;
static int full;                                         // set when the browser refuses more memory

API(alloc) void *alloc(size_t n) {                       // bump allocator, 64-byte aligned, never freed; new pages are zero
  if (!top) top = (uintptr_t)&__heap_base;
  uintptr_t p = (top + 63) & ~(uintptr_t)63, end = p + n;
  size_t have = __builtin_wasm_memory_size(0) << 16;
  if (end > have && __builtin_wasm_memory_grow(0, (end - have + 65535) >> 16) == (size_t)-1) { full = 1; return 0; }
  top = end;
  return (void *)p;
}
INL float *fl(size_t n) { return alloc(n * 4); }

// ------------------------------------------------------------------------------------------------ layers
typedef struct {
  int ci, co, wide;                                      // channels in, out; wide: int16 weights instead of int8
  const float *scale, *bias, *gain, *off;
  const uint8_t *w;
  float *pre;                                            // transformed weights, for the small layers
} Layer;
static Layer cv[6], up[6];                               // c0..c5, u0..u5
static float w0[25 * 16], w6[16 * 2], b6[2];             // first and last layer, plain
static float *raw[6], *uo[5];                            // conv outputs before the batch norm (skip links); decoder outputs
static float *in0, *last, *act, *X, *Y, *W, *msk;        // padded input, padded one-channel output, scratch
static float *Sr, *Si;                                   // spectra, T x F
static float *zr, *zi, *tr, *ti, *wa, *ws, *tw[6];       // FFT buffers, windows, twiddles

// level l = size of the output of conv l: (256 >> l) x (512 >> l) x (16 << l), one row / column of zeros before, two after
#define LH(l) (256 >> (l))
#define LW(l) (512 >> (l))
#define LC(l) (16 << (l))
#define RS(l) ((LW(l) + 3) * LC(l))
#define AT0(p, l) ((p) + RS(l) + LC(l))                  // address of element (0, 0)
enum { IS = F + 8, LS = F + 16 };                        // row strides of in0 and last
enum { ODD = 16 };                                       // added to the distance between Winograd points: a power of two would put them all into the same cache sets
enum { MAXY = 4096, MAXW = 4096 };                       // room for one batch of results and of transformed weights, floats per point

// ------------------------------------------------------------------------------------------------ Winograd F(4,3), points 0 1 -1 2 -2 inf
#define BT5(d0, d1, d2, d3, d4, o0, o1, o2, o3, o4)                                             \
  V c_ = SUB(d4, d2), e_ = SUB(d3, d1), f_ = ADD(e_, e_);                                       \
  V a_ = SUB(d4, MUL(d2, four)), b_ = SUB(d3, MUL(d1, four));                                   \
  o0 = ADD(MUL(SUB(d0, d2), four), c_);                                                         \
  o1 = ADD(a_, b_); o2 = SUB(a_, b_); o3 = ADD(c_, f_); o4 = SUB(c_, f_);
#define BT6(d0, d1, d2, d3, d4, d5, o0, o1, o2, o3, o4, o5)                                     \
  BT5(d0, d1, d2, d3, d4, o0, o1, o2, o3, o4)                                                   \
  o5 = SUB(SUB(d5, d3), MUL(e_, four));

#define AT5(m0, m1, m2, m3, m4, y0, y1, y2, y3)                                                 \
  V s_ = ADD(m1, m2), d_ = SUB(m1, m2), t_ = ADD(m3, m4), u_ = SUB(m3, m4);                     \
  y0 = ADD(ADD(m0, s_), t_); y1 = ADD(d_, ADD(u_, u_));                                         \
  y2 = ADD(s_, MUL(t_, four)); y3 = ADD(d_, MUL(u_, eight));
#define AT6(m0, m1, m2, m3, m4, m5, y0, y1, y2, y3)                                             \
  AT5(m0, m1, m2, m3, m4, y0, y1, y2, y3) y3 = ADD(y3, m5);

// weights: whole-number versions; the factors 1/4, -1/6, 1/24 come back in as ptsc[]
#define GT5(f0, f1, g0, g1, g2, g3, g4)                                                         \
  V v_ = ADD(f1, f1); g0 = f0; g1 = ADD(f0, f1); g2 = SUB(f0, f1); g3 = ADD(f0, v_); g4 = SUB(f0, v_);
#define GT6(f0, f1, f2, g0, g1, g2, g3, g4, g5)                                                 \
  V s_ = ADD(f0, f2), u_ = ADD(f0, MUL(f2, four)), v_ = ADD(f1, f1);                            \
  g0 = f0; g1 = ADD(s_, f1); g2 = SUB(s_, f1); g3 = ADD(u_, v_); g4 = SUB(u_, v_); g5 = f2;
static const float pt1[6] = {1.f / 4, -1.f / 6, -1.f / 6, 1.f / 24, 1.f / 24, 1.f};

// Point (i, j), i, j = 0..5. Odd rows / columns have 3 taps and use all six points, even ones have 2 taps and
// vanish at infinity (5), so a point has 4, 2 or 1 phases: how many, and the place of phase (odd?, odd?) in the list
INL int phases(int i, int j) { return (i == 5 ? 1 : 2) * (j == 5 ? 1 : 2); }
INL int place(int j, int evenrow, int evencol) { return evenrow * (j == 5 ? 1 : 2) + evencol; }

// ------------------------------------------------------------------------------------------------ the kernel
// X [np][k4][2 tiles][4]   W [no][k4][4 outputs][4]   ->   Y [no][2 np tiles][4 outputs]
NOI void gemm(const float *restrict X, const float *restrict W, float *restrict Y, int k4, int np, int no, const float *sc, float ps, int more) {
  const V old = wasm_i32x4_splat(-more);                 // more = 1: add to Y
  for (int o = 0; o < no; o++) {
    V s = MUL(LD(sc + 4 * o), SPL(ps));
    const float *x = X;
    for (int p = 0; p < np; p++) {
      const float *w = W;
      V a0 = ZERO, a1 = ZERO, a2 = ZERO, a3 = ZERO, b0 = ZERO, b1 = ZERO, b2 = ZERO, b3 = ZERO;
      int n = k4;
      do {
#define STEP(i) {                                                                               \
        V p_ = LO(x, 8 * i), q_ = LO(x, 8 * i + 4), w_;                                         \
        w_ = LO(w, 16 * i);      a0 = MADD(p_, w_, a0); HOLD(a0); b0 = MADD(q_, w_, b0); HOLD(b0); \
        w_ = LO(w, 16 * i + 4);  a1 = MADD(p_, w_, a1); HOLD(a1); b1 = MADD(q_, w_, b1); HOLD(b1); \
        w_ = LO(w, 16 * i + 8);  a2 = MADD(p_, w_, a2); HOLD(a2); b2 = MADD(q_, w_, b2); HOLD(b2); \
        w_ = LO(w, 16 * i + 12); a3 = MADD(p_, w_, a3); HOLD(a3); b3 = MADD(q_, w_, b3); HOLD(b3); }
#ifdef __wasm_relaxed_simd__                              // recent engines only, and those keep to this order; older ones run out of registers
        STEP(0) STEP(1) STEP(2) STEP(3)
        x += 32; w += 64;
      } while (n -= 4);
#else
        STEP(0)
        x += 8; w += 16;
      } while (--n);
#endif
#define SUM4(a, b, c, d) ({                                                                     \
        V t_ = ADD(wasm_i32x4_shuffle(a, b, 0, 4, 1, 5), wasm_i32x4_shuffle(a, b, 2, 6, 3, 7)); \
        V u_ = ADD(wasm_i32x4_shuffle(c, d, 0, 4, 1, 5), wasm_i32x4_shuffle(c, d, 2, 6, 3, 7)); \
        ADD(wasm_i32x4_shuffle(t_, u_, 0, 1, 4, 5), wasm_i32x4_shuffle(t_, u_, 2, 3, 6, 7)); })
      ST(Y, MADD(SUM4(a0, a1, a2, a3), s, wasm_v128_and(LD(Y), old)));
      ST(Y + 4, MADD(SUM4(b0, b1, b2, b3), s, wasm_v128_and(LD(Y + 4), old)));
      Y += 8;
    }
    W += 16 * k4;
  }
}

// ------------------------------------------------------------------------------------------------ transforms
// One tile of a conv's input: 11 x 11 window -> 121 coefficients, for n4 * 4 channels. xs: floats between points
NOI void conv_in(const float *restrict src, int rs, int cs, int n4, float *restrict X, int xs, int pair, int lane) {
  const V four = SPL(4.f);
  float *b4 = X + pair * 32 * n4 + lane * 4, *b2 = X + pair * 16 * n4 + lane * 4, *b1 = X + pair * 8 * n4 + lane * 4;
  V t[11][11];
  for (int k = 0; k < n4; k++, src += 4, b4 += 8, b2 += 8, b1 += 8) {
    const float *p = src;
    for (int c = 0; c < 11; c++, p += cs) {
      const float *q = p;
      V d0 = LD(q); q += rs; V e0 = LD(q); q += rs; V d1 = LD(q); q += rs; V e1 = LD(q); q += rs;
      V d2 = LD(q); q += rs; V e2 = LD(q); q += rs; V d3 = LD(q); q += rs; V e3 = LD(q); q += rs;
      V d4 = LD(q); q += rs; V e4 = LD(q); q += rs; V d5 = LD(q);
      { BT6(d0, d1, d2, d3, d4, d5, t[0][c], t[1][c], t[2][c], t[3][c], t[4][c], t[5][c]) }
      { BT5(e0, e1, e2, e3, e4, t[6][c], t[7][c], t[8][c], t[9][c], t[10][c]) }
    }
    for (int i = 0; i < 6; i++) {                        // rows of odd phase
      V *r = t[i], g0, g1, g2, g3, g4, g5, h0, h1, h2, h3, h4;
      { BT6(r[0], r[2], r[4], r[6], r[8], r[10], g0, g1, g2, g3, g4, g5) }
      { BT5(r[1], r[3], r[5], r[7], r[9], h0, h1, h2, h3, h4) }
      float *o = (i < 5 ? b4 : b2) + 6 * i * xs, *e = o + 8 * n4;
      ST(o, g0); ST(e, h0); o += xs; e += xs; ST(o, g1); ST(e, h1); o += xs; e += xs;
      ST(o, g2); ST(e, h2); o += xs; e += xs; ST(o, g3); ST(e, h3); o += xs; e += xs;
      ST(o, g4); ST(e, h4);
      ST((i < 5 ? b2 : b1) + (6 * i + 5) * xs, g5);
    }
    for (int i = 0; i < 5; i++) {                        // rows of even phase
      V *r = t[6 + i], g0, g1, g2, g3, g4, g5, h0, h1, h2, h3, h4;
      { BT6(r[0], r[2], r[4], r[6], r[8], r[10], g0, g1, g2, g3, g4, g5) }
      { BT5(r[1], r[3], r[5], r[7], r[9], h0, h1, h2, h3, h4) }
      float *o = b4 + 6 * i * xs + 16 * n4, *e = o + 8 * n4;
      ST(o, g0); ST(e, h0); o += xs; e += xs; ST(o, g1); ST(e, h1); o += xs; e += xs;
      ST(o, g2); ST(e, h2); o += xs; e += xs; ST(o, g3); ST(e, h3); o += xs; e += xs;
      ST(o, g4); ST(e, h4);
      ST(b2 + (6 * i + 5) * xs + 8 * n4, g5);
    }
  }
}

// One tile of a conv's output: 36 points -> 4 x 4 outputs, plus bias. ys: floats between points, yo: between groups of 4 outputs
NOI void conv_out(const float *restrict Y, int ys, int yo, int n4, float *restrict dst, int rs, int cs, const float *bias) {
  const V four = SPL(4.f), eight = SPL(8.f);
  V t[4][6];
  for (int k = 0; k < n4; k++, Y += yo, dst += 4, bias += 4) {
    const float *p = Y;
    for (int j = 0; j < 6; j++, p += ys) {
      const float *q = p; int s = 6 * ys;
      V m0 = LD(q); q += s; V m1 = LD(q); q += s; V m2 = LD(q); q += s; V m3 = LD(q); q += s; V m4 = LD(q); q += s; V m5 = LD(q);
      AT6(m0, m1, m2, m3, m4, m5, t[0][j], t[1][j], t[2][j], t[3][j])
    }
    V b = LD(bias);
    float *d = dst;
    for (int a = 0; a < 4; a++, d += rs) {
      V *r = t[a], y0, y1, y2, y3;
      AT6(r[0], r[1], r[2], r[3], r[4], r[5], y0, y1, y2, y3)
      float *e = d;
      ST(e, ADD(y0, b)); e += cs; ST(e, ADD(y1, b)); e += cs; ST(e, ADD(y2, b)); e += cs; ST(e, ADD(y3, b));
    }
  }
}

// One tile of a transposed conv's input: 6 x 6 window -> 36 points. X already points at the right pair, lane and channel
NOI void up_in(const float *restrict src, int rs, int cs, int n4, float *restrict X, int xs) {
  const V four = SPL(4.f);
  V t[6][6];
  for (int k = 0; k < n4; k++, src += 4, X += 8) {
    const float *p = src;
    for (int c = 0; c < 6; c++, p += cs) {
      const float *q = p;
      V d0 = LD(q); q += rs; V d1 = LD(q); q += rs; V d2 = LD(q); q += rs; V d3 = LD(q); q += rs; V d4 = LD(q); q += rs; V d5 = LD(q);
      BT6(d0, d1, d2, d3, d4, d5, t[0][c], t[1][c], t[2][c], t[3][c], t[4][c], t[5][c])
    }
    float *o = X;
    for (int i = 0; i < 6; i++) {
      V *r = t[i], g0, g1, g2, g3, g4, g5;
      BT6(r[0], r[1], r[2], r[3], r[4], r[5], g0, g1, g2, g3, g4, g5)
      ST(o, g0); o += xs; ST(o, g1); o += xs; ST(o, g2); o += xs; ST(o, g3); o += xs; ST(o, g4); o += xs; ST(o, g5); o += xs;
    }
  }
}

// One tile of a transposed conv's output: four phases of 4 x 4 -> 8 x 8, then relu and batch norm
NOI void up_out(const float *restrict Y, int ys, int yo, int n4, float *restrict dst, int rs, int cs, const float *bias, const float *gain, const float *off) {
  const V four = SPL(4.f), eight = SPL(8.f), zero = ZERO;
  V t[4][6];
  int ph = n4 * yo;                                      // floats between phases
  for (int k = 0; k < n4; k++, Y += yo, dst += 4) {
    V b = LD(bias + 4 * k), g = LD(gain + 4 * k), h = LD(off + 4 * k);
    for (int f = 0; f < 4; f++) {
      int er = f >> 1, ec = f & 1;                       // even output row, even output column
      for (int j = 0; j < 6 - ec; j++) {
        const float *q = Y + j * ys + place(j, er, ec) * ph; int s = 6 * ys;
        V m0 = LD(q); q += s; V m1 = LD(q); q += s; V m2 = LD(q); q += s; V m3 = LD(q); q += s; V m4 = LD(q);
        AT5(m0, m1, m2, m3, m4, t[0][j], t[1][j], t[2][j], t[3][j])
        if (!er) t[3][j] = ADD(t[3][j], LD(Y + (30 + j) * ys + place(j, 0, ec) * ph));
      }
      float *d = dst + (er ? 0 : rs) + (ec ? 0 : cs);
      for (int a = 0; a < 4; a++, d += 2 * rs) {
        V *r = t[a], y0, y1, y2, y3;
        AT5(r[0], r[1], r[2], r[3], r[4], y0, y1, y2, y3)
        if (!ec) y3 = ADD(y3, r[5]);
        float *e = d; int s = 2 * cs;
#define RB(y) ADD(MUL(MAX(ADD(y, b), zero), g), h)
        ST(e, RB(y0)); e += s; ST(e, RB(y1)); e += s; ST(e, RB(y2)); e += s; ST(e, RB(y3));
      }
    }
  }
}

// Weights of n4 * 4 outputs, k4 * 4 inputs -> transformed. q: [out][k4][25 taps][4 in], out .. out + 1 are st bytes apart.
// b4, b2, b1: where points with 4, 2, 1 phases go; ps: floats between phases, pe: the same for points (i, inf)
NOI void weights4(const uint8_t *restrict q, size_t st, int wide, int k4, float *b4, float *b2, float *b1, int ps, int pe, int ws, int lanes) {
  const V four = SPL(4.f);
  V f[26], t[11][5];
  for (int k = 0; k < k4; k++, q += wide ? 200 : 100, b4 += 16, b2 += 16, b1 += 16)
    for (int o = 0; o < lanes; o++) {                    // four outputs in a row fill whole cache lines
      const uint8_t *p = q + o * st;
      if (wide) for (int i = 0; i < 25; i++, p += 8) f[i] = wasm_f32x4_convert_i32x4(wasm_i32x4_load16x4(p));
      else for (int i = 0; i < 26; i += 2, p += 8) {
        V v = wasm_i16x8_load8x8(p);
        f[i] = wasm_f32x4_convert_i32x4(wasm_i32x4_extend_low_i16x8(v));
        f[i + 1] = wasm_f32x4_convert_i32x4(wasm_i32x4_extend_high_i16x8(v));
      }
      for (int c = 0; c < 5; c++) {
        V *a = f + c;
        { GT6(a[0], a[10], a[20], t[0][c], t[1][c], t[2][c], t[3][c], t[4][c], t[5][c]) }
        { GT5(a[5], a[15], t[6][c], t[7][c], t[8][c], t[9][c], t[10][c]) }
      }
      float *d = b4 + 4 * o, *d2 = b2 + 4 * o + 5 * ws;
      for (int i = 0; i < 11; i++) {
        V *a = t[i], g0, g1, g2, g3, g4, g5, h0, h1, h2, h3, h4;
        { GT6(a[0], a[2], a[4], g0, g1, g2, g3, g4, g5) }
        { GT5(a[1], a[3], h0, h1, h2, h3, h4) }
        float *x = d, *y;
        if (i == 5) { x = b2 + 4 * o + 30 * ws; d2 = b1 + 4 * o + 35 * ws; d = b4 + 4 * o + 2 * ps - 6 * ws; }
        y = x + ps;
        ST(x, g0); ST(y, h0); x += ws; y += ws; ST(x, g1); ST(y, h1); x += ws; y += ws;
        ST(x, g2); ST(y, h2); x += ws; y += ws; ST(x, g3); ST(y, h3); x += ws; y += ws;
        ST(x, g4); ST(y, h4); ST(d2, g5);
        d += 6 * ws; d2 = i == 5 ? b2 + 4 * o + pe + 5 * ws : d2 + 6 * ws;
      }
    }
}
// tran: transposed conv, whose phases are outputs; otherwise they are inputs. Outputs o0 .. + n - 1, inputs i0 .. + ni - 1
static void weights(const Layer *L, int tran, int o0, int n, int i0, int ni, float *W, int ws) {
  int k4 = ni >> 2, b = 16 * k4, tap = L->wide ? 50 : 25;
  size_t st = (size_t)L->ci * tap;
  if (L->co == 1) { weights4(L->w, 0, 1, k4, W, W, W, 4, 8, ws, 1); return; }
  for (int o = 0; o < n; o += 4) {
    const uint8_t *q = L->w + (o0 + o) * st + i0 * tap;
    int i = o >> 2, ps = tran ? (n >> 2) * b : b;
    weights4(q, st, L->wide, k4, W + i * b * (tran ? 1 : 4), W + i * b * (tran ? 1 : 2), W + i * b, ps, ps, ws, 4);
  }
}

// ------------------------------------------------------------------------------------------------ layers
// raw conv output -> batch norm -> leaky relu, n pixels of a row
NOI void norm_row(const float *restrict src, float *restrict dst, int n, int c, const float *gain, const float *off) {
  const V slope = SPL(.2f);
  for (int i = 0; i < n; i++, src += c, dst += c)
    for (int k = 0; k < c; k += 4) {
      V v = ADD(MUL(LD(src + k), LD(gain + k)), LD(off + k));
      ST(dst + k, MAX(v, MUL(v, slope)));
    }
}

INL void clear(float *p, size_t n) { __builtin_memset(p, 0, n * 4); }
INL void move(float *d, const float *s, size_t n) { __builtin_memmove(d, s, n * 4); }

// conv l = 1..5: rows: tile rows per pass, nt: tiles per matrix product, oc: outputs and kb: inputs per batch of weights
NOI void conv(int l, int rows, int nt, int oc, int kb) {
  const Layer *L = &cv[l], *P = &cv[l - 1];
  int ci = L->ci, co = L->co, H = LH(l - 1), Wd = LW(l - 1), rs = RS(l - 1), TR = LH(l) >> 2, TC = LW(l) >> 2;
  int xs = nt * kb * 4 + ODD, ys = nt * oc + ODD, wst = oc * kb * 4 + ODD;
  const float *src = AT0(raw[l - 1], l - 1);
  float *dst = AT0(raw[l], l);
  clear(act, (size_t)(8 * rows + 3) * rs);
  for (int r0 = 0; r0 < TR; r0 += rows) {
    int first = 8 * r0 - 1, from = r0 ? 3 : 1;           // act row i = input row first + i
    if (r0) move(act, act + 8 * rows * rs, 3 * rs);
    for (int i = from; i < 8 * rows + 3; i++) {
      if (first + i < H) norm_row(src + (first + i) * rs, act + i * rs + ci, Wd, ci, P->gain, P->off);
      else clear(act + i * rs, rs);
    }
    for (int t0 = 0; t0 < rows * TC; t0 += nt) {
      for (int b = 0; b < ci; b += kb)
        for (int t = 0; t < nt; t++) {
          int r = (t0 + t) / TC, c = (t0 + t) % TC;
          conv_in(act + 8 * r * rs + 8 * c * ci + b, rs, ci, kb >> 2, X + b / kb * 36 * xs, xs, t >> 1, t & 1);
        }
      for (int o = 0; o < co; o += oc) {
        for (int b = 0; b < ci; b += kb) {
          const float *w = L->pre, *x = X + b / kb * 36 * xs;
          if (!w) { weights(L, 0, o, oc, b, kb, W, wst); w = W; }
          for (int p = 0; p < 36; p++)
            gemm(x + p * xs, w + p * wst, Y + p * ys, (kb >> 2) * phases(p / 6, p % 6), nt >> 1, oc >> 2, L->scale + o, pt1[p / 6] * pt1[p % 6], b > 0);
        }
        for (int t = 0; t < nt; t++) {
          int r = r0 + (t0 + t) / TC, c = (t0 + t) % TC;
          conv_out(Y + 4 * t, ys, 4 * nt, oc >> 2, dst + 4 * r * RS(l) + 4 * c * co + o, RS(l), co, L->bias + o);
        }
      }
    }
  }
}

// transposed conv i = 0..4: input raw[5 - i] and, from the second on, uo[i - 1]
NOI void tconv(int i, int nt, int oc, int kb) {
  const Layer *L = &up[i];
  int l = 5 - i, cl = LC(l), ci = L->ci, co = L->co, k4 = kb >> 2, TR = LH(l) >> 2, TC = LW(l) >> 2, rs = RS(l), o4 = oc >> 2;
  int xs = nt * kb + ODD, ys = nt * oc * 4 + ODD, wst = oc * 4 * kb + ODD;
  float *dst = AT0(uo[i], l - 1);
  for (int t0 = 0; t0 < TR * TC; t0 += nt) {
    for (int b = 0; b < ci; b += kb) {
      int half = kb > cl ? cl : kb;                      // a batch may hold channels of both sources
      for (int h = b; h < b + kb; h += half) {
        const float *s = (h < cl ? AT0(raw[l], l) + h : AT0(uo[i - 1], l) + h - cl) - rs - cl;
        for (int t = 0; t < nt; t++) {
          int r = (t0 + t) / TC, c = (t0 + t) % TC;
          up_in(s + 4 * r * rs + 4 * c * cl, rs, cl, half >> 2, X + b / kb * 36 * xs + (t >> 1) * 8 * k4 + (t & 1) * 4 + (h - b) * 2, xs);
        }
      }
    }
    for (int o = 0; o < co; o += oc) {
      for (int b = 0; b < ci; b += kb) {
        const float *w = L->pre, *x = X + b / kb * 36 * xs;
        if (!w) { weights(L, 1, o, oc, b, kb, W, wst); w = W; }
        for (int p = 0; p < 36; p++)
          for (int f = 0; f < phases(p / 6, p % 6); f++)
            gemm(x + p * xs, w + p * wst + f * o4 * k4 * 16, Y + p * ys + f * o4 * nt * 4, k4, nt >> 1, o4, L->scale + o, pt1[p / 6] * pt1[p % 6], b > 0);
      }
      for (int t = 0; t < nt; t++) {
        int r = (t0 + t) / TC, c = (t0 + t) % TC;
        up_out(Y + 4 * t, ys, 4 * nt, o4, dst + 8 * r * RS(l - 1) + 8 * c * co + o, RS(l - 1), co, L->bias + o, L->gain + o, L->off + o);
      }
    }
  }
}

// last transposed conv: one output channel, so its four phases sit in the four lanes
NOI void u5_out(const float *restrict Y, int ys, float *restrict dst, float bias, float gain, float off) {
  const V four = SPL(4.f), eight = SPL(8.f), zero = ZERO, b = SPL(bias), g = SPL(gain), h = SPL(off);
  V t[4][6];
  const float *p = Y;
  for (int j = 0; j < 6; j++, p += ys) {
    const float *q = p; int s = 6 * ys;
    V m0 = LD(q); q += s; V m1 = LD(q); q += s; V m2 = LD(q); q += s; V m3 = LD(q); q += s; V m4 = LD(q); q += s; V m5 = LD(q);
    AT6(m0, m1, m2, m3, m4, m5, t[0][j], t[1][j], t[2][j], t[3][j])
  }
  for (int a = 0; a < 4; a++, dst += 2 * LS) {
    V *r = t[a], y0, y1, y2, y3;
    AT6(r[0], r[1], r[2], r[3], r[4], r[5], y0, y1, y2, y3)
    y0 = RB(y0); y1 = RB(y1); y2 = RB(y2); y3 = RB(y3);  // lanes: odd-odd, odd-even, even-odd, even-even
    ST(dst, wasm_i32x4_shuffle(y0, y1, 3, 2, 7, 6)); ST(dst + 4, wasm_i32x4_shuffle(y2, y3, 3, 2, 7, 6));
    ST(dst + LS, wasm_i32x4_shuffle(y0, y1, 1, 0, 5, 4)); ST(dst + LS + 4, wasm_i32x4_shuffle(y2, y3, 1, 0, 5, 4));
  }
}

NOI void tconv5(int nt) {
  const Layer *L = &up[5];
  int k4 = L->ci >> 2, cl = LC(0), rs = RS(0), xs = nt * L->ci + ODD, ys = nt * 4 + ODD, TC = LW(0) >> 2, all = TC * (LH(0) >> 2);
  const float *s0 = AT0(raw[0], 0) - rs - cl, *s1 = AT0(uo[4], 0) - rs - cl;
  float sc[4] = {L->scale[0], L->scale[0], L->scale[0], L->scale[0]};
  for (int t0 = 0; t0 < all; t0 += nt) {
    for (int t = 0; t < nt; t++) {
      int r = (t0 + t) / TC, c = (t0 + t) % TC, at = 4 * r * rs + 4 * c * cl;
      float *x = X + (t >> 1) * 8 * k4 + (t & 1) * 4;
      up_in(s0 + at, rs, cl, cl >> 2, x, xs);
      up_in(s1 + at, rs, cl, cl >> 2, x + 2 * cl, xs);
    }
    for (int p = 0; p < 36; p++) gemm(X + p * xs, L->pre + p * (4 * L->ci + ODD), Y + p * ys, k4, nt >> 1, 1, sc, pt1[p / 6] * pt1[p % 6], 0);
    for (int t = 0; t < nt; t++) {
      int r = (t0 + t) / TC, c = (t0 + t) % TC;
      u5_out(Y + 4 * t, ys, last + (8 * r + 3) * LS + 8 * c + 3, L->bias[0], L->gain[0], L->off[0]);
    }
  }
}

// first conv, one input channel, 16 outputs: direct, two outputs positions at a time. x: element (2i - 1, -1)
NOI void conv0_row(const float *restrict x, float *restrict dst, const float *restrict bias) {
  V c0 = LD(bias), c1 = LD(bias + 4), c2 = LD(bias + 8), c3 = LD(bias + 12);
  for (int j = 0; j < LW(0); j += 2, x += 4, dst += 32) {
    V a0 = c0, a1 = c1, a2 = c2, a3 = c3, b0 = c0, b1 = c1, b2 = c2, b3 = c3;
    const float *w = w0, *p = x;
    for (int r = 0; r < 5; r++, p += IS, w += 80) {
#define TAP(i) {                                                                                \
      V p_ = LDS(p + i), q_ = LDS(p + i + 2), w_;                                               \
      w_ = LD(w + 16 * i);      a0 = MADD(p_, w_, a0); b0 = MADD(q_, w_, b0);                   \
      w_ = LD(w + 16 * i + 4);  a1 = MADD(p_, w_, a1); b1 = MADD(q_, w_, b1);                   \
      w_ = LD(w + 16 * i + 8);  a2 = MADD(p_, w_, a2); b2 = MADD(q_, w_, b2);                   \
      w_ = LD(w + 16 * i + 12); a3 = MADD(p_, w_, a3); b3 = MADD(q_, w_, b3); }
      TAP(0) TAP(1) TAP(2) TAP(3) TAP(4)
    }
    ST(dst, a0); ST(dst + 4, a1); ST(dst + 8, a2); ST(dst + 12, a3);
    ST(dst + 16, b0); ST(dst + 20, b1); ST(dst + 24, b2); ST(dst + 28, b3);
  }
}

INL V vexp(V x) {                                        // |x| <= 40, relative error about 2e-7
  V m = SPL(12582912.f), t = ADD(MUL(x, SPL(1.44269504f)), m), n = SUB(t, m);
  V r = SUB(SUB(x, MUL(n, SPL(.693359375f))), MUL(n, SPL(-2.12194440e-4f)));
  V p = ADD(MUL(r, SPL(1.9875691500e-4f)), SPL(1.3981999507e-3f));
  p = ADD(MUL(p, r), SPL(8.3334519073e-3f)); p = ADD(MUL(p, r), SPL(4.1665795894e-2f));
  p = ADD(MUL(p, r), SPL(1.6666665459e-1f)); p = ADD(MUL(p, r), SPL(5.0000001201e-1f));
  p = ADD(MUL(p, r), SPL(1.f)); p = ADD(MUL(p, r), SPL(1.f));
  return wasm_i32x4_add(p, wasm_i32x4_shl(t, 23));
}

// last conv: 4 x 4 taps two apart, two outputs, sigmoid; the mask is their mean. p: element (r - 3, -3)
NOI void mask_row(const float *restrict p, float *restrict out) {
  V lim = SPL(30.f), one = SPL(1.f), two = SPL(2.f);
  for (int c = 0; c < F; c += 4, p += 4) {
    V a = SPL(b6[0]), b = SPL(b6[1]);
    const float *q = p, *w = w6;
    for (int i = 0; i < 4; i++, q += 2 * LS, w += 8) {
      V v = LD(q); a = MADD(v, LDS(w), a); b = MADD(v, LDS(w + 1), b);
      v = LD(q + 2); a = MADD(v, LDS(w + 2), a); b = MADD(v, LDS(w + 3), b);
      v = LD(q + 4); a = MADD(v, LDS(w + 4), a); b = MADD(v, LDS(w + 5), b);
      v = LD(q + 6); a = MADD(v, LDS(w + 6), a); b = MADD(v, LDS(w + 7), b);
    }
    // 1 / (1 + e^-a) + 1 / (1 + e^-b), over two
    V x = vexp(wasm_f32x4_neg(wasm_f32x4_pmax(wasm_f32x4_neg(lim), wasm_f32x4_pmin(lim, a))));
    V y = vexp(wasm_f32x4_neg(wasm_f32x4_pmax(wasm_f32x4_neg(lim), wasm_f32x4_pmin(lim, b))));
    V d = MUL(ADD(one, x), ADD(one, y));
    ST(out + c, wasm_f32x4_div(ADD(ADD(x, y), two), MUL(two, d)));
  }
}

// ------------------------------------------------------------------------------------------------ FFT of 4096 complex numbers, radix 4 Stockham
static double sine(double x) {                           // |x| <= 2 pi
  const double pi = 3.14159265358979323846;
  if (x > pi) x -= 2 * pi;
  if (x < -pi) x += 2 * pi;
  if (x > pi / 2) x = pi - x;
  if (x < -pi / 2) x = -pi - x;
  double t = x, s = x;
  for (int k = 1; k < 14; k++) { t *= -x * x / ((2 * k) * (2 * k + 1)); s += t; }
  return s;
}

#define BFLY(ar, ai, br, bi, cr, ci, dr, di)                                                    \
  V pr = ADD(ar, cr), pi_ = ADD(ai, ci), mr = SUB(ar, cr), mi = SUB(ai, ci);                    \
  V qr = ADD(br, dr), qi = ADD(bi, di), nr = SUB(br, dr), ni = SUB(bi, di);                     \
  V y0r = ADD(pr, qr), y0i = ADD(pi_, qi), y2r = SUB(pr, qr), y2i = SUB(pi_, qi);               \
  V y1r = ADD(mr, ni), y1i = SUB(mi, nr), y3r = SUB(mr, ni), y3i = ADD(mi, nr);
#define CR(a, b, wr, wi) SUB(MUL(a, wr), MUL(b, wi))
#define CI(a, b, wr, wi) ADD(MUL(a, wi), MUL(b, wr))

NOI void fft_first(const float *restrict xr, const float *restrict xi, float *restrict yr, float *restrict yi, const float *restrict w) {
  enum { M = N / 4 };
  for (int p = 0; p < M; p += 4, xr += 4, xi += 4, w += 4, yr += 16, yi += 16) {
    BFLY(LD(xr), LD(xi), LD(xr + M), LD(xi + M), LD(xr + 2 * M), LD(xi + 2 * M), LD(xr + 3 * M), LD(xi + 3 * M))
    V a = LD(w), b = LD(w + M), z1r = CR(y1r, y1i, a, b), z1i = CI(y1r, y1i, a, b);
    a = LD(w + 2 * M); b = LD(w + 3 * M); V z2r = CR(y2r, y2i, a, b), z2i = CI(y2r, y2i, a, b);
    a = LD(w + 4 * M); b = LD(w + 5 * M); V z3r = CR(y3r, y3i, a, b), z3i = CI(y3r, y3i, a, b);
#define FLIP(o, a, b, c, d) {                                                                   \
    V e = wasm_i32x4_shuffle(a, b, 0, 4, 1, 5), f = wasm_i32x4_shuffle(a, b, 2, 6, 3, 7);       \
    V g = wasm_i32x4_shuffle(c, d, 0, 4, 1, 5), h = wasm_i32x4_shuffle(c, d, 2, 6, 3, 7);       \
    ST(o, wasm_i32x4_shuffle(e, g, 0, 1, 4, 5)); ST(o + 4, wasm_i32x4_shuffle(e, g, 2, 3, 6, 7)); \
    ST(o + 8, wasm_i32x4_shuffle(f, h, 0, 1, 4, 5)); ST(o + 12, wasm_i32x4_shuffle(f, h, 2, 3, 6, 7)); }
    FLIP(yr, y0r, z1r, z2r, z3r)
    FLIP(yi, y0i, z1i, z2i, z3i)
  }
}

NOI void fft_pass(const float *restrict xr, const float *restrict xi, float *restrict yr, float *restrict yi, const float *restrict w, int m, int s) {
  enum { M = N / 4 };
  for (int p = 0; p < m; p++, yr += 3 * s, yi += 3 * s) {
    V ar = LDS(w + p), ai = LDS(w + m + p), br = LDS(w + 2 * m + p), bi = LDS(w + 3 * m + p), cr = LDS(w + 4 * m + p), ci = LDS(w + 5 * m + p);
    for (int q = 0; q < s; q += 4, xr += 4, xi += 4, yr += 4, yi += 4) {
      BFLY(LD(xr), LD(xi), LD(xr + M), LD(xi + M), LD(xr + 2 * M), LD(xi + 2 * M), LD(xr + 3 * M), LD(xi + 3 * M))
      ST(yr, y0r); ST(yi, y0i);
      ST(yr + s, CR(y1r, y1i, ar, ai)); ST(yi + s, CI(y1r, y1i, ar, ai));
      ST(yr + 2 * s, CR(y2r, y2i, br, bi)); ST(yi + 2 * s, CI(y2r, y2i, br, bi));
      ST(yr + 3 * s, CR(y3r, y3i, cr, ci)); ST(yi + 3 * s, CI(y3r, y3i, cr, ci));
    }
  }
}

static void fft(float *xr, float *xi) {                  // in place (uses tr, ti); swap the arguments for the inverse
  fft_first(xr, xi, tr, ti, tw[0]);
  fft_pass(tr, ti, xr, xi, tw[1], 256, 4);
  fft_pass(xr, xi, tr, ti, tw[2], 64, 16);
  fft_pass(tr, ti, xr, xi, tw[3], 16, 64);
  fft_pass(xr, xi, tr, ti, tw[4], 4, 256);
  fft_pass(tr, ti, xr, xi, tw[5], 1, 1024);
}

NOI void window2(const float *restrict a, float *restrict re, float *restrict im) {
  for (int i = 0; i < N; i += 4) { V w = LD(wa + i); ST(re + i, MUL(LD(a + i), w)); ST(im + i, MUL(LD(a + HOP + i), w)); }
}
#define REV(v) wasm_i32x4_shuffle(v, v, 3, 2, 1, 0)
// spectrum of a + i b -> spectra of a and b, bins 0..1023, and their magnitudes
NOI void split2(const float *restrict re, const float *restrict im, float *restrict sr, float *restrict si, float *restrict ma, float *restrict mb) {
  V h = SPL(.5f);
  for (int k = 0; k < F; k += 4) {
    V r = LD(re + k), i = LD(im + k), r2 = REV(LD(re + N - 3 - k)), i2 = REV(LD(im + N - 3 - k));
    V ar = MUL(ADD(r, r2), h), ai = MUL(SUB(i, i2), h), br = MUL(ADD(i, i2), h), bi = MUL(SUB(r2, r), h);
    ST(sr + k, ar); ST(si + k, ai); ST(sr + F + k, br); ST(si + F + k, bi);
    ST(ma + k, wasm_f32x4_sqrt(ADD(MUL(ar, ar), MUL(ai, ai))));
    ST(mb + k, wasm_f32x4_sqrt(ADD(MUL(br, br), MUL(bi, bi))));
  }
}
// masked spectra of two frames -> spectrum of a + i b
NOI void join2(const float *restrict sr, const float *restrict si, const float *restrict m, float fa, float fb, float *restrict re, float *restrict im) {
  V va = SPL(fa), vb = SPL(fb);
  for (int k = 0; k < F; k += 4) {
    V a = MUL(LD(m + k), va), b = MUL(LD(m + F + k), vb);
    V ar = MUL(LD(sr + k), a), ai = MUL(LD(si + k), a), br = MUL(LD(sr + F + k), b), bi = MUL(LD(si + F + k), b);
    ST(re + k, SUB(ar, bi)); ST(im + k, ADD(ai, br));
    ST(re + N - 3 - k, REV(ADD(ar, bi))); ST(im + N - 3 - k, REV(SUB(br, ai)));
  }
}
NOI void addout(const float *restrict re, const float *restrict im, float *restrict o) {
  for (int i = 0; i < N; i += 4) ST(o + i, ADD(LD(o + i), MUL(LD(re + i), LD(ws + i))));
  for (int i = 0; i < N; i += 4) ST(o + HOP + i, ADD(LD(o + HOP + i), MUL(LD(im + i), LD(ws + i))));
}

// ------------------------------------------------------------------------------------------------ API
// p: contents of voice.bin (kept in use). Returns 0, or 1 for a wrong file, 2 for no memory
API(init) int init(const uint8_t *p) {
  if (*(const uint32_t *)p != 0x31434f56) return 1;
  p += 4;
  const int16_t *w0q = 0;
  for (int k = 0; k < 12; k++) {
    int i = k % 6; Layer *L = k < 6 ? &cv[i] : &up[i];
    L->co = k < 6 ? LC(i) : i < 5 ? LC(4 - i) : 1;
    L->ci = k < 6 ? (i ? LC(i - 1) : 1) : i ? 2 * LC(5 - i) : 512;
    L->wide = k < 6 ? i < 3 : i > 2;
    const float *f = (const float *)p;
    L->scale = f; L->bias = f + L->co; L->gain = f + 2 * L->co; L->off = f + 3 * L->co;
    p += 16 * L->co;
    L->w = p; p += (size_t)25 * L->ci * L->co * (L->wide ? 2 : 1);
    if (!k) w0q = (const int16_t *)L->w;
  }
  for (int i = 0; i < 400; i++) w0[i] = w0q[i] * cv[0].scale[i & 15];
  const float *f = (const float *)p; const int16_t *q = (const int16_t *)(p + 16);
  for (int i = 0; i < 32; i++) w6[i] = q[i] * f[i & 1];
  b6[0] = f[2]; b6[1] = f[3];

  for (int l = 0; l < 6; l++) raw[l] = fl((size_t)(LH(l) + 3) * RS(l));
  for (int i = 0; i < 5; i++) uo[i] = fl((size_t)(LH(4 - i) + 3) * RS(4 - i));
  in0 = fl((T + 3) * IS); last = fl((T + 6) * LS); msk = fl(T * F);
  Sr = fl(T * F); Si = fl(T * F);
  act = fl((64 + 3) * RS(2));
  X = fl(36 * (32768 + 4 * ODD)); Y = fl(36 * (MAXY + ODD)); W = fl(36 * (MAXW + ODD));
  zr = fl(N + 16); zi = fl(N + 16); tr = fl(N + 16); ti = fl(N + 16); wa = fl(N); ws = fl(N);
  if (full) return 2;
  static const uint8_t keep[5][2] = {{0, 1}, {0, 2}, {1, 3}, {1, 4}, {1, 5}};      // layers whose transformed weights stay in memory
  for (int i = 0; i < 5; i++) {
    Layer *L = keep[i][0] ? &up[keep[i][1]] : &cv[keep[i][1]];
    int wst = 4 * L->co * L->ci + ODD;
    L->pre = fl(36 * wst);
    if (full) return 2;
    weights(L, keep[i][0], 0, L->co, 0, L->ci, L->pre, wst);
  }
  const double pi = 3.14159265358979323846;
  for (int i = 0; i < N; i++) {
    double c = sine((i < N * 3 / 4 ? i + N / 4 : i - N * 3 / 4) * 2 * pi / N), w = .5 - .5 * c;
    wa[i] = w; ws[i] = w / (1.5 * N);
  }
  for (int k = 0, m = N / 4; k < 6; k++, m /= 4) {
    tw[k] = fl(6 * m + 16);
    for (int j = 1; j < 4; j++) for (int p = 0; p < m; p++) {
      int a = (int64_t)j * p * (N / 4 / m) % N;
      tw[k][(2 * j - 2) * m + p] = sine((a < N * 3 / 4 ? a + N / 4 : a - N * 3 / 4) * 2 * pi / N);
      tw[k][(2 * j - 1) * m + p] = -sine(a * 2 * pi / N);
    }
  }
  return 0;
}

// Frame k covers samples 1024 k .. 1024 k + 4095 of pcm (SPAN samples for 512 frames)
API(analyse) void analyse(const float *pcm) {
  for (int k = 0; k < T; k += 2) {
    window2(pcm + k * HOP, zr, zi);
    fft(zr, zi);
    zr[N] = zr[0]; zi[N] = zi[0];
    float *m = in0 + (k + 1) * IS + 1;
    split2(zr, zi, Sr + k * F, Si + k * F, m, m + IS);
  }
}

API(layer) void layer(int i) {                          // the net, one step at a time: 0..12
  switch (i) {
    case 0: for (int r = 0; r < LH(0); r++) conv0_row(in0 + 2 * r * IS, AT0(raw[0], 0) + r * RS(0), cv[0].bias); break;
    case 1: conv(1, 1, 16, 32, 16); break;               // layer, tile rows per pass, tiles, outputs and inputs per matrix product:
    case 2: conv(2, 1, 16, 64, 32); break;               // small enough for a phone's caches
    case 3: conv(3, 8, 128, 32, 32); break;
    case 4: conv(4, 4, 32, 16, 64); break;
    case 5: conv(5, 2, 8, 4, 128); break;
    case 6: tconv(0, 8, 4, 128); break;
    case 7: tconv(1, 32, 4, 128); break;
    case 8: tconv(2, 128, 8, 128); break;
    case 9: tconv(3, 16, 32, 128); break;
    case 10: tconv(4, 8, 16, 64); break;
    case 11: tconv5(16); break;
    case 12: for (int r = 0; r < T; r++) mask_row(last + r * LS, msk + r * F);
  }
}
API(net) void net(void) { for (int i = 0; i < 13; i++) layer(i); }      // magnitudes in in0 -> mask in msk

// Adds the vocals to out (SPAN samples). w[k]: weight of frame k
API(resynth) void resynth(float *out, const float *w) {
  for (int k = 0; k < T; k += 2) {
    if (w[k] == 0 && w[k + 1] == 0) continue;
    clear(zr, N + 4); clear(zi, N + 4);
    join2(Sr + k * F, Si + k * F, msk + k * F, w[k], w[k + 1], zr, zi);
    fft(zi, zr);
    addout(zr, zi, out + k * HOP);
  }
}

API(ptr) float *ptr(int i) {                             // for tests
  return i < 6 ? raw[i] : i < 11 ? uo[i - 6] : i == 11 ? last : i == 12 ? msk : i == 13 ? in0 : i == 14 ? Sr : Si;
}
