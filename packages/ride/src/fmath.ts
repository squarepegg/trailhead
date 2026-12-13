/**
 * The sim's transcendental Math, in plain JS arithmetic, so a run comes out the same to the last bit in every JS engine.
 *
 * IEEE 754 pins +, -, *, / and sqrt, but not sin, cos, atan, atan2, exp, log or log2: each engine brings its own. Node's V8 uses ports
 * of fdlibm, and a recording made there replays bit for bit in Node; Chrome 160 already gives a different last bit for a few percent of
 * inputs (sin 2%, atan2 18%, found by the browser playtest), and a bike speed differed on the first tick. These are the same fdlibm
 * algorithms (as in V8's `ieee754.cc`, from FreeBSD msun), written out here, so they give exactly Node's results and nothing depends on
 * the engine. `fmath.test.ts` checks that against the engine's Math.
 *
 * Only what the sim and course builder call. Renderers, camera, effects and sound keep `Math`: they never feed back into a run.
 */

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
// Little-endian everywhere a browser or Node runs: word 1 is the high word.
const LO = 0;
const HI = 1;

/** The high 32 bits, signed, as fdlibm's GET_HIGH_WORD. */
function high(x: number): number {
  f64[0] = x;
  return u32[HI]! | 0;
}

/** The low 32 bits, unsigned. */
function low(x: number): number {
  f64[0] = x;
  return u32[LO]!;
}

function words(hi: number, lo: number): number {
  u32[HI] = hi >>> 0;
  u32[LO] = lo >>> 0;
  return f64[0]!;
}

function withHigh(x: number, hi: number): number {
  f64[0] = x;
  u32[HI] = hi >>> 0;
  return f64[0]!;
}

function withLow(x: number, lo: number): number {
  f64[0] = x;
  u32[LO] = lo >>> 0;
  return f64[0]!;
}

// ---- sin and cos -------------------------------------------------------------------------------------------------------------------

function kernelSin(x: number, y: number, iy: number): number {
  const S1 = -1.66666666666666324348e-1;
  const S2 = 8.33333333332248946124e-3;
  const S3 = -1.98412698298579493134e-4;
  const S4 = 2.75573137070700676789e-6;
  const S5 = -2.50507602534068634195e-8;
  const S6 = 1.58969099521155010221e-10;
  const ix = high(x) & 0x7fffffff;
  if (ix < 0x3e400000 && Math.trunc(x) === 0) return x;
  const z = x * x;
  const v = z * x;
  const r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  if (iy === 0) return x + v * (S1 + z * r);
  return x - (z * (0.5 * y - v * r) - y - v * S1);
}

function kernelCos(x: number, y: number): number {
  const C1 = 4.16666666666666019037e-2;
  const C2 = -1.38888888888741095749e-3;
  const C3 = 2.48015872894767294178e-5;
  const C4 = -2.75573143513906633035e-7;
  const C5 = 2.0875723212981748279e-9;
  const C6 = -1.13596475577881948265e-11;
  const ix = high(x) & 0x7fffffff;
  if (ix < 0x3e400000 && Math.trunc(x) === 0) return 1;
  const z = x * x;
  const r = z * (C1 + z * (C2 + z * (C3 + z * (C4 + z * (C5 + z * C6)))));
  if (ix < 0x3fd33333) return 1 - (0.5 * z - (z * r - x * y));
  const qx = ix > 0x3fe90000 ? 0.28125 : words(ix - 0x00200000, 0);
  const hz = 0.5 * z - qx;
  const a = 1 - qx;
  return a - (hz - (z * r - x * y));
}

const NPIO2_HW = [
  0x3ff921fb, 0x400921fb, 0x4012d97c, 0x401921fb, 0x401f6a7a, 0x4022d97c, 0x4025fdbb, 0x402921fb, 0x402c463a, 0x402f6a7a, 0x4031475c,
  0x4032d97c, 0x40346b9c, 0x4035fdbb, 0x40378fdb, 0x403921fb, 0x403ab41b, 0x403c463a, 0x403dd85a, 0x403f6a7a, 0x40407e4c, 0x4041475c,
  0x4042106c, 0x4042d97c, 0x4043a28c, 0x40446b9c, 0x404534ac, 0x4045fdbb, 0x4046c6cb, 0x40478fdb, 0x404858eb, 0x404921fb,
];

/** x - n*pi/2 as y0 + y1, returning n; or null past 2^19 * pi/2, which the sim never reaches (the engine's Math is used there). */
const rem: [number, number] = [0, 0];
function remPio2(x: number): number | null {
  const invpio2 = 6.36619772367581382433e-1;
  const pio2_1 = 1.57079632673412561417;
  const pio2_1t = 6.07710050650619224932e-11;
  const pio2_2 = 6.0771005063039659766e-11;
  const pio2_2t = 2.02226624879595063154e-21;
  const pio2_3 = 2.0222662487111664558e-21;
  const pio2_3t = 8.47842766036889956997e-32;
  const hx = high(x);
  const ix = hx & 0x7fffffff;
  if (ix < 0x4002d97c) {
    // |x| < 3pi/4: n is +-1.
    if (hx > 0) {
      let z = x - pio2_1;
      if (ix !== 0x3ff921fb) {
        rem[0] = z - pio2_1t;
        rem[1] = z - rem[0] - pio2_1t;
      } else {
        z -= pio2_2;
        rem[0] = z - pio2_2t;
        rem[1] = z - rem[0] - pio2_2t;
      }
      return 1;
    }
    let z = x + pio2_1;
    if (ix !== 0x3ff921fb) {
      rem[0] = z + pio2_1t;
      rem[1] = z - rem[0] + pio2_1t;
    } else {
      z += pio2_2;
      rem[0] = z + pio2_2t;
      rem[1] = z - rem[0] + pio2_2t;
    }
    return -1;
  }
  if (ix > 0x413921fb) return null;
  const t0 = Math.abs(x);
  const n = Math.trunc(t0 * invpio2 + 0.5);
  const fn = n;
  let r = t0 - fn * pio2_1;
  let w = fn * pio2_1t;
  if (n < 32 && ix !== NPIO2_HW[n - 1]) {
    rem[0] = r - w;
  } else {
    const j = ix >> 20;
    rem[0] = r - w;
    let i = j - ((high(rem[0]) >> 20) & 0x7ff);
    if (i > 16) {
      // Second iteration: good to 118 bits.
      let t = r;
      w = fn * pio2_2;
      r = t - w;
      w = fn * pio2_2t - (t - r - w);
      rem[0] = r - w;
      i = j - ((high(rem[0]) >> 20) & 0x7ff);
      if (i > 49) {
        // Third: 151 bits.
        t = r;
        w = fn * pio2_3;
        r = t - w;
        w = fn * pio2_3t - (t - r - w);
        rem[0] = r - w;
      }
    }
  }
  rem[1] = r - rem[0] - w;
  if (hx < 0) {
    rem[0] = -rem[0];
    rem[1] = -rem[1];
    return -n;
  }
  return n;
}

export function sin(x: number): number {
  const ix = high(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kernelSin(x, 0, 0);
  if (ix >= 0x7ff00000) return NaN;
  const n = remPio2(x);
  if (n === null) return Math.sin(x);
  switch (n & 3) {
    case 0:
      return kernelSin(rem[0], rem[1], 1);
    case 1:
      return kernelCos(rem[0], rem[1]);
    case 2:
      return -kernelSin(rem[0], rem[1], 1);
    default:
      return -kernelCos(rem[0], rem[1]);
  }
}

export function cos(x: number): number {
  const ix = high(x) & 0x7fffffff;
  if (ix <= 0x3fe921fb) return kernelCos(x, 0);
  if (ix >= 0x7ff00000) return NaN;
  const n = remPio2(x);
  if (n === null) return Math.cos(x);
  switch (n & 3) {
    case 0:
      return kernelCos(rem[0], rem[1]);
    case 1:
      return -kernelSin(rem[0], rem[1], 1);
    case 2:
      return -kernelCos(rem[0], rem[1]);
    default:
      return kernelSin(rem[0], rem[1], 1);
  }
}

// ---- atan and atan2 ----------------------------------------------------------------------------------------------------------------

const ATAN_HI = [4.63647609000806093515e-1, 7.85398163397448278999e-1, 9.82793723247329054082e-1, 1.570796326794896558];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [
  3.33333333333329318027e-1, -1.99999999998764832476e-1, 1.42857142725034663711e-1, -1.1111110405462355788e-1, 9.09088713343650656196e-2,
  -7.69187620504482999495e-2, 6.66107313738753120669e-2, -5.83357013379057348645e-2, 4.97687799461593236017e-2, -3.6531572744216915527e-2,
  1.62858201153657823623e-2,
];

export function atan(x: number): number {
  const hx = high(x);
  const ix = hx & 0x7fffffff;
  let id: number;
  if (ix >= 0x44100000) {
    // |x| >= 2^66
    if (ix > 0x7ff00000 || (ix === 0x7ff00000 && low(x) !== 0)) return x + x;
    return hx > 0 ? ATAN_HI[3]! + ATAN_LO[3]! : -ATAN_HI[3]! - ATAN_LO[3]!;
  }
  if (ix < 0x3fdc0000) {
    // |x| < 0.4375
    if (ix < 0x3e400000) return x;
    id = -1;
  } else {
    x = Math.abs(x);
    if (ix < 0x3ff30000) {
      if (ix < 0x3fe60000) {
        id = 0;
        x = (2 * x - 1) / (2 + x);
      } else {
        id = 1;
        x = (x - 1) / (x + 1);
      }
    } else if (ix < 0x40038000) {
      id = 2;
      x = (x - 1.5) / (1 + 1.5 * x);
    } else {
      id = 3;
      x = -1 / x;
    }
  }
  const z = x * x;
  const w = z * z;
  const s1 = z * (AT[0]! + w * (AT[2]! + w * (AT[4]! + w * (AT[6]! + w * (AT[8]! + w * AT[10]!)))));
  const s2 = w * (AT[1]! + w * (AT[3]! + w * (AT[5]! + w * (AT[7]! + w * AT[9]!))));
  if (id < 0) return x - x * (s1 + s2);
  const r = ATAN_HI[id]! - (x * (s1 + s2) - ATAN_LO[id]! - x);
  return hx < 0 ? -r : r;
}

export function atan2(y: number, x: number): number {
  const tiny = 1.0e-300;
  const pi_o_4 = 7.85398163397448279e-1;
  const pi_o_2 = 1.5707963267948965580;
  const pi = 3.141592653589793116;
  const pi_lo = 1.2246467991473531772e-16;
  const hx = high(x);
  const ix = hx & 0x7fffffff;
  const lx = low(x);
  const hy = high(y);
  const iy = hy & 0x7fffffff;
  const ly = low(y);
  if ((ix | ((lx | -lx) >>> 31)) >>> 0 > 0x7ff00000 || (iy | ((ly | -ly) >>> 31)) >>> 0 > 0x7ff00000) return x + y;
  if (((hx - 0x3ff00000) | lx) === 0) return atan(y);
  let m = ((hy >> 31) & 1) | ((hx >> 30) & 2);
  if ((iy | ly) === 0) {
    switch (m) {
      case 0:
      case 1:
        return y;
      case 2:
        return pi + tiny;
      default:
        return -pi - tiny;
    }
  }
  if ((ix | lx) === 0) return hy < 0 ? -pi_o_2 - tiny : pi_o_2 + tiny;
  if (ix === 0x7ff00000) {
    if (iy === 0x7ff00000) {
      switch (m) {
        case 0:
          return pi_o_4 + tiny;
        case 1:
          return -pi_o_4 - tiny;
        case 2:
          return 3 * pi_o_4 + tiny;
        default:
          return -3 * pi_o_4 - tiny;
      }
    }
    switch (m) {
      case 0:
        return 0;
      case 1:
        return -0;
      case 2:
        return pi + tiny;
      default:
        return -pi - tiny;
    }
  }
  if (iy === 0x7ff00000) return hy < 0 ? -pi_o_2 - tiny : pi_o_2 + tiny;
  const k = (iy - ix) >> 20;
  let z: number;
  if (k > 60) {
    z = pi_o_2 + 0.5 * pi_lo;
    m &= 1;
  } else if (hx < 0 && k < -60) z = 0;
  else z = atan(Math.abs(y / x));
  switch (m) {
    case 0:
      return z;
    case 1:
      return -z;
    case 2:
      return pi - (z - pi_lo);
    default:
      return z - pi_lo - pi;
  }
}

// ---- exp ---------------------------------------------------------------------------------------------------------------------------

export function exp(x: number): number {
  const o_threshold = 7.09782712893383973096e2;
  const u_threshold = -7.45133219101941108420e2;
  const ln2HI = [6.9314718036912381649e-1, -6.9314718036912381649e-1];
  const ln2LO = [1.90821492927058770002e-10, -1.90821492927058770002e-10];
  const invln2 = 1.442695040888963387;
  const P1 = 1.66666666666666019037e-1;
  const P2 = -2.77777777770155933842e-3;
  const P3 = 6.61375632143793436117e-5;
  const P4 = -1.65339022054652515390e-6;
  const P5 = 4.13813679705723846039e-8;
  const twom1000 = 9.33263618503218878990e-302;
  let hx = high(x);
  const xsb = (hx >>> 31) & 1;
  hx &= 0x7fffffff;
  if (hx >= 0x40862e42) {
    if (hx >= 0x7ff00000) {
      if (((hx & 0xfffff) | low(x)) !== 0) return x + x;
      return xsb === 0 ? x : 0;
    }
    if (x > o_threshold) return Infinity;
    if (x < u_threshold) return 0;
  }
  let hi = 0;
  let lo = 0;
  let k = 0;
  if (hx > 0x3fd62e42) {
    // |x| > 0.5 ln2
    if (hx < 0x3ff0a2b2) {
      // and |x| < 1.5 ln2. V8 returns E for exp(1), which this path gets one bit off.
      if (x === 1) return Math.E;
      hi = x - ln2HI[xsb]!;
      lo = ln2LO[xsb]!;
      k = 1 - xsb - xsb;
    } else {
      k = Math.trunc(invln2 * x + (xsb ? -0.5 : 0.5));
      const t = k;
      hi = x - t * ln2HI[0]!;
      lo = t * ln2LO[0]!;
    }
    x = hi - lo;
  } else if (hx < 0x3e300000) {
    // |x| < 2^-28
    return 1 + x;
  } else k = 0;
  const t = x * x;
  const twopk = k >= -1021 ? words(0x3ff00000 + (k << 20), 0) : words(0x3ff00000 + ((k + 1000) << 20), 0);
  const c = x - t * (P1 + t * (P2 + t * (P3 + t * (P4 + t * P5))));
  if (k === 0) return 1 - ((x * c) / (c - 2) - x);
  const y = 1 - (lo - (x * c) / (2 - c) - hi);
  if (k >= -1021) {
    if (k === 1024) return y * 2 * words(0x7fe00000, 0);
    return y * twopk;
  }
  return y * twopk * twom1000;
}

// ---- log and log2 ------------------------------------------------------------------------------------------------------------------

const LG1 = 6.666666666666735130e-1;
const LG2 = 3.999999999940941908e-1;
const LG3 = 2.857142874366239149e-1;
const LG4 = 2.222219843214978396e-1;
const LG5 = 1.818357216161805012e-1;
const LG6 = 1.531383769920937332e-1;
const LG7 = 1.479819860511658591e-1;
const TWO54 = 1.8014398509481984e16;

export function log(x: number): number {
  const ln2_hi = 6.9314718036912381649e-1;
  const ln2_lo = 1.90821492927058770002e-10;
  let hx = high(x);
  const lx = low(x);
  let k = 0;
  if (hx < 0x00100000) {
    if (((hx & 0x7fffffff) | lx) === 0) return -Infinity;
    if (hx < 0) return NaN;
    k -= 54;
    x *= TWO54;
    hx = high(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  let i = (hx + 0x95f64) & 0x100000;
  x = withHigh(x, hx | (i ^ 0x3ff00000));
  k += i >> 20;
  const f = x - 1;
  if ((0x000fffff & (2 + hx)) < 3) {
    // -2^-20 <= f < 2^-20
    if (f === 0) {
      if (k === 0) return 0;
      return k * ln2_hi + k * ln2_lo;
    }
    const R = f * f * (0.5 - 0.33333333333333333 * f);
    if (k === 0) return f - R;
    return k * ln2_hi - (R - k * ln2_lo - f);
  }
  const s = f / (2 + f);
  const dk = k;
  const z = s * s;
  i = hx - 0x6147a;
  const w = z * z;
  const j = 0x6b851 - hx;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  i |= j;
  const R = t2 + t1;
  if (i > 0) {
    const hfsq = 0.5 * f * f;
    if (k === 0) return f - (hfsq - s * (hfsq + R));
    return dk * ln2_hi - (hfsq - (s * (hfsq + R) + dk * ln2_lo) - f);
  }
  if (k === 0) return f - s * (f - R);
  return dk * ln2_hi - (s * (f - R) - dk * ln2_lo - f);
}

export function log2(x: number): number {
  const ivln2hi = 1.44269504072144627571;
  const ivln2lo = 1.67517131648865118353e-10;
  let hx = high(x);
  const lx = low(x);
  let k = 0;
  if (hx < 0x00100000) {
    if (((hx & 0x7fffffff) | lx) === 0) return -Infinity;
    if (hx < 0) return NaN;
    k -= 54;
    x *= TWO54;
    hx = high(x);
  }
  if (hx >= 0x7ff00000) return x + x;
  if (hx === 0x3ff00000 && lx === 0) return 0;
  k += (hx >> 20) - 1023;
  hx &= 0x000fffff;
  const i = (hx + 0x95f64) & 0x100000;
  x = withHigh(x, hx | (i ^ 0x3ff00000));
  k += i >> 20;
  const y = k;
  const f = x - 1;
  const hfsq = 0.5 * f * f;
  // k_log1p(f)
  const s = f / (2 + f);
  const z = s * s;
  const w = z * z;
  const t1 = w * (LG2 + w * (LG4 + w * LG6));
  const t2 = z * (LG1 + w * (LG3 + w * (LG5 + w * LG7)));
  const r = s * (hfsq + (t2 + t1));
  let hi = f - hfsq;
  hi = withLow(hi, 0);
  const lo = f - hi - hfsq + r;
  let valHi = hi * ivln2hi;
  let valLo = (lo + hi) * ivln2lo + lo * ivln2hi;
  const ww = y + valHi;
  valLo += y - ww + valHi;
  valHi = ww;
  return valLo + valHi;
}

/**
 * `Math.hypot` of two numbers as V8 computes it (`math.tq`): scale by the larger magnitude, Kahan-sum the squares, `sqrt` (exact in
 * IEEE) and scale back. SpiderMonkey and JavaScriptCore round differently in the last bit for about 40% of inputs.
 */
export function hypot(x: number, y: number): number {
  const a = Math.abs(x);
  const b = Math.abs(y);
  if (a === Infinity || b === Infinity) return Infinity;
  if (a !== a || b !== b) return NaN;
  const max = a > b ? a : b;
  if (max === 0) return 0;
  let sum = 0;
  let comp = 0;
  for (const v of [a, b]) {
    const n = v / max;
    const summand = n * n - comp;
    const pre = sum + summand;
    comp = pre - sum - summand;
    sum = pre;
  }
  return Math.sqrt(sum) * max;
}
