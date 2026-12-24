import { Font, woff2 } from 'fonteditor-core';

export type FontFormat = 'ttf' | 'otf' | 'woff' | 'woff2' | 'eot' | 'svg';

export interface FontConversionResult {
  blob: Blob;
  targetFormat: FontFormat;
  familyName: string;
  glyphCount: number;
  cssSnippet: string;
}

let woff2Ready: Promise<void> | null = null;

async function ensureWoff2Init() {
  if (!woff2Ready) {
    woff2Ready = woff2.init('/wasm/woff2.wasm');
  }
  return woff2Ready;
}

export async function inspectFontFile(blob: Blob, fileName: string): Promise<{
  familyName: string;
  glyphCount: number;
}> {
  const ext = (fileName.split('.').pop()?.toLowerCase() || 'ttf') as FontFormat;
  if (ext === 'woff2') await ensureWoff2Init();
  const buf = await blob.arrayBuffer();
  const font = Font.create(buf, { type: ext, hinting: true });
  const data = font.get();
  return {
    familyName: data.name?.fontFamily || data.name?.fullName || fileName.replace(/\.[^/.]+$/, ''),
    glyphCount: Array.isArray(data.glyf) ? data.glyf.length : 0,
  };
}

export async function convertFont(
  blob: Blob,
  fileName: string,
  targetFormat: FontFormat,
  onProgress?: (pct: number, label: string) => void
): Promise<FontConversionResult> {
  const srcExt = (fileName.split('.').pop()?.toLowerCase() || 'ttf') as FontFormat;
  onProgress?.(20, 'Initializing font engine...');
  if (srcExt === 'woff2' || targetFormat === 'woff2') {
    await ensureWoff2Init();
  }

  onProgress?.(50, `Parsing ${srcExt.toUpperCase()}...`);
  const buf = await blob.arrayBuffer();
  const font = Font.create(buf, { type: srcExt, hinting: true });
  const meta = font.get();
  const familyName =
    meta.name?.fontFamily || meta.name?.fullName || fileName.replace(/\.[^/.]+$/, '');
  const glyphCount = Array.isArray(meta.glyf) ? meta.glyf.length : 0;

  onProgress?.(80, `Writing ${targetFormat.toUpperCase()}...`);
  const written = font.write({ type: targetFormat, hinting: true, toBuffer: true });
  const mimeMap: Record<FontFormat, string> = {
    ttf: 'font/ttf',
    otf: 'font/otf',
    woff: 'font/woff',
    woff2: 'font/woff2',
    eot: 'application/vnd.ms-fontobject',
    svg: 'image/svg+xml',
  };

  let outBlob: Blob;
  if (typeof written === 'string') {
    outBlob = new Blob([written], { type: mimeMap[targetFormat] });
  } else if (written instanceof Uint8Array) {
    outBlob = new Blob([new Uint8Array(written).buffer], { type: mimeMap[targetFormat] });
  } else {
    outBlob = new Blob([written], { type: mimeMap[targetFormat] });
  }

  const base = fileName.replace(/\.[^/.]+$/, '');
  const fmtHint =
    targetFormat === 'ttf'
      ? 'truetype'
      : targetFormat === 'otf'
        ? 'opentype'
        : targetFormat;
  const cssSnippet = `@font-face {
  font-family: '${familyName}';
  src: url('./${base}.${targetFormat}') format('${fmtHint}');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}`;

  onProgress?.(100, 'Done');
  return {
    blob: outBlob,
    targetFormat,
    familyName,
    glyphCount,
    cssSnippet,
  };
}
