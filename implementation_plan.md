# PopDrop — Implementation Plan

## 1. Architecture Overview
PopDrop is a local-first file conversion, editing, and media utility web + desktop-ready application built with **React + TypeScript + Vite + Tailwind CSS**, plus a lightweight **Node.js helper server (`server/index.mjs`)** for local `yt-dlp` web media grabbing and Wi-Fi "Beam to Phone" QR file transfer.

`stitch-design/` (`code.html`, `code1.html`, `code2.html`) remains untouched as the visual reference.

### Directory Structure
```text
popdrop-app/
├── stitch-design/              # Untouched visual reference
├── server/                     # Lightweight Node.js helper server
│   └── index.mjs               # /api/beam (Wi-Fi QR file host), /api/grab (yt-dlp / direct URL)
├── src/
│   ├── types/
│   │   └── popdrop.ts          # Core types: PopFile, FileCategory, WheelSlice, Recipe, HistoryEntry
│   ├── engines/
│   │   ├── fileClassifier.ts   # Detect category (image/video/audio/pdf/archive/url/text/multi) & metadata
│   │   ├── imageEngine.ts      # Canvas convert (PNG/JPG/WebP/AVIF/BMP/GIF/ICO/SVG), smart compress, crop/rotate/flip, privacy blur/redact, EXIF inspect/strip, annotations, loupe, vignette, grain, drop-shadow frame, collage, 6-swatch palette, AI BG removal, 2x smart upscale, OCR
│   │   ├── mediaEngine.ts      # @ffmpeg/ffmpeg WASM + Web Audio API: timeline trim, format convert (MP4/MOV/WebM/MKV/MP3/WAV/AAC/FLAC/OGG/M4A), animated GIF & 512x512 sticker, voice cleaner (loudness norm + silence trim), SRT <-> VTT
│   │   ├── pdfEngine.ts        # pdf-lib + pdfjs-dist: images-to-PDF, split by page ranges, merge PDFs, password unlock, signed PDF badge detection, HTML/Markdown-to-PDF
│   │   ├── utilityEngine.ts    # QR scan (jsQR, transparent-bg safe) & generate (qrcode), ZIP extract/create (jszip), SHA-256/SHA-1/MD5 hashes
│   │   └── historyStore.ts     # IndexedDB persistence for last 50 exports
│   ├── recipes/
│   │   ├── presets.ts          # Built-in chained recipes ("Social Ready", "Podcast Clean", "Privacy Strip")
│   │   └── runner.ts           # Multi-step recipe execution pipeline + custom recipe storage
│   ├── components/
│   │   ├── TopBar.tsx          # Logo, segmented mode switcher, shortcut hints, light/dark toggle
│   │   ├── DropZone.tsx        # Media badges, frosted glass drop canvas, Ctrl+V paste, URL/QR bar
│   │   ├── RadialWheel.tsx     # Context-aware 6-slice SVG radial wheel with live size-reduction pill
│   │   ├── QuickEditor.tsx     # Split-screen Before/After slider, crop/rotate/annotate/privacy/AI tools, Timeline Trimmer, PDF/Archive/QR tools
│   │   ├── ResultCard.tsx      # Ready to Pop card, -XX% saved badge, draggable file handle, Beam to Phone QR popover, Save & Copy
│   │   ├── QuickRecipesTab.tsx # Built-in & custom 2-to-3 step recipe builder & runner
│   │   ├── HistoryShelfTab.tsx # Searchable, filterable IndexedDB history of last 50 exports
│   │   ├── FloatShelf.tsx      # Collapsible corner mini-dock for multi-file stacking, reordering & batching
│   │   └── Modals.tsx          # Native <dialog> modals for QR Scanner, Password PDF unlock, etc.
│   ├── App.tsx                 # Global state, drag-drop/paste/Ctrl+Space/Ctrl+2/Ctrl+F shortcuts, view transitions
│   ├── index.css               # Tailwind + CSS custom properties for Light (#F8F9FC) & high-contrast Dark Mode
│   └── main.tsx
├── index.html
├── package.json
├── tailwind.config.js
└── vite.config.ts
```

## 2. Design System & Theme Fidelity
- **Fonts**: Plus Jakarta Sans (display/headline/title/label), Inter (body), Source Code Pro (mono), Material Symbols Outlined.
- **Colors**:
  - Light surface `#F8F9FC`, card `#FFFFFF`, muted `#EEF1F8`
  - Dark mode: high-contrast `#0B0F19` surface, `#131A2A` card, `#1E293B` muted, crisp `#F8FAFC` text, with `<meta name="color-scheme">` + `localStorage` persistence and `.dark` class sync.
  - Category Accents:
    - Images: Coral Tangerine (`#FF6B4A` / `#FFF0EC`)
    - Video: Electric Violet (`#8B5CF6` / `#F3EFFE`)
    - Audio: Mint Green (`#10B981` / `#ECFDF5`)
    - Documents/PDF: Sunny Amber (`#F59E0B` / `#FFFBEB`)
    - Links/QR: Sky Cobalt (`#0EA5E9` / `#F0F9FF`)

## 3. Verification Plan
- Build with `npm run build` to verify TypeScript & Vite bundling with zero errors.
- Start both the Vite dev server and the local Node helper server (`server/index.mjs`).
- Launch the browser subagent to test:
  - Light & Dark mode toggling
  - Dropping/loading sample image, audio, and PDF files
  - Radial Action Wheel interaction & context-aware slices
  - Split-screen Before/After comparison slider
  - Timeline Trimmer with waveform & handles
  - Quick Recipes execution & History Shelf persistence
  - Zero console errors or broken interactions.
