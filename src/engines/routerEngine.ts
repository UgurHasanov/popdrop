import type { PopFile, ProcessedResult } from '../types/popdrop';
import { processImage } from './imageEngine';
import { transcodeOrTrimMedia } from './mediaEngine';
import { imagesToPdf } from './pdfEngine';
import { transcribeAudioBlob, type TranscribeProgressInfo, type WhisperLanguage, type WhisperModelId } from './transcribeEngine';

export interface RouteAction {
  id: string;
  label: string;
  description: string;
  keywords: string[];
  category: 'convert' | 'ai' | 'pdf' | 'data' | 'utility' | 'recipe';
  targetAction?: string;
  multiHopRoute?: 'video-to-srt' | 'svg-to-pdf' | 'image-to-pdf' | 'audio-to-srt';
}

export const COMMAND_ROUTES: RouteAction[] = [
  {
    id: 'route-video-srt',
    label: 'Video → WAV → Whisper SRT',
    description: 'Multi-hop: extract audio from video and transcribe subtitles with Whisper AI',
    keywords: ['video', 'srt', 'vtt', 'whisper', 'transcribe', 'subtitles', 'hop'],
    category: 'ai',
    multiHopRoute: 'video-to-srt',
  },
  {
    id: 'route-audio-srt',
    label: 'Audio → Whisper SRT / Transcript',
    description: 'Offline AI transcription with .txt, .srt, and .vtt downloads',
    keywords: ['audio', 'whisper', 'transcribe', 'srt', 'vtt', 'speech'],
    category: 'ai',
    multiHopRoute: 'audio-to-srt',
  },
  {
    id: 'route-svg-pdf',
    label: 'SVG / Image → PNG → PDF',
    description: 'Multi-hop: rasterize SVG or image to PNG and wrap into a DPI-aware PDF',
    keywords: ['svg', 'png', 'pdf', 'image', 'convert', 'hop'],
    category: 'pdf',
    multiHopRoute: 'svg-to-pdf',
  },
  {
    id: 'cmd-compress',
    label: 'Smart Compress Image (WebP)',
    description: 'Compress image with live Before/After comparison slider',
    keywords: ['compress', 'webp', 'shrink', 'optimize', 'image'],
    category: 'convert',
    targetAction: 'smart-compress',
  },
  {
    id: 'cmd-remove-bg',
    label: 'AI Remove Background',
    description: '1-click local AI background removal to transparent PNG',
    keywords: ['remove', 'bg', 'background', 'transparent', 'ai'],
    category: 'ai',
    targetAction: 'ai-remove-bg',
  },
  {
    id: 'cmd-mockup',
    label: 'Browser & Device Mockup Frame',
    description: 'Wrap screenshot in macOS window bar or sleek device bezel',
    keywords: ['mockup', 'frame', 'macos', 'browser', 'device', 'screenshot'],
    category: 'convert',
    targetAction: 'open-mockup',
  },
  {
    id: 'cmd-ocr',
    label: 'OCR Extract Text',
    description: 'Extract copyable text from any image using Tesseract',
    keywords: ['ocr', 'text', 'extract', 'scan'],
    category: 'ai',
    targetAction: 'run-ocr',
  },
  {
    id: 'cmd-exif',
    label: 'Strip EXIF & GPS Metadata',
    description: 'Wipe camera & GPS tags and export clean image',
    keywords: ['exif', 'gps', 'privacy', 'strip', 'metadata'],
    category: 'utility',
    targetAction: 'strip-exif',
  },
  {
    id: 'cmd-pdf-grid',
    label: 'Visual PDF Page Organizer',
    description: 'Reorder, rotate, delete, watermark, or password-protect PDF pages',
    keywords: ['pdf', 'pages', 'grid', 'reorder', 'rotate', 'protect', 'watermark'],
    category: 'pdf',
    targetAction: 'open-pdf-split',
  },
  {
    id: 'cmd-json-csv',
    label: 'JSON ↔ CSV Converter',
    description: 'Convert structured JSON arrays to CSV or CSV to JSON',
    keywords: ['json', 'csv', 'data', 'convert'],
    category: 'data',
    targetAction: 'json-csv',
  },
  {
    id: 'cmd-json-yaml',
    label: 'JSON ↔ YAML Converter',
    description: 'Convert between JSON and YAML configs',
    keywords: ['json', 'yaml', 'yml', 'config'],
    category: 'data',
    targetAction: 'json-yaml',
  },
  {
    id: 'cmd-qr',
    label: 'QR Scanner & Generator',
    description: 'Scan QR codes from images or generate custom QR PNGs',
    keywords: ['qr', 'scan', 'code', 'barcode'],
    category: 'utility',
    targetAction: 'open-qr-modal',
  },
  {
    id: 'cmd-record',
    label: 'Record Screen, Camera or Voice',
    description: 'Capture screen, webcam, or microphone memo directly into PopDrop',
    keywords: ['record', 'screen', 'webcam', 'voice', 'mic', 'memo'],
    category: 'utility',
    targetAction: 'open-record-modal',
  },
  {
    id: 'cmd-helper-setup',
    label: 'Local Helper Setup Wizard',
    description: 'Check ffmpeg, ffprobe, yt-dlp, GPU encoders & copy setup commands',
    keywords: ['helper', 'setup', 'ffmpeg', 'yt-dlp', 'server', 'gpu', 'nvenc', 'heic'],
    category: 'utility',
    targetAction: 'open-helper-setup',
  },
  {
    id: 'cmd-hashes',
    label: 'Calculate SHA-256 / SHA-1 / MD5',
    description: 'Compute cryptographic file checksums',
    keywords: ['hash', 'sha256', 'sha1', 'md5', 'checksum'],
    category: 'utility',
    targetAction: 'compute-hashes',
  },
  {
    id: 'cmd-social-resize',
    label: 'Social Resize & Favicon Bundle ZIP',
    description: 'Resize to IG Story, YT Thumb, Social Post or export Favicon ZIP',
    keywords: ['resize', 'social', 'favicon', 'ico', 'ig', 'youtube', 'thumb'],
    category: 'convert',
    targetAction: 'open-resize',
  },
  {
    id: 'cmd-mute-video',
    label: 'Mute Video (Strip Audio Track)',
    description: 'Strip audio from video instantly without re-encoding video quality',
    keywords: ['mute', 'video', 'strip', 'audio', 'silent'],
    category: 'convert',
    targetAction: 'open-trim',
  },
  {
    id: 'cmd-compress-pdf',
    label: 'Compress PDF (72 / 120 / 180 DPI)',
    description: 'Shrink oversized PDFs by re-encoding pages at Screen/Balanced/Print DPI',
    keywords: ['compress', 'pdf', 'shrink', 'dpi', 'size'],
    category: 'pdf',
    targetAction: 'open-pdf-split',
  },
  {
    id: 'cmd-shortcuts',
    label: 'Keyboard Shortcuts Cheat-Sheet (?)',
    description: 'View all PopDrop keyboard shortcuts and hotkeys',
    keywords: ['shortcuts', 'hotkeys', 'keyboard', 'help', '?'],
    category: 'utility',
    targetAction: 'open-shortcuts-modal',
  },
  {
    id: 'cmd-feedback',
    label: 'Report a Bug / Send Feedback',
    description: 'Report a bug or idea via GitHub Issues, email, or 1-click copy',
    keywords: ['bug', 'feedback', 'report', 'issue', 'email', 'support', 'help'],
    category: 'utility',
    targetAction: 'open-feedback-modal',
  },
  { id: 'cmd-pdf-word', label: 'PDF to Word (.docx)', description: 'Convert PDF pages into editable Word .docx', keywords: ['pdf', 'word', 'docx'], category: 'pdf', targetAction: 'pdf-to-docx' },
  { id: 'cmd-word-pdf', label: 'Word (.docx) to PDF', description: 'Convert Word documents into clean PDFs', keywords: ['word', 'docx', 'pdf'], category: 'pdf', targetAction: 'office-to-pdf' },
  { id: 'cmd-excel-csv', label: 'Excel (.xlsx) to CSV', description: 'Export spreadsheet sheets to CSV', keywords: ['excel', 'xlsx', 'ods', 'csv'], category: 'data', targetAction: 'office-to-csv' },
  { id: 'cmd-excel-pdf', label: 'Excel (.xlsx) to PDF', description: 'Render spreadsheet sheet to PDF', keywords: ['excel', 'xlsx', 'pdf'], category: 'pdf', targetAction: 'office-to-pdf' },
  { id: 'cmd-csv-excel', label: 'CSV / JSON to Excel (.xlsx)', description: 'Convert CSV or JSON arrays into formatted .xlsx', keywords: ['csv', 'json', 'excel', 'xlsx'], category: 'data', targetAction: 'tabular-xlsx' },
  { id: 'cmd-pptx-pdf', label: 'PowerPoint (.pptx) to PDF', description: 'Extract slide text into a clean PDF handout', keywords: ['pptx', 'powerpoint', 'slides', 'pdf'], category: 'pdf', targetAction: 'office-to-pdf' },
  { id: 'cmd-epub-pdf', label: 'EPUB / RTF to PDF', description: 'Convert e-books and RTF documents to PDF', keywords: ['epub', 'rtf', 'ebook', 'pdf'], category: 'pdf', targetAction: 'office-to-pdf' },
  { id: 'cmd-ttf-woff2', label: 'TTF / OTF to WOFF2', description: 'Compress desktop fonts to WOFF2 for the web', keywords: ['ttf', 'otf', 'woff2', 'font'], category: 'convert', targetAction: 'font-woff2' },
  { id: 'cmd-woff2-ttf', label: 'WOFF2 to TTF', description: 'Convert WOFF2 web fonts back to desktop TTF', keywords: ['woff2', 'ttf', 'font'], category: 'convert', targetAction: 'font-ttf' },
  { id: 'cmd-glb-stl', label: 'GLB / OBJ to STL (3D Print)', description: 'Convert 3D web meshes to printable STL', keywords: ['glb', 'gltf', 'obj', 'stl', '3d'], category: 'convert', targetAction: '3d-stl' },
  { id: 'cmd-stl-obj', label: 'STL / GLB to OBJ', description: 'Convert 3D meshes to Wavefront OBJ', keywords: ['stl', 'glb', 'obj', '3d'], category: 'convert', targetAction: '3d-obj' },
  { id: 'cmd-sqlite-csv', label: 'SQLite (.db) to CSV', description: 'Export SQLite database tables to CSV', keywords: ['sqlite', 'db', 'csv', 'database'], category: 'data', targetAction: 'db-csv' },
  { id: 'cmd-sqlite-json', label: 'SQLite (.db) to JSON', description: 'Export SQLite database tables to JSON', keywords: ['sqlite', 'db', 'json', 'database'], category: 'data', targetAction: 'db-json' },
  { id: 'cmd-csv-sqlite', label: 'CSV / JSON to SQLite (.sqlite)', description: 'Build a downloadable SQLite database from CSV/JSON', keywords: ['csv', 'json', 'sqlite', 'db'], category: 'data', targetAction: 'tabular-sqlite' },
  { id: 'cmd-eml-pdf', label: 'Email (.eml) to PDF', description: 'Format .eml email headers & body into PDF', keywords: ['eml', 'email', 'pdf'], category: 'pdf', targetAction: 'eml-pdf' },
  { id: 'cmd-toml-json', label: 'TOML ↔ JSON', description: 'Convert between TOML configs and JSON', keywords: ['toml', 'json', 'config'], category: 'data', targetAction: 'toml-json' },
  { id: 'cmd-svg-jsx', label: 'SVG to React JSX Component', description: 'Turn an SVG file into a typed React TSX component', keywords: ['svg', 'react', 'jsx', 'tsx', 'component'], category: 'data', targetAction: 'svg-jsx' },
  { id: 'cmd-targz-zip', label: 'TAR.GZ / TGZ to ZIP', description: 'Convert .tar.gz / .tgz archives into .zip', keywords: ['tar', 'tgz', 'gz', 'zip', 'archive'], category: 'utility', targetAction: 'targz-zip' },
  { id: 'cmd-edit-pdf', label: 'Edit PDF / Add Image', description: 'Non-destructive PDF canvas: add logos, signatures, whiteout & text', keywords: ['edit', 'pdf', 'image', 'logo', 'overlay'], category: 'pdf', targetAction: 'open-doc-editor' },
  { id: 'cmd-sign-pdf', label: 'Sign PDF / Whiteout PDF', description: 'Draw signature, stamp ✓/Date, or whiteout & replace text on PDF', keywords: ['sign', 'signature', 'whiteout', 'redact', 'pdf'], category: 'pdf', targetAction: 'open-doc-editor' },
  { id: 'cmd-edit-word', label: 'Edit Word / Document Before Convert', description: 'Tweak headings, lists, tables, or images before exporting PDF/DOCX', keywords: ['edit', 'word', 'docx', 'markdown', 'before', 'convert'], category: 'pdf', targetAction: 'open-doc-editor' },
];

export async function executeMultiHopRoute(
  route: NonNullable<RouteAction['multiHopRoute']>,
  file: PopFile,
  onProgress?: (msg: string, info?: TranscribeProgressInfo) => void,
  options?: { model?: WhisperModelId; language?: WhisperLanguage; signal?: AbortSignal }
): Promise<ProcessedResult> {
  const base = file.name.replace(/\.[^/.]+$/, '');

  if (route === 'video-to-srt' || route === 'audio-to-srt') {
    onProgress?.('Preparing audio (16 kHz mono)...', {
      phase: 'decode',
      pct: 2,
      label: 'Preparing audio (16 kHz mono)...',
    });
    const tx = await transcribeAudioBlob(file.blob, {
      inputName: file.name,
      model: options?.model,
      language: options?.language,
      signal: options?.signal,
      onProgress,
    });
    const srtBlob = new Blob([tx.srt], { type: 'text/plain;charset=utf-8' });
    const vttBlob = new Blob([tx.vtt], { type: 'text/vtt;charset=utf-8' });
    const txtBlob = new Blob([tx.text], { type: 'text/plain;charset=utf-8' });

    return {
      id: crypto.randomUUID(),
      originalName: file.name,
      originalSize: file.size,
      originalUrl: file.url,
      outputName: `${base}.srt`,
      outputFormat: 'SRT',
      outputSize: srtBlob.size,
      outputBlob: srtBlob,
      outputUrl: URL.createObjectURL(srtBlob),
      category: 'text',
      summary:
        route === 'video-to-srt'
          ? 'Multi-Hop: Video → WAV → Whisper SRT'
          : 'Whisper AI Transcript + Subtitles',
      extractedText: tx.text,
      extraDownloads: [
        { label: '.TXT', name: `${base}.txt`, blob: txtBlob },
        { label: '.SRT', name: `${base}.srt`, blob: srtBlob },
        { label: '.VTT', name: `${base}.vtt`, blob: vttBlob },
      ],
      createdAt: Date.now(),
    };
  }

  // svg-to-pdf or image-to-pdf
  onProgress?.('Hop 1/2: Rasterizing to crisp PNG...');
  const pngRes = await processImage(file.blob, { format: 'png', quality: 1 });
  onProgress?.('Hop 2/2: Wrapping PNG into PDF...');
  const pdfBlob = await imagesToPdf([pngRes.blob], 150);

  return {
    id: crypto.randomUUID(),
    originalName: file.name,
    originalSize: file.size,
    originalUrl: file.url,
    outputName: `${base}.pdf`,
    outputFormat: 'PDF',
    outputSize: pdfBlob.size,
    outputBlob: pdfBlob,
    outputUrl: URL.createObjectURL(pdfBlob),
    category: 'pdf',
    summary: 'Multi-Hop: Rasterized PNG → PDF',
    createdAt: Date.now(),
  };
}
