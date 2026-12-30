export interface SeoRouteConfig {
  path: string;
  title: string;
  description: string;
  badge: string;
  headline: string;
  subheadline: string;
  accent: 'coral' | 'violet' | 'mint' | 'amber' | 'teal';
}

export const SEO_ROUTES: Record<string, SeoRouteConfig> = {
  '/': {
    path: '/',
    title: 'PopDrop — Local-First File Conversion & Media Studio',
    description:
      'Convert images, remove backgrounds with local AI, trim audio/video, organize PDFs, and transform JSON/CSV/YAML 100% locally in your browser.',
    badge: 'ALL-IN-ONE • 100% LOCAL',
    headline: 'Drop anything to pop it open',
    subheadline:
      'Convert, compress, remove backgrounds, trim clips, or strip EXIF in one radial flick.',
    accent: 'coral',
  },
  '/heic-to-webp': {
    path: '/heic-to-webp',
    title: 'HEIC & Photo to WebP / JPG Converter — PopDrop',
    description:
      'Convert HEIC, PNG, and JPG photos to WebP, AVIF, BMP, or ICO locally in your browser with live Before/After compression slider and EXIF stripping.',
    badge: 'IMG • HEIC / WEBP STUDIO',
    headline: 'Convert HEIC & photos to WebP',
    subheadline:
      'Lossless compression, live Before/After slider, smart crop, and 1-click EXIF GPS wipe.',
    accent: 'coral',
  },
  '/remove-background': {
    path: '/remove-background',
    title: '100% Local AI Background Remover — PopDrop',
    description:
      'Remove image backgrounds offline in your browser using local ONNX AI. Zero server uploads, instant transparent PNG export.',
    badge: 'AI • LOCAL BG REMOVER',
    headline: 'Remove backgrounds 100% locally',
    subheadline:
      'Zero cloud uploads. Powered by in-browser AI with instant transparent PNG & WebP export.',
    accent: 'violet',
  },
  '/audio-to-srt': {
    path: '/audio-to-srt',
    title: 'Offline Whisper Audio & Video to SRT Subtitles — PopDrop',
    description:
      'Transcribe MP3, WAV, and MP4 files to .txt, .srt, and .vtt subtitles offline with local Whisper AI and waveform timeline trimming.',
    badge: 'WHISPER • AUDIO TO SRT',
    headline: 'Transcribe audio & video to SRT',
    subheadline:
      'Offline Whisper AI speech-to-text, interactive waveform trimmer, and instant .SRT / .VTT export.',
    accent: 'mint',
  },
  '/pdf-organizer': {
    path: '/pdf-organizer',
    title: 'Visual PDF Page Grid, Merge & Split — PopDrop',
    description:
      'Reorder, rotate, delete, watermark, merge, split, and password-protect PDF pages visually right in your browser.',
    badge: 'PDF • VISUAL ORGANIZER',
    headline: 'Organize, split & merge PDFs',
    subheadline:
      'Drag-to-reorder page thumbnails, rotate, watermark, unlock, or password-protect offline.',
    accent: 'amber',
  },
  '/json-to-csv': {
    path: '/json-to-csv',
    title: 'Developer JSON, CSV & YAML Transformer — PopDrop',
    description:
      'Convert JSON to CSV, JSON to YAML, prettify, minify, Base64 encode/decode, and export Markdown to HTML or PDF locally.',
    badge: 'DATA • JSON / CSV / YAML',
    headline: 'Transform JSON, CSV & YAML',
    subheadline:
      'Instant schema-safe conversion, prettify/minify, Base64 tools, and Markdown to PDF.',
    accent: 'teal',
  },
  '/pdf-to-word': {
    path: '/pdf-to-word',
    title: 'PDF to Word (.docx) Converter — PopDrop',
    description: 'Convert PDF documents to editable Word .docx files 100% locally in your browser with zero uploads.',
    badge: 'PDF → WORD (.DOCX)',
    headline: 'Convert PDF to editable Word',
    subheadline: 'Extract headings, paragraphs, and page breaks into .docx 100% locally.',
    accent: 'amber',
  },
  '/word-to-pdf': {
    path: '/word-to-pdf',
    title: 'Word (.docx) to PDF Converter — PopDrop',
    description: 'Convert Word .docx documents into clean PDFs, HTML, or Markdown offline in your browser.',
    badge: 'WORD → PDF',
    headline: 'Convert Word (.docx) to PDF',
    subheadline: 'Instant browser-native .docx to PDF, HTML, and Markdown conversion.',
    accent: 'amber',
  },
  '/excel-to-csv': {
    path: '/excel-to-csv',
    title: 'Excel (.xlsx / .ods) to CSV & JSON Converter — PopDrop',
    description: 'Convert Excel .xlsx, .xls, and .ods spreadsheets to CSV, JSON, HTML, or PDF locally.',
    badge: 'EXCEL → CSV / JSON',
    headline: 'Convert Excel to CSV & JSON',
    subheadline: 'Pick any workbook sheet and export CSV, JSON, HTML, or PDF offline.',
    accent: 'mint',
  },
  '/ttf-to-woff2': {
    path: '/ttf-to-woff2',
    title: 'TTF & OTF to WOFF2 Font Converter — PopDrop',
    description: 'Convert TTF, OTF, WOFF, WOFF2, EOT, and SVG fonts locally with live specimen preview and @font-face CSS.',
    badge: 'FONT • TTF → WOFF2',
    headline: 'Convert fonts to WOFF2 & TTF',
    subheadline: 'Live specimen preview, glyph count, and instant @font-face CSS snippet.',
    accent: 'coral',
  },
  '/glb-to-stl': {
    path: '/glb-to-stl',
    title: 'GLB, OBJ & STL 3D Model Converter — PopDrop',
    description: 'Convert GLB, GLTF, OBJ, STL, and PLY 3D meshes in your browser with interactive Three.js preview and Silhouette SVG.',
    badge: '3D MESH • GLB ↔ STL',
    headline: 'Convert 3D models & STL meshes',
    subheadline: 'Interactive 3D orbit preview, GLB/STL/OBJ/PLY export, and Silhouette SVG.',
    accent: 'violet',
  },
  '/sqlite-to-csv': {
    path: '/sqlite-to-csv',
    title: 'SQLite (.db / .sqlite) Browser & CSV Exporter — PopDrop',
    description: 'Inspect SQLite databases in your browser and export tables to CSV, JSON, SQL dump, or ZIP.',
    badge: 'SQLITE • DB → CSV',
    headline: 'Browse & export SQLite databases',
    subheadline: 'Inspect tables locally in WASM and export CSV, JSON, SQL, or ZIP.',
    accent: 'teal',
  },
  '/video-trimmer': {
    path: '/video-trimmer',
    title: 'Video & Audio Trimmer (Lossless & Frame-Accurate) — PopDrop',
    description:
      'Trim MP4, WebM, MOV, and MP3 files locally with filmstrip thumbnails, audio waveform, exact In/Out timecodes, lossless copy trim, GIF clips, and MP3 extraction.',
    badge: 'VIDEO • TRIMMER & GIF STUDIO',
    headline: 'Trim video & audio in seconds',
    subheadline:
      'Filmstrip timeline, waveform scrubber, lossless stream-copy trim, GIF clips & MP3 extraction.',
    accent: 'violet',
  },
  '/qr-reader': {
    path: '/qr-reader',
    title: 'Local QR Code Reader & Generator (Zero Uploads) — PopDrop',
    description:
      'Scan QR codes from images, clipboard screenshots, PDFs, or webcam 100% locally using self-hosted ZXing WASM with strict URI safety checks and Wi-Fi/vCard parsing.',
    badge: 'QR • 100% LOCAL SCANNER',
    headline: 'Scan & generate QR codes locally',
    subheadline:
      'Decode images, PDFs & webcam privately in your browser with safe link checks and Wi-Fi/vCard formatting.',
    accent: 'teal',
  },
};

export function getSeoRoute(pathname: string): SeoRouteConfig {
  const clean = pathname === '/' ? '/' : pathname.replace(/\/+$/, '');
  return SEO_ROUTES[clean] ?? SEO_ROUTES['/'];
}
