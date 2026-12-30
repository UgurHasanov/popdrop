import JSZip from 'jszip';
import QRCode from 'qrcode';
import SparkMD5 from 'spark-md5';

export async function computeFileHashes(blob: Blob): Promise<{
  sha256: string;
  sha1: string;
  md5: string;
}> {
  const buf = await blob.arrayBuffer();
  const [sha256Buf, sha1Buf] = await Promise.all([
    crypto.subtle.digest('SHA-256', buf),
    crypto.subtle.digest('SHA-1', buf),
  ]);
  const toHex = (b: ArrayBuffer) =>
    Array.from(new Uint8Array(b))
      .map((x) => x.toString(16).padStart(2, '0'))
      .join('');

  const md5 = SparkMD5.ArrayBuffer.hash(buf);
  return {
    sha256: toHex(sha256Buf),
    sha1: toHex(sha1Buf),
    md5,
  };
}

export async function generateQRDataUrl(text: string, darkColor = '#111827', lightColor = '#FFFFFF'): Promise<string> {
  return QRCode.toDataURL(text, {
    width: 320,
    margin: 2,
    color: {
      dark: darkColor,
      light: lightColor,
    },
  });
}

export async function generateQRBlob(text: string, darkColor = '#111827', lightColor = '#FFFFFF'): Promise<Blob> {
  const dataUrl = await generateQRDataUrl(text, darkColor, lightColor);
  const res = await fetch(dataUrl);
  return res.blob();
}

interface MinimalBarcodeDetector {
  detect(source: ImageBitmapSource): Promise<Array<{ rawValue: string }>>;
}

let cachedQrDetectorPromise: Promise<MinimalBarcodeDetector> | null = null;

async function getQrDetector(): Promise<MinimalBarcodeDetector> {
  if (cachedQrDetectorPromise) return cachedQrDetectorPromise;

  cachedQrDetectorPromise = (async () => {
    // 1. Prefer native browser BarcodeDetector ONLY if it explicitly supports 'qr_code'
    const NativeBD = (
      globalThis as unknown as {
        BarcodeDetector?: {
          new (opts?: { formats?: string[] }): MinimalBarcodeDetector;
          getSupportedFormats?: () => Promise<string[]>;
        };
      }
    ).BarcodeDetector;

    if (NativeBD && typeof NativeBD.getSupportedFormats === 'function') {
      try {
        const supported = await NativeBD.getSupportedFormats();
        if (Array.isArray(supported) && supported.includes('qr_code')) {
          return new NativeBD({ formats: ['qr_code'] });
        }
      } catch {
        // Fall through to self-hosted ZXing WASM ponyfill
      }
    }

    // 2. Self-hosted barcode-detector ponyfill (ZERO external CDN calls!)
    const { BarcodeDetector: PolyfillBD, prepareZXingModule } = await import(
      'barcode-detector/ponyfill'
    );
    prepareZXingModule({
      overrides: {
        locateFile: (filePath: string, prefix: string) => {
          if (filePath.endsWith('.wasm')) {
            return '/wasm/zxing_reader.wasm';
          }
          return prefix + filePath;
        },
      },
    });
    return new PolyfillBD({ formats: ['qr_code'] }) as unknown as MinimalBarcodeDetector;
  })().catch((err) => {
    cachedQrDetectorPromise = null;
    throw err;
  });

  return cachedQrDetectorPromise;
}

/**
 * Scan all QR codes from an HTMLCanvasElement locally in browser.
 */
export async function scanAllQRsFromCanvas(canvas: HTMLCanvasElement): Promise<string[]> {
  const detector = await getQrDetector();
  const hits = await detector.detect(canvas);
  const out: string[] = [];
  for (const h of hits) {
    if (h.rawValue && !out.includes(h.rawValue)) {
      out.push(h.rawValue);
    }
  }
  return out;
}

/**
 * Scan QR code from an image blob. Composites onto a white background first
 * so QR codes with transparent backgrounds still decode reliably.
 */
export async function scanQRFromImageBlob(blob: Blob): Promise<string | null> {
  const all = await scanAllQRsFromImageBlob(blob);
  return all[0] ?? null;
}

export async function scanAllQRsFromImageBlob(blob: Blob): Promise<string[]> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    // Composite on white for transparent-background QR codes
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    return await scanAllQRsFromCanvas(canvas);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface ZipEntryInfo {
  name: string;
  size: number;
  dir: boolean;
  blob?: Blob;
}

export async function inspectZipBlob(blob: Blob): Promise<ZipEntryInfo[]> {
  const zip = await JSZip.loadAsync(blob);
  const entries: ZipEntryInfo[] = [];
  for (const [name, file] of Object.entries(zip.files)) {
    if (file.dir) {
      entries.push({ name, size: 0, dir: true });
    } else {
      const content = await file.async('blob');
      entries.push({ name, size: content.size, dir: false, blob: content });
    }
  }
  return entries;
}

export async function createZipFromFiles(files: { name: string; blob: Blob }[]): Promise<Blob> {
  const zip = new JSZip();
  for (const f of files) {
    zip.file(f.name, f.blob);
  }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 6 } });
}
