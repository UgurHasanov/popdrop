# PopDrop — Nashi Parity Roadmap Progress

Branch: `feat/nashi-parity` (production `main` untouched)
Desktop target: **Tauri 2** (not scaffolded until Phase 6)

## Phase Status

| Phase | Scope | Status | Commit |
| --- | --- | --- | --- |
| **Phase 0** | Codebase & Nashi audit, Feature Parity Matrix, Tauri 2 architecture decision, code-splitting plan | Done | — |
| **Phase 1** | Home Most-Used/Pinned + search + engine/tier badges, upgraded Radial Wheel (`1–8`/arrows/`prefers-reduced-motion`), centralized `src/config/shortcuts.ts` with conflict checks, Unified `JobQueueDrawer`, lazy-loading code split (`4.71 MB` → `328 kB` entry) | Done | `c8ea3b4` |
| **Phase 2** | Loopback-hardened helper (`127.0.0.1`, strict CORS allowlist, `/api/transcode`, `ffprobe` + GPU encoder probe, path/filename sanitization), `src/services/engineAdapter.ts`, real media job cancellation, `opus`/GIF/audio/video presets, `imagesToPdf` page options, `pdfToImages` DPI/format, `stripPdfMetadata`, `pdfToMarkdown`, `targetSizeCompress`, SW navigation network-first fix, Radial Wheel `pdf-to-images` auto-trigger fix | Done | `2740a7a` |
| **Phase 3** | Phase 2 follow-ups (`/api/convert-office` pre-LibreOffice allowlist, strict `inExt`, `enc=copy` header, ignore `tsconfig.tsbuildinfo`), lazy `ImageAnnotationEditor` (crop/straighten/shapes/highlighter/text pill/step badges/blur/pixelate/redact/undo-redo/copy/export), dedicated `/video-trimmer` route (`VideoTrimmerView` with filmstrip/waveform/In-Out timecodes/loop/lossless+re-encode/GIF/MP3), lazy `MediaOptionsPanel` & `PdfOptionsPanel`, graceful HEIC Browser-vs-Helper routing, `AbortSignal` wiring in `QuickEditor` & `src/recipes/runner.ts`, lazy `DocEditorModal` | Done | *(this commit)* |
| **Phase 4** | Dedicated Local QR Code Reader (`/qr-reader`) & Public Web Link Media Downloader polish *(license gate before installing any barcode/ZXing WASM package)* | Pending | — |
| **Phase 5** | Guided Helper-Tool Setup Wizard (Web Companion & Desktop modes) | Pending | — |
| **Phase 6** | Tauri 2 desktop shell (`src-tauri/`), native `ffmpeg`/`ffprobe`/`yt-dlp` Rust arg-array invocation, macOS `WKWebView` `crossOriginIsolated` verification, signed auto-updater & CI | Pending | — |

## Phase 3 Verification Summary

- `npm run build` (`tsc -b && vite build`): **0 errors**, built in **1.55s** (zero new dependencies)
  - `index-*.js`: `331.99 kB` (`99.11 kB` gzip) — Phase 2: `329.61 kB` (`+2.38 kB`)
  - `QuickEditor-*.js`: `2,208.97 kB` (`644.57 kB` gzip) — Phase 2: `2,223.92 kB` (**`-14.95 kB`**)
  - `DocEditorModal-*.js` (now lazy): `25.03 kB` (`7.51 kB` gzip)
  - `ImageAnnotationEditor-*.js`: `17.58 kB` (`5.51 kB` gzip)
  - `VideoTrimmerView-*.js`: `13.55 kB` (`4.46 kB` gzip)
  - `MediaOptionsPanel-*.js`: `4.21 kB` (`1.10 kB` gzip)
  - `PdfOptionsPanel-*.js`: `2.56 kB` (`0.94 kB` gzip)
  - `pdfEngine-*.js`: `1,209.70 kB` (`479.97 kB` gzip)
  - `imageEngine-*.js`: `88.42 kB` (`31.61 kB` gzip)
  - `mediaEngine-*.js`: `11.19 kB` (`4.64 kB` gzip)
- Shortcut registry (`src/config/shortcuts.ts`): **18 shortcuts, 0 conflicts**.
- Helper security & live `/api/transcode` checks (`127.0.0.1:8787`):
  - `OFFICE_BAD_TARGET` (`target=exe`) → `400`; `OFFICE_BAD_INEXT` (`bad.exe`) → `400` (validated before LibreOffice check)
  - `TX_BAD_INEXT` (`inExt=../exe`) → `400`; `TX_BAD_FMT` (`format=exe`) → `400`; disallowed origin → `403` (`acao=null`)
  - `mp4 → opus` (`bitrate=64k&loudnorm=1`) → `200`, `23,651` B, magic `OggS`
  - `mp4 → gif` (`fps=10&width=240&palette=1&loop=0`) → `200`, `127,507` B, magic `GIF89a`
  - Lossless trim (`copy=1`) → `200`, `28,344` B, `X-PopDrop-Encoder: copy`
  - Abort test: aborted cleanly, `tmpBefore=1 tmpAfter=1` (temp dir cleaned)
- Live Chrome CDP preview checks (`vite preview` + `127.0.0.1:8787` helper):
  - `/video-trimmer` direct refresh: `self.crossOriginIsolated === true`, SEO title/meta/heading OK
  - Video Trimmer `Fast Lossless Trim`: `sample_p3-fast-trim.mp4` (`36,403` B)
  - Crop & Annotation Studio (step badge `#1` + export PNG): `popdrop-sample-photo-annotated.png` (`61,699` B)
  - Real `sql-wasm.wasm` runtime execution (`CSV → SQLite`): `sample_p3.sqlite` (`8,192` B, magic `SQLite format 3`)
  - `consoleErrors`: **`0`**
- Guardrails verified: Polar config intact in `src/config/monetization.ts` (zero `POPDROP-PRO-DEMO`, `maxBatchFiles: 3`), `<Analytics />` in `src/main.tsx`, `google-site-verification` in `index.html`, `mockupTitle` in `src/components/QuickEditor.tsx`, `https://popdrop-eta.vercel.app/video-trimmer` appended to `public/sitemap.xml`.

## Locked Licensing Decisions (Zero New GPL/LGPL Packages)

- **HEIC:** Do **not** install `heic2any`, `heic-to`, or `libheif-js`. Keep native browser HEIC decode (Safari/macOS) and route unsupported Chrome/Windows HEIC files to user-installed native `ffmpeg` via `engineAdapter.ts`.
- **`@ffmpeg/core-mt`:** Do **not** install or self-host. Keep dynamic single-threaded `@ffmpeg/core@0.12.6` + native `ffmpeg` helper.
- **Open Phase 4 License Gate:** Stop and report exact license, gzipped/WASM size, and COOP/COEP behavior before installing `barcode-detector` / ZXing-WASM.

## Cancellation Coverage

- **Real cancellation wired:** URL grabs (`SIGTERM` on `yt-dlp`), batch actions (`AbortController`), multi-hop routes (`AbortController`), `mediaEngine.ts` (`cancelActiveMediaJob()` + native `/api/transcode` abort kill), `QuickEditor.tsx` inline media/HEIC/Whisper jobs (`AbortController` → `JobQueueDrawer`), `VideoTrimmerView.tsx`, and `src/recipes/runner.ts`.
