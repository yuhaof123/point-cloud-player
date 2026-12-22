// Turns an ordinary video into a capture, in the browser: Video Depth Anything (metric, small) on WebGPU estimates how far
// every pixel is, looking at 32 frames at a time so the depth stays steady. Same steps and defaults as
// tools/video2capture.py; the model files come from tools/export_web_model.py.
import * as ort from "./vendor/ort.webgpu.bundle.min.mjs";
import { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, VideoSampleSink, ALL_FORMATS } from "./vendor/mediabunny.min.mjs";
import { store } from "./lzfse.js";

ort.env.wasm.wasmPaths = new URL("./vendor/", import.meta.url).href;
ort.env.wasm.numThreads = 1;   // everything heavy is on the GPU; threads would need special server headers

const WINDOW = 32, OVERLAP = 10, STEP = WINDOW - OVERLAP, BLEND = 8, KEYFRAMES = [0, 12, 24, 25, 26, 27, 28, 29, 30, 31];
const BATCH = 4, DIM = 384;
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
const GRID = 384;               // points along the long side
const EDGE = 0.06;              // relative depth jump that marks an object's edge (low confidence)
const SKY = 150, FIT = 9;       // meters: farther is sky; scenes reaching farther than FIT are scaled down to it
const MAX_FPS = 30;

class Stop extends Error {}     // message = a key of the page's text table

async function download(name, onBytes) {
  const r = await fetch(new URL("./model/" + name, import.meta.url));
  if (!r.ok) throw new Stop("noModel");
  const reader = r.body.getReader(), parts = [];
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); onBytes(value.length); }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/// The model's 37×37 position grid resized to ph×pw patches: bicubic (a = -0.75), scaled as DINOv2 does it.
function positions(half, ph, pw) {
  const n = 37, out = new Float32Array((1 + ph * pw) * DIM);
  for (let c = 0; c < DIM; c++) out[c] = half[c];
  const weights = (count, i) => {
    const x = (i + 0.5) * n / (count + 0.1) - 0.5, f = Math.floor(x), t = x - f, a = -0.75;
    const near = d => ((a + 2) * d - (a + 3)) * d * d + 1, far = d => ((d - 5) * d + 8) * d * a - 4 * a;
    return [far(t + 1), near(t), near(1 - t), far(2 - t)].map((w, k) => [Math.min(n - 1, Math.max(0, f - 1 + k)), w]);
  };
  for (let y = 0; y < ph; y++) for (let x = 0; x < pw; x++) {
    const to = (1 + y * pw + x) * DIM;
    for (const [sy, wy] of weights(ph, y)) for (const [sx, wx] of weights(pw, x)) {
      const from = (1 + sy * n + sx) * DIM, w = wy * wx;
      for (let c = 0; c < DIM; c++) out[to + c] += half[from + c] * w;
    }
  }
  return out;
}

function halfToFloat(u16) {
  const out = new Float32Array(u16.length);
  for (let i = 0; i < u16.length; i++) {
    const h = u16[i], e = (h >> 10) & 31, f = h & 1023;
    out[i] = (h & 0x8000 ? -1 : 1) * (e === 0 ? f * 2 ** -24 : (1 + f / 1024) * 2 ** (e - 15));
  }
  return out;
}
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
function toHalf(v) {            // depths only: 0 … 65504, rounded to nearest
  f32[0] = v;
  const e = (u32[0] >>> 23) - 112, m = u32[0] & 0x7fffff;
  if (e <= 0) return Math.round(v * 2 ** 24);
  if (e >= 31) return 0x7bff;
  return (e << 10) + ((m + 0x1000) >> 13);
}

function percentile(values, p) { const s = Float32Array.from(values).sort(); return s.length ? s[Math.min(s.length - 1, Math.round(p / 100 * (s.length - 1)))] : 0; }

/// 0 / 1 / 2 like ARKit's confidence: low where depth jumps, where the model smears points across the gap.
function confidence(d, w, h) {
  const rel = new Float32Array(w * h), out = new Uint8Array(w * h);
  const m = (i, n) => i < 0 ? -i : i >= n ? 2 * n - 2 - i : i;      // mirrored at the borders
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = m(y - 1, h) * w, b = y * w, c = m(y + 1, h) * w, l = m(x - 1, w), r = m(x + 1, w);
    const gx = d[a + r] - d[a + l] + 2 * (d[b + r] - d[b + l]) + d[c + r] - d[c + l];
    const gy = d[c + l] - d[a + l] + 2 * (d[c + x] - d[a + x]) + d[c + r] - d[a + r];
    rel[b + x] = Math.hypot(gx, gy) / 8 / Math.max(d[b + x], 1e-3);
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = 0;
    for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++)
      for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) if (rel[j * w + i] > v) v = rel[j * w + i];
    out[y * w + x] = !(d[y * w + x] > 0) || v > EDGE ? 0 : v > EDGE / 2 ? 1 : 2;
  }
  return out;
}

/// Bilinear with aligned corners, as the model resizes its own output.
function resize(src, sw, sh, w, h) {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const v = y * (sh - 1) / (h - 1), y0 = Math.min(sh - 2, Math.floor(v)), ty = v - y0;
    for (let x = 0; x < w; x++) {
      const u = x * (sw - 1) / (w - 1), x0 = Math.min(sw - 2, Math.floor(u)), tx = u - x0, i = y0 * sw + x0;
      out[y * w + x] = (src[i] * (1 - tx) + src[i + 1] * tx) * (1 - ty) + (src[i + sw] * (1 - tx) + src[i + sw + 1] * tx) * ty;
    }
  }
  return out;
}

async function probe(file) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  let track;
  try { track = await input.getPrimaryVideoTrack(); } catch (e) { throw new Stop("badVideo"); }
  if (!track) throw new Stop("badVideo");
  if (!await track.canDecode()) throw new Stop("noCodec");
  const [width, height, first, end, stats] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight(),
    track.getFirstTimestamp(), track.computeDuration(), track.computePacketStats(120)]);
  return { input, track, width, height, first, end, fps: Math.min(MAX_FPS, stats.averagePacketRate || MAX_FPS) };
}

async function convert({ file, start, length, hfov, short }) {
  const adapter = await navigator.gpu?.requestAdapter({ powerPreference: "high-performance" });
  if (!adapter || !adapter.features.has("shader-f16")) throw new Stop("noGPU");

  const video = await probe(file);
  const { width: iw, height: ih, fps } = video;
  const from = video.first + start, to = Math.min(video.end, from + length);
  const total = Math.round((to - from) * fps);
  if (total < 1) throw new Stop("noFrames");

  // Points per frame, and the size the network sees: short side `short` (less for very wide pictures), multiples of 14.
  const s = GRID / Math.max(iw, ih), w = Math.max(2, Math.round(iw * s)), h = Math.max(2, Math.round(ih * s));
  const ratio = Math.max(iw, ih) / Math.min(iw, ih);
  const side = (ratio > 1.78 ? Math.round(short * 1.777 / ratio / 14) * 14 : short) / Math.min(iw, ih);
  const pw = Math.ceil(iw * side / 14 - 1e-6), ph = Math.ceil(ih * side / 14 - 1e-6), NW = pw * 14, NH = ph * 14, patches = pw * ph;

  const names = ["encoder.onnx", "temporal.onnx", "decoder.onnx", "pos.bin"], MODEL_BYTES = 60e6;
  let got = 0;
  const files = await Promise.all(names.map(n => download(n, b => { got += b; postMessage({ stage: "model", part: Math.min(1, got / MODEL_BYTES) }); })));
  postMessage({ stage: "prepare" });
  const net = {};
  for (let i = 0; i < 3; i++) net[names[i].split(".")[0]] = await ort.InferenceSession.create(files[i], { executionProviders: ["webgpu"] });
  const pos = new ort.Tensor("float32", positions(halfToFloat(new Uint16Array(files[3].buffer)), ph, pw), [1, 1 + patches, DIM]);
  const grid = new ort.Tensor("float32", new Float32Array(patches), [ph, pw]);
  const run = async (name, feeds) => { const r = await net[name].run(feeds), t = Object.values(r)[0], data = await t.getData(); t.dispose(); return { type: t.type, data }; };

  // ---- frames in: colors at point resolution and features, a few at a time ----
  const small = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
  const big = new OffscreenCanvas(NW, NH).getContext("2d", { willReadFrequently: true });
  small.imageSmoothingQuality = big.imageSmoothingQuality = "high";
  const times = Array.from({ length: total }, (_, i) => from + i / fps + 1e-4);
  const samples = new VideoSampleSink(video.track).samplesAtTimestamps(times)[Symbol.asyncIterator]();
  const colors = new Map(), feats = [];       // feats[i]: features of frame i, dropped once no window needs them
  let read = 0, half = "float16", eof = false;
  async function readMore() {
    const x = new Float32Array(BATCH * 3 * NW * NH);
    let n = 0;
    while (n < BATCH && !eof) {
      const { value: frame, done } = await samples.next();
      if (done || (!frame && read + n === 0)) { eof = true; break; }
      if (frame) {
        frame.draw(small, 0, 0, w, h); frame.draw(big, 0, 0, NW, NH);
        frame.close();
      }                                        // a gap in the video repeats the previous picture
      const c = small.getImageData(0, 0, w, h).data, rgb = new Uint8Array(w * h * 3);
      for (let i = 0; i < w * h; i++) { rgb[i * 3] = c[i * 4]; rgb[i * 3 + 1] = c[i * 4 + 1]; rgb[i * 3 + 2] = c[i * 4 + 2]; }
      colors.set(read + n, rgb);
      const b = big.getImageData(0, 0, NW, NH).data, area = NW * NH, at = n * 3 * area;
      for (let k = 0; k < 3; k++) for (let i = 0; i < area; i++) x[at + k * area + i] = (b[i * 4 + k] / 255 - MEAN[k]) / STD[k];
      n++;
    }
    if (!n) return;
    const { type, data } = await run("encoder", { image: new ort.Tensor("float32", x.subarray(0, n * 3 * NW * NH), [n, 3, NH, NW]), pos });
    half = type;
    const per = patches * DIM * 4;
    for (let i = 0; i < n; i++) feats[read + i] = data.slice(i * per, (i + 1) * per);
    read += n;
  }
  /// The shallower (0) or deeper (1) half of some frames' features.
  function part(list, deep) {
    const L = DIM * 2, out = new list[0].constructor(list.length * patches * L);
    list.forEach((f, k) => { for (let p = 0; p < patches; p++) { const q = p * L * 2 + deep * L; out.set(f.subarray(q, q + L), (k * patches + p) * L); } });
    return new ort.Tensor(half, out, [list.length, patches, L]);
  }

  // ---- frames out ----
  let written = 0, scale = 1, backdrop = null, t0 = performance.now(), parts = [];
  const seen = [], k = [w / 2 / Math.tan(hfov * Math.PI / 360), 0, w / 2, h / 2];
  k[1] = k[0];
  function write(depth) {
    const n = w * h, sky = new Uint8Array(n);
    let skies = 0;
    for (let i = 0; i < n; i++) if (depth[i] >= SKY) { sky[i] = 1; skies++; }
    if (skies === n) depth.fill(0);
    else if (skies) {                          // the sky becomes a backdrop just behind the farthest things
      const end = percentile(depth.filter((_, i) => !sky[i]), 98) * 1.15;
      backdrop = backdrop === null ? end : 0.9 * backdrop + 0.1 * end;
      for (let i = 0; i < n; i++) if (sky[i]) depth[i] = backdrop;
    }
    if (!written) { const reach = percentile(depth, 99); if (reach > FIT) scale = FIT / reach; }
    if (scale !== 1) for (let i = 0; i < n; i++) depth[i] *= scale;
    const conf = confidence(depth, w, h);
    for (let i = 0; i < n; i++) if (sky[i] && conf[i] > 1) conf[i] = 1;
    if (written % 10 === 0) for (let i = 0; i < n; i += 7) if (conf[i] === 2) seen.push(depth[i]);

    const raw = new Uint8Array(24 + n * 6), v = new DataView(raw.buffer);
    v.setFloat64(0, written / fps, true);
    k.forEach((x, i) => v.setFloat32(8 + i * 4, x, true));
    const d16 = new Uint16Array(raw.buffer, 24, n);
    for (let i = 0; i < n; i++) d16[i] = toHalf(depth[i]);
    raw.set(conf, 24 + n * 2); raw.set(colors.get(written), 24 + n * 3);
    colors.delete(written);
    const packed = store(raw);
    parts.push(new Uint32Array([packed.length]), packed);
    written++;
    if (parts.length >= 60) { postMessage({ chunk: new Blob(parts) }); parts = []; }
  }

  let ids = null, tail = [], written0 = false;
  for (let at = 0; ; at += STEP) {
    while (!eof && read < at + WINDOW) await readMore();
    if (at >= read) break;
    if (!written0) { t0 = performance.now(); written0 = true; }
    // The window's frames; its first ones repeat keyframes of the window before, which carry the scale over.
    const next = Array.from({ length: WINDOW }, (_, i) => Math.min(at + i, read - 1));
    if (ids) KEYFRAMES.forEach((f, i) => next[i] = ids[f]);
    ids = next;
    const list = ids.map(i => feats[i]);
    const path = await run("temporal", { deep: part(list, 1), grid });
    const per = path.data.length / WINDOW, depths = [];
    const last = Math.min(WINDOW, read - at);  // past the end of the video there is nothing to keep
    for (let i = at ? OVERLAP - BLEND : 0; i < last; i += BATCH) {
      const n = Math.min(BATCH, last - i);
      const { data } = await run("decoder", { path: new ort.Tensor(path.type, path.data.subarray(i * per, (i + n) * per), [n, 64, ph * 2, pw * 2]),
                                              shallow: part(list.slice(i, i + n), 0), grid });
      for (let j = 0; j < n; j++) depths.push(resize(data.subarray(j * NW * NH, (j + 1) * NW * NH), NW, NH, w, h));
    }
    // The last 8 depth maps of one window fade into the same frames of the next.
    tail.forEach((d, i) => { const t = i / (BLEND - 1), e = depths[i]; for (let p = 0; p < d.length; p++) e[p] = d[p] * (1 - t) + e[p] * t; });
    const more = !eof || read > at + WINDOW;
    tail = more ? depths.splice(depths.length - BLEND) : [];
    for (const d of depths) {
      write(d);
      if (written % 2 === 0) postMessage({ stage: "convert", part: written / total, fps: written / (performance.now() - t0) * 1000, left: total - written });
    }
    const keep = new Set(ids);
    for (let i = 0; i < at + STEP + OVERLAP - BLEND; i++) if (!keep.has(i)) delete feats[i];
    if (!more) break;
  }
  if (!written) throw new Stop("noFrames");
  if (parts.length) postMessage({ chunk: new Blob(parts) });

  // ---- sound ----
  let audio = null;
  try {
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const c = await Conversion.init({ input: video.input, output, video: { discard: true }, trim: { start: from, end: from + written / fps }, showWarnings: false });
    if (c.isValid) { await c.execute(); audio = new Blob([output.target.buffer], { type: "audio/mp4" }); }
  } catch (e) { console.warn("no sound:", e); }

  const round = x => Math.round(x * 100) / 100, created = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  postMessage({ done: true, audio, meta: {
    version: 2, kind: "video", created, width: w, height: h, frameCount: written, fps, viewToImage: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    settings: { mode: 3, near: round(Math.max(0, percentile(seen, 0.5) * 0.9)), far: round(Math.min(10, percentile(seen, 99.5) * 1.05)), pointSize: 4, minConfidence: 1 },
    camera: "back", hasPose: false, hasAudio: !!audio,
  } });
}

onmessage = async ({ data }) => {
  try {
    if (data.op === "probe") { const v = await probe(data.file); postMessage({ info: { width: v.width, height: v.height, duration: v.end - v.first, fps: v.fps } }); }
    else await convert(data);
  } catch (e) {
    console.error(e);
    postMessage({ error: e instanceof Stop ? e.message : "failed" });
  }
};
