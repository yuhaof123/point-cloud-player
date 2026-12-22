// Finds captures in whatever the visitor drops or picks: a VID_… / IMG_… folder, a folder of them, or a .zip of either
// (Files on iPhone › Compress). Nothing is uploaded; files are read from disk as needed.

/// Dropped items → [{ path, file }], walking into folders.
export async function dropped(dataTransfer) {
  const entries = [...dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
  const loose = [...dataTransfer.files];
  if (!entries.length) return loose.map(file => ({ path: file.name, file }));
  const out = [];
  const walk = async (e, dir) => {
    if (e.isFile) { out.push({ path: dir + e.name, file: await new Promise((ok, no) => e.file(ok, no)) }); return; }
    const r = e.createReader();
    for (;;) {
      const batch = await new Promise((ok, no) => r.readEntries(ok, no));
      if (!batch.length) break;
      for (const c of batch) await walk(c, dir + e.name + "/");
    }
  };
  for (const e of entries) await walk(e, "");
  return out;
}
export const picked = list => [...list].map(file => ({ path: file.webkitRelativePath || file.name, file }));

/// The entries of a zip: { path, size, blob(progress) }. Reads the index only; data is unpacked when asked for.
async function zipEntries(file) {
  const view = async (a, b) => new DataView(await file.slice(a, b).arrayBuffer());
  const tailAt = Math.max(0, file.size - 65557), tail = await view(tailAt, file.size);
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error("zip");
  const u64 = (v, p) => v.getUint32(p, true) + v.getUint32(p + 4, true) * 2 ** 32;
  let n = tail.getUint16(e + 10, true), size = tail.getUint32(e + 12, true), at = tail.getUint32(e + 16, true);
  if ((n === 0xffff || size === 0xffffffff || at === 0xffffffff) && e >= 20 && tail.getUint32(e - 20, true) === 0x07064b50) {
    const p = u64(tail, e - 12), z = await view(p, p + 56);
    n = u64(z, 32); size = u64(z, 40); at = u64(z, 48);
  }
  const dir = await view(at, at + size), out = [], text = new TextDecoder();
  for (let p = 0, i = 0; i < n && p + 46 <= dir.byteLength; i++) {
    const method = dir.getUint16(p + 10, true), nameLen = dir.getUint16(p + 28, true), extraLen = dir.getUint16(p + 30, true);
    let packed = dir.getUint32(p + 20, true), full = dir.getUint32(p + 24, true), head = dir.getUint32(p + 42, true);
    const path = text.decode(new Uint8Array(dir.buffer, p + 46, nameLen));
    for (let x = p + 46 + nameLen, end = x + extraLen; x + 4 <= end;) {      // zip64 sizes
      const len = dir.getUint16(x + 2, true);
      if (dir.getUint16(x, true) === 1) {
        let q = x + 4;
        if (full === 0xffffffff) { full = u64(dir, q); q += 8; }
        if (packed === 0xffffffff) { packed = u64(dir, q); q += 8; }
        if (head === 0xffffffff) head = u64(dir, q);
      }
      x += 4 + len;
    }
    p += 46 + nameLen + extraLen + dir.getUint16(p + 32, true);
    if (path.endsWith("/")) continue;
    out.push({ path, size: full, blob: async progress => {
      const h = await view(head, head + 30), a = head + 30 + h.getUint16(26, true) + h.getUint16(28, true);
      const data = file.slice(a, a + packed);
      if (method === 0) return data;
      if (method !== 8) throw new Error("zip");
      let seen = 0;
      const count = new TransformStream({ transform(c, t) { seen += c.length; progress?.(seen / full); t.enqueue(c); } });
      return new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw")).pipeThrough(count)).blob();
    } });
  }
  return out;
}

/// Groups files by folder and keeps the folders that hold a capture:
/// [{ name, meta, frames(progress) → Blob, audio() → Blob | null }], newest first.
export async function captures(files) {
  const all = [];
  for (const { path, file } of files) {
    if (/\.zip$/i.test(path)) {
      const base = path.replace(/^.*\//, "").replace(/\.zip$/i, "");
      for (const e of await zipEntries(file)) all.push({ ...e, path: e.path.includes("/") ? e.path : base + "/" + e.path });
    } else all.push({ path, blob: async () => file });
  }
  const dirs = new Map();
  for (const f of all) {
    if (f.path.startsWith("__MACOSX/")) continue;
    const cut = f.path.lastIndexOf("/"), dir = f.path.slice(0, Math.max(0, cut));
    if (!dirs.has(dir)) dirs.set(dir, {});
    dirs.get(dir)[f.path.slice(cut + 1)] = f;
  }
  const out = [];
  for (const [dir, d] of dirs) {
    if (!d["meta.json"] || !d["frames.bin"]) continue;
    let meta;
    try { meta = JSON.parse(await (await d["meta.json"].blob()).text()); } catch (e) { continue; }
    if (!(meta.width > 0 && meta.height > 0)) continue;
    out.push({ name: dir.split("/").pop() || "capture", meta, frames: p => d["frames.bin"].blob(p),
               audio: async () => meta.hasAudio && d["audio.m4a"] ? d["audio.m4a"].blob() : null });
  }
  return out.sort((a, b) => (b.meta.created || "").localeCompare(a.meta.created || ""));
}

const crcTable = Uint32Array.from({ length: 256 }, (_, i) => { for (let k = 0; k < 8; k++) i = i & 1 ? 0xedb88320 ^ (i >>> 1) : i >>> 1; return i; });

/// A .zip of { name, blob } files, deflated, in a folder `dir`. Built from pieces so large captures don't need to fit in memory twice.
export async function makeZip(dir, files, progress) {
  const parts = [], index = [], text = new TextEncoder(), total = files.reduce((n, f) => n + f.blob.size, 0);
  let at = 0, done = 0;
  const put = p => { parts.push(p); at += p.size ?? p.length; };
  for (const { name, blob } of files) {
    const path = text.encode(dir + "/" + name);
    let crc = 0xffffffff;
    const sum = new TransformStream({ transform(c, t) {
      for (let i = 0; i < c.length; i++) crc = crcTable[(crc ^ c[i]) & 255] ^ (crc >>> 8);
      done += c.length; progress?.(done / total); t.enqueue(c);
    } });
    const packed = await new Response(blob.stream().pipeThrough(sum).pipeThrough(new CompressionStream("deflate-raw"))).blob();
    if (at + packed.size > 0xfffffffe || blob.size > 0xfffffffe) throw new Error("too large");
    const fields = new DataView(new ArrayBuffer(26));   // shared by the local header and the index
    fields.setUint16(0, 20, true); fields.setUint16(2, 0x800, true); fields.setUint16(4, 8, true);
    fields.setUint16(8, 0x21, true);                    // 1980-01-01
    fields.setUint32(10, (crc ^ 0xffffffff) >>> 0, true); fields.setUint32(14, packed.size, true);
    fields.setUint32(18, blob.size, true); fields.setUint16(22, path.length, true);
    const f = new Uint8Array(fields.buffer), offset = new Uint8Array(new Uint32Array([at]).buffer);
    index.push(new Uint8Array([0x50, 0x4b, 1, 2, 20, 0, ...f, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ...offset, ...path]));
    put(new Uint8Array([0x50, 0x4b, 3, 4, ...f, ...path]));
    put(packed);
  }
  const start = at;
  index.forEach(put);
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
  end.setUint32(12, at - start, true); end.setUint32(16, start, true);
  parts.push(new Uint8Array(end.buffer));
  return new Blob(parts, { type: "application/zip" });
}
