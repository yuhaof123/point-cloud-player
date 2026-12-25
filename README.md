# Point Cloud Player (website)

A page that opens PointCloudCam captures, plays them while you turn the view, records what is on screen as a video, and turns ordinary videos into point clouds. Everything runs in the visitor's browser; there is no server program and files are never uploaded.

## Try it locally

    python3 -m http.server 8000 --directory web

Then open http://localhost:8000. (Opening `index.html` directly does not work.)

## Put it online

Upload this folder as it is to any static host with HTTPS. HTTPS is required for converting videos. The largest file is 44 MB (`model/encoder.onnx`), so hosts that limit files to 25 MB, such as Cloudflare Pages, do not work without splitting it; GitHub Pages does.

## Files

| File | What it does |
| --- | --- |
| `index.html`, `style.css`, `app.js` | the page, its text (Chinese and English), the player and recorder |
| `privacy.html`, `support.html` | privacy policy and support page (Chinese and English); the app links to both |
| `files.js` | finds captures in dropped folders and zips, writes zips |
| `capture-worker.js`, `lzfse.js`, `stabilize.js` | read frames, unpack them, Action Mode |
| `stats.js` | anonymous visit and usage counts (GoatCounter); off while `CODE` is empty |
| `convert-worker.js` | ordinary video → point cloud (needs WebGPU) |
| `model/` | depth model, made by `tools/export_web_model.py` |
| `vendor/` | ONNX Runtime Web and Mediabunny |

Licenses: `LICENSES.txt`.
