# PopDrop

**PopDrop** is a colorful, local-first file conversion, editing, and media studio built with React, TypeScript, Vite, and Tailwind CSS. Every image, audio, video, PDF, and structured data operation runs **100% locally in your browser**—no files are uploaded to external servers.

## Features

- **Radial Action Wheel (`Ctrl+Space`):** Context-aware 6-slice wheel adapting to Images, Video, Audio, PDFs, Archives, Data/Dev files, URLs, and Multi-File batches.
- **Image Studio:** Convert between `PNG`, `JPG`, `WebP`, `AVIF`, `BMP`, `GIF`, `ICO`, and `SVG`; Smart Compress with live Before/After split-screen slider; Crop (`1:1`, `16:9`, `9:16`, `Shift` aspect lock, `Enter` apply), Rotate, Flip; Privacy Blur, Redaction, EXIF/GPS Inspector & Strip; Annotations, Loupe, Vignette, Grain, Drop-Shadow & Browser/Device Mockup Frames; Multi-Image Collage; 6-Swatch Color Palette; Local AI Background Removal (`@imgly/background-removal`), 2x/4x Upscaling, and Tesseract OCR.
- **Video, Audio & Recorder:** Interactive Waveform Timeline Trimmer (`Space`, `←/→`, `I`/`O` hotkeys, draggable In/Out handles); `@ffmpeg/ffmpeg` WASM conversions (`MP4`, `MOV`, `WebM`, `MKV`, `MP3`, `WAV`, `AAC`, `FLAC`, `OGG`, `M4A`, `GIF`, `512px Sticker`); Voice Cleaner (loudness norm + silence trim); `SRT ↔ VTT` converter; Local Whisper AI Transcription (`.txt`, `.srt`, `.vtt`); In-App Screen, Camera & Voice Recorder.
- **PDF, Data, QR & Archives:** Visual PDF Page Grid Organizer (drag-to-reorder, rotate, delete, insert images, watermark, page numbers, password-protect); Split, Merge, Unlock, Signature detection, Images-to-PDF, Markdown/HTML-to-PDF; `JSON ↔ CSV ↔ YAML`, Prettify/Minify, Base64; QR Scanner & Generator; `.zip` Extract/Create; `SHA-256` / `SHA-1` / `MD5` checksums.
- **Quick Recipes & History Shelf:** Built-in & custom chained workflows plus IndexedDB history of the last 50 exports.
- **Optional Local Desktop Helper (`server/index.mjs`):** Enables LAN Wi-Fi **Beam to Phone** QR transfers and `yt-dlp` web media grabbing when running locally.

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl+V` / `Cmd+V` | Paste file, clipboard image, URL, or raw text |
| `Ctrl+Space` | Toggle Radial Action Wheel |
| `Ctrl+K` / `Cmd+K` | Open Command Palette & Multi-Hop Router |
| `Ctrl+2` / `Ctrl+F` | Open & search History Shelf |
| `Ctrl+Shift+D` | Focus Web Media Grabber URL bar |
| `Space` / `←` `→` / `I` `O` | Timeline Trimmer play/pause, seek, In/Out handles |

## Local Setup

```bash
npm install
npm run dev:all
```

- **Web App:** `http://localhost:5173`
- **Local Helper Server (optional):** `http://localhost:8787` (`npm run server`)
- **Production Build & Preview:** `npm run build && npm run preview`

## Hosting

Includes `vercel.json`, `public/_headers`, `public/_redirects`, `public/sitemap.xml`, and `public/robots.txt` with `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: credentialless` for `SharedArrayBuffer` / FFmpeg WASM support.

## License

[MIT](LICENSE)
