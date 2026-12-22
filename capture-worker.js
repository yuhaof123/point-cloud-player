// Reads a capture's frames.bin in pieces (files can be several GB) and unpacks frames off the main thread.
import { decode } from "./lzfse.js";
import { stabilize } from "./stabilize.js";

const reader = new FileReaderSync();
const bytes = (a, b) => new Uint8Array(reader.readAsArrayBuffer(file.slice(a, b)));
let file, meta, orient, size, offsets = [], poses = null;

function open(m) {
  ({ file, meta, orient } = m);
  size = 24 + meta.width * meta.height * 6 + (meta.hasPose ? 64 : 0);
  offsets = [];
  // Each frame is a 4-byte length followed by its data.
  for (let pos = 0; pos + 4 <= file.size;) {
    const n = new DataView(bytes(pos, pos + 4).buffer).getUint32(0, true);
    if (!n || pos + 4 + n > file.size) break;
    offsets.push([pos + 4, n]);
    pos += 4 + n;
  }
  return { count: offsets.length, autoTurn: meta.hasPose ? autoTurn() : null };
}
const frame = i => { const [p, n] = offsets[i]; return decode(bytes(p, p + n), size); };
const pose = f => f.length >= size ? new Float32Array(f.slice(size - 64, size).buffer) : null;   // column-major camera → world

/// Quarter turns (counter-clockwise) that put real "up" at the top, from gravity: the app is portrait-only, so sideways
/// shots are stored lying down. null when the camera looked mostly straight up or down.
function autoTurn() {
  const n = offsets.length;
  if (!n) return null;
  const sample = [...new Set(Array.from({ length: 15 }, (_, j) => Math.floor(j * (n - 1) / 14)))];
  let x = 0, y = 0;
  for (const i of sample) {
    const m = pose(frame(i));
    if (!m) return null;
    const a = m[1], b = -m[5];
    x += orient[0] * a + orient[1] * b;
    y -= orient[2] * a + orient[3] * b;
  }
  if (Math.hypot(x, y) <= 0.5 * sample.length) return null;
  return Math.abs(y) >= Math.abs(x) ? (y > 0 ? 0 : 2) : (x > 0 ? 1 : 3);
}

function stab(strength) {
  if (!poses) {
    poses = [];
    for (let i = 0; i < offsets.length; i++) {
      const m = pose(frame(i));
      if (!m) throw new Error("no pose");
      poses.push([m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]]);
      if (i % 50 === 0) postMessage({ progress: i / offsets.length });
    }
  }
  const k = Array.from(new Float32Array(frame(0).slice(8, 24).buffer));
  return stabilize(poses, meta.fps > 0 ? meta.fps : 30, strength, k, meta.width, meta.height, orient);
}

onmessage = ({ data }) => {
  const { id, op } = data;
  try {
    if (op === "frame") { const f = frame(data.index).buffer; postMessage({ id, result: f }, [f]); }
    else postMessage({ id, result: op === "open" ? open(data) : stab(data.strength) });
  } catch (e) { postMessage({ id, error: String(e.message || e) }); }
};
