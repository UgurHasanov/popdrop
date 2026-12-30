# PopDrop — Nashi Parity Roadmap Progress

Branch: `feat/nashi-parity` (production `main` untouched)
Desktop target: **Tauri 2** (not scaffolded until Phase 6)

## Phase Status

| Phase | Scope | Status | Commit |
| --- | --- | --- | --- |
| **Phase 0** | Codebase & Nashi audit, Feature Parity Matrix, Tauri 2 architecture decision, code-splitting plan | Done | — |
| **Phase 1** | Home Most-Used/Pinned + search + engine/tier badges, upgraded Radial Wheel (`1–8`/arrows/`prefers-reduced-motion`), centralized `src/config/shortcuts.ts` with conflict checks, Unified `JobQueueDrawer`, lazy-loading code split (`4.71 MB` → `328 kB` entry) | Done | `c8ea3b4` |
| **Phase 2** | Loopback-hardened helper (`127.0.0.1`, strict CORS allowlist, `/api/transcode`, `ffprobe` + GPU encoder probe, path/filename sanitization), `src/services/engineAdapter.ts`, real media job cancellation, `opus`/GIF/audio/video presets, `imagesToPdf` page options, `pdfToImages` DPI/format, `stripPdfMetadata`, `pdfToMarkdown`, `targetSizeCompress`, SW navigation network-first fix, Radial Wheel `pdf-to-images` auto-trigger fix | Done | `2740a7a` |
| **Phase 3** | Phase 2 follow-ups, lazy `ImageAnnotationEditor`, dedicated `/video-trimmer` route (`VideoTrimmerView`), lazy `MediaOptionsPanel` & `PdfOptionsPanel`, graceful HEIC Browser-vs-Helper routing, `AbortSignal` wiring in `QuickEditor` & `src/recipes/runner.ts`, lazy `DocEditorModal` | Done | `1b1a3bd` |
| **Phase 4** | Self-hosted `barcode-detector@3.2.6` / `zxing-wasm@3.1.9` (`public/wasm/zxing_reader.wasm`, removed `jsqr`), `THIRD_PARTY_NOTICES.md`, `src/utils/qrParser.ts`, dedicated `/qr-reader` (`QrReaderView`) + upgraded `QrModal`, hardened `server/index.mjs` (`POST /api/inspect`, SSRF DNS/IP/IPv4-mapped IPv6/flag-injection blocking, quality/subtitles presets), polished `DropZone` downloader UI | Done | `38e4e1f` |
| **Phase 5** | Lazy `HelperSetupModal.tsx` (auto-polling only while open, official verified `winget`/`brew` copyable commands, Web Companion Mode + Phase 6 Desktop interface hook, Browser-Only comparison + CTA, no HTTP `yt-dlp` updater), wired into `DropZone`, `VideoTrimmerView`, `QuickEditor` HEIC notice, and `CommandPalette` (`0` new deps) | Done | *(this commit)* |
| **Phase 6** | Tauri 2 desktop shell (`src-tauri/`), native `ffmpeg`/`ffprobe`/`yt-dlp` Rust arg-array invocation, macOS `WKWebView` `crossOriginIsolated` verification, signed auto-updater & CI | Pending | — |

## Phase 5 Verification Summary

- **New dependencies:** `0` (`package.json` unchanged; `src-tauri/` not scaffolded).
- **Verified official install commands:**
  - Windows PowerShell: `winget install --id Gyan.FFmpeg -e; winget install --id yt-dlp.yt-dlp -e` (update: `winget upgrade --id yt-dlp.yt-dlp -e`)
  - macOS Terminal: `brew install ffmpeg yt-dlp` (update: `brew upgrade yt-dlp`)
- `npm run build` (`tsc -b && vite build`): **0 errors**, built in **1.84s**
  - `HelperSetupModal-*.js`: **`7.94 kB`** (`2.76 kB` gzip)
  - `index-*.js`: `337.77 kB` (`100.56 kB` gzip) — Phase 4: `336.96 kB` (`+0.81 kB`)
  - `QuickEditor-*.js`: `2,209.26 kB` (`644.63 kB` gzip) — Phase 4: `2,208.97 kB` (`+0.29 kB`)
  - `VideoTrimmerView-*.js`: `14.15 kB` (`4.70 kB` gzip)
  - `routerEngine-*.js`: `14.32 kB` (`5.41 kB` gzip)
- **Live Chrome CDP checks (`vite preview`):**
  - **Offline (helper stopped):** `hasSetupGuide: true`, `modalOpen: true`, `macCmdShown: true`, `winCmdShown: true`, `dismissed: true`, `consoleErrors: []`.
  - **Online (`127.0.0.1:8787` running):** `pillConnected: true`, `wizardConnected: { open: true, connectedText: true, hasFfmpeg: true, hasYtDlp: true, hasNvenc: true }`, `consoleErrors: []`.
- **Shortcut registry:** `18` shortcuts, **`0` conflicts**.
- **Guardrails:** Polar config intact in `src/config/monetization.ts` (zero `POPDROP-PRO-DEMO`, `maxBatchFiles: 3`), `<Analytics />` in `src/main.tsx`, `google-site-verification` in `index.html`, `mockupTitle` in `src/components/QuickEditor.tsx`, `/wasm/zxing_reader.wasm` untouched and not pre-cached in `public/sw.js`.
