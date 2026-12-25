// Point Cloud Player: opens captures from the PointCloudCam app in the browser, plays them, lets you orbit while they play,
// and records what you see. Plain WebGL2. The look, colors and 3D controls follow the phone app; tools/player.html is
// the older version that needs a local Python server.
import { dropped, picked, captures, makeZip } from "./files.js";
import { countVisit, countUse } from "./stats.js";

// ---------- text ----------
let lang = null;
try { lang = localStorage.getItem("pcc-lang"); } catch (e) {}
const zh = lang ? lang === "zh" : (navigator.language || "").startsWith("zh");
document.documentElement.lang = zh ? "zh-Hans" : "en";
const T = zh ? {
  settings: "设置", mode: "颜色", m0: "伪彩", m1: "灰度", m2: "点云", m3: "RGB 点云",
  near: "近", far: "远", units: "单位", size: "点大小", conf: "置信度", c0: "全部", c1: "中及以上", c2: "仅高",
  input: "操作方式", i0: "触控板", i1: "鼠标 / Magic Mouse", loop: "循环播放", reset: "复位视角",
  turn: "画面方向", t1: "向左转 90°", t3: "向右转 90°", turnAuto: "（按拍摄时的重力自动）",
  action: "运动模式", a0: "关", a1: "弱", a2: "中", a3: "强", stabLoading: "正在计算相机路径…",
  hint: "空格 播放/暂停 · ←/→ 逐帧 · V 开始/停止录制 · R 复位 · T 旋转 90° · H 设置 · F 全屏 · 1–4 颜色。录制的只是画面（不含按钮、面板和两边的黑边），画面比例跟拍摄时一样；全屏后录得更清晰。",
  hintTouch: "录制的只是画面，不含按钮、面板和黑边，画面比例跟拍摄时一样。",
  loading: "加载中…", play: "播放 (空格)", pause: "暂停 (空格)", record: "录制画面 (V)", stop: "停止录制并保存 (V)", gear: "设置 (H)",
  noRec: "这个浏览器不支持录制画布，请用 Chrome 或 Safari。", saved: "已保存：",
  tipsTitle: "3D 视图操作", help: "操作说明", close: "关闭",
  trackpad: [["双指滑动", "旋转"], ["双指捏合", "缩放"], ["⌥ + 双指滑动", "平移"], ["双击", "复位视角"]],
  mouse: [["按住拖动", "旋转"], ["上下滑动 / 滚轮", "缩放"], ["⇧ + 拖动", "平移"], ["双击", "复位视角"]],
  touch: [["单指拖动", "旋转"], ["双指捏合", "缩放"], ["双指拖动", "平移"]],
  title: "点云播放器", lead: "打开 PointCloudCam 拍摄的素材，随心拖动视角，将所见画面录成视频。",
  licenses: "使用的开源软件", privacy: "隐私政策", support: "技术支持", openVideo: "选择其他视频", any: "没有 PointCloudCam 也能用",
  any1: "选一段普通视频，这个页面会估计每个像素的远近，把它变成点云。计算在浏览器里进行，需要较新的 Chrome、Edge 或 Safari，第一次要下载约 90 MB。",
  convert: "把视频变成点云", from: "从第几秒开始", length: "长度", l5: "5 秒", l10: "10 秒", l30: "30 秒", l60: "60 秒",
  lens: "拍摄镜头", z0: "超广角（手机 0.5×）", z1: "普通（手机 1×）", z2: "长焦（手机 2×）",
  quality: "精细度", q0: "快", q1: "精细", start: "开始转换", keep: "保存点云", keeping: "正在打包…",
  convertNote: "拍摄镜头选错了，转动视角时场景会被拉长或压扁。转换时请保持这个页面打开。",
  getModel: "正在下载模型…", prepare: "正在准备显卡…", converting: "正在转换…", left: "约剩",
  badVideo: "这个视频打不开。请换一个 MP4 或 MOV 文件。", noCodec: "这个浏览器不能解码这段视频。请换 Chrome 或 Safari，或先把视频转成 H.264 的 MP4。",
  noGPU: "这个浏览器或显卡不支持转换视频。请用较新的 Chrome、Edge 或 Safari，播放点云不受影响。",
  noFrames: "开始时间超过了视频长度，请改小一点。", noModel: "模型下载失败，请检查网络后再试。",
  failed: "转换中断了，可能是显存不够。请把精细度改成“快”，或关掉其他占用显卡的页面再试。",
  tooLarge: "点云太大，无法打包成 .zip。请转换短一点的片段。",
  drop: "把拍摄文件夹、.zip 或普通视频拖到这里", dropTouch: "打开 .zip 或普通视频", openZip: "选择 .zip", openFolder: "选择文件夹",
  how: "怎么导出拍摄", how1: "在 PointCloudCam 的图库里打开一个拍摄。",
  how2: "点分享按钮，选“导出点云文件 (.zip)”，存到“文件”。", how3: "在这个页面选择这个 .zip。",
  local: "所有文件均在本地处理，无需上传。", other: "打开其他", pick: "选择一个拍摄", back: "返回",
  reading: "正在读取…", unzip: "正在解压…", photo: "照片", video: "视频",
  noCapture: "没有找到拍摄。请选 VID_ 或 IMG_ 文件夹（里面有 meta.json 和 frames.bin），或者它的 .zip。",
  badFile: "这个文件打不开，可能不完整。请重新导出或重新下载后再试。",
  noGL: "这个浏览器不支持 WebGL2，请用较新的 Chrome、Edge 或 Safari。"
} : {
  settings: "Settings", mode: "Color", m0: "False Color", m1: "Grayscale", m2: "Points", m3: "RGB Points",
  near: "Near", far: "Far", units: "Units", size: "Point Size", conf: "Confidence", c0: "All", c1: "Medium+", c2: "High",
  input: "Input", i0: "Trackpad", i1: "Mouse / Magic Mouse", loop: "Loop", reset: "Reset View",
  turn: "Orientation", t1: "90° left", t3: "90° right", turnAuto: " (auto, from gravity)",
  action: "Action Mode", a0: "Off", a1: "Low", a2: "Medium", a3: "High", stabLoading: "Computing camera path…",
  hint: "Space play/pause · ←/→ step · V start/stop recording · R reset · T turn 90° · H settings · F full screen · 1–4 color. Recording captures the picture only (no buttons, panels or black bars) in the capture's own shape; go full screen for a sharper video.",
  hintTouch: "Recording captures the picture only (no buttons, panels or black bars) in the capture's own shape.",
  loading: "Loading…", play: "Play (Space)", pause: "Pause (Space)", record: "Record the view (V)", stop: "Stop and save (V)", gear: "Settings (H)",
  noRec: "This browser can't record a canvas; use Chrome or Safari.", saved: "Saved: ",
  tipsTitle: "3D View Controls", help: "Controls", close: "Close",
  trackpad: [["Two-finger swipe", "Rotate"], ["Pinch", "Zoom"], ["⌥ + two-finger swipe", "Pan"], ["Double-click", "Reset view"]],
  mouse: [["Click and drag", "Rotate"], ["Scroll up / down", "Zoom"], ["⇧ + drag", "Pan"], ["Double-click", "Reset view"]],
  touch: [["Drag", "Rotate"], ["Pinch", "Zoom"], ["Two-finger drag", "Pan"]],
  title: "Point Cloud Player", lead: "Open what you shot with PointCloudCam, drag to look around, and record what you see.",
  licenses: "Open-source software used", privacy: "Privacy Policy", support: "Support", openVideo: "Any video", any: "No PointCloudCam? Use any video",
  any1: "Pick an ordinary video and this page estimates how far away every pixel is and turns it into a point cloud. It runs in your browser, needs a recent Chrome, Edge or Safari, and downloads about 90 MB the first time.",
  convert: "Turn a video into a point cloud", from: "Start at (seconds)", length: "Length", l5: "5 seconds", l10: "10 seconds", l30: "30 seconds", l60: "60 seconds",
  lens: "Shot with", z0: "Ultra-wide (phone 0.5×)", z1: "Normal (phone 1×)", z2: "Telephoto (phone 2×)",
  quality: "Detail", q0: "Fast", q1: "Fine", start: "Convert", keep: "Save point cloud", keeping: "Packing…",
  convertNote: "With the wrong lens, the scene looks stretched or flattened when you turn it. Keep this page open while it converts.",
  getModel: "Downloading the model…", prepare: "Preparing the graphics card…", converting: "Converting…", left: "about",
  badVideo: "This video can't be opened. Try an MP4 or MOV file.", noCodec: "This browser can't decode this video. Try Chrome or Safari, or convert it to an H.264 MP4 first.",
  noGPU: "This browser or graphics card can't convert videos. Use a recent Chrome, Edge or Safari. Playing captures still works.",
  noFrames: "The start time is past the end of the video. Choose an earlier one.", noModel: "The model didn't download. Check your connection and try again.",
  failed: "The conversion stopped, probably because the graphics card ran out of memory. Set Detail to Fast, or close other heavy pages, and try again.",
  tooLarge: "This point cloud is too large for a .zip. Convert a shorter part.",
  drop: "Drop a capture folder, .zip or any video here", dropTouch: "Open a .zip or any video", openZip: "Choose .zip", openFolder: "Choose folder",
  how: "Exporting a capture", how1: "Open a capture in the PointCloudCam library.",
  how2: "Tap the share button, choose Export Point Cloud File (.zip) and save it to Files.", how3: "Choose the .zip on this page.",
  local: "Your files never leave your device.", other: "Open another", pick: "Choose a capture", back: "Back",
  reading: "Reading…", unzip: "Unpacking…", photo: "Photo", video: "Video",
  noCapture: "No capture found. Choose a VID_ or IMG_ folder (it holds meta.json and frames.bin), or a .zip of one.",
  badFile: "This file can't be opened; it may be incomplete. Export or download it again and retry.",
  noGL: "This browser doesn't support WebGL2. Use a recent Chrome, Edge or Safari."
};
const touch = matchMedia("(pointer: coarse)").matches;
if (touch) { T.drop = T.dropTouch; T.hint = T.hintTouch; }   // no dragging files in and no keyboard
document.querySelectorAll("[data-t]").forEach(e => e.textContent = T[e.dataset.t]);
const $ = id => document.getElementById(id);
const statusEl = $("status");
document.title = T.title;
$("lang").textContent = zh ? "English" : "中文";
$("lang").onclick = () => { try { localStorage.setItem("pcc-lang", zh ? "en" : "zh"); } catch (e) {} location.reload(); };

// ---------- settings (per capture defaults come from meta.json) ----------
const DEFAULTS = { mode: 3, near: 0.2, far: 3, size: 4, conf: 1, input: "trackpad", loop: true,
                   units: navigator.language === "en-US" ? "ft" : "m", tipsOpen: true };
let S = Object.assign({}, DEFAULTS);
try { Object.assign(S, JSON.parse(localStorage.getItem("pcc-player") || "{}")); } catch (e) {}
const save = () => { try { localStorage.setItem("pcc-player", JSON.stringify(S)); } catch (e) {} };
function formatDistance(m) {
  if (S.units !== "ft") return m.toFixed(2) + " m";
  const inches = Math.round(m / 0.0254);
  return `${Math.floor(inches / 12)}′ ${inches % 12}″`;
}
const binders = [];
function bind(id, key, fmt) {
  const el = $(id), out = el.parentElement.querySelector("output");
  const show = () => { if (el.type === "checkbox") el.checked = S[key]; else el.value = S[key]; if (out) out.textContent = fmt ? fmt(S[key]) : S[key]; };
  show(); binders.push(show);
  el.addEventListener("input", () => {
    S[key] = el.type === "checkbox" ? el.checked : typeof DEFAULTS[key] === "string" ? el.value : Number(el.value);
    if (key === "near" && S.far < S.near + 0.1) S.far = S.near + 0.1;
    if (key === "far" && S.near > S.far - 0.1) S.near = Math.max(0, S.far - 0.1);
    binders.forEach(b => b()); save(); rebuild = true;
  });
}
bind("mode", "mode"); bind("near", "near", formatDistance); bind("far", "far", formatDistance); bind("units", "units");
bind("size", "size"); bind("conf", "conf"); bind("input", "input"); bind("loop", "loop");
$("input").addEventListener("input", () => renderTips());
if (touch) $("input").parentElement.style.display = "none";

function renderTips() {
  $("tipsList").innerHTML = T[touch ? "touch" : S.input === "mouse" ? "mouse" : "trackpad"]
    .map(([how, what]) => `<div class="tip"><span>${how}</span><span>${what}</span></div>`).join("");
}
function showTips(open) { S.tipsOpen = open; save(); $("tips").classList.toggle("closed", !open); $("help").classList.toggle("closed", open); }
$("help").title = T.help; $("tipsClose").title = T.close;
$("help").onclick = () => showTips(true);
$("tipsClose").onclick = () => showTips(false);
renderTips(); showTips(S.tipsOpen);
const panel = $("panel");
$("gear").title = T.gear; $("gear").onclick = () => panel.classList.toggle("open");
$("reset3d").onclick = () => resetView();
function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(() => {});
}

// ---------- math (column-major 4×4) ----------
const sub = (a, b) => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const add = (a, b) => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const scale = (a, s) => [a[0]*s, a[1]*s, a[2]*s];
const dot = (a, b) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const cross = (a, b) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0]/l, a[1]/l, a[2]/l]; };
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), o = new Float32Array(16);
  o[0] = f / aspect; o[5] = f; o[10] = (far + near) / (near - far); o[11] = -1; o[14] = 2 * far * near / (near - far);
  return o;
}
function lookAt(eye, target, up) {
  const z = norm(sub(eye, target)), x = norm(cross(up, z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
                           -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
const forwardOf = (yaw, pitch) => [Math.sin(yaw)*Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw)*Math.cos(pitch)];
function axesOf(yaw, pitch) {
  const z = scale(forwardOf(yaw, pitch), -1), x = norm(cross([0, 1, 0], z));
  return { right: x, up: cross(z, x) };
}
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- WebGL ----------
const canvas = $("c");
const gl = canvas.getContext("webgl2", { antialias: true });
if (!gl) { $("error").textContent = T.noGL; document.body.dataset.screen = "home"; throw new Error("WebGL2 unavailable"); }
function shader(type, src) {
  const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
  return s;
}
const prog = gl.createProgram();
gl.attachShader(prog, shader(gl.VERTEX_SHADER, `#version 300 es
layout(location=0) in vec3 aPos;
layout(location=1) in vec4 aColor;   // rgb + distance / 10 m
uniform mat4 uView, uProj;
uniform float uSize, uNear, uFar;   // uSize: screen pixels per meter of sensor-pixel footprint
uniform int uMode;
out vec3 vColor;
vec3 turbo(float t) {
  const vec4 kR4 = vec4(0.13572138, 4.61539260, -42.66032258, 132.13108234);
  const vec4 kG4 = vec4(0.09140261, 2.19418839, 4.84296658, -14.18503333);
  const vec4 kB4 = vec4(0.10667330, 12.64194608, -60.58204836, 110.36276771);
  const vec2 kR2 = vec2(-152.94239396, 59.28637943);
  const vec2 kG2 = vec2(4.27729857, 2.82956604);
  const vec2 kB2 = vec2(-89.90310912, 27.34824973);
  t = clamp(t, 0.0, 1.0);
  vec4 v4 = vec4(1.0, t, t*t, t*t*t); vec2 v2 = v4.zw * v4.z;
  return clamp(vec3(dot(v4,kR4)+dot(v2,kR2), dot(v4,kG4)+dot(v2,kG2), dot(v4,kB4)+dot(v2,kB2)), 0.0, 1.0);
}
void main() {
  vec4 v = uView * vec4(aPos, 1.0);
  gl_Position = uProj * v;
  // A sensor pixel at distance d is d / fx meters wide; at rest (-v.z = d) every point is the same size and the
  // picture is closed whatever the distance; orbiting or zooming makes near points bigger, far ones smaller.
  gl_PointSize = clamp(uSize * -aPos.z / max(-v.z, 0.05), 1.0, 96.0);
  float t = clamp((aColor.a * 10.0 - uNear) / max(uFar - uNear, 0.01), 0.0, 1.0);
  vColor = uMode == 0 ? turbo(1.0 - t) : uMode == 1 ? vec3(1.0 - t) : uMode == 2 ? vec3(mix(1.0, 0.18, t)) : aColor.rgb;
}`));
gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, `#version 300 es
precision mediump float;
in vec3 vColor; out vec4 o;
void main() { vec2 q = gl_PointCoord - 0.5; if (dot(q, q) > 0.25) discard; o = vec4(vColor, 1.0); }`));
gl.linkProgram(prog);
const U = n => gl.getUniformLocation(prog, n);
const uni = { view: U("uView"), proj: U("uProj"), size: U("uSize"), near: U("uNear"), far: U("uFar"), mode: U("uMode") };
const vao = gl.createVertexArray(), posBuf = gl.createBuffer(), colBuf = gl.createBuffer();
gl.bindVertexArray(vao);
gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.enableVertexAttribArray(1); gl.vertexAttribPointer(1, 4, gl.UNSIGNED_BYTE, true, 0, 0);
gl.bindVertexArray(null);

// ---------- capture ----------
const worker = new Worker(new URL("./capture-worker.js", import.meta.url), { type: "module" });
const waiting = new Map();
let askId = 0;
worker.onmessage = ({ data }) => {
  if (data.progress !== undefined) { if (action && !stab) statusEl.textContent = `${T.stabLoading} ${Math.round(data.progress * 100)}%`; return; }
  const { ok, no } = waiting.get(data.id);
  waiting.delete(data.id);
  if (data.error) no(new Error(data.error)); else ok(data.result);
};
worker.onerror = e => { waiting.forEach(w => w.no(new Error(e.message))); waiting.clear(); };
const ask = (op, args) => new Promise((ok, no) => { waiting.set(++askId, { ok, no }); worker.postMessage({ id: askId, op, ...args }); });
let meta = null, W = 0, H = 0, fps = 30, count = 0;
let orient = [1, 0, 0, 1];   // screen right / down → steps in the depth map (like screenOrientation in the app)
const HALF = new Float32Array(65536);   // Float16 → Float32
for (let i = 0; i < 65536; i++) {
  const s = i & 0x8000 ? -1 : 1, e = (i >> 10) & 31, f = i & 1023;
  HALF[i] = e === 0 ? s * f * 2 ** -24 : e === 31 ? (f ? NaN : s * Infinity) : s * (1 + f / 1024) * 2 ** (e - 15);
}
function decode(buf) {
  const v = new DataView(buf), n = W * H;
  const k = [0, 1, 2, 3].map(i => v.getFloat32(8 + i * 4, true));
  const h16 = new Uint16Array(buf.slice(24, 24 + 2 * n));
  const depth = new Float32Array(n);
  for (let i = 0; i < n; i++) depth[i] = HALF[h16[i]];
  const bytes = new Uint8Array(buf);
  return { k, depth, conf: bytes.subarray(24 + 2 * n, 24 + 3 * n), rgb: bytes.subarray(24 + 3 * n, 24 + 6 * n) };
}

let positions = new Float32Array(0), colors = new Uint8Array(0), pointCount = 0;
let shown = null, rebuild = false;
// Action Mode (from the worker): per-frame rotation into the stabilized camera, and the kept window (tangents).
let stab = null, action = 0;
function setAction(level) {
  action = level; $("action").value = level;
  if (!level) { stab = null; rebuild = true; return; }
  statusEl.textContent = T.stabLoading;
  ask("stab", { strength: level }).then(s => {
    if (action === level) { stab = s; rebuild = true; }
    statusEl.textContent = "";
  }).catch(() => { statusEl.textContent = ""; });
}
$("action").addEventListener("input", e => setAction(Number(e.target.value)));
// Orientation: quarter turns counter-clockwise, applied last. Starts from gravity (meta.autoTurn) for captures
// with poses — the app is portrait-only, so sideways shots are stored lying down; a manual choice is remembered.
let turn = 0;
const turnKey = () => "pcc-turn:" + meta.name + ":" + (meta.created || "");
function setTurn(k, remember) {
  if (recorder) return;   // the recording keeps its shape
  turn = ((k % 4) + 4) % 4; $("turn").value = turn; rebuild = true;
  const auto = meta.autoTurn ?? 0;
  $("turn").title = turn === auto && meta.autoTurn != null ? T.turnAuto : "";
  if (remember) try { if (turn === auto) localStorage.removeItem(turnKey()); else localStorage.setItem(turnKey(), turn); } catch (e) {}
}
$("turn").addEventListener("input", e => setTurn(Number(e.target.value), true));
/// Depth pixels → points in the upright view space (x right, y up, z toward the viewer), as the app does.
/// Action Mode: turned into the stabilized camera and trimmed to the kept window, so nothing moves at the edges.
function buildPoints(f, index) {
  const R = stab && stab.rot[Math.min(index, stab.rot.length - 1)];
  const margin = 3 / f.k[0];   // three sensor pixels past the window: the frame's edge is cut straight later
  const wx = stab ? stab.window[0] + margin : 0, wy = stab ? stab.window[1] + margin : 0;
  const n = W * H;
  if (positions.length < n * 3) { positions = new Float32Array(n * 3); colors = new Uint8Array(n * 4); }
  const [fx, fy, cx, cy] = f.k, [p0x, p0y, p1x, p1y] = orient;
  const tc = [1, 0, -1, 0][turn], ts = [0, 1, 0, -1][turn];
  let c = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, d = f.depth[i];
    if (!(d > S.near && d < S.far) || f.conf[i] < S.conf) continue;
    const a = (x + 0.5 - cx) * d / fx, b = (y + 0.5 - cy) * d / fy;   // right / down in the depth map
    let px = p0x * a + p0y * b, py = -(p1x * a + p1y * b), pz = -d;
    if (R) {
      const qx = R[0] * px + R[1] * py + R[2] * pz, qy = R[3] * px + R[4] * py + R[5] * pz, qz = R[6] * px + R[7] * py + R[8] * pz;
      if (!(qz < 0) || Math.abs(qx) > -qz * wx || Math.abs(qy) > -qz * wy) continue;
      px = qx; py = qy; pz = qz;
    }
    if (turn) { const x0 = px; px = tc * x0 - ts * py; py = ts * x0 + tc * py; }
    positions[c*3] = px; positions[c*3 + 1] = py; positions[c*3 + 2] = pz;
    colors[c*4] = f.rgb[i*3]; colors[c*4 + 1] = f.rgb[i*3 + 1]; colors[c*4 + 2] = f.rgb[i*3 + 2];
    colors[c*4 + 3] = Math.min(255, Math.round(d * 25.5));
    c++;
  }
  pointCount = c;
  gl.bindBuffer(gl.ARRAY_BUFFER, posBuf); gl.bufferData(gl.ARRAY_BUFFER, positions.subarray(0, c * 3), gl.DYNAMIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, colBuf); gl.bufferData(gl.ARRAY_BUFFER, colors.subarray(0, c * 4), gl.DYNAMIC_DRAW);
}

// Frames are unpacked one by one in the worker; keep a window of decoded frames around the playhead.
const cache = new Map();   // index → frame | "loading"
let inflight = 0;
function want(from) {
  for (const i of cache.keys()) {
    const ahead = (i - from + count) % count;      // wraps, so the start is kept ready while looping
    if (ahead > 60 && ahead < count - 4) cache.delete(i);
  }
  for (let j = 0; j < 30 && inflight < 6; j++) {
    const i = (from + j) % count;
    if (cache.has(i)) continue;
    cache.set(i, "loading"); inflight++;
    ask("frame", { index: i }).then(b => cache.set(i, decode(b)))
      .catch(() => cache.delete(i)).finally(() => inflight--);
  }
}

// ---------- playback ----------
const audio = new Audio();
let hasAudio = false, playing = false, t = 0, clockStart = 0, clockT = 0;
const frameIndex = () => Math.min(count - 1, Math.max(0, Math.floor(t * fps + 1e-6)));
const duration = () => count / fps;
function fmt(s) { s = Math.max(0, s); return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`; }
function setPlaying(on) {
  if (count < 2) on = false;
  playing = on;
  $("playIcon").setAttribute("d", on ? "M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" : "M7 4.5v15l12.5-7.5z");
  $("play").title = on ? T.pause : T.play;
  clockStart = performance.now(); clockT = t;
  if (hasAudio) {
    if (on) { audioGraph(); audio.currentTime = t; audio.play().catch(() => {}); } else audio.pause();
  }
}
function seek(to) {
  t = Math.min(Math.max(0, to), Math.max(0, duration() - 1 / fps));
  clockStart = performance.now(); clockT = t;
  if (hasAudio) audio.currentTime = t;
}
$("play").onclick = () => setPlaying(!playing);
$("seek").addEventListener("input", e => { seek(Number(e.target.value) / fps); });
function step(n) { setPlaying(false); seek((frameIndex() + n) / fps); }

// ---------- recording ----------
// The canvas is recorded as it is drawn (drags and zooms included); the sound goes through Web Audio
// so it can be both heard and recorded.
const recCanvas = document.createElement("canvas"), recCtx = recCanvas.getContext("2d");
// The picture's rectangle on the canvas in device pixels, whole and even, shared by the scissor and the recording.
function frameRect(cw, ch) {
  const [fw, fh] = home ? home.frame : [1, 1];
  const w = Math.max(2, Math.floor(cw * Math.min(1, fw) / 2) * 2), h = Math.max(2, Math.floor(ch * Math.min(1, fh) / 2) * 2);
  return [(cw - w) >> 1, (ch - h) >> 1, w, h];
}
function copyFrame() {
  const [x, y, w, h] = frameRect(canvas.width, canvas.height);
  // canvas y runs down, GL's up; the rect is centered so both agree
  recCtx.drawImage(canvas, x, y, w, h, 0, 0, recCanvas.width, recCanvas.height);
}
let actx = null, audioDest = null, recorder = null, recStart = 0, recType = "";
function audioGraph() {
  if (actx || !hasAudio) return;
  actx = new AudioContext();
  const src = actx.createMediaElementSource(audio);
  audioDest = actx.createMediaStreamDestination();
  src.connect(actx.destination); src.connect(audioDest);
}
function pickType() {
  for (const ty of ["video/mp4;codecs=avc1.640034,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4",
                    "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"])
    if (MediaRecorder.isTypeSupported(ty)) return ty;
  return "";
}
function startRecording() {
  if (!window.MediaRecorder || !canvas.captureStream) { alert(T.noRec); return; }
  audioGraph();
  if (actx && actx.state === "suspended") actx.resume();
  // Only the picture is recorded: the part of the canvas it fills at rest, copied after every frame (see draw).
  [, , recCanvas.width, recCanvas.height] = frameRect(canvas.width, canvas.height);
  copyFrame();
  const stream = recCanvas.captureStream(60);
  if (audioDest) audioDest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
  recType = pickType();
  const chunks = [];
  recorder = new MediaRecorder(stream, { mimeType: recType || undefined, videoBitsPerSecond: 24e6, audioBitsPerSecond: 192e3 });
  recorder.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
  recorder.onstop = () => {
    const ext = recType.startsWith("video/mp4") ? "mp4" : "webm";
    const d = new Date(), p = n => String(n).padStart(2, "0");
    const name = `${meta.name}_view_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.${ext}`;
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(chunks, { type: recType || "video/webm" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  };
  recorder.start(1000);
  countUse("record-view");
  recStart = performance.now();
  document.body.classList.add("recording");
  $("recIcon").outerHTML = '<rect id="recIcon" x="6" y="6" width="12" height="12" rx="2"/>';
  $("recBtn").title = T.stop;
  if (!playing) setPlaying(true);
}
function stopRecording() {
  if (!recorder) return;
  recorder.stop(); recorder = null;
  document.body.classList.remove("recording");
  $("recIcon").outerHTML = '<circle id="recIcon" cx="12" cy="12" r="7"/>';
  $("recBtn").title = T.record;
}
$("recBtn").title = T.record;
$("recBtn").onclick = () => recorder ? stopRecording() : startRecording();

addEventListener("keydown", e => {
  if (!meta) return;
  if (e.metaKey || e.ctrlKey || e.target.tagName === "SELECT") return;
  const k = e.key.toLowerCase();
  if (k === " ") { e.preventDefault(); setPlaying(!playing); }
  else if (k === "arrowright") step(1);
  else if (k === "arrowleft") step(-1);
  else if (k === "v") recorder ? stopRecording() : startRecording();
  else if (k === "h") panel.classList.toggle("open");
  else if (k === "f") toggleFullscreen();
  else if (k === "r") resetView();
  else if (k === "t") setTurn(turn + (e.shiftKey ? 1 : 3), true);
  else if (k >= "1" && k <= "4") { S.mode = Number(k) - 1; binders.forEach(b => b()); save(); }
});

// ---------- view: an orbit around a point ahead of the camera; at rest it is exactly the camera's view ----------
const view = { target: [0, 0, -1.5], yaw: 0, pitch: 0, dist: 1.5, fovy: 1 };
let home = null, manual = false, returning = false, pivot = null;
function homeView(aspect) {
  const halfW = W / 2 / shown.k[0], halfH = H / 2 / shown.k[1];
  const rotated = (orient[0] === 0) !== (turn % 2 === 1);
  const keep = stab ? stab.keep : 1;   // Action Mode: the kept window fills the view
  // Without Action Mode the frame stops one sensor pixel inside the depth map, so the outermost points
  // (centered half a pixel in) reach past it and the scissor cuts a straight, gap-free edge.
  const inset = stab ? 0 : 1 / shown.k[0];
  const across = (rotated ? halfH : halfW) * keep - inset, down = (rotated ? halfW : halfH) * keep - inset;
  const d = shown.depth[(H >> 1) * W + (W >> 1)];
  if (d > 0 && isFinite(d)) pivot = pivot === null ? d : lerp(pivot, d, 0.1);
  const pv = Math.min(Math.max(pivot || 1.5, 0.3), 8);
  const fovy = 2 * Math.atan(Math.max(down, across / aspect)), tan = Math.tan(fovy / 2);
  // frame: the part of the canvas the picture fills at rest (width, height fractions) — what gets recorded
  return { target: [0, 0, -pv], yaw: 0, pitch: 0, dist: pv, fovy, frame: [across / aspect / tan, down / tan] };
}
function resetView() { if (manual) returning = true; }
function touched() {
  returning = false;
  if (!manual && home) { Object.assign(view, home, { target: home.target.slice() }); manual = true; }
}
let drag = null;
const fingers = new Map();   // touch: one finger orbits, two pinch and pan
const spread = () => { const [a, b] = [...fingers.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) || 1 }; };
canvas.addEventListener("pointerdown", e => {
  touched(); drag = { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.shiftKey || e.altKey };
  if (e.pointerType === "touch") fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener("pointermove", e => {
  if (!drag) return;
  touched();
  if (fingers.size === 2 && fingers.has(e.pointerId)) {
    const was = spread();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const now = spread();
    zoom(was.d / now.d); pan(now.x - was.x, now.y - was.y);
    return;
  }
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY;
  if (drag.pan) pan(dx, dy); else rotate(dx, dy);
});
function pan(dx, dy) {
  const { right, up } = axesOf(view.yaw, view.pitch);
  const k = view.dist * 2 * Math.tan(view.fovy / 2) / canvas.clientHeight;
  view.target = add(view.target, add(scale(right, -dx * k), scale(up, dy * k)));
}
function rotate(dx, dy) {
  view.yaw += dx * 0.005;
  view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch - dy * 0.005));
}
const zoom = f => { view.dist = Math.min(50, Math.max(0.05, view.dist * f)); };
const endDrag = e => {
  fingers.delete(e.pointerId);
  const rest = [...fingers.values()][0];
  drag = rest ? { ...rest, pan: false } : null;
};
canvas.addEventListener("pointerup", endDrag);
canvas.addEventListener("pointercancel", endDrag);
canvas.addEventListener("contextmenu", e => e.preventDefault());
canvas.addEventListener("dblclick", () => resetView());
addEventListener("wheel", e => {
  if (!meta) return;
  e.preventDefault();
  if (e.target !== canvas) return;
  touched();
  const k = e.deltaMode === 1 ? 16 : 1, dx = e.deltaX * k, dy = e.deltaY * k;
  if (e.ctrlKey) zoom(Math.exp(dy * 0.01));
  else if (S.input === "trackpad") { if (e.altKey) pan(-dx, -dy); else rotate(-dx * 0.8, -dy * 0.8); }
  else if (Math.abs(dy) >= Math.abs(dx)) zoom(Math.exp(dy * 0.002));
  else view.yaw -= dx * 0.004;
}, { passive: false });
let gestureDist = 1;
addEventListener("gesturestart", e => { e.preventDefault(); if (touch) return; touched(); gestureDist = view.dist; });
addEventListener("gesturechange", e => { e.preventDefault(); if (touch) return; touched(); view.dist = gestureDist; zoom(1 / e.scale); });
addEventListener("gestureend", e => e.preventDefault());

// Controls fade out after a few seconds without the pointer moving (never while a panel is open).
let idleTimer = 0;
function wake() {
  document.body.classList.remove("idle");
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { if (!panel.classList.contains("open")) document.body.classList.add("idle"); }, 3000);
}
addEventListener("pointermove", wake); addEventListener("pointerdown", wake); addEventListener("keydown", wake); wake();

// ---------- draw ----------
let shownIndex = -1;
function draw() {
  requestAnimationFrame(draw);
  if (!meta) return;
  const dpr = devicePixelRatio || 1;
  const cw = Math.round(canvas.clientWidth * dpr) & ~1, ch = Math.round(canvas.clientHeight * dpr) & ~1;  // even: video encoders need it
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  const aspect = cw / Math.max(ch, 1);

  if (playing) {
    t = hasAudio && !audio.paused && !audio.ended ? audio.currentTime : clockT + (performance.now() - clockStart) / 1000;
    if (t >= duration() - 1e-3 || (hasAudio && audio.ended)) {
      if (S.loop) { seek(0); if (hasAudio) audio.play().catch(() => {}); } else { t = duration() - 1 / fps; setPlaying(false); }
    }
  }
  const idx = frameIndex();
  want(idx);
  const f = cache.get(idx);
  if (f && f !== "loading" && (idx !== shownIndex || rebuild)) { shown = f; shownIndex = idx; buildPoints(f, idx); rebuild = false; }
  else if (rebuild && shown) { buildPoints(shown, shownIndex); rebuild = false; }
  if (!shown) return;
  statusEl.textContent = "";
  $("seek").value = idx;
  $("time").textContent = `${fmt(idx / fps)} / ${fmt(duration())}`;
  if (recorder) $("recTime").textContent = fmt((performance.now() - recStart) / 1000);

  home = homeView(aspect);
  if (!manual) Object.assign(view, home, { target: home.target.slice() });
  else if (returning) {
    const k = 0.08;
    view.target = view.target.map((v, i) => lerp(v, home.target[i], k));
    view.yaw = lerp(view.yaw, 0, k); view.pitch = lerp(view.pitch, 0, k);
    view.dist = lerp(view.dist, home.dist, k);
    if (Math.abs(view.yaw) < 0.002 && Math.abs(view.pitch) < 0.002 && Math.abs(view.dist - home.dist) < 0.01 * home.dist
        && Math.hypot(...sub(view.target, home.target)) < 0.01 * home.dist) { manual = false; returning = false; }
  }
  view.fovy = home.fovy;   // always fits the window, also when it changes shape after a drag
  const eye = sub(view.target, scale(forwardOf(view.yaw, view.pitch), view.dist));
  const V = lookAt(eye, view.target, axesOf(view.yaw, view.pitch).up);
  const P = perspective(view.fovy, aspect, 0.01, 100);

  gl.viewport(0, 0, cw, ch);
  gl.clearColor(0, 0, 0, 1);
  gl.disable(gl.SCISSOR_TEST);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  // Like the phone: the picture ends in straight edges. Without this the round points along the border
  // stick out by different amounts and the edge looks jagged.
  const [sx, sy, sw, sh] = frameRect(cw, ch);
  gl.enable(gl.SCISSOR_TEST);
  gl.scissor(sx, ch - sy - sh, sw, sh);
  if (pointCount > 0) {
    gl.useProgram(prog);
    gl.uniformMatrix4fv(uni.view, false, V); gl.uniformMatrix4fv(uni.proj, false, P);
    // Point size 4 ≈ 1.8 × the gap between neighboring points, about what the phone shows at 1.5 m.
    gl.uniform1f(uni.size, S.size * 0.45 * (ch / 2 / Math.tan(view.fovy / 2)) / shown.k[0]);
    gl.uniform1f(uni.near, S.near); gl.uniform1f(uni.far, S.far); gl.uniform1i(uni.mode, S.mode);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.POINTS, 0, pointCount);
    gl.bindVertexArray(null);
  }
  if (recorder) copyFrame();   // same task as the WebGL draw, so the drawing buffer is still there
}

// ---------- opening a capture ----------
/// c: { name, meta, frames(progress) → Blob, audio() → Blob | null }, from files.js.
async function play(c) {
  show("busy", T.reading);
  const frames = await c.frames(p => show("busy", T.unzip, p));
  show("busy", T.reading);
  const m = c.meta;
  // Which way the sensor image is turned on screen, from the stored 3×3 view→image matrix (column-major).
  const v = m.viewToImage || [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const axis = (x, y) => Math.abs(x) >= Math.abs(y) ? [x < 0 ? -1 : 1, 0] : [0, y < 0 ? -1 : 1];
  orient = [...axis(v[0], v[1]), ...axis(v[3], v[4])];
  const info = await ask("open", { file: frames, meta: m, orient });
  if (!info.count) throw new Error("no frames");
  const sound = await c.audio();
  W = m.width; H = m.height; count = info.count; fps = m.fps > 0 ? m.fps : 30;
  meta = { ...m, name: c.name, autoTurn: info.autoTurn };
  document.title = c.name + " · " + T.title;
  // Look saved with the capture (mode, range, point size, confidence) — like opening it in the app.
  const s = m.settings || {};
  Object.assign(S, { mode: s.mode ?? S.mode, near: s.near ?? S.near, far: s.far ?? S.far, size: s.pointSize ?? S.size,
                     conf: s.minConfidence ?? S.conf });
  binders.forEach(b => b());
  $("seek").max = Math.max(0, count - 1);
  hasAudio = !!sound;
  if (sound) { audio.src = URL.createObjectURL(sound); audio.preload = "auto"; }
  if (count < 2) ["play", "seek", "time"].forEach(id => $(id).style.display = "none");
  // Action Mode: offered for videos with poses; opens on Medium when it was recorded in Action Mode.
  let saved = null;
  try { saved = localStorage.getItem(turnKey()); } catch (e) {}
  setTurn(saved !== null ? Number(saved) : meta.autoTurn ?? 0, false);
  show("player");
  if (m.hasPose && count > 1) { $("actionRow").style.display = "grid"; setAction(m.actionMode ? 2 : 0); }
  requestAnimationFrame(draw);
}

/// Which screen is up: home, busy (with a message and maybe a 0–1 progress), pick, convert or player.
function show(screen, text, part) {
  document.body.dataset.screen = screen;
  statusEl.textContent = screen === "busy" ? text : "";
  document.body.classList.toggle("measured", part !== undefined);
  if (part !== undefined) $("progress").firstElementChild.style.width = part * 100 + "%";
}
function fail(text) { $("error").textContent = text; show("home"); }
async function open(files) {
  $("error").textContent = "";
  const video = files.length === 1 && files[0].file;
  if (video && (video.type.startsWith("video/") || /\.(mp4|mov|m4v|mkv|webm)$/i.test(video.name))) return prepareVideo(video);
  show("busy", T.reading);
  try {
    const found = await captures(files);
    if (!found.length) return fail(T.noCapture);
    if (found.length === 1) { await play(found[0]); return countUse("open-capture"); }
    $("list").replaceChildren(...found.map(c => {
      const b = document.createElement("button"), what = document.createElement("span");
      const seconds = c.meta.frameCount / (c.meta.fps || 30);
      b.textContent = c.name;
      what.textContent = c.meta.kind === "photo" || c.meta.frameCount === 1 ? T.photo : `${T.video} ${fmt(seconds)}`;
      b.append(what);
      b.onclick = () => play(c).then(() => countUse("open-capture")).catch(e => { console.error(e); fail(T.badFile); });
      return b;
    }));
    show("pick");
  } catch (e) { console.error(e); fail(T.badFile); }
}
for (const id of ["zipInput", "folderInput", "videoInput"]) $(id).addEventListener("change", e => {
  const files = picked(e.target.files);
  e.target.value = "";
  if (files.length) open(files);
});
// Phones and tablets mostly can't pick folders.
if (touch || !("webkitdirectory" in $("folderInput"))) $("folderLabel").remove();
$("other").onclick = $("back").onclick = () => location.reload();

// ---------- ordinary video → point cloud (convert-worker.js) ----------
let converter = null, source = null;
function convertJob(message, onUpdate) {
  converter ??= new Worker(new URL("./convert-worker.js", import.meta.url), { type: "module" });
  return new Promise((ok, no) => {
    converter.onerror = e => { console.error(e.message); no(new Error("failed")); };
    converter.onmessage = ({ data }) => {
      if (data.error) no(new Error(data.error));
      else if (data.info || data.done) ok(data);
      else onUpdate(data);
    };
    converter.postMessage(message);
  });
}
const failConvert = e => { converter?.terminate(); converter = null; fail(T[e.message] || T.failed); };
async function prepareVideo(file) {
  show("busy", T.reading);
  try {
    const { info } = await convertJob({ op: "probe", file });
    source = { file, info };
    $("videoInfo").textContent = `${file.name} · ${fmt(info.duration)} · ${info.width}×${info.height}`;
    $("from").value = 0; $("from").max = Math.max(0, Math.floor(info.duration - 1));
    show("convert");
  } catch (e) { failConvert(e); }
}
$("options").addEventListener("submit", async e => {
  e.preventDefault();
  const pieces = [];
  let lock = null;
  try { lock = await navigator.wakeLock?.request("screen"); } catch (e) {}
  try {
    show("busy", T.getModel, 0);
    const r = await convertJob({ op: "convert", file: source.file, start: Number($("from").value) || 0, length: Number($("length").value),
                                 hfov: Number($("lens").value), short: Number($("quality").value) }, u => {
      if (u.chunk) pieces.push(u.chunk);
      else if (u.stage === "model") show("busy", T.getModel, u.part);
      else if (u.stage === "prepare") show("busy", T.prepare);
      else show("busy", `${T.converting} ${T.left} ${fmt(Math.ceil(u.left / u.fps))}`, u.part);
    });
    converter.terminate(); converter = null;      // frees the graphics memory
    const frames = new Blob(pieces), d = new Date(), p = n => String(n).padStart(2, "0");
    const name = `VID_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
    await play({ name, meta: r.meta, frames: async () => frames, audio: async () => r.audio });
    keepable(name, r.meta, frames, r.audio);
    countUse("convert-video");
  } catch (e) { console.error(e); failConvert(e); }
  finally { lock?.release(); }
});
$("cancel").onclick = () => show("home");
/// A converted video exists only in this page until it is saved: as a .zip this page and the phone app can open.
function keepable(name, meta, frames, audio) {
  const b = $("keep"), warn = e => e.preventDefault();
  b.hidden = false;
  addEventListener("beforeunload", warn);
  b.onclick = async () => {
    b.disabled = true;
    try {
      const files = [{ name: "meta.json", blob: new Blob([JSON.stringify(meta, null, 2)]) }, { name: "frames.bin", blob: frames }];
      if (audio) files.push({ name: "audio.m4a", blob: audio });
      const zip = await makeZip(name, files, p => b.textContent = `${T.keeping} ${Math.round(p * 100)}%`);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(zip); a.download = name + ".zip"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      removeEventListener("beforeunload", warn);
      countUse("save-point-cloud");
    } catch (e) { console.error(e); alert(T.tooLarge); }
    b.textContent = T.keep; b.disabled = false;
  };
}

addEventListener("dragover", e => { e.preventDefault(); document.body.classList.add("over"); });
addEventListener("dragleave", e => { if (!e.relatedTarget) document.body.classList.remove("over"); });
addEventListener("drop", async e => {
  e.preventDefault();
  document.body.classList.remove("over");
  if (document.body.dataset.screen !== "home") return;
  open(await dropped(e.dataTransfer));
});
show("home");
countVisit();
