import exifr from 'exifr';
import { createZipFromFiles } from './utilityEngine';

export type ImageFormat = 'png' | 'jpg' | 'webp' | 'avif' | 'bmp' | 'gif' | 'ico' | 'svg';

export interface CropRect {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  w: number; // 0..1 normalized
  h: number; // 0..1 normalized
}

export interface PrivacyBox {
  id: string;
  x: number; // 0..1 normalized
  y: number;
  w: number;
  h: number;
  mode: 'blur' | 'redact' | 'pixelate';
}

export type AnnotationType =
  | 'pen'
  | 'highlighter'
  | 'line'
  | 'arrow'
  | 'rect'
  | 'roundRect'
  | 'ellipse'
  | 'text'
  | 'step'
  | 'loupe';

export interface AnnotationItem {
  id: string;
  type: AnnotationType;
  color: string;
  strokeWidth?: number;
  opacity?: number; // 0.1..1
  fontSize?: number; // px relative to preview (scaled on export)
  pillBg?: boolean; // optional rounded background pill for text
  stepNumber?: number;
  points?: { x: number; y: number }[];
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  text?: string;
}

export interface MockupFrameOptions {
  style: 'none' | 'macos' | 'device';
  gradient: 'coral-sunset' | 'violet-pulse' | 'mint-breeze' | 'cobalt-sky' | 'slate-dark';
  title?: string;
}

export interface ImageProcessOptions {
  format?: ImageFormat;
  quality?: number; // 0.1..1
  rotateDeg?: number; // 0, 90, 180, 270
  straightenDeg?: number; // fine rotation -45..45
  flipH?: boolean;
  flipV?: boolean;
  crop?: CropRect;
  vignette?: number; // 0..1
  grain?: number; // 0..1
  dropShadow?: boolean;
  upscale2x?: boolean;
  upscaleFactor?: 1 | 2 | 4;
  resize?: { width: number; height: number };
  mockup?: MockupFrameOptions;
  privacyBoxes?: PrivacyBox[];
  annotations?: AnnotationItem[];
}

export function loadImageFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function loadOrientedSource(blob: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fallback to HTMLImageElement
    }
  }
  const img = await loadImageFromBlob(blob);
  return { source: img, width: img.naturalWidth || img.width, height: img.naturalHeight || img.height, close: () => {} };
}

// Fast deterministic PRNG (mulberry32) so film grain matches identically between live preview & export
function createDeterministicRng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function encodeBMP(imageData: ImageData): Blob {
  const { width, height, data } = imageData;
  const rowSize = Math.floor((24 * width + 31) / 32) * 4;
  const pixelArraySize = rowSize * height;
  const fileSize = 54 + pixelArraySize;
  const buf = new ArrayBuffer(fileSize);
  const view = new DataView(buf);

  // BMP Header
  view.setUint8(0, 0x42);
  view.setUint8(1, 0x4d);
  view.setUint32(2, fileSize, true);
  view.setUint32(10, 54, true);

  // DIB Header
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, -height, true); // top-down
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  view.setUint32(34, pixelArraySize, true);

  let offset = 54;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      view.setUint8(offset + x * 3, data[idx + 2]); // B
      view.setUint8(offset + x * 3 + 1, data[idx + 1]); // G
      view.setUint8(offset + x * 3 + 2, data[idx]); // R
    }
    offset += rowSize;
  }

  return new Blob([buf], { type: 'image/bmp' });
}

async function encodeICO(canvas: HTMLCanvasElement): Promise<Blob> {
  // Resize to 256x256 max for standard PNG-in-ICO
  const size = Math.min(256, Math.max(canvas.width, canvas.height));
  const icoCanvas = document.createElement('canvas');
  icoCanvas.width = size;
  icoCanvas.height = size;
  const ctx = icoCanvas.getContext('2d')!;
  const scale = Math.min(size / canvas.width, size / canvas.height);
  const dw = canvas.width * scale;
  const dh = canvas.height * scale;
  ctx.drawImage(canvas, (size - dw) / 2, (size - dh) / 2, dw, dh);

  const pngBlob = await new Promise<Blob>((res) =>
    icoCanvas.toBlob((b) => res(b!), 'image/png')
  );
  const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
  const buf = new ArrayBuffer(22 + pngBytes.length);
  const view = new DataView(buf);
  view.setUint16(0, 0, true); // reserved
  view.setUint16(2, 1, true); // ICO type
  view.setUint16(4, 1, true); // 1 image
  view.setUint8(6, size === 256 ? 0 : size);
  view.setUint8(7, size === 256 ? 0 : size);
  view.setUint8(8, 0);
  view.setUint8(9, 0);
  view.setUint16(10, 1, true);
  view.setUint16(12, 32, true);
  view.setUint32(14, pngBytes.length, true);
  view.setUint32(18, 22, true);
  new Uint8Array(buf, 22).set(pngBytes);
  return new Blob([buf], { type: 'image/x-icon' });
}

function encodeSVG(canvas: HTMLCanvasElement): Blob {
  const dataUrl = canvas.toDataURL('image/png');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${canvas.width}" height="${canvas.height}" viewBox="0 0 ${canvas.width} ${canvas.height}">
  <image href="${dataUrl}" width="${canvas.width}" height="${canvas.height}" />
</svg>`;
  return new Blob([svg], { type: 'image/svg+xml' });
}

export async function renderImageToCanvas(
  blob: Blob,
  opts: ImageProcessOptions = {},
  maxPreviewDim?: number
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number; format: ImageFormat }> {
  const oriented = await loadOrientedSource(blob);
  try {
    const srcW = oriented.width;
    const srcH = oriented.height;

    // Step 1: Crop
    const crop = opts.crop ?? { x: 0, y: 0, w: 1, h: 1 };
    const sx = Math.max(0, Math.round(crop.x * srcW));
    const sy = Math.max(0, Math.round(crop.y * srcH));
    const sw = Math.max(1, Math.round(crop.w * srcW));
    const sh = Math.max(1, Math.round(crop.h * srcH));

    // Step 2: Rotation, Resize & Upscale
    const rot = ((opts.rotateDeg ?? 0) % 360 + 360) % 360;
    const swapDims = rot === 90 || rot === 270;
    const scaleFactor = maxPreviewDim ? 1 : (opts.upscaleFactor ?? (opts.upscale2x ? 2 : 1));
    let targetW = opts.resize?.width ? Math.max(1, Math.round(opts.resize.width)) : (swapDims ? sh : sw);
    let targetH = opts.resize?.height ? Math.max(1, Math.round(opts.resize.height)) : (swapDims ? sw : sh);

    if (maxPreviewDim && Math.max(targetW, targetH) > maxPreviewDim) {
      const ratio = maxPreviewDim / Math.max(targetW, targetH);
      targetW = Math.max(1, Math.round(targetW * ratio));
      targetH = Math.max(1, Math.round(targetH * ratio));
    }

    const baseW = targetW * scaleFactor;
    const baseH = targetH * scaleFactor;

    const pad = opts.dropShadow ? Math.round(Math.min(baseW, baseH) * 0.08) : 0;
    const outW = baseW + pad * 2;
    const outH = baseH + pad * 2;

    const canvas = document.createElement('canvas');
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    const format: ImageFormat = opts.format ?? 'webp';
    if (format === 'jpg' || format === 'bmp') {
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, outW, outH);
    }

    ctx.save();
    if (opts.dropShadow) {
      ctx.shadowColor = 'rgba(17, 24, 39, 0.34)';
      ctx.shadowBlur = Math.max(14, pad * 0.85);
      ctx.shadowOffsetY = Math.max(6, pad * 0.3);
    }

    ctx.translate(outW / 2, outH / 2);
    const fineRad = ((opts.straightenDeg ?? 0) * Math.PI) / 180;
    ctx.rotate((rot * Math.PI) / 180 + fineRad);
    if (opts.straightenDeg && Math.abs(opts.straightenDeg) > 0.1) {
      const zoom = Math.cos(fineRad) + Math.sin(Math.abs(fineRad)) * 1.15;
      ctx.scale(zoom, zoom);
    }
    ctx.scale(opts.flipH ? -1 : 1, opts.flipV ? -1 : 1);

    const drawW = swapDims ? baseH : baseW;
    const drawH = swapDims ? baseW : baseH;
    ctx.drawImage(oriented.source, sx, sy, sw, sh, -drawW / 2, -drawH / 2, drawW, drawH);
    ctx.restore();

    // Privacy Blur / Redaction boxes (normalized to output canvas)
    if (opts.privacyBoxes?.length) {
      for (const box of opts.privacyBoxes) {
        const bx = Math.round(box.x * outW);
        const by = Math.round(box.y * outH);
        const bw = Math.max(4, Math.round(box.w * outW));
        const bh = Math.max(4, Math.round(box.h * outH));
        if (box.mode === 'redact') {
          ctx.fillStyle = '#0F172A';
          ctx.fillRect(bx, by, bw, bh);
        } else if (box.mode === 'pixelate') {
          // Strong chunky mosaic pixelation
          const block = Math.max(10, Math.round(Math.min(bw, bh) / 6));
          const small = document.createElement('canvas');
          small.width = Math.max(1, Math.floor(bw / block));
          small.height = Math.max(1, Math.floor(bh / block));
          const sctx = small.getContext('2d')!;
          sctx.drawImage(canvas, bx, by, bw, bh, 0, 0, small.width, small.height);
          ctx.save();
          ctx.imageSmoothingEnabled = false;
          ctx.drawImage(small, 0, 0, small.width, small.height, bx, by, bw, bh);
          ctx.restore();
        } else {
          // Strong opaque privacy blur + light mosaic
          const block = Math.max(6, Math.round(Math.min(bw, bh) / 10));
          const small = document.createElement('canvas');
          small.width = Math.max(1, Math.floor(bw / block));
          small.height = Math.max(1, Math.floor(bh / block));
          const sctx = small.getContext('2d')!;
          sctx.drawImage(canvas, bx, by, bw, bh, 0, 0, small.width, small.height);
          ctx.save();
          ctx.beginPath();
          ctx.rect(bx, by, bw, bh);
          ctx.clip();
          ctx.filter = `blur(${Math.max(4, Math.round(block * 0.85))}px)`;
          ctx.drawImage(small, 0, 0, small.width, small.height, bx - 6, by - 6, bw + 12, bh + 12);
          ctx.restore();
        }
      }
    }

    // Vignette radial gradient
    if (opts.vignette && opts.vignette > 0) {
      const grad = ctx.createRadialGradient(
        outW / 2,
        outH / 2,
        Math.min(outW, outH) * 0.22,
        outW / 2,
        outH / 2,
        Math.max(outW, outH) * 0.72
      );
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, `rgba(0,0,0,${Math.min(0.88, opts.vignette * 0.8)})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, outW, outH);
    }

    // Deterministic Monochrome Film Grain
    if (opts.grain && opts.grain > 0) {
      const imgData = ctx.getImageData(0, 0, outW, outH);
      const data = imgData.data;
      const strength = opts.grain * 58;
      const rng = createDeterministicRng(outW * 73856093 ^ outH * 19349663 ^ Math.round(opts.grain * 1000));
      for (let i = 0; i < data.length; i += 4) {
        const noise = (rng() - 0.5) * strength;
        data[i] = Math.min(255, Math.max(0, data[i] + noise));
        data[i + 1] = Math.min(255, Math.max(0, data[i + 1] + noise));
        data[i + 2] = Math.min(255, Math.max(0, data[i + 2] + noise));
      }
      ctx.putImageData(imgData, 0, 0);
    }

    // Annotations & Loupe
    if (opts.annotations?.length) {
      for (const ann of opts.annotations) {
        ctx.save();
        const baseAlpha = ann.opacity ?? (ann.type === 'highlighter' ? 0.38 : 1);
        ctx.globalAlpha = Math.max(0.08, Math.min(1, baseAlpha));
        ctx.strokeStyle = ann.color;
        ctx.fillStyle = ann.color;
        const unitScale = outW / Math.max(1, Math.min(targetW, 720));
        const lw = Math.max(
          1.5,
          (ann.strokeWidth ?? (ann.type === 'highlighter' ? 16 : 4)) * unitScale
        );
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        if ((ann.type === 'pen' || ann.type === 'highlighter') && ann.points && ann.points.length > 1) {
          ctx.beginPath();
          ctx.moveTo(ann.points[0].x * outW, ann.points[0].y * outH);
          for (let i = 1; i < ann.points.length; i++) {
            ctx.lineTo(ann.points[i].x * outW, ann.points[i].y * outH);
          }
          ctx.stroke();
        } else if (ann.type === 'rect' && ann.x !== undefined && ann.y !== undefined) {
          ctx.strokeRect(
            ann.x * outW,
            ann.y * outH,
            (ann.w ?? 0.15) * outW,
            (ann.h ?? 0.15) * outH
          );
        } else if (ann.type === 'roundRect' && ann.x !== undefined && ann.y !== undefined) {
          const rx = ann.x * outW;
          const ry = ann.y * outH;
          const rw = (ann.w ?? 0.15) * outW;
          const rh = (ann.h ?? 0.15) * outH;
          const rad = Math.min(Math.abs(rw), Math.abs(rh)) * 0.18;
          ctx.beginPath();
          ctx.roundRect(rx, ry, rw, rh, rad);
          ctx.stroke();
        } else if (ann.type === 'ellipse' && ann.x !== undefined && ann.y !== undefined) {
          const rw = Math.abs((ann.w ?? 0.15) * outW);
          const rh = Math.abs((ann.h ?? 0.15) * outH);
          const cx = ann.x * outW + ((ann.w ?? 0.15) * outW) / 2;
          const cy = ann.y * outH + ((ann.h ?? 0.15) * outH) / 2;
          ctx.beginPath();
          ctx.ellipse(cx, cy, Math.max(2, rw / 2), Math.max(2, rh / 2), 0, 0, Math.PI * 2);
          ctx.stroke();
        } else if (ann.type === 'line' && ann.x !== undefined && ann.y !== undefined) {
          ctx.beginPath();
          ctx.moveTo(ann.x * outW, ann.y * outH);
          ctx.lineTo((ann.x + (ann.w ?? 0.15)) * outW, (ann.y + (ann.h ?? 0.1)) * outH);
          ctx.stroke();
        } else if (ann.type === 'arrow' && ann.x !== undefined && ann.y !== undefined) {
          const x1 = ann.x * outW;
          const y1 = ann.y * outH;
          const x2 = (ann.x + (ann.w ?? 0.15)) * outW;
          const y2 = (ann.y + (ann.h ?? 0.1)) * outH;
          const angle = Math.atan2(y2 - y1, x2 - x1);
          const head = Math.max(10, lw * 3.4);
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(angle - Math.PI / 6), y2 - head * Math.sin(angle - Math.PI / 6));
          ctx.moveTo(x2, y2);
          ctx.lineTo(x2 - head * Math.cos(angle + Math.PI / 6), y2 - head * Math.sin(angle + Math.PI / 6));
          ctx.stroke();
        } else if (ann.type === 'text' && ann.text && ann.x !== undefined && ann.y !== undefined) {
          const fontPx = Math.max(14, Math.round((ann.fontSize ?? 22) * unitScale));
          ctx.font = `700 ${fontPx}px "Plus Jakarta Sans", sans-serif`;
          ctx.textBaseline = 'top';
          const tx = ann.x * outW;
          const ty = ann.y * outH;
          if (ann.pillBg) {
            const metrics = ctx.measureText(ann.text);
            const padX = fontPx * 0.45;
            const padY = fontPx * 0.25;
            ctx.fillStyle = ann.color;
            ctx.beginPath();
            ctx.roundRect(tx - padX, ty - padY, metrics.width + padX * 2, fontPx + padY * 2, fontPx * 0.4);
            ctx.fill();
            ctx.fillStyle = '#FFFFFF';
          } else {
            ctx.fillStyle = ann.color;
          }
          ctx.fillText(ann.text, tx, ty);
        } else if (ann.type === 'step' && ann.x !== undefined && ann.y !== undefined) {
          const rad = Math.max(12, Math.round((ann.fontSize ?? 18) * unitScale * 0.85));
          const cx = ann.x * outW;
          const cy = ann.y * outH;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fillStyle = ann.color;
          ctx.fill();
          ctx.lineWidth = Math.max(2, rad * 0.14);
          ctx.strokeStyle = '#FFFFFF';
          ctx.stroke();
          ctx.fillStyle = '#FFFFFF';
          ctx.font = `800 ${Math.round(rad * 1.1)}px "Plus Jakarta Sans", sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(String(ann.stepNumber ?? 1), cx, cy + 1);
        } else if (ann.type === 'loupe' && ann.x !== undefined && ann.y !== undefined) {
          const cx = ann.x * outW;
          const cy = ann.y * outH;
          const radius = Math.min(outW, outH) * 0.13;
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          ctx.save();
          ctx.clip();
          ctx.drawImage(
            canvas,
            cx - radius / 2,
            cy - radius / 2,
            radius,
            radius,
            cx - radius,
            cy - radius,
            radius * 2,
            radius * 2
          );
          ctx.restore();
          ctx.lineWidth = Math.max(2, Math.min(outW, outH) * 0.01);
          ctx.strokeStyle = ann.color || '#FF6B4A';
          ctx.stroke();
        }
        ctx.restore();
      }
    }

    // Wrap in Mockup Frame if enabled
    let finalCanvas = canvas;
    let finalW = outW;
    let finalH = outH;

    if (opts.mockup && opts.mockup.style !== 'none') {
      const padX = Math.max(24, Math.round(outW * 0.1));
      const padY = Math.max(24, Math.round(outH * 0.1));
      const headerH = opts.mockup.style === 'macos' ? Math.max(22, Math.round(Math.min(outW, outH) * 0.075)) : 0;
      const bezel = opts.mockup.style === 'device' ? Math.max(8, Math.round(Math.min(outW, outH) * 0.025)) : 0;
      finalW = outW + padX * 2 + bezel * 2;
      finalH = outH + padY * 2 + headerH + bezel * 2;

      const mCanvas = document.createElement('canvas');
      mCanvas.width = finalW;
      mCanvas.height = finalH;
      const mctx = mCanvas.getContext('2d')!;

      const gradients: Record<MockupFrameOptions['gradient'], [string, string]> = {
        'coral-sunset': ['#FF6B4A', '#F59E0B'],
        'violet-pulse': ['#8B5CF6', '#EC4899'],
        'mint-breeze': ['#10B981', '#0EA5E9'],
        'cobalt-sky': ['#0EA5E9', '#6366F1'],
        'slate-dark': ['#0F172A', '#334155'],
      };
      const [c1, c2] = gradients[opts.mockup.gradient] || gradients['coral-sunset'];
      const bgGrad = mctx.createLinearGradient(0, 0, finalW, finalH);
      bgGrad.addColorStop(0, c1);
      bgGrad.addColorStop(1, c2);
      mctx.fillStyle = bgGrad;
      mctx.fillRect(0, 0, finalW, finalH);

      const winX = padX;
      const winY = padY;
      const winW = outW + bezel * 2;
      const winH = outH + headerH + bezel * 2;
      const radius = opts.mockup.style === 'device' ? Math.round(bezel * 2) : Math.max(10, Math.round(headerH * 0.4));

      mctx.save();
      mctx.shadowColor = 'rgba(15, 23, 42, 0.35)';
      mctx.shadowBlur = Math.max(18, Math.round(padX * 0.65));
      mctx.shadowOffsetY = Math.max(8, Math.round(padY * 0.3));
      mctx.fillStyle = opts.mockup.style === 'device' ? '#0F172A' : '#FFFFFF';
      mctx.beginPath();
      mctx.roundRect(winX, winY, winW, winH, radius);
      mctx.fill();
      mctx.restore();

      mctx.save();
      mctx.beginPath();
      mctx.roundRect(winX, winY, winW, winH, radius);
      mctx.clip();

      if (opts.mockup.style === 'macos') {
        mctx.fillStyle = '#F1F5F9';
        mctx.fillRect(winX, winY, winW, headerH);
        const dotR = Math.max(3.5, Math.round(headerH * 0.15));
        const dots = ['#EF4444', '#F59E0B', '#10B981'];
        dots.forEach((col, i) => {
          mctx.fillStyle = col;
          mctx.beginPath();
          mctx.arc(winX + headerH * 0.5 + i * dotR * 3.1, winY + headerH / 2, dotR, 0, Math.PI * 2);
          mctx.fill();
        });
        if (opts.mockup.title) {
          mctx.fillStyle = '#475569';
          mctx.font = `600 ${Math.max(10, Math.round(headerH * 0.34))}px "Inter", sans-serif`;
          mctx.textAlign = 'center';
          mctx.textBaseline = 'middle';
          mctx.fillText(opts.mockup.title, winX + winW / 2, winY + headerH / 2);
        }
      }

      mctx.drawImage(canvas, winX + bezel, winY + headerH + bezel);
      mctx.restore();

      finalCanvas = mCanvas;
    }

    return { canvas: finalCanvas, width: finalW, height: finalH, format };
  } finally {
    oriented.close();
  }
}

export async function processImage(
  blob: Blob,
  opts: ImageProcessOptions = {}
): Promise<{ blob: Blob; width: number; height: number; format: ImageFormat }> {
  const { canvas: finalCanvas, width: finalW, height: finalH, format } = await renderImageToCanvas(blob, opts);

  let outBlob: Blob;
  const quality = opts.quality ?? 0.84;

  if (format === 'bmp') {
    const fCtx = finalCanvas.getContext('2d')!;
    outBlob = encodeBMP(fCtx.getImageData(0, 0, finalW, finalH));
  } else if (format === 'ico') {
    outBlob = await encodeICO(finalCanvas);
  } else if (format === 'svg') {
    outBlob = encodeSVG(finalCanvas);
  } else {
    const mimeMap: Record<string, string> = {
      png: 'image/png',
      jpg: 'image/jpeg',
      webp: 'image/webp',
      avif: 'image/avif',
      gif: 'image/gif',
    };
    const targetMime = mimeMap[format] || 'image/webp';
    outBlob = await new Promise<Blob>((resolve) => {
      finalCanvas.toBlob(
        (b) => {
          if (b) return resolve(b);
          finalCanvas.toBlob((fb) => resolve(fb!), 'image/png');
        },
        targetMime,
        quality
      );
    });
  }

  return { blob: outBlob, width: finalW, height: finalH, format };
}

export async function inspectExif(blob: Blob): Promise<Record<string, unknown>> {
  try {
    const data = await exifr.parse(blob, true);
    return data && typeof data === 'object' ? data : {};
  } catch {
    return {};
  }
}

export async function extractColorPalette(blob: Blob, count = 6): Promise<string[]> {
  const img = await loadImageFromBlob(blob);
  const canvas = document.createElement('canvas');
  canvas.width = 48;
  canvas.height = 48;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, 48, 48);
  const { data } = ctx.getImageData(0, 0, 48, 48);

  const buckets = new Map<string, { r: number; g: number; b: number; count: number }>();
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    // Quantize to 32-step buckets
    const qr = Math.round(data[i] / 32) * 32;
    const qg = Math.round(data[i + 1] / 32) * 32;
    const qb = Math.round(data[i + 2] / 32) * 32;
    const key = `${qr},${qg},${qb}`;
    const prev = buckets.get(key);
    if (prev) {
      prev.r += data[i];
      prev.g += data[i + 1];
      prev.b += data[i + 2];
      prev.count++;
    } else {
      buckets.set(key, { r: data[i], g: data[i + 1], b: data[i + 2], count: 1 });
    }
  }

  return Array.from(buckets.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, count)
    .map((c) => {
      const r = Math.min(255, Math.round(c.r / c.count)).toString(16).padStart(2, '0');
      const g = Math.min(255, Math.round(c.g / c.count)).toString(16).padStart(2, '0');
      const b = Math.min(255, Math.round(c.b / c.count)).toString(16).padStart(2, '0');
      return `#${r}${g}${b}`.toUpperCase();
    });
}

export async function createCollage(blobs: Blob[]): Promise<Blob> {
  const imgs = await Promise.all(blobs.slice(0, 9).map(loadImageFromBlob));
  const cols = imgs.length <= 2 ? imgs.length : imgs.length <= 4 ? 2 : 3;
  const rows = Math.ceil(imgs.length / cols);
  const cellW = 480;
  const cellH = 480;
  const gap = 16;

  const canvas = document.createElement('canvas');
  canvas.width = cols * cellW + (cols + 1) * gap;
  canvas.height = rows * cellH + (rows + 1) * gap;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#F8F9FC';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  imgs.forEach((img, idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    const x = gap + c * (cellW + gap);
    const y = gap + r * (cellH + gap);

    const scale = Math.max(cellW / img.width, cellH / img.height);
    const sw = cellW / scale;
    const sh = cellH / scale;
    const sx = (img.width - sw) / 2;
    const sy = (img.height - sh) / 2;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, cellW, cellH, 16);
    ctx.clip();
    ctx.drawImage(img, sx, sy, sw, sh, x, y, cellW, cellH);
    ctx.restore();
  });

  return new Promise((res) => canvas.toBlob((b) => res(b!), 'image/png'));
}

export async function removeBackgroundAI(
  blob: Blob,
  onProgress?: (pct: number) => void
): Promise<Blob> {
  const { removeBackground } = await import('@imgly/background-removal');
  const result = await removeBackground(blob, {
    progress: (_key: string, current: number, total: number) => {
      if (total > 0 && onProgress) {
        onProgress(Math.round((current / total) * 100));
      }
    },
  });
  return result;
}

export async function preprocessImageForOcr(blob: Blob): Promise<Blob> {
  const oriented = await loadOrientedSource(blob);
  try {
    const srcW = oriented.width;
    const srcH = oriented.height;
    // Upscale phone/small doc photos to >=1600px wide (capped at 3000px for speed)
    let scale = 1;
    if (srcW < 1600 && srcW > 0) {
      scale = Math.min(2.5, 1600 / srcW);
    }
    const maxDim = Math.max(srcW * scale, srcH * scale);
    if (maxDim > 3000) scale *= 3000 / maxDim;

    const w = Math.max(1, Math.round(srcW * scale));
    const h = Math.max(1, Math.round(srcH * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(oriented.source, 0, 0, w, h);

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;
    const n = w * h;
    const gray = new Uint8Array(n);

    // Grayscale luminance + percentile contrast stretch (robust against shadows)
    const hist = new Uint32Array(256);
    for (let i = 0, p = 0; i < data.length; i += 4, p++) {
      const lum = Math.min(255, Math.max(0, Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2])));
      gray[p] = lum;
      hist[lum]++;
    }

    // Integral image for fast local adaptive mean (handles shadowed paper folds)
    const stride = w + 1;
    const integral = new Float64Array(stride * (h + 1));
    for (let y = 0; y < h; y++) {
      let rowSum = 0;
      const off = (y + 1) * stride;
      const prevOff = y * stride;
      const gRow = y * w;
      for (let x = 0; x < w; x++) {
        rowSum += gray[gRow + x];
        integral[off + x + 1] = integral[prevOff + x + 1] + rowSum;
      }
    }

    const halfWin = Math.max(10, Math.min(32, Math.round(Math.min(w, h) * 0.03)));
    for (let y = 0; y < h; y++) {
      const y1 = Math.max(0, y - halfWin);
      const y2 = Math.min(h - 1, y + halfWin);
      for (let x = 0; x < w; x++) {
        const x1 = Math.max(0, x - halfWin);
        const x2 = Math.min(w - 1, x + halfWin);
        const area = (x2 - x1 + 1) * (y2 - y1 + 1);
        const sum =
          integral[(y2 + 1) * stride + (x2 + 1)] -
          integral[y1 * stride + (x2 + 1)] -
          integral[(y2 + 1) * stride + x1] +
          integral[y1 * stride + x1];
        const localMean = sum / area;
        const val = gray[y * w + x];
        // Soft adaptive thresholding: lift shadowed paper to clean white, keep crisp dark ink
        const diff = val - localMean;
        const out = diff < -14 ? Math.max(0, Math.round(val * 0.45)) : diff > -4 ? 255 : Math.min(255, Math.round(255 + (diff + 4) * 20));
        const di = (y * w + x) * 4;
        data[di] = out;
        data[di + 1] = out;
        data[di + 2] = out;
        data[di + 3] = 255;
      }
    }
    ctx.putImageData(imgData, 0, 0);

    return await new Promise<Blob>((res) => canvas.toBlob((b) => res(b || blob), 'image/png'));
  } finally {
    oriented.close();
  }
}

export async function runOCR(
  blob: Blob,
  onProgress?: (pct: number) => void,
  options?: { cleanup?: boolean; lang?: string }
): Promise<string> {
  const cleanup = options?.cleanup ?? true;
  let lastPct = 0;
  const emit = (raw: number) => {
    const clamped = Math.max(lastPct, Math.min(100, Math.round(raw)));
    lastPct = clamped;
    onProgress?.(clamped);
  };

  emit(4);
  const ocrInput = cleanup ? await preprocessImageForOcr(blob).catch(() => blob) : blob;
  emit(12);

  const Tesseract = await import('tesseract.js');
  const lang = options?.lang ?? 'eng';
  const worker = await Tesseract.createWorker(lang, 1, {
    logger: (m: { status?: string; progress?: number }) => {
      if (typeof m.progress !== 'number') return;
      if (m.status === 'recognizing text') {
        emit(30 + m.progress * 68);
      } else {
        emit(12 + m.progress * 18);
      }
    },
  });
  try {
    await worker.setParameters({
      tessedit_pageseg_mode: Tesseract.PSM.AUTO,
    });
    const { data } = await worker.recognize(ocrInput);
    emit(100);
    return data.text.trim();
  } finally {
    await worker.terminate();
  }
}


export async function targetSizeCompress(
  blob: Blob,
  format: 'jpg' | 'webp' | 'avif',
  targetBytes: number,
  baseOpts: Omit<ImageProcessOptions, 'format' | 'quality'> = {}
): Promise<{ blob: Blob; width: number; height: number; qualityUsed: number }> {
  let low = 0.08;
  let high = 0.96;
  let best: { blob: Blob; width: number; height: number; qualityUsed: number } | null = null;
  for (let i = 0; i < 7; i++) {
    const mid = (low + high) / 2;
    const res = await processImage(blob, { ...baseOpts, format, quality: mid });
    if (res.blob.size <= targetBytes) {
      best = { ...res, qualityUsed: Math.round(mid * 100) };
      low = mid;
    } else {
      if (!best || res.blob.size < best.blob.size) {
        best = { ...res, qualityUsed: Math.round(mid * 100) };
      }
      high = mid;
    }
  }
  return best!;
}

export async function createFaviconBundleZip(blob: Blob): Promise<Blob> {
  const sizes = [16, 32, 180, 512];
  const pngFiles = await Promise.all(
    sizes.map(async (sz) => {
      const r = await processImage(blob, {
        format: 'png',
        quality: 1,
        resize: { width: sz, height: sz },
      });
      const name =
        sz === 180
          ? 'apple-touch-icon-180x180.png'
          : sz === 512
            ? 'android-chrome-512x512.png'
            : `favicon-${sz}x${sz}.png`;
      return { name, blob: r.blob };
    })
  );
  const icoRes = await processImage(blob, {
    format: 'ico',
    quality: 1,
    resize: { width: 64, height: 64 },
  });
  return createZipFromFiles([...pngFiles, { name: 'favicon.ico', blob: icoRes.blob }]);
}
