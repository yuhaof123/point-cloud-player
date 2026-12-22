// Action Mode, the same stabilization as the app (PointCloudCam/Stabilizer.swift, tools/stabilize.py): the camera's
// orientation is smoothed and every frame turned by the difference, limited so the kept window never leaves the picture.
// Matrices are 3×3 row-major arrays of 9, quaternions [w, x, y, z].

const SIGMA = [0, 0.15, 0.3, 0.6], KEEP = [1, 0.9, 0.85, 0.8];

const mul = (a, b) => { const o = []; for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r*3]*b[c] + a[r*3+1]*b[c+3] + a[r*3+2]*b[c+6]); return o; };
const unit = q => { const l = Math.hypot(...q); return q.map(v => v / l); };
function matToQuat(m) {
  const [a, b, c, d, e, f, g, h, i] = m, t = a + e + i;
  let s;
  if (t > 0) { s = Math.sqrt(t + 1) * 2; return unit([0.25 * s, (h - f) / s, (c - g) / s, (d - b) / s]); }
  if (a > e && a > i) { s = Math.sqrt(1 + a - e - i) * 2; return unit([(h - f) / s, 0.25 * s, (b + d) / s, (c + g) / s]); }
  if (e > i) { s = Math.sqrt(1 + e - a - i) * 2; return unit([(c - g) / s, (b + d) / s, 0.25 * s, (f + h) / s]); }
  s = Math.sqrt(1 + i - a - e) * 2; return unit([(d - b) / s, (c + g) / s, (f + h) / s, 0.25 * s]);
}
function quatToMat([w, x, y, z]) {
  return [1 - 2*(y*y + z*z), 2*(x*y - z*w), 2*(x*z + y*w), 2*(x*y + z*w), 1 - 2*(x*x + z*z), 2*(y*z - x*w),
          2*(x*z - y*w), 2*(y*z + x*w), 1 - 2*(x*x + y*y)];
}
const qmul = ([w1, x1, y1, z1], [w2, x2, y2, z2]) =>
  [w1*w2 - x1*x2 - y1*y2 - z1*z2, w1*x2 + x1*w2 + y1*z2 - z1*y2, w1*y2 - x1*z2 + y1*w2 + z1*x2, w1*z2 + x1*y2 - y1*x2 + z1*w2];
const qinv = q => [q[0], -q[1], -q[2], -q[3]];
function qpow(q, t) {
  if (q[0] < 0) q = q.map(v => -v);
  const a = Math.acos(Math.min(1, q[0])), s = Math.sin(a);
  if (s < 1e-9) return [1, 0, 0, 0];
  const k = Math.sin(a * t) / s;
  return [Math.cos(a * t), q[1] * k, q[2] * k, q[3] * k];
}
function smooth(qs, sigma) {
  const r = Math.ceil(3 * sigma);
  return qs.map((q, i) => {
    const acc = [0, 0, 0, 0];
    for (let j = Math.max(0, i - r); j <= Math.min(qs.length - 1, i + r); j++) {
      const p = qs[j], w = Math.exp(-((j - i) ** 2) / (2 * sigma * sigma)) * (p[0]*q[0] + p[1]*q[1] + p[2]*q[2] + p[3]*q[3] >= 0 ? 1 : -1);
      for (let n = 0; n < 4; n++) acc[n] += p[n] * w;
    }
    return unit(acc);
  });
}

export function corrections(poses, fps, strength, [fx, fy, cx, cy], w, h) {
  const keep = KEEP[strength], actual = poses.map(matToQuat);
  const K = [fx / w, 0, cx / w, 0, fy / h, cy / h, 0, 0, 1];             // picture position 0…1 ← image axes
  const Kinv = [w / fx, 0, -cx / fx, 0, h / fy, -cy / fy, 0, 0, 1];
  const probes = [];
  for (const [u, v] of [[0.5, 0.5], [cx / w, cy / h]]) for (const i of [-1, 0, 1]) for (const j of [-1, 0, 1])
    if (i || j) probes.push([u + i * keep / 2, v + j * keep / 2]);
  const fits = c => {
    const m = quatToMat(c), t = [m[0], -m[3], -m[6], -m[1], m[4], m[7], -m[2], m[5], m[8]];   // transposed, image axes
    const back = mul(mul(K, t), Kinv);
    return probes.every(([u, v]) => {
      const z = back[6]*u + back[7]*v + back[8];
      if (z <= 0) return false;
      const x = (back[0]*u + back[1]*v + back[2]) / z, y = (back[3]*u + back[4]*v + back[5]) / z;
      return x >= 0 && x <= 1 && y >= 0 && y <= 1;
    });
  };
  const limited = target => actual.map((a, i) => {
    const full = qmul(qinv(target[i]), a);
    if (fits(full)) return full;
    let lo = 0, hi = 1;
    for (let n = 0; n < 14; n++) { const mid = (lo + hi) / 2; if (fits(qpow(full, mid))) lo = mid; else hi = mid; }
    return qpow(full, lo);
  });
  const sigma = Math.max(SIGMA[strength] * fps, 0.5);
  let corr = limited(smooth(actual, sigma));
  corr = limited(smooth(actual.map((a, i) => qmul(a, qinv(corr[i]))), Math.max(sigma * 0.3, 0.5)));
  return corr.map(quatToMat);
}

/// What the player needs: per-frame rotations in its upright view space (row-major) and the kept window (tangents).
export function stabilize(poses, fps, strength, k, w, h, [p0x, p0y, p1x, p1y]) {
  const keep = KEEP[strength];
  const m = [p0x, -p0y, 0, -p1x, p1y, 0, 0, 0, 1], t = [m[0], m[3], 0, m[1], m[4], 0, 0, 0, 1];   // orthogonal: inverse = transpose
  const halfW = w / 2 / k[0], halfH = h / 2 / k[1];
  const [across, down] = p0x === 0 ? [halfH, halfW] : [halfW, halfH];
  return { keep, window: [across * keep, down * keep],
           rot: corrections(poses, fps, strength, k, w, h).map(c => mul(mul(m, c), t)) };
}
