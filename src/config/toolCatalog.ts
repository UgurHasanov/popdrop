export type ToolEngineBadge = 'browser' | 'helper-recommended' | 'helper-required';
export type ToolCategory = 'image' | 'pdf' | 'media' | 'data' | 'utility';

export interface CatalogTool {
  id: string;
  label: string;
  description: string;
  icon: string;
  category: ToolCategory;
  accent: 'coral' | 'violet' | 'mint' | 'amber' | 'cobalt' | 'teal' | 'rose' | 'indigo' | 'cyan';
  engine: ToolEngineBadge;
  tier: 'free' | 'pro-perk';
  tierNote?: string;
  seoPath?: string;
  targetAction?: string;
  modal?: 'qr' | 'record' | 'shortcuts';
  keywords: string[];
  defaultPinned?: boolean;
}

export const TOOL_CATALOG: CatalogTool[] = [
  {
    id: 'img-convert',
    label: 'HEIC / Photo → WebP',
    description: 'Convert & compress images locally with live Before/After slider.',
    icon: 'transform',
    category: 'image',
    accent: 'coral',
    engine: 'browser',
    tier: 'free',
    seoPath: '/heic-to-webp',
    targetAction: 'open-convert',
    keywords: ['image', 'heic', 'webp', 'jpg', 'png', 'avif', 'compress', 'photo'],
    defaultPinned: true,
  },
  {
    id: 'ai-remove-bg',
    label: 'AI Remove BG',
    description: 'Remove backgrounds 100% locally using in-browser ONNX AI.',
    icon: 'auto_fix_high',
    category: 'image',
    accent: 'violet',
    engine: 'browser',
    tier: 'free',
    seoPath: '/remove-background',
    targetAction: 'ai-remove-bg',
    keywords: ['background', 'remove', 'transparent', 'cutout', 'ai', 'png'],
    defaultPinned: true,
  },
  {
    id: 'pdf-to-word',
    label: 'PDF → Word (.docx)',
    description: 'Editable Word reconstruction with tables, math formulas & diagrams.',
    icon: 'description',
    category: 'pdf',
    accent: 'amber',
    engine: 'browser',
    tier: 'free',
    seoPath: '/pdf-to-word',
    targetAction: 'pdf-to-docx',
    keywords: ['pdf', 'word', 'docx', 'convert', 'document', 'table'],
    defaultPinned: true,
  },
  {
    id: 'audio-to-srt',
    label: 'Audio / Video → SRT',
    description: 'Offline Whisper AI speech-to-text with .txt, .srt & .vtt export.',
    icon: 'subtitles',
    category: 'media',
    accent: 'mint',
    engine: 'browser',
    tier: 'pro-perk',
    tierNote: 'tiny free • base Pro',
    seoPath: '/audio-to-srt',
    targetAction: 'transcribe-srt',
    keywords: ['whisper', 'transcribe', 'srt', 'vtt', 'subtitles', 'audio', 'video'],
    defaultPinned: true,
  },
  {
    id: 'pdf-organizer',
    label: 'PDF Organizer',
    description: 'Reorder, rotate, delete, merge, split, compress & sign PDFs.',
    icon: 'view_quilt',
    category: 'pdf',
    accent: 'amber',
    engine: 'browser',
    tier: 'free',
    seoPath: '/pdf-organizer',
    targetAction: 'open-pdf-split',
    keywords: ['pdf', 'merge', 'split', 'rotate', 'compress', 'watermark', 'organize'],
    defaultPinned: true,
  },
  {
    id: 'video-downloader',
    label: 'Video Link Grabber',
    description: 'Save public video or MP3 audio from links using local yt-dlp.',
    icon: 'download',
    category: 'media',
    accent: 'cobalt',
    engine: 'helper-required',
    tier: 'free',
    keywords: ['youtube', 'download', 'yt-dlp', 'link', 'url', 'mp4', 'mp3', 'reel'],
    defaultPinned: true,
  },
  {
    id: 'video-trimmer',
    label: 'Trim Video / Audio',
    description: 'Waveform trimmer with In/Out handles, mute, speed & GIF maker.',
    icon: 'content_cut',
    category: 'media',
    accent: 'violet',
    engine: 'helper-recommended',
    tier: 'free',
    seoPath: '/video-trimmer',
    targetAction: 'open-trim',
    keywords: ['trim', 'cut', 'video', 'audio', 'gif', 'mute', 'speed', 'mp4'],
  },
  {
    id: 'img-mockup',
    label: 'Crop, Annotate & Mockup',
    description: 'Crop presets, blur redaction, arrows, text & macOS mockup frames.',
    icon: 'crop',
    category: 'image',
    accent: 'coral',
    engine: 'browser',
    tier: 'free',
    targetAction: 'open-mockup',
    keywords: ['crop', 'annotate', 'mockup', 'frame', 'blur', 'exif', 'screenshot'],
  },
  {
    id: 'img-upscale-ocr',
    label: 'OCR & Smart Upscale',
    description: 'Extract copyable text offline or upscale sharp images (2× / 4×).',
    icon: 'document_scanner',
    category: 'image',
    accent: 'amber',
    engine: 'browser',
    tier: 'pro-perk',
    tierNote: '2× free • 4× Pro',
    targetAction: 'run-ocr',
    keywords: ['ocr', 'scan', 'text', 'upscale', 'enlarge', 'tesseract'],
  },
  {
    id: 'word-to-pdf',
    label: 'Word / Office → PDF',
    description: 'Convert DOCX, PPTX, EPUB, RTF & spreadsheets with Unicode fonts.',
    icon: 'picture_as_pdf',
    category: 'pdf',
    accent: 'amber',
    engine: 'browser',
    tier: 'free',
    seoPath: '/word-to-pdf',
    targetAction: 'office-to-pdf',
    keywords: ['word', 'docx', 'pptx', 'epub', 'rtf', 'pdf', 'office'],
  },
  {
    id: 'excel-to-csv',
    label: 'Excel ↔ CSV / JSON',
    description: 'Extract any workbook sheet to CSV, JSON, HTML or PDF offline.',
    icon: 'table_chart',
    category: 'data',
    accent: 'mint',
    engine: 'browser',
    tier: 'free',
    seoPath: '/excel-to-csv',
    targetAction: 'office-to-csv',
    keywords: ['excel', 'xlsx', 'ods', 'csv', 'json', 'spreadsheet'],
  },
  {
    id: 'json-to-csv',
    label: 'JSON / YAML / TOML',
    description: 'Convert, prettify, minify, Base64 & transform developer configs.',
    icon: 'data_object',
    category: 'data',
    accent: 'teal',
    engine: 'browser',
    tier: 'free',
    seoPath: '/json-to-csv',
    targetAction: 'json-csv',
    keywords: ['json', 'csv', 'yaml', 'toml', 'env', 'base64', 'markdown', 'svg', 'jsx'],
  },
  {
    id: 'sqlite-to-csv',
    label: 'SQLite DB Studio',
    description: 'Inspect .db/.sqlite tables in WASM & export CSV, JSON or SQL.',
    icon: 'database',
    category: 'data',
    accent: 'cyan',
    engine: 'browser',
    tier: 'free',
    seoPath: '/sqlite-to-csv',
    targetAction: 'db-csv',
    keywords: ['sqlite', 'db', 'sql', 'csv', 'json', 'database'],
  },
  {
    id: 'ttf-to-woff2',
    label: 'Font Studio (WOFF2)',
    description: 'Convert TTF, OTF, WOFF, WOFF2, EOT & SVG with live specimen.',
    icon: 'font_download',
    category: 'utility',
    accent: 'rose',
    engine: 'browser',
    tier: 'free',
    seoPath: '/ttf-to-woff2',
    targetAction: 'font-woff2',
    keywords: ['font', 'ttf', 'otf', 'woff', 'woff2', 'css'],
  },
  {
    id: 'glb-to-stl',
    label: '3D Mesh Converter',
    description: 'GLB, GLTF, OBJ, STL & PLY converter with 3D orbit & SVG silhouette.',
    icon: 'view_in_ar',
    category: 'utility',
    accent: 'indigo',
    engine: 'browser',
    tier: 'free',
    seoPath: '/glb-to-stl',
    targetAction: '3d-stl',
    keywords: ['3d', 'glb', 'gltf', 'stl', 'obj', 'ply', 'mesh'],
  },
  {
    id: 'qr-reader',
    label: 'QR Reader & Generator',
    description: 'Decode QR codes from images, PDFs or webcam locally & generate PNGs.',
    icon: 'qr_code_scanner',
    category: 'utility',
    accent: 'cobalt',
    engine: 'browser',
    tier: 'free',
    seoPath: '/qr-reader',
    keywords: ['qr', 'barcode', 'scan', 'generate', 'wifi', 'link', 'pdf', 'camera'],
  },
  {
    id: 'media-recorder',
    label: 'Screen / Voice Recorder',
    description: 'Record screen, webcam, or voice memo directly into the wheel.',
    icon: 'mic',
    category: 'media',
    accent: 'mint',
    engine: 'browser',
    tier: 'free',
    modal: 'record',
    keywords: ['record', 'screen', 'camera', 'webcam', 'voice', 'mic', 'memo'],
  },
];

const USAGE_KEY = 'popdrop-tool-usage';
const PINNED_KEY = 'popdrop-pinned-tools';

export function getToolUsage(): Record<string, number> {
  try {
    const raw = localStorage.getItem(USAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

export function recordToolUse(toolId: string): void {
  if (!toolId) return;
  try {
    const next = getToolUsage();
    next[toolId] = (next[toolId] || 0) + 1;
    localStorage.setItem(USAGE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

export function getPinnedToolIds(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed as string[];
    }
  } catch {
    // ignore
  }
  return TOOL_CATALOG.filter((t) => t.defaultPinned).map((t) => t.id);
}

export function togglePinTool(toolId: string): string[] {
  const current = getPinnedToolIds();
  const next = current.includes(toolId)
    ? current.filter((id) => id !== toolId)
    : [...current, toolId];
  try {
    localStorage.setItem(PINNED_KEY, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

export function getEngineBadgeLabel(engine: ToolEngineBadge): { text: string; short: string; className: string } {
  switch (engine) {
    case 'browser':
      return {
        text: 'Local in Browser',
        short: 'Local',
        className: 'bg-mint-tint text-on-mint-tint border-mint-green/30',
      };
    case 'helper-recommended':
      return {
        text: 'Helper Recommended',
        short: 'Helper+',
        className: 'bg-amber-tint text-on-amber-tint border-sunny-amber/35',
      };
    case 'helper-required':
      return {
        text: 'Local Helper / Desktop',
        short: 'Helper',
        className: 'bg-cobalt-tint text-on-cobalt-tint border-sky-cobalt/35',
      };
  }
}
