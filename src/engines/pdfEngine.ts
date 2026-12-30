import { PDFDocument, rgb, StandardFonts, degrees, type PDFFont } from '@cantoo/pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import * as pdfjsLib from 'pdfjs-dist';

let cachedRegularFont: ArrayBuffer | null = null;
let cachedBoldFont: ArrayBuffer | null = null;

export async function loadUnicodeFonts(
  doc: PDFDocument
): Promise<{ regular: PDFFont; bold: PDFFont; unicodeReady: boolean }> {
  try {
    if (!cachedRegularFont) {
      const r1 = await fetch('/fonts/NotoSans-Regular.ttf');
      if (r1.ok) cachedRegularFont = await r1.arrayBuffer();
    }
    if (!cachedBoldFont) {
      const r2 = await fetch('/fonts/NotoSans-Bold.ttf');
      if (r2.ok) cachedBoldFont = await r2.arrayBuffer();
    }
    if (cachedRegularFont) {
      doc.registerFontkit(fontkit);
      const regular = await doc.embedFont(cachedRegularFont);
      const bold = cachedBoldFont ? await doc.embedFont(cachedBoldFont) : regular;
      return { regular, bold, unicodeReady: true };
    }
  } catch {
    // fallback below
  }
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  return { regular, bold, unicodeReady: false };
}

function safeDrawText(
  text: string,
  unicodeReady: boolean
): string {
  if (unicodeReady) return text;
  // WinAnsi fallback only if NotoSans failed to load
  return text.replace(/[^\x20-\xFF]/g, '?');
}

// Configure pdf.js worker via unpkg/jsdelivr or Vite asset URL
pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

export interface PdfInspection {
  pageCount: number;
  isEncrypted: boolean;
  isSigned: boolean;
  title?: string;
  author?: string;
}

export async function inspectPdf(blob: Blob): Promise<PdfInspection> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const rawText = new TextDecoder('latin1').decode(bytes.slice(0, Math.min(bytes.length, 500000)));
  const isSigned = /\/Type\s*\/Sig\b|\/ByteRange\b/.test(rawText);

  try {
    const doc = await PDFDocument.load(bytes, { ignoreEncryption: false });
    return {
      pageCount: doc.getPageCount(),
      isEncrypted: false,
      isSigned,
      title: doc.getTitle(),
      author: doc.getAuthor(),
    };
  } catch (err) {
    const msg = String(err);
    if (msg.toLowerCase().includes('encrypt') || msg.toLowerCase().includes('password')) {
      return { pageCount: 0, isEncrypted: true, isSigned };
    }
    throw err;
  }
}

export async function unlockPdfWithPassword(blob: Blob, password: string): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const loadingTask = pdfjsLib.getDocument({ data: bytes, password });
  const pdf = await loadingTask.promise;

  // Re-render unlocked pages into a clean unencrypted PDF
  const outDoc = await PDFDocument.create();
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d')!;
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const pngBlob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
    const pngImage = await outDoc.embedPng(await pngBlob.arrayBuffer());
    const outPage = outDoc.addPage([viewport.width / 2, viewport.height / 2]);
    outPage.drawImage(pngImage, {
      x: 0,
      y: 0,
      width: viewport.width / 2,
      height: viewport.height / 2,
    });
  }
  const saved = await outDoc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export async function splitPdfByRange(blob: Blob, rangeStr: string): Promise<Blob> {
  const bytes = await blob.arrayBuffer();
  const srcDoc = await PDFDocument.load(bytes);
  const total = srcDoc.getPageCount();
  const indices = parsePageRanges(rangeStr, total);
  if (indices.length === 0) {
    throw new Error(`No valid pages in range "${rangeStr}" (document has ${total} pages).`);
  }
  const newDoc = await PDFDocument.create();
  const copied = await newDoc.copyPages(srcDoc, indices);
  for (const p of copied) newDoc.addPage(p);
  const saved = await newDoc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}

function parsePageRanges(rangeStr: string, totalPages: number): number[] {
  const result: number[] = [];
  const parts = rangeStr.split(',').map((s) => s.trim()).filter(Boolean);
  for (const part of parts) {
    if (part.includes('-')) {
      const [a, b] = part.split('-').map((n) => parseInt(n.trim(), 10));
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        const start = Math.max(1, Math.min(a, b));
        const end = Math.min(totalPages, Math.max(a, b));
        for (let p = start; p <= end; p++) result.push(p - 1);
      }
    } else {
      const p = parseInt(part, 10);
      if (!Number.isNaN(p) && p >= 1 && p <= totalPages) {
        result.push(p - 1);
      }
    }
  }
  return Array.from(new Set(result));
}

export async function mergePdfs(blobs: Blob[]): Promise<Blob> {
  const merged = await PDFDocument.create();
  for (const blob of blobs) {
    const doc = await PDFDocument.load(await blob.arrayBuffer());
    const copied = await merged.copyPages(doc, doc.getPageIndices());
    for (const page of copied) merged.addPage(page);
  }
  const saved = await merged.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export interface ImagesToPdfOptions {
  dpi?: number;
  pageSize?: 'fit' | 'a4' | 'letter';
  orientation?: 'auto' | 'portrait' | 'landscape';
  marginPt?: number;
}

export async function imagesToPdf(
  blobs: Blob[],
  dpiOrOpts: number | ImagesToPdfOptions = 150
): Promise<Blob> {
  const opts: ImagesToPdfOptions =
    typeof dpiOrOpts === 'number' ? { dpi: dpiOrOpts } : dpiOrOpts;
  const dpi = opts.dpi ?? 150;
  const pageSize = opts.pageSize ?? 'fit';
  const orientation = opts.orientation ?? 'auto';
  const marginPt = opts.marginPt ?? 0;

  const doc = await PDFDocument.create();
  const ptPerInch = 72;

  for (const blob of blobs) {
    const url = URL.createObjectURL(blob);
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    URL.revokeObjectURL(url);

    // Convert to PNG via canvas to ensure pdf-lib compatibility (handles WebP/AVIF/BMP too)
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    canvas.getContext('2d')!.drawImage(img, 0, 0);
    const pngBlob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
    const embedded = await doc.embedPng(await pngBlob.arrayBuffer());

    const rawW = (canvas.width / dpi) * ptPerInch;
    const rawH = (canvas.height / dpi) * ptPerInch;

    if (pageSize === 'fit') {
      const page = doc.addPage([rawW + marginPt * 2, rawH + marginPt * 2]);
      page.drawImage(embedded, { x: marginPt, y: marginPt, width: rawW, height: rawH });
    } else {
      const baseW = pageSize === 'letter' ? 612 : 595.28;
      const baseH = pageSize === 'letter' ? 792 : 841.89;
      const isLandscape =
        orientation === 'landscape' || (orientation === 'auto' && rawW > rawH);
      const pW = isLandscape ? baseH : baseW;
      const pH = isLandscape ? baseW : baseH;
      const availW = Math.max(36, pW - marginPt * 2);
      const availH = Math.max(36, pH - marginPt * 2);
      const scale = Math.min(availW / rawW, availH / rawH);
      const drawW = rawW * scale;
      const drawH = rawH * scale;
      const page = doc.addPage([pW, pH]);
      page.drawImage(embedded, {
        x: (pW - drawW) / 2,
        y: (pH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }

  const saved = await doc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export interface PdfToImagesOptions {
  format?: 'png' | 'jpeg' | 'webp';
  dpi?: number;
  quality?: number;
}

export async function pdfToImages(
  blob: Blob,
  options: PdfToImagesOptions = {}
): Promise<Blob[]> {
  const format = options.format ?? 'png';
  const dpi = options.dpi ?? 108;
  const quality = options.quality ?? 0.9;
  const scale = dpi / 72;
  const mime =
    format === 'jpeg' ? 'image/jpeg' : format === 'webp' ? 'image/webp' : 'image/png';

  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const images: Blob[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    const ctx = canvas.getContext('2d')!;
    if (format === 'jpeg') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    await page.render({ canvasContext: ctx, viewport, canvas }).promise;
    const out = await new Promise<Blob>((res) =>
      canvas.toBlob((b) => res(b!), mime, quality)
    );
    images.push(out);
  }
  return images;
}

export async function stripPdfMetadata(blob: Blob): Promise<Blob> {
  const bytes = await blob.arrayBuffer();
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  doc.setTitle('');
  doc.setAuthor('');
  doc.setSubject('');
  doc.setKeywords([]);
  doc.setCreator('');
  doc.setProducer('');
  const saved = await doc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export async function pdfToMarkdown(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const sections: string[] = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    const lines = new Map<number, { text: string; maxFs: number }>();
    for (const item of content.items as Array<{ str?: string; transform?: number[] }>) {
      if (!item.str || !item.str.trim()) continue;
      const tr = item.transform || [12, 0, 0, 12, 0, 0];
      const yKey = Math.round(tr[5] / 4) * 4;
      const fs = Math.hypot(tr[0], tr[1]) || 11;
      const prev = lines.get(yKey);
      if (prev) {
        prev.text += (prev.text.endsWith(' ') ? '' : ' ') + item.str.trim();
        prev.maxFs = Math.max(prev.maxFs, fs);
      } else {
        lines.set(yKey, { text: item.str.trim(), maxFs: fs });
      }
    }
    const sorted = Array.from(lines.entries())
      .sort((a, b) => b[0] - a[0])
      .map(([, v]) => (v.maxFs >= 15.5 ? `## ${v.text}` : v.text));
    if (sorted.length > 0) sections.push(sorted.join('\n\n'));
  }
  return sections.join('\n\n---\n\n');
}

export async function textOrMarkdownToPdf(text: string, title = 'PopDrop Document'): Promise<Blob> {
  const doc = await PDFDocument.create();
  const { regular: font, bold: boldFont, unicodeReady } = await loadUnicodeFonts(doc);

  // Strip basic HTML tags if HTML was pasted
  const cleanText = text.replace(/<[^>]+>/g, '');
  const lines = cleanText.split(/\r?\n/);

  let page = doc.addPage([595.28, 841.89]); // A4
  let y = 790;
  const margin = 48;
  const maxWidth = 499;

  page.drawText(safeDrawText(title, unicodeReady), {
    x: margin,
    y,
    size: 16,
    font: boldFont,
    color: rgb(0.07, 0.09, 0.15),
  });
  y -= 28;

  for (const rawLine of lines) {
    const isHeading = rawLine.startsWith('#');
    const line = safeDrawText(rawLine.replace(/^#+\s*/, ''), unicodeReady);
    const f = isHeading ? boldFont : font;
    const size = isHeading ? 13 : 10.5;

    const words = line.split(' ');
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (f.widthOfTextAtSize(test, size) > maxWidth) {
        if (y < 55) {
          page = doc.addPage([595.28, 841.89]);
          y = 790;
        }
        page.drawText(current, { x: margin, y, size, font: f, color: rgb(0.12, 0.16, 0.23) });
        y -= size + 5;
        current = word;
      } else {
        current = test;
      }
    }
    if (y < 55) {
      page = doc.addPage([595.28, 841.89]);
      y = 790;
    }
    page.drawText(current, { x: margin, y, size, font: f, color: rgb(0.12, 0.16, 0.23) });
    y -= size + 6;
  }

  const saved = await doc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}

export type StructuredPdfBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string; bold?: boolean }
  | { kind: 'table'; rows: string[][]; hasHeader?: boolean };

export async function renderStructuredPdf(
  blocks: StructuredPdfBlock[],
  title?: string
): Promise<Blob> {
  const doc = await PDFDocument.create();
  const { regular, bold, unicodeReady } = await loadUnicodeFonts(doc);

  const pageW = 595.28;
  const pageH = 841.89;
  const margin = 44;
  const contentW = pageW - margin * 2;
  let page = doc.addPage([pageW, pageH]);
  let y = pageH - margin;

  const ensureSpace = (needed: number) => {
    if (y - needed < margin) {
      page = doc.addPage([pageW, pageH]);
      y = pageH - margin;
    }
  };

  const wrapLines = (text: string, font: PDFFont, size: number, maxW: number): string[] => {
    const clean = safeDrawText(text, unicodeReady);
    const out: string[] = [];
    for (const para of clean.split(/\r?\n/)) {
      const words = para.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        out.push('');
        continue;
      }
      let cur = '';
      for (const w of words) {
        const test = cur ? `${cur} ${w}` : w;
        if (font.widthOfTextAtSize(test, size) <= maxW) {
          cur = test;
        } else {
          if (cur) out.push(cur);
          cur = w;
        }
      }
      if (cur) out.push(cur);
    }
    return out.length ? out : [''];
  };

  if (title) {
    page.drawText(safeDrawText(title, unicodeReady), {
      x: margin,
      y: y - 16,
      size: 15,
      font: bold,
      color: rgb(0.07, 0.09, 0.15),
    });
    y -= 30;
  }

  for (const block of blocks) {
    if (block.kind === 'heading') {
      const size = block.level === 1 ? 15 : block.level === 2 ? 12.5 : 11;
      const lines = wrapLines(block.text, bold, size, contentW);
      ensureSpace(lines.length * (size + 5) + 8);
      y -= 4;
      for (const l of lines) {
        page.drawText(l, { x: margin, y: y - size, size, font: bold, color: rgb(0.07, 0.09, 0.15) });
        y -= size + 5;
      }
      y -= 3;
    } else if (block.kind === 'paragraph') {
      const f = block.bold ? bold : regular;
      const size = 10;
      const lines = wrapLines(block.text, f, size, contentW);
      for (const l of lines) {
        ensureSpace(size + 5);
        page.drawText(l, { x: margin, y: y - size, size, font: f, color: rgb(0.12, 0.16, 0.23) });
        y -= size + 4.5;
      }
      y -= 3;
    } else if (block.kind === 'table' && block.rows.length > 0) {
      const colCount = Math.max(1, ...block.rows.map((r) => r.length));
      const colW = contentW / colCount;
      const padX = 5;
      const padY = 4;
      const fontSize = Math.max(7.5, Math.min(9.5, 48 / colCount + 4));

      for (let rIdx = 0; rIdx < block.rows.length; rIdx++) {
        const row = block.rows[rIdx];
        const isHeader = block.hasHeader && rIdx === 0;
        const cellFont = isHeader ? bold : regular;
        const cellLines = Array.from({ length: colCount }, (_, c) =>
          wrapLines(row[c] ?? '', cellFont, fontSize, Math.max(20, colW - padX * 2))
        );
        const maxLines = Math.max(1, ...cellLines.map((ls) => ls.length));
        const rowH = maxLines * (fontSize + 3) + padY * 2;
        ensureSpace(rowH);

        for (let c = 0; c < colCount; c++) {
          const cx = margin + c * colW;
          const cy = y - rowH;
          page.drawRectangle({
            x: cx,
            y: cy,
            width: colW,
            height: rowH,
            color: isHeader ? rgb(0.93, 0.95, 0.98) : rgb(1, 1, 1),
            borderColor: rgb(0.75, 0.8, 0.87),
            borderWidth: 0.6,
          });
          cellLines[c].forEach((ln, li) => {
            page.drawText(ln, {
              x: cx + padX,
              y: y - padY - fontSize - li * (fontSize + 3),
              size: fontSize,
              font: cellFont,
              color: rgb(0.09, 0.12, 0.18),
            });
          });
        }
        y -= rowH;
      }
      y -= 8;
    }
  }

  const saved = await doc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}


export interface PdfGridPageSpec {
  id: string;
  sourceType: 'pdf' | 'image';
  sourcePageIndex?: number; // 0-based for pdf
  imageBlob?: Blob;
  rotationDeg: number;
  thumbUrl: string;
}

export async function renderPdfThumbnails(blob: Blob): Promise<PdfGridPageSpec[]> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const pages: PdfGridPageSpec[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale: 0.45 });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport, canvas }).promise;
    pages.push({
      id: `p-${i}-${Date.now()}`,
      sourceType: 'pdf',
      sourcePageIndex: i - 1,
      rotationDeg: 0,
      thumbUrl: canvas.toDataURL('image/png'),
    });
  }
  return pages;
}

export async function rebuildPdfFromGrid(
  originalPdfBlob: Blob,
  specs: PdfGridPageSpec[],
  options: {
    watermarkText?: string;
    addPageNumbers?: boolean;
    password?: string;
  } = {}
): Promise<Blob> {
  const srcDoc = await PDFDocument.load(await originalPdfBlob.arrayBuffer());
  const outDoc = await PDFDocument.create();
  const font = await outDoc.embedFont(StandardFonts.HelveticaBold);

  for (let idx = 0; idx < specs.length; idx++) {
    const spec = specs[idx];
    let page;
    if (spec.sourceType === 'pdf' && spec.sourcePageIndex !== undefined) {
      const [copied] = await outDoc.copyPages(srcDoc, [spec.sourcePageIndex]);
      if (spec.rotationDeg) {
        const cur = copied.getRotation().angle;
        copied.setRotation(degrees((cur + spec.rotationDeg) % 360));
      }
      page = outDoc.addPage(copied);
    } else if (spec.sourceType === 'image' && spec.imageBlob) {
      const url = URL.createObjectURL(spec.imageBlob);
      const img = await new Promise<HTMLImageElement>((res, rej) => {
        const i = new Image();
        i.onload = () => res(i);
        i.onerror = rej;
        i.src = url;
      });
      URL.revokeObjectURL(url);
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      canvas.getContext('2d')!.drawImage(img, 0, 0);
      const pngBlob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
      const embedded = await outDoc.embedPng(await pngBlob.arrayBuffer());
      page = outDoc.addPage([canvas.width * 0.5, canvas.height * 0.5]);
      page.drawImage(embedded, {
        x: 0,
        y: 0,
        width: canvas.width * 0.5,
        height: canvas.height * 0.5,
      });
    }

    if (page) {
      const { width, height } = page.getSize();
      if (options.watermarkText?.trim()) {
        page.drawText(options.watermarkText.trim(), {
          x: width * 0.18,
          y: height * 0.45,
          size: Math.max(18, Math.min(42, width * 0.08)),
          font,
          color: rgb(0.85, 0.25, 0.15),
          opacity: 0.25,
          rotate: degrees(30),
        });
      }
      if (options.addPageNumbers) {
        page.drawText(`${idx + 1} / ${specs.length}`, {
          x: width / 2 - 14,
          y: 18,
          size: 10,
          font,
          color: rgb(0.35, 0.4, 0.48),
        });
      }
    }
  }

  if (options.password?.trim()) {
    await outDoc.encrypt({
      userPassword: options.password.trim(),
      ownerPassword: options.password.trim(),
      permissions: {
        printing: 'highResolution',
        modifying: false,
        copying: false,
      },
    });
  }

  const saved = await outDoc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}


export async function compressPdf(blob: Blob, dpi: 72 | 120 | 180 = 120): Promise<Blob> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;
  const outDoc = await PDFDocument.create();
  const scale = dpi / 72;
  const quality = dpi === 72 ? 0.55 : dpi === 120 ? 0.72 : 0.85;

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = viewport.width;
    canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext('2d')!, viewport, canvas }).promise;
    const jpgBlob = await new Promise<Blob>((res) =>
      canvas.toBlob((b) => res(b!), 'image/jpeg', quality)
    );
    const jpgImage = await outDoc.embedJpg(await jpgBlob.arrayBuffer());
    const ptW = viewport.width / scale;
    const ptH = viewport.height / scale;
    const outPage = outDoc.addPage([ptW, ptH]);
    outPage.drawImage(jpgImage, { x: 0, y: 0, width: ptW, height: ptH });
  }

  const saved = await outDoc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}
