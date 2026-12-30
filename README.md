# PopDrop

**PopDrop** is a colorful, local-first file conversion, editing, and media studio built with React, TypeScript, Vite, Tailwind CSS, and Tauri 2. Every image, audio, video, PDF, structured data, font, 3D mesh, SQLite, and QR operation runs **100% locally on your device**—no files are uploaded to external servers.

## Features

- **Radial Action Wheel (`Ctrl+Space` / `⌘+Space`):** Context-aware wheel with `1–8`/arrow keys adapting to Images, Video, Audio, PDFs, Office docs, Fonts, 3D models, SQLite/Email, Data/Dev files, Archives, URLs, and Multi-File batches.
- **Image Studio:** Convert between `PNG`, `JPG`, `WebP`, `AVIF`, `BMP`, `GIF`, `ICO`, and `SVG`; Smart Compress with live Before/After split-screen slider; Crop, Rotate, Flip, Resize with aspect lock & Social/Favicon presets; Annotations, Blur/Redaction, EXIF/GPS strip; Browser/Device Mockup Frames; Multi-Image Collage; Color Palette; Local AI Background Removal (`@imgly/background-removal`), 2x/4x Upscaling, and Tesseract OCR.
- **Dedicated Video Trimmer (`/video-trimmer`) & Audio Studio:** Interactive Waveform Timeline Trimmer (`Space`, `←/→`, `I`/`O` hotkeys); `@ffmpeg/ffmpeg` WASM conversions (`MP4`, `MOV`, `WebM`, `MKV`, `MP3`, `WAV`, `AAC`, `FLAC`, `OGG`, `M4A`, `GIF`, `512px Sticker`); Voice Cleaner; `SRT ↔ VTT`; Local Whisper AI Transcription (`.txt`, `.srt`, `.vtt`); In-App Screen, Camera & Voice Recorder.
- **PDF, Office, Data & Universal Converters:** Visual PDF Page Grid Organizer, Split/Merge/Protect/Watermark, non-destructive PDF/Doc Editor, layout-aware `PDF → Word (.docx)`, `Word/Excel/PPTX/EPUB/RTF → PDF`, `JSON ↔ CSV ↔ YAML ↔ TOML`, `SVG → JSX`, `TTF/OTF ↔ WOFF2`, `GLB/OBJ ↔ STL`, `SQLite ↔ CSV/JSON`, `.eml → PDF`, `TAR.GZ → ZIP`, and `SHA-256` / `SHA-1` / `MD5` checksums.
- **Local QR Code Reader (`/qr-reader`) & Generator:** Decode QR codes from images, clipboard paste, PDF pages, or webcam using self-hosted `zxing-wasm` (zero CDN calls), plus `Wi-Fi` / `URL` / `vCard` parsing with strict `http:`/`https:` safety checks.
- **Guided Local Helper Setup Wizard:** Built-in status & copy-paste `winget` / Homebrew commands to connect the optional loopback helper (`127.0.0.1:8787`) for `yt-dlp` downloads, lossless `-c copy` video trims, HEIC decoding on Chrome/Windows, and GPU encoding (`NVENC` / `VideoToolbox`).
- **Quick Recipes, Job Queue & History Shelf:** Built-in & custom workflows, unified Job Queue with progress/cancel/ZIP/chain-to-next, and IndexedDB history of the last 50 exports.

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+V` / `⌘+V` | Paste file, clipboard image, URL, or raw text |
| `Ctrl+Space` / `⌘+Space` | Toggle Radial Action Wheel |
| `Ctrl+K` / `⌘+K` | Open Command Palette & Multi-Hop Router |
| `Ctrl+2` / `Ctrl+F` | Open & search History Shelf |
| `Ctrl+Shift+D` | Focus Web Media Grabber URL bar |
| `?` | Open Keyboard Shortcuts Cheat-Sheet |
| `Space` / `←` `→` / `I` `O` | Timeline Trimmer play/pause, seek, In/Out handles |

## Local Setup (Web)

```bash
npm install
npm run dev:all
```

- **Web App:** `http://localhost:5173`
- **Local Helper Server (optional):** `http://127.0.0.1:8787` (`npm run server`)
- **Production Build & Preview:** `npm run build && npm run preview`

## Desktop App (Tauri 2 — macOS & Windows)

PopDrop includes a Tauri 2 desktop scaffold (`src-tauri/`) with native `ffmpeg` / `ffprobe` / `yt-dlp` execution and signed auto-updates via GitHub Releases CI (`.github/workflows/desktop-release.yml`). See [docs/DESKTOP_RELEASE.md](docs/DESKTOP_RELEASE.md) for signing keys, secrets, and release instructions.

## Hosting

Includes `vercel.json`, `public/_headers`, `public/_redirects`, `public/sitemap.xml`, and `public/robots.txt` with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` for `SharedArrayBuffer` / FFmpeg WASM support.

## Bug Reports & Feedback

Found a bug, conversion issue, or have an idea? Use the **Report Bug / Feedback** button inside PopDrop (top bar, `Ctrl+K`, or on failed jobs), or reach out directly:

- **GitHub Issues:** [github.com/UgurHasanov/popdrop/issues/new](https://github.com/UgurHasanov/popdrop/issues/new)
- **Email:** [hasanovugur100@gmail.com](mailto:hasanovugur100@gmail.com)

## License

[MIT](LICENSE)
