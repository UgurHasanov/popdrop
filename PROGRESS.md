# PopDrop — Nashi Parity Roadmap Progress

Branch: `feat/nashi-parity` (production `main` untouched)
Desktop target: **Tauri 2** (not scaffolded until Phase 6)

## Phase Status

| Phase | Scope | Status | Commit |
| --- | --- | --- | --- |
| **Phase 0** | Codebase & Nashi audit, Feature Parity Matrix, Tauri 2 architecture decision, code-splitting plan | Done | — |
| **Phase 1** | Home Most-Used/Pinned + search + engine/tier badges, upgraded Radial Wheel (`1–8`/arrows/`prefers-reduced-motion`), centralized `src/config/shortcuts.ts` with conflict checks, Unified `JobQueueDrawer`, lazy-loading code split (`4.71 MB` → `328 kB` entry) | Done | `c8ea3b4` |
| **Phase 2** | Loopback-hardened helper (`127.0.0.1`, strict CORS allowlist, `/api/transcode`, `ffprobe` + GPU encoder probe, path/filename sanitization), `src/services/engineAdapter.ts`, real media job cancellation, `opus`/GIF/audio/video presets, `imagesToPdf` page options, `pdfToImages` DPI/format, `stripPdfMetadata`, `pdfToMarkdown`, `targetSizeCompress`, SW navigation network-first fix, Radial Wheel `pdf-to-images` auto-trigger fix | Done | *(this commit)* |
| **Phase 3** | Crop & Annotation editor polish + dedicated `/video-trimmer` route | Pending | — |
| **Phase 4** | QR decoding / utility upgrades & remaining parity items | Pending | — |
| **Phase 5** | Helper-tool setup UX & remaining inline job cancellation wiring (`QuickEditor.tsx`, `recipes/runner.ts`) | Pending | — |
| **Phase 6** | Tauri 2 desktop shell (`src-tauri/`), native `ffmpeg`/`ffprobe`/`yt-dlp` Rust arg-array invocation, macOS `WKWebView` `crossOriginIsolated` verification, signed auto-updater | Pending | — |

## Phase 2 Verification Summary

- `npm run build` (`tsc -b && vite build`): **0 errors**, built in **1.52s**
  - Entry chunk `index-*.js`: `329.61 kB` (`98.54 kB` gzip)
  - `QuickEditor-*.js`: `2,223.92 kB` (`648.28 kB` gzip)
  - `pdfEngine-*.js`: `1,208.80 kB` (`479.67 kB` gzip)
  - `imageEngine-*.js`: `86.43 kB` (`31.11 kB` gzip)
  - `mediaEngine-*.js`: `11.06 kB` (`4.60 kB` gzip)
- Helper security checks (`server/index.mjs`):
  - Bound to `127.0.0.1:8787` (confirmed via `Get-NetTCPConnection`)
  - Allowed origins (`https://popdrop-eta.vercel.app`, `http://localhost:4173`) → `200` with exact `Access-Control-Allow-Origin` + `Cross-Origin-Resource-Policy: cross-origin`
  - Disallowed origin (`https://evil.example.com`) → `403`, no `Access-Control-Allow-Origin`
  - `/api/transcode?format=exe` → `400`; `inExt=../exe` sanitized to `in.mp4` (no traversal); `/api/grab` `file://` → `400`
  - `/api/convert-office?target=exe` → `200 {"available":false}` (LibreOffice not installed; exits before target check)
- Live Playwright preview checks (`vite preview` + helper):
  - `self.crossOriginIsolated === true`, `helperOnline: true`, `consoleErrors: 0`
  - Image conversion: `popdrop-sample-photo.webp` (`3,272` B)
  - PDF → Images (Radial Wheel auto-trigger): `popdrop-sample-guide-pages.zip` (`46,203` B)
  - WASM magic-byte checks: `sql-wasm.wasm` (`200`, `688,280` B), `woff2.wasm` (`200`, `727,190` B)
- Guardrails verified: `src/config/monetization.ts` Polar config intact (zero `POPDROP-PRO-DEMO`, zero runtime Lemon Squeezy refs), `<Analytics />` in `src/main.tsx`, `google-site-verification` in `index.html`, `mockupTitle` in `QuickEditor.tsx`, `popdrop-eta.vercel.app` in `public/sitemap.xml` & `public/robots.txt`.

## Open Licensing / Dependency Decisions (Not Installed)

- **HEIC WASM Decoder:** No package installed yet (awaiting approval):
  - `heic2any` — **MIT** (commercial-safe), ~2.7 MB unpacked, older `libheif` (may fail on newest iOS HEIC profiles).
  - `heic-to` — **LGPL-3.0** (copyleft review required for commercial Pro + Tauri 2), modern `libheif`.
  - `libheif-js` — **LGPL-3.0**, low-level raw pixels, Node + browser.
- **`@ffmpeg/core-mt`:** Wrapper `@ffmpeg/ffmpeg` is MIT, core/core-mt WASM is **GPL-2.0-or-later** (~20–30+ MB unpacked), requires COOP/COEP for `SharedArrayBuffer`. Currently using single-threaded `@ffmpeg/core@0.12.6` CDN + optional native `ffmpeg` via local helper (`server/index.mjs`).

## Cancellation Coverage

- **Real cancellation wired:** URL grabs (`AbortController` → `SIGTERM` on `yt-dlp`), batch actions (`AbortController`), multi-hop routes (`AbortController`), `mediaEngine.ts` (`cancelActiveMediaJob()` calls `ffmpeg.terminate()` + `AbortSignal` kills native `/api/transcode`).
- **Pending (Phase 3/5):** Individual inline `QuickEditor.tsx` button actions and `src/recipes/runner.ts` do not yet wire an `AbortSignal` into `JobQueueDrawer`.
