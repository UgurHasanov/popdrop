import { PDFDocument, rgb, degrees } from '@cantoo/pdf-lib';
import { loadUnicodeFonts } from './pdfEngine';

export type OverlayKind =
  | 'image'
  | 'whiteout'
  | 'text'
  | 'draw'
  | 'highlight'
  | 'rect'
  | 'circle'
  | 'arrow'
  | 'stamp';

export interface PdfOverlayItem {
  id: string;
  pageIndex: number; // 0-based
  applyToAllPages?: boolean;
  kind: OverlayKind;
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized from top
  w: number; // 0..1 normalized
  h: number; // 0..1 normalized
  rotation?: number; // degrees
  opacity?: number; // 0..1
  color?: string; // #RRGGBB
  fillColor?: string; // #RRGGBB
  borderColor?: string;
  fontSize?: number; // pt
  bold?: boolean;
  italic?: boolean;
  text?: string;
  imageDataUrl?: string;
  points?: { x: number; y: number }[]; // normalized 0..1 within page
  strokeWidth?: number;
}

function hexToPdfRgb(hex = '#111827') {
  const clean = hex.replace('#', '').padEnd(6, '0');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return rgb(Number.isFinite(r) ? r : 0, Number.isFinite(g) ? g : 0, Number.isFinite(b) ? b : 0);
}

export async function normalizeImageDataUrl(fileOrBlob: Blob): Promise<{
  dataUrl: string;
  width: number;
  height: number;
}> {
  const url = URL.createObjectURL(fileOrBlob);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const w = img.naturalWidth || img.width || 200;
    const h = img.naturalHeight || img.height || 200;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0, w, h);
    return { dataUrl: canvas.toDataURL('image/png'), width: w, height: h };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function applyPdfOverlays(
  originalPdfBlob: Blob,
  overlays: PdfOverlayItem[]
): Promise<Blob> {
  const doc = await PDFDocument.load(await originalPdfBlob.arrayBuffer());
  const { regular, bold } = await loadUnicodeFonts(doc);
  const pages = doc.getPages();

  // Cache embedded PNGs by dataUrl
  const embeddedImages = new Map<string, Awaited<ReturnType<typeof doc.embedPng>>>();

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    const { width: pageW, height: pageH } = page.getSize();
    const pageItems = overlays.filter((o) => o.applyToAllPages || o.pageIndex === pIdx);

    for (const item of pageItems) {
      const xPdf = item.x * pageW;
      const wPdf = Math.max(2, item.w * pageW);
      const hPdf = Math.max(2, item.h * pageH);
      const yPdf = pageH - (item.y + item.h) * pageH;
      const opacity = item.opacity ?? 1;

      if (item.kind === 'image' && item.imageDataUrl) {
        let png = embeddedImages.get(item.imageDataUrl);
        if (!png) {
          const resp = await fetch(item.imageDataUrl);
          png = await doc.embedPng(await resp.arrayBuffer());
          embeddedImages.set(item.imageDataUrl, png);
        }
        page.drawImage(png, {
          x: xPdf,
          y: yPdf,
          width: wPdf,
          height: hPdf,
          opacity,
          rotate: item.rotation ? degrees(-item.rotation) : undefined,
        });
      } else if (item.kind === 'whiteout') {
        page.drawRectangle({
          x: xPdf,
          y: yPdf,
          width: wPdf,
          height: hPdf,
          color: hexToPdfRgb(item.fillColor || '#FFFFFF'),
          opacity: 1,
        });
        if (item.text?.trim()) {
          const f = item.bold ? bold : regular;
          const sz = item.fontSize ?? 12;
          page.drawText(item.text, {
            x: xPdf + 3,
            y: yPdf + Math.max(2, (hPdf - sz) / 2),
            size: sz,
            font: f,
            color: hexToPdfRgb(item.color || '#111827'),
          });
        }
      } else if (item.kind === 'text' || item.kind === 'stamp') {
        if (item.fillColor) {
          page.drawRectangle({
            x: xPdf,
            y: yPdf,
            width: wPdf,
            height: hPdf,
            color: hexToPdfRgb(item.fillColor),
            borderColor: item.borderColor ? hexToPdfRgb(item.borderColor) : undefined,
            borderWidth: item.borderColor ? 1 : 0,
            opacity,
          });
        } else if (item.borderColor) {
          page.drawRectangle({
            x: xPdf,
            y: yPdf,
            width: wPdf,
            height: hPdf,
            borderColor: hexToPdfRgb(item.borderColor),
            borderWidth: 1.5,
            opacity,
          });
        }
        if (item.text) {
          const f = item.bold ? bold : regular;
          const sz = item.fontSize ?? (item.kind === 'stamp' ? 14 : 13);
          page.drawText(item.text, {
            x: xPdf + 4,
            y: yPdf + Math.max(3, hPdf - sz - 4),
            size: sz,
            font: f,
            color: hexToPdfRgb(item.color || '#111827'),
            opacity,
          });
        }
      } else if (item.kind === 'highlight') {
        page.drawRectangle({
          x: xPdf,
          y: yPdf,
          width: wPdf,
          height: hPdf,
          color: hexToPdfRgb(item.fillColor || '#FDE047'),
          opacity: 0.35,
        });
      } else if (item.kind === 'rect') {
        page.drawRectangle({
          x: xPdf,
          y: yPdf,
          width: wPdf,
          height: hPdf,
          borderColor: hexToPdfRgb(item.color || '#FF6B4A'),
          borderWidth: item.strokeWidth ?? 2,
          opacity,
        });
      } else if (item.kind === 'circle') {
        page.drawEllipse({
          x: xPdf + wPdf / 2,
          y: yPdf + hPdf / 2,
          xScale: wPdf / 2,
          yScale: hPdf / 2,
          borderColor: hexToPdfRgb(item.color || '#FF6B4A'),
          borderWidth: item.strokeWidth ?? 2,
          opacity,
        });
      } else if (item.kind === 'arrow') {
        const yMid = yPdf + hPdf / 2;
        page.drawLine({
          start: { x: xPdf, y: yMid },
          end: { x: xPdf + wPdf, y: yMid },
          thickness: item.strokeWidth ?? 2,
          color: hexToPdfRgb(item.color || '#FF6B4A'),
          opacity,
        });
        page.drawLine({
          start: { x: xPdf + wPdf - 10, y: yMid + 6 },
          end: { x: xPdf + wPdf, y: yMid },
          thickness: item.strokeWidth ?? 2,
          color: hexToPdfRgb(item.color || '#FF6B4A'),
          opacity,
        });
        page.drawLine({
          start: { x: xPdf + wPdf - 10, y: yMid - 6 },
          end: { x: xPdf + wPdf, y: yMid },
          thickness: item.strokeWidth ?? 2,
          color: hexToPdfRgb(item.color || '#FF6B4A'),
          opacity,
        });
      } else if (item.kind === 'draw' && item.points && item.points.length > 1) {
        const col = hexToPdfRgb(item.color || '#111827');
        const thick = item.strokeWidth ?? 2.2;
        for (let k = 1; k < item.points.length; k++) {
          const p1 = item.points[k - 1];
          const p2 = item.points[k];
          page.drawLine({
            start: { x: p1.x * pageW, y: pageH - p1.y * pageH },
            end: { x: p2.x * pageW, y: pageH - p2.y * pageH },
            thickness: thick,
            color: col,
            opacity,
          });
        }
      }
    }
  }

  const saved = await doc.save();
  return new Blob([saved.buffer as ArrayBuffer], { type: 'application/pdf' });
}
