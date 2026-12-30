# PopDrop — Nashi Parity Roadmap Progress

Branch: `feat/nashi-parity` (production `main` untouched)
Desktop target: **Tauri 2** (not scaffolded until Phase 6)

## Phase Status

| Phase | Scope | Status | Commit |
| --- | --- | --- | --- |
| **Phase 0** | Codebase & Nashi audit, Feature Parity Matrix, Tauri 2 architecture decision, code-splitting plan | Done | — |
| **Phase 1** | Home Most-Used/Pinned + search + engine/tier badges, upgraded Radial Wheel (`1–8`/arrows/`prefers-reduced-motion`), centralized `src/config/shortcuts.ts` with conflict checks, Unified `JobQueueDrawer`, lazy-loading code split (`4.71 MB` → `328 kB` entry) | Done | `c8ea3b4` |
| **Phase 2** | Loopback-hardened helper (`127.0.0.1`, strict CORS allowlist, `/api/transcode`, `ffprobe` + GPU encoder probe, path/filename sanitization), `src/services/engineAdapter.ts`, real media job cancellation, `opus`/GIF/audio/video presets, `imagesToPdf` page options, `pdfToImages` DPI/format, `stripPdfMetadata`, `pdfToMarkdown`, `targetSizeCompress`, SW navigation network-first fix, Radial Wheel `pdf-to-images` auto-trigger fix | Done | `2740a7a` |
| **Phase 3** | Phase 2 follow-ups (`/api/convert-office` pre-LibreOffice allowlist, strict `inExt`, `enc=copy` header, ignore `tsconfig.tsbuildinfo`), lazy `ImageAnnotationEditor`, dedicated `/video-trimmer` route (`VideoTrimmerView`), lazy `MediaOptionsPanel` & `PdfOptionsPanel`, graceful HEIC Browser-vs-Helper routing, `AbortSignal` wiring in `QuickEditor` & `src/recipes/runner.ts`, lazy `DocEditorModal` | Done | `1b1a3bd` |
| **Phase 4** | Self-hosted `barcode-detector@3.2.6` / `zxing-wasm@3.1.9` (`public/wasm/zxing_reader.wasm`, removed `jsqr`), `THIRD_PARTY_NOTICES.md`, `src/utils/qrParser.ts`, dedicated `/qr-reader` (`QrReaderView`) + upgraded `QrModal`, hardened `server/index.mjs` (`POST /api/inspect`, SSRF DNS/IP/IPv4-mapped IPv6/flag-injection blocking, quality/subtitles presets), polished `DropZone` downloader UI (auto-polling status pill, inspect preview card, presets), minor offline `@ffmpeg/core` notice in `VideoTrimmerView` | Done | *(this commit)* |
| **Phase 5** | Guided Helper-Tool Setup Wizard (Web Companion & Desktop modes) | Pending | — |
| **Phase 6** | Tauri 2 desktop shell (`src-tauri/`), native `ffmpeg`/`ffprobe`/`yt-dlp` Rust arg-array invocation, macOS `WKWebView` `crossOriginIsolated` verification, signed auto-updater & CI | Pending | — |

## Phase 4 Verification Summary

- Dependencies: added `barcode-detector@3.2.6` (pulls `zxing-wasm@3.1.9`, MIT/Apache-2.0), copied **only** `zxing_reader.wasm` (`958,792` B) to `public/wasm/zxing_reader.wasm` (not pre-cached in `public/sw.js`), uninstalled `jsqr`.
  - *Maintenance note:* Keep `public/wasm/zxing_reader.wasm` strictly in sync with `node_modules/zxing-wasm/dist/reader/zxing_reader.wasm` on future upgrades.
  - *Note on `/api/beam`:* Helper remains strictly bound to `127.0.0.1:8787` for local security (do not widen back to `0.0.0.0`).
- `npm run build` (`tsc -b && vite build`): **0 errors**, built in **1.57s**
  - `index-*.js`: `336.96 kB` (`100.37 kB` gzip) — Phase 3: `331.99 kB` (`+4.97 kB`)
  - `QuickEditor-*.js`: `2,208.97 kB` (`644.57 kB` gzip) — Phase 3: `2,208.97 kB` (`0 B` delta)
  - `utilityEngine-*.js`: **`129.93 kB`** (`40.43 kB` gzip) — Phase 3: `259.08 kB` (**`-129.15 kB`**)
  - `QrReaderView-*.js`: `14.97 kB` (`4.69 kB` gzip)
  - `ponyfill-*.js` (lazy ZXing wrapper): `49.96 kB` (`15.65 kB` gzip)
  - `qrParser-*.js`: `2.01 kB` (`0.95 kB` gzip)
  - `QrModal-*.js`: `3.58 kB` (`1.34 kB` gzip)
- Shortcut registry (`src/config/shortcuts.ts`): **18 shortcuts, 0 conflicts**.
- Helper SSRF / flag-injection / CORS checks (`127.0.0.1:8787`):
  - `POST /api/inspect` & `POST /api/grab` blocked `http://127.0.0.1:8787/...`, `http://[::ffff:127.0.0.1]:8787/...`, `http://localhost:4173/`, `file:///etc/passwd`, and `--exec=calc` → all **`400`** (`SSRF_OR_BAD_URL`).
  - Disallowed origin (`https://evil.example.com`) → **`403`** (`acao=null`).
- Live Chrome CDP preview checks (`vite preview` + `127.0.0.1:8787` helper):
  - `/qr-reader` direct refresh: `self.crossOriginIsolated === true`, SEO title/heading OK.
  - Decoded `qr_wifi.png` (`PopDropLab`), blocked `qr_js.png` (`javascript:` warning, zero dangerous `<a href>`), decoded `qr_page.pdf` (`https://example.com/public-video`).
  - Home helper pill (`Local Helper Connected`), quality selector, and `Inspect` button all rendered cleanly.
  - WASM requests: `["http://localhost:4173/wasm/zxing_reader.wasm"]`; external CDN requests: **`[]`**; `consoleErrors`: **`0`**.
- Guardrails verified: Polar config intact in `src/config/monetization.ts` (zero `POPDROP-PRO-DEMO`, `maxBatchFiles: 3`), `<Analytics />` in `src/main.tsx`, `google-site-verification` in `index.html`, `mockupTitle` in `src/components/QuickEditor.tsx`, `/qr-reader` appended to `public/sitemap.xml`.

## Locked Licensing Decisions

- **HEIC:** Do **not** install `heic2any`, `heic-to`, or `libheif-js`. Keep native browser HEIC decode (Safari/macOS) + native `ffmpeg` helper fallback.
- **`@ffmpeg/core-mt`:** Do **not** install or self-host. Keep single-threaded `@ffmpeg/core@0.12.6` + native `ffmpeg` helper.
- **QR Decoder:** `barcode-detector@3.2.6` (MIT) + `zxing-wasm@3.1.9` (MIT / Apache-2.0); attribution notices in `THIRD_PARTY_NOTICES.md`.
