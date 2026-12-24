import { PDFDocument, rgb, StandardFonts } from '@cantoo/pdf-lib';

export async function createSamplePhotoFile(): Promise<File> {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 256, 256);
  grad.addColorStop(0, '#FF6B4A');
  grad.addColorStop(0.55, '#8B5CF6');
  grad.addColorStop(1, '#0EA5E9');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 256, 256);

  // Neo-Pop geometric shapes
  ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.beginPath();
  ctx.arc(190, 72, 48, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.roundRect(36, 92, 184, 96, 24);
  ctx.fill();

  ctx.fillStyle = '#111827';
  ctx.font = 'bold 26px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('PopDrop', 128, 128);

  ctx.fillStyle = '#FF6B4A';
  ctx.font = '600 13px "Source Code Pro", monospace';
  ctx.fillText('SAMPLE PHOTO • 256px', 128, 158);

  const blob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
  return new File([blob], 'popdrop-sample-photo.png', { type: 'image/png' });
}

export async function createSampleAudioFile(): Promise<File> {
  const sampleRate = 16000;
  const durationSec = 2.5;
  const numSamples = Math.floor(sampleRate * durationSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  // Pleasant 3-note Neo-Pop chime (C5 -> E5 -> G5)
  const notes = [523.25, 659.25, 783.99];
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const noteIdx = Math.min(2, Math.floor(t / (durationSec / 3)));
    const env = Math.sin(Math.PI * ((t % (durationSec / 3)) / (durationSec / 3)));
    const val = Math.sin(2 * Math.PI * notes[noteIdx] * t) * 0.45 * env;
    view.setInt16(44 + i * 2, Math.round(val * 32767), true);
  }

  const blob = new Blob([buffer], { type: 'audio/wav' });
  return new File([blob], 'popdrop-sample-audio.wav', { type: 'audio/wav' });
}

export async function createSamplePdfFile(): Promise<File> {
  const doc = await PDFDocument.create();
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const regular = await doc.embedFont(StandardFonts.Helvetica);

  const p1 = doc.addPage([420, 560]);
  p1.drawRectangle({ x: 24, y: 470, width: 372, height: 64, color: rgb(1, 0.42, 0.29) });
  p1.drawText('PopDrop Sample PDF', { x: 40, y: 498, size: 22, font: bold, color: rgb(1, 1, 1) });
  p1.drawText('Page 1 — Drag, rotate, watermark, or split me!', {
    x: 40,
    y: 420,
    size: 13,
    font: regular,
    color: rgb(0.07, 0.09, 0.15),
  });

  const p2 = doc.addPage([420, 560]);
  p2.drawRectangle({ x: 24, y: 470, width: 372, height: 64, color: rgb(0.55, 0.36, 0.96) });
  p2.drawText('Page 2 — Visual Organizer', { x: 40, y: 498, size: 20, font: bold, color: rgb(1, 1, 1) });
  p2.drawText('100% local PDF processing powered by pdf-lib & pdf.js.', {
    x: 40,
    y: 420,
    size: 12,
    font: regular,
    color: rgb(0.07, 0.09, 0.15),
  });

  const bytes = await doc.save();
  const blob = new Blob([bytes.buffer as ArrayBuffer], { type: 'application/pdf' });
  return new File([blob], 'popdrop-sample-guide.pdf', { type: 'application/pdf' });
}
