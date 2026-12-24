import JSZip from 'jszip';
import jsQR from 'jsqr';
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

/**
 * Scan QR code from an image blob. Composites onto a white background first
 * so QR codes with transparent backgrounds still decode reliably.
 */
export async function scanQRFromImageBlob(blob: Blob): Promise<string | null> {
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
    if (!ctx) return null;
    // Composite on white for transparent-background QR codes
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0);
    const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const code = jsQR(imgData.data, imgData.width, imgData.height, {
      inversionAttempts: 'attemptBoth',
    });
    return code?.data ?? null;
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
