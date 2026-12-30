# PopDrop — Nashi Parity Roadmap Progress

Branch: `feat/nashi-parity` (production `main` untouched)
Desktop target: **Tauri 2** (scaffolded in Phase 6)

## Phase Status

| Phase | Scope | Status | Commit |
| --- | --- | --- | --- |
| **Phase 0** | Codebase & Nashi audit, Feature Parity Matrix, Tauri 2 architecture decision, code-splitting plan | Done | — |
| **Phase 1** | Home Most-Used/Pinned + search + engine/tier badges, upgraded Radial Wheel (`1–8`/arrows/`prefers-reduced-motion`), centralized `src/config/shortcuts.ts` with conflict checks, Unified `JobQueueDrawer`, lazy-loading code split (`4.71 MB` → `328 kB` entry) | Done | `c8ea3b4` |
| **Phase 2** | Loopback-hardened helper (`127.0.0.1`, strict CORS allowlist, `/api/transcode`, `ffprobe` + GPU encoder probe, path/filename sanitization), `src/services/engineAdapter.ts`, real media job cancellation, `opus`/GIF/audio/video presets, `imagesToPdf` page options, `pdfToImages` DPI/format, `stripPdfMetadata`, `pdfToMarkdown`, `targetSizeCompress`, SW navigation network-first fix, Radial Wheel `pdf-to-images` auto-trigger fix | Done | `2740a7a` |
| **Phase 3** | Phase 2 follow-ups, lazy `ImageAnnotationEditor`, dedicated `/video-trimmer` route (`VideoTrimmerView`), lazy `MediaOptionsPanel` & `PdfOptionsPanel`, graceful HEIC Browser-vs-Helper routing, `AbortSignal` wiring in `QuickEditor` & `src/recipes/runner.ts`, lazy `DocEditorModal` | Done | `1b1a3bd` |
| **Phase 4** | Self-hosted `barcode-detector@3.2.6` / `zxing-wasm@3.1.9` (`public/wasm/zxing_reader.wasm`, removed `jsqr`), `THIRD_PARTY_NOTICES.md`, `src/utils/qrParser.ts`, dedicated `/qr-reader` (`QrReaderView`) + upgraded `QrModal`, hardened `server/index.mjs` (`POST /api/inspect`, SSRF DNS/IP/IPv4-mapped IPv6/flag-injection blocking, quality/subtitles presets), polished `DropZone` downloader UI | Done | `38e4e1f` |
| **Phase 5** | Lazy `HelperSetupModal.tsx` (auto-polling only while open, official verified `winget`/`brew` copyable commands, Web Companion Mode + Desktop interface hook, Browser-Only comparison + CTA, no HTTP `yt-dlp` updater) | Done | `592eaec` |
| **Phase 6** | Tauri 2 desktop scaffold (`src-tauri/`, valid PNG/ICO/ICNS icons, `capabilities/default.json`, `tauri.conf.json`), lazy `src/services/desktopBridge.ts` + non-interrupting `DesktopUpdaterBanner.tsx`, `<Analytics />` desktop guard, Windows `EBUSY`/abort `tmpDir` cleanup fix in `server/index.mjs`, Windows `PATH` note in `HelperSetupModal`, `.github/workflows/desktop-release.yml`, `docs/DESKTOP_RELEASE.md` | Done *(Rust compilation pending CI run)* | `e6b063e` |
| **QA Pass** | Full static & live pre-release QA sweep (`14/14` routes, `4` viewports, `23/23` helper security/transcode checks, `0` console/page errors, `0` shortcut conflicts, `HistoryShelfTab` filter pills adding `office`/`data`/`text`) | Done | `e5f1c07` |
| **Final Pre-Publish** | Added lazy `FeedbackModal` + `src/config/support.ts` (`0` new deps, GitHub Issues + `mailto:` + 1-click copy, privacy-sanitized opt-in diagnostics, dedicated `openSupportEmail()` in `desktopBridge.ts`), wired TopBar / `Ctrl+K` / `JobQueueDrawer` / `HelperSetupModal`, updated `README.md`, completed remaining live Chrome QA (`FeedbackModal`, Polar live invalid-key call, `HistoryShelfTab` pills, `QuickRecipesTab` 3-free gate, `RadialWheel`, `FloatShelf`, `crossOriginIsolated`, `375/768/1280/1440px`), cleaned stale `(Phase 6)` tooltip | Done | *(this commit)* |

## Phase 6 Verification Summary

- **Packages added (dual `MIT OR Apache-2.0`, recorded in `THIRD_PARTY_NOTICES.md`):**
  - `@tauri-apps/cli@2.13.1` (devDep), `@tauri-apps/api@2.13.0`, `@tauri-apps/plugin-opener@2.7.3`, `@tauri-apps/plugin-dialog@2.9.0`, `@tauri-apps/plugin-updater@2.14.1`, `@tauri-apps/plugin-process@2.4.0`.
  - No `plugin-shell`, no `heic2any`/`heic-to`/`libheif-js`, no `@ffmpeg/core-mt`.
- **Web build isolation:** `package.json` `"build"` remains pure `"tsc -b && vite build"`; desktop commands are separate (`"tauri:dev"`, `"tauri:build"`).
- `npm run build`: **0 errors**, built in **1.73s**
  - `index-*.js`: `338.19 kB` (`100.68 kB` gzip) — Phase 5: `337.77 kB` (`+0.42 kB`)
  - `QuickEditor-*.js`: `2,209.26 kB` (`644.63 kB` gzip) — Phase 5: `2,209.26 kB` (`0 B` delta)
  - `desktopBridge-*.js`: `3.71 kB` (`1.22 kB` gzip, lazy)
  - `DesktopUpdaterBanner-*.js`: `3.95 kB` (`1.38 kB` gzip, lazy, desktop-only)
  - `HelperSetupModal-*.js`: `10.12 kB` (`3.20 kB` gzip, lazy)
- **Live helper & Chrome CDP verification:**
  - Exact aborted `/api/transcode` `tmpDir` removal (after fixing `writeStream.destroy()`, `res.on('close')` `ReadStream.destroy()`, and inner `err?.aborted` cleanup): `{"createdDir":"popdrop-tx-nyZxkd","stillExists":false}`.
  - `self.crossOriginIsolated === true`, `helperConnected: true`, `pathNoteShown: true` (`so PATH refreshes`), `consoleErrors: []`.
  - `DropZone.tsx` `POST /api/inspect` mock UI check: `hasTitle: true`, `hasChannel: true`, `hasDuration: true`, `hasHeight: true`, `hasSubToggle: true`, `fallbackIcon: true`.
- **Syntax & binary header validation:**
  - JSON valid: `src-tauri/tauri.conf.json`, `src-tauri/capabilities/default.json`, `package.json`.
  - YAML valid: `.github/workflows/desktop-release.yml` (`jobs=build-desktop`).
  - Icon magic bytes valid: `icon.ico`, `icon.icns`, `128x128.png`.
- **Guardrails:** Polar config intact (zero `POPDROP-PRO-DEMO`, `maxBatchFiles: 3`), `<Analytics />` active on web & guarded off on Tauri, `google-site-verification` in `index.html`, `popdrop-eta.vercel.app` in `sitemap.xml`/`robots.txt`, `mockupTitle` intact, zero HTTP `update-ytdlp` route, zero private signing keys committed.
- **Note on Rust compilation:** Rust (`rustc`/`cargo`) and MSVC Build Tools are not installed on this Windows machine, so **Cargo/Tauri binary compilation and macOS `WKWebView` `window.crossOriginIsolated` verification are pending the first GitHub Actions run**.
