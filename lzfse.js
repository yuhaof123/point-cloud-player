// LZFSE decoder (the codec of the app's frames.bin). Browsers don't have it built in.
// Ported from Apple's reference implementation, https://github.com/lzfse/lzfse (BSD-3-Clause; see LICENSES.txt).
// Handles the block types the app and the converter write: bvx2 (compressed) and bvx- (stored).

const L_BITS = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,2,3,5,8];
const L_BASE = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,20,28,60];
const M_BITS = [0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,3,5,8,11];
const M_BASE = [0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,24,56,312];
const D_BITS = Array.from({ length: 64 }, (_, i) => i >> 2);
const D_BASE = [0];
for (let i = 1; i < 64; i++) D_BASE.push(D_BASE[i - 1] + 2 ** D_BITS[i - 1]);
const FREQ_BITS = [2,3,2,5,2,3,2,8,2,3,2,5,2,3,2,14,2,3,2,5,2,3,2,8,2,3,2,5,2,3,2,14];
const FREQ_VALUE = [0,2,1,4,0,3,1,-1,0,2,1,5,0,3,1,-1,0,2,1,6,0,3,1,-1,0,2,1,7,0,3,1,-1];

const table = n => ({ bits: new Uint8Array(n), delta: new Int16Array(n), sym: new Uint8Array(n),
                      extra: new Uint8Array(n), base: new Int32Array(n) });
const litT = table(1024), lT = table(64), mT = table(64), dT = table(256);
const freq = new Uint16Array(20 + 20 + 64 + 256);
const literals = new Uint8Array(40000 + 64);

function build(t, states, start, symbols, extra, base) {
  let s = 0;
  for (let i = 0; i < symbols; i++) {
    const f = freq[start + i];
    if (!f) continue;
    if (s + f > states) throw new Error("LZFSE: bad table");
    const k = Math.clz32(f) - Math.clz32(states), j0 = ((2 * states) >> k) - f;
    for (let j = 0; j < f; j++, s++) {
      const kk = j < j0 ? k : k - 1;
      t.delta[s] = j < j0 ? ((f + j) << k) - states : (j - j0) << (k - 1);
      t.sym[s] = i;
      t.extra[s] = extra ? extra[i] : 0;
      t.base[s] = base ? base[i] : 0;
      t.bits[s] = kk + t.extra[s];
    }
  }
}

/// Decompresses one buffer (Uint8Array) into a new Uint8Array of at most `size` bytes.
export function decode(src, size) {
  const out = new Uint8Array(size);
  const v = new DataView(src.buffer, src.byteOffset, src.byteLength);
  let p = 0, o = 0;
  // Bits are read backwards from the end of a payload; `pos` is the position of the next bit's end.
  let pos = 0;
  const end4 = src.length - 4;
  const pull = n => {
    pos -= n;
    const b = pos >> 3;
    const w = b <= end4 ? v.getUint32(b, true) : src[b] | src[b + 1] << 8 | src[b + 2] << 16;
    return (w >>> (pos & 7)) & ((1 << n) - 1);
  };
  while (p + 4 <= src.length) {
    const magic = v.getUint32(p, true);
    if (magic === 0x24787662) return out.subarray(0, o);          // bvx$ end
    if (magic === 0x2d787662) {                                    // bvx- stored
      const n = v.getUint32(p + 4, true);
      out.set(src.subarray(p + 8, p + 8 + n), o);
      p += 8 + n; o += n;
      continue;
    }
    if (magic !== 0x32787662) throw new Error("LZFSE: unsupported block");
    const rawEnd = o + v.getUint32(p + 4, true);
    if (rawEnd > size) throw new Error("LZFSE: larger than expected");
    // The header's three packed 64-bit fields, as low / high halves.
    const a0 = v.getUint32(p + 8, true), a1 = v.getUint32(p + 12, true);
    const b0 = v.getUint32(p + 16, true), b1 = v.getUint32(p + 20, true);
    const headerSize = v.getUint32(p + 24, true), c1 = v.getUint32(p + 28, true);
    const nLit = a0 & 0xfffff, litBytes = (a0 >>> 20) | (a1 & 0xff) << 12;
    const nMatch = (a1 >>> 8) & 0xfffff, litBits = ((a1 >>> 28) & 7) - 7;
    let s0 = b0 & 1023, s1 = (b0 >>> 10) & 1023, s2 = (b0 >>> 20) & 1023, s3 = (b0 >>> 30) | (b1 & 0xff) << 2;
    const lmdBytes = (b1 >>> 8) & 0xfffff, lmdBits = ((b1 >>> 28) & 7) - 7;
    let ls = c1 & 1023, ms = (c1 >>> 10) & 1023, ds = (c1 >>> 20) & 1023;
    if (nLit > 40000 || p + headerSize + litBytes + lmdBytes > src.length) throw new Error("LZFSE: damaged block");

    freq.fill(0);
    let q = p + 32, acc = 0, nAcc = 0;
    const hEnd = p + headerSize;
    if (q < hEnd) for (let i = 0; i < freq.length; i++) {
      while (q < hEnd && nAcc + 8 <= 32) { acc |= src[q++] << nAcc; nAcc += 8; }
      const b = acc & 31, n = FREQ_BITS[b];
      freq[i] = n === 8 ? 8 + ((acc >>> 4) & 15) : n === 14 ? 24 + ((acc >>> 4) & 1023) : FREQ_VALUE[b];
      acc >>>= n; nAcc -= n;
    }
    build(lT, 64, 0, 20, L_BITS, L_BASE);
    build(mT, 64, 20, 20, M_BITS, M_BASE);
    build(dT, 256, 40, 64, D_BITS, D_BASE);
    build(litT, 1024, 104, 256);

    pos = (hEnd + litBytes) * 8 + litBits;
    const { bits: qb, delta: qd, sym: qs } = litT;
    for (let i = 0; i < nLit; i += 4) {
      literals[i] = qs[s0]; s0 = qd[s0] + pull(qb[s0]);
      literals[i + 1] = qs[s1]; s1 = qd[s1] + pull(qb[s1]);
      literals[i + 2] = qs[s2]; s2 = qd[s2] + pull(qb[s2]);
      literals[i + 3] = qs[s3]; s3 = qd[s3] + pull(qb[s3]);
    }

    pos = (hEnd + litBytes + lmdBytes) * 8 + lmdBits;
    let lit = 0, D = -1;
    for (let i = 0; i < nMatch; i++) {
      let x = pull(lT.bits[ls]), e = lT.extra[ls];
      const L = lT.base[ls] + (x & ((1 << e) - 1)); ls = lT.delta[ls] + (x >> e);
      x = pull(mT.bits[ms]); e = mT.extra[ms];
      const M = mT.base[ms] + (x & ((1 << e) - 1)); ms = mT.delta[ms] + (x >> e);
      x = pull(dT.bits[ds]); e = dT.extra[ds];
      const nd = dT.base[ds] + (x & ((1 << e) - 1)); ds = dT.delta[ds] + (x >> e);
      if (nd) D = nd;
      if (o + L + M > rawEnd || (M && (D <= 0 || D > o + L))) throw new Error("LZFSE: damaged data");
      for (let j = 0; j < L; j++) out[o++] = literals[lit++];
      if (M > 16 && D >= M) { out.copyWithin(o, o - D, o - D + M); o += M; }
      else for (let j = 0; j < M; j++, o++) out[o] = out[o - D];
    }
    p = hEnd + litBytes + lmdBytes;
  }
  throw new Error("LZFSE: ends early");
}

/// Wraps bytes in a valid LZFSE stream without compressing them (the phone app can read it).
export function store(raw) {
  const out = new Uint8Array(raw.length + 12), v = new DataView(out.buffer);
  v.setUint32(0, 0x2d787662, true); v.setUint32(4, raw.length, true);
  out.set(raw, 8);
  v.setUint32(8 + raw.length, 0x24787662, true);
  return out;
}
