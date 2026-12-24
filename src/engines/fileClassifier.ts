import type { FileCategory, PopFile, WheelSlice } from '../types/popdrop';

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00.0';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  const tenths = Math.floor((seconds % 1) * 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function detectCategory(file: File | Blob, name: string): FileCategory {
  const ext = name.split('.').pop()?.toLowerCase() ?? '';
  const mime = file.type.toLowerCase();

  if (
    mime.startsWith('image/') ||
    ['png', 'jpg', 'jpeg', 'webp', 'avif', 'bmp', 'gif', 'ico', 'svg', 'heic', 'heif'].includes(ext)
  ) {
    return 'image';
  }
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'].includes(ext)) {
    return 'video';
  }
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a', 'opus'].includes(ext)) {
    return 'audio';
  }
  if (mime === 'application/pdf' || ext === 'pdf') {
    return 'pdf';
  }
  if (['doc', 'docx', 'xlsx', 'xls', 'ods', 'pptx', 'ppt', 'epub', 'rtf'].includes(ext)) {
    return 'office';
  }
  if (['ttf', 'otf', 'woff', 'woff2', 'eot'].includes(ext)) {
    return 'font';
  }
  if (['glb', 'gltf', 'obj', 'stl', 'ply'].includes(ext)) {
    return 'model3d';
  }
  if (['sqlite', 'db', 'sql'].includes(ext)) {
    return 'database';
  }
  if (ext === 'eml' || mime === 'message/rfc822') {
    return 'email';
  }
  if (
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime === 'application/gzip' ||
    ['zip', 'gz', 'tgz', 'tar'].includes(ext) ||
    name.toLowerCase().endsWith('.tar.gz')
  ) {
    return 'archive';
  }
  if (
    ['json', 'csv', 'yaml', 'yml', 'toml', 'env', 'tex', 'xml', 'md', 'markdown'].includes(ext) ||
    name.toLowerCase().endsWith('.env') ||
    mime === 'application/json' ||
    mime === 'text/csv'
  ) {
    return 'data';
  }
  if (['srt', 'vtt', 'txt', 'html', 'htm'].includes(ext) || mime.startsWith('text/')) {
    return 'text';
  }
  return 'unknown';
}

export async function createPopFile(blob: Blob, name: string, sourceUrl?: string): Promise<PopFile> {
  const category = detectCategory(blob, name);
  const url = URL.createObjectURL(blob);
  const id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  const popFile: PopFile = {
    id,
    name,
    size: blob.size,
    type: blob.type || 'application/octet-stream',
    category,
    blob,
    url,
    sourceUrl,
    createdAt: Date.now(),
  };

  if (category === 'image') {
    try {
      const dims = await getImageDimensions(url);
      popFile.width = dims.width;
      popFile.height = dims.height;
    } catch {
      // ignore if SVG/HEIC needs fallback
    }
  } else if (category === 'video' || category === 'audio') {
    try {
      const meta = await getMediaMetadata(url, category);
      popFile.duration = meta.duration;
      popFile.width = meta.width;
      popFile.height = meta.height;
    } catch {
      // ignore
    }
  } else if (category === 'text' || category === 'data') {
    try {
      popFile.textContent = await blob.text();
    } catch {
      // ignore
    }
  }

  return popFile;
}

function getImageDimensions(url: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = reject;
    img.src = url;
  });
}

function getMediaMetadata(
  url: string,
  category: 'video' | 'audio'
): Promise<{ duration: number; width?: number; height?: number }> {
  return new Promise((resolve, reject) => {
    const el = document.createElement(category);
    el.preload = 'metadata';
    el.onloadedmetadata = () => {
      resolve({
        duration: el.duration,
        width: category === 'video' ? (el as HTMLVideoElement).videoWidth : undefined,
        height: category === 'video' ? (el as HTMLVideoElement).videoHeight : undefined,
      });
    };
    el.onerror = reject;
    el.src = url;
  });
}

export function getWheelSlices(category: FileCategory, fileSize = 0): WheelSlice[] {
  switch (category) {
    case 'image':
      return [
        {
          id: 'convert',
          label: 'Convert',
          sublabel: 'JPG / WebP / PNG',
          icon: 'transform',
          accent: 'coral',
          action: 'open-convert',
        },
        {
          id: 'remove-bg',
          label: 'AI Remove BG',
          icon: 'auto_fix_high',
          accent: 'violet',
          action: 'ai-remove-bg',
        },
        {
          id: 'compress',
          label: 'Compress',
          icon: 'compress',
          accent: 'mint',
          action: 'smart-compress',
          liveEstimate: fileSize ? `${formatBytes(fileSize)} → ${formatBytes(Math.round(fileSize * 0.28))}` : undefined,
          liveReduction: '-72%',
        },
        {
          id: 'crop',
          label: 'Smart Crop',
          icon: 'crop',
          accent: 'cobalt',
          action: 'open-crop',
        },
        {
          id: 'ocr',
          label: 'OCR Text',
          icon: 'document_scanner',
          accent: 'amber',
          action: 'run-ocr',
        },
        {
          id: 'exif',
          label: 'Strip EXIF',
          icon: 'shield',
          accent: 'neutral',
          action: 'strip-exif',
        },
      ];
    case 'video':
      return [
        { id: 'trim', label: 'Trim Clip', sublabel: 'In / Out Handles', icon: 'content_cut', accent: 'violet', action: 'open-trim' },
        { id: 'gif', label: 'Make GIF', sublabel: '512px Sticker', icon: 'gif_box', accent: 'coral', action: 'make-gif' },
        { id: 'extract-audio', label: 'Extract MP3', icon: 'music_note', accent: 'mint', action: 'extract-audio' },
        { id: 'transcribe', label: 'Transcribe / SRT', sublabel: 'Whisper AI', icon: 'subtitles', accent: 'cobalt', action: 'transcribe-srt' },
        { id: 'convert-mp4', label: 'Convert', sublabel: 'MP4 / WebM / MOV', icon: 'movie', accent: 'amber', action: 'open-convert' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
    case 'audio':
      return [
        { id: 'trim-audio', label: 'Trim Audio', sublabel: 'Waveform', icon: 'graphic_eq', accent: 'mint', action: 'open-trim' },
        { id: 'transcribe', label: 'Transcribe / SRT', sublabel: 'Whisper AI', icon: 'subtitles', accent: 'cobalt', action: 'transcribe-srt' },
        { id: 'voice-clean', label: 'Voice Clean', sublabel: 'Norm + Trim', icon: 'mic', accent: 'violet', action: 'voice-clean' },
        { id: 'convert-mp3', label: 'To MP3', icon: 'audio_file', accent: 'coral', action: 'convert-mp3' },
        { id: 'convert-wav', label: 'To WAV', icon: 'waves', accent: 'amber', action: 'convert-wav' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
    case 'pdf':
      return [
        { id: 'pdf-docx', label: 'PDF → Word', sublabel: '.docx', icon: 'description', accent: 'amber', action: 'pdf-to-docx' },
        { id: 'pdf-edit', label: 'Edit PDF / Image', sublabel: 'Sign & Whiteout', icon: 'edit_document', accent: 'coral', action: 'open-doc-editor' },
        { id: 'split-pdf', label: 'Organize / Split', sublabel: 'Pages & Watermark', icon: 'view_quilt', accent: 'violet', action: 'open-pdf-split' },
        { id: 'compress-pdf', label: 'Compress PDF', sublabel: '72 / 120 DPI', icon: 'compress', accent: 'mint', action: 'open-pdf-split' },
        { id: 'pdf-images', label: 'To Images', sublabel: 'PNG Pages', icon: 'photo_library', accent: 'cobalt', action: 'pdf-to-images' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
    case 'office':
      return [
        { id: 'office-pdf', label: 'To PDF', sublabel: 'Clean Layout', icon: 'picture_as_pdf', accent: 'amber', action: 'office-to-pdf' },
        { id: 'office-docx', label: 'To Word', sublabel: '.docx', icon: 'description', accent: 'cobalt', action: 'office-to-docx' },
        { id: 'office-csv', label: 'To CSV', sublabel: 'Spreadsheet', icon: 'table_chart', accent: 'mint', action: 'office-to-csv' },
        { id: 'office-json', label: 'To JSON', sublabel: 'Data Rows', icon: 'data_object', accent: 'teal', action: 'office-to-json' },
        { id: 'office-md', label: 'To Markdown', sublabel: '.md / .html', icon: 'article', accent: 'violet', action: 'office-to-md' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
    case 'font':
      return [
        { id: 'font-woff2', label: 'To WOFF2', sublabel: 'Smallest Web', icon: 'font_download', accent: 'rose', action: 'font-woff2' },
        { id: 'font-woff', label: 'To WOFF', sublabel: 'Web Font', icon: 'text_fields', accent: 'coral', action: 'font-woff' },
        { id: 'font-ttf', label: 'To TTF', sublabel: 'Desktop', icon: 'title', accent: 'amber', action: 'font-ttf' },
        { id: 'font-otf', label: 'To OTF', sublabel: 'OpenType', icon: 'format_size', accent: 'violet', action: 'font-otf' },
        { id: 'font-svg', label: 'To SVG Font', sublabel: 'Vector', icon: 'polyline', accent: 'cobalt', action: 'font-svg' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
    case 'model3d':
      return [
        { id: '3d-glb', label: 'To GLB', sublabel: 'Web Binary', icon: 'view_in_ar', accent: 'indigo', action: '3d-glb' },
        { id: '3d-stl', label: 'To STL', sublabel: '3D Print', icon: 'deployed_code', accent: 'coral', action: '3d-stl' },
        { id: '3d-obj', label: 'To OBJ', sublabel: 'Mesh', icon: 'category', accent: 'amber', action: '3d-obj' },
        { id: '3d-ply', label: 'To PLY', sublabel: 'Point/Mesh', icon: 'polyline', accent: 'mint', action: '3d-ply' },
        { id: '3d-svg', label: 'Silhouette SVG', sublabel: '2D Vector', icon: 'draw', accent: 'violet', action: '3d-svg' },
        { id: '3d-png', label: 'Turntable PNG', icon: 'photo_camera', accent: 'cobalt', action: '3d-png' },
      ];
    case 'database':
      return [
        { id: 'db-csv', label: 'Table → CSV', sublabel: 'Spreadsheet', icon: 'table_chart', accent: 'cyan', action: 'db-csv' },
        { id: 'db-json', label: 'Table → JSON', sublabel: 'Array', icon: 'data_object', accent: 'teal', action: 'db-json' },
        { id: 'db-sql', label: 'SQL Dump', sublabel: '.sql', icon: 'database', accent: 'indigo', action: 'db-sql' },
        { id: 'db-zip', label: 'Export All ZIP', sublabel: 'All Tables', icon: 'folder_zip', accent: 'amber', action: 'db-zip' },
        { id: 'db-inspect', label: 'Browse Rows', sublabel: 'Preview', icon: 'preview', accent: 'cobalt', action: 'open-editor' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
    case 'email':
      return [
        { id: 'eml-pdf', label: 'Email → PDF', sublabel: 'Printable', icon: 'picture_as_pdf', accent: 'cobalt', action: 'eml-pdf' },
        { id: 'eml-html', label: 'Email → HTML', sublabel: 'Web Page', icon: 'html', accent: 'teal', action: 'eml-html' },
        { id: 'eml-att', label: 'Attachments ZIP', sublabel: 'Extract All', icon: 'attach_file', accent: 'amber', action: 'eml-att' },
        { id: 'eml-view', label: 'Read Email', sublabel: 'Headers & Body', icon: 'mail', accent: 'violet', action: 'open-editor' },
        { id: 'add-shelf', label: 'Float Shelf', icon: 'layers', accent: 'mint', action: 'pin-shelf' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
    case 'archive':
      return [
        { id: 'unzip', label: 'Extract ZIP', sublabel: 'Browse Files', icon: 'folder_zip', accent: 'amber', action: 'extract-zip' },
        { id: 'rezip', label: 'Repack ZIP', icon: 'archive', accent: 'coral', action: 'create-zip' },
        { id: 'hash', label: 'Checksums', sublabel: 'SHA-256 / MD5', icon: 'fingerprint', accent: 'cobalt', action: 'compute-hashes' },
        { id: 'beam', label: 'Beam QR', icon: 'qr_code_2', accent: 'mint', action: 'open-editor' },
        { id: 'add-shelf', label: 'Float Shelf', icon: 'layers', accent: 'violet', action: 'pin-shelf' },
        { id: 'inspect', label: 'File Info', icon: 'info', accent: 'neutral', action: 'open-editor' },
      ];
    case 'data':
      return [
        { id: 'json-csv', label: 'JSON ↔ CSV', sublabel: 'Tabular', icon: 'table_chart', accent: 'teal', action: 'json-csv' },
        { id: 'json-yaml', label: 'JSON ↔ YAML', sublabel: 'Config', icon: 'data_object', accent: 'violet', action: 'json-yaml' },
        { id: 'prettify', label: 'Prettify / Minify', icon: 'code', accent: 'mint', action: 'prettify-minify' },
        { id: 'base64', label: 'Base64', sublabel: 'Encode / Decode', icon: 'lock', accent: 'cobalt', action: 'base64-toggle' },
        { id: 'md-pdf', label: 'MD → HTML/PDF', icon: 'picture_as_pdf', accent: 'amber', action: 'md-export' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
    case 'text':
      return [
        { id: 'md-pdf', label: 'To PDF', sublabel: 'HTML / MD', icon: 'picture_as_pdf', accent: 'amber', action: 'text-to-pdf' },
        { id: 'srt-vtt', label: 'SRT ↔ VTT', sublabel: 'Subtitles', icon: 'subtitles', accent: 'violet', action: 'convert-subtitles' },
        { id: 'make-qr', label: 'Make QR', icon: 'qr_code_2', accent: 'cobalt', action: 'text-to-qr' },
        { id: 'zip-text', label: 'Zip File', icon: 'folder_zip', accent: 'mint', action: 'create-zip' },
        { id: 'hash', label: 'Checksums', icon: 'fingerprint', accent: 'coral', action: 'compute-hashes' },
        { id: 'copy-text', label: 'Edit / Copy', icon: 'content_copy', accent: 'neutral', action: 'open-editor' },
      ];
    case 'url':
      return [
        { id: 'grab-media', label: 'Grab Media', sublabel: 'yt-dlp / Direct', icon: 'download', accent: 'cobalt', action: 'grab-url' },
        { id: 'make-qr', label: 'Make QR', icon: 'qr_code_2', accent: 'mint', action: 'text-to-qr' },
        { id: 'save-txt', label: 'Save .txt', icon: 'description', accent: 'amber', action: 'open-editor' },
        { id: 'copy-url', label: 'Copy Link', icon: 'content_copy', accent: 'coral', action: 'open-editor' },
        { id: 'hash', label: 'Hash URL', icon: 'fingerprint', accent: 'violet', action: 'compute-hashes' },
        { id: 'back', label: 'Editor', icon: 'tune', accent: 'neutral', action: 'open-editor' },
      ];
    case 'unknown':
      return [
        { id: 'hash', label: 'Checksums', sublabel: 'SHA-256 / MD5', icon: 'fingerprint', accent: 'amber', action: 'compute-hashes' },
        { id: 'zip-file', label: 'Zip File', sublabel: 'Create .zip', icon: 'folder_zip', accent: 'coral', action: 'create-zip' },
        { id: 'add-shelf', label: 'Float Shelf', icon: 'layers', accent: 'violet', action: 'pin-shelf' },
        { id: 'inspect', label: 'File Info', icon: 'info', accent: 'cobalt', action: 'open-editor' },
        { id: 'make-qr', label: 'Make QR', icon: 'qr_code_2', accent: 'mint', action: 'text-to-qr' },
        { id: 'back', label: 'Drop Zone', icon: 'arrow_back', accent: 'neutral', action: 'open-editor' },
      ];
    case 'multi':
    default:
      return [
        { id: 'zip-all', label: 'Zip All', sublabel: 'Create .zip', icon: 'folder_zip', accent: 'amber', action: 'batch-zip' },
        { id: 'img-pdf', label: 'Images → PDF', icon: 'picture_as_pdf', accent: 'coral', action: 'batch-images-pdf' },
        { id: 'merge-pdf', label: 'Merge PDFs', icon: 'merge', accent: 'violet', action: 'batch-merge-pdf' },
        { id: 'collage', label: 'Collage', sublabel: 'Grid Maker', icon: 'grid_view', accent: 'mint', action: 'batch-collage' },
        { id: 'batch-webp', label: 'All → WebP', icon: 'transform', accent: 'cobalt', action: 'batch-webp' },
        { id: 'hash', label: 'Batch Hash', icon: 'fingerprint', accent: 'neutral', action: 'compute-hashes' },
      ];
  }
}
