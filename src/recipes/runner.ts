import type { PopFile, ProcessedResult, Recipe } from '../types/popdrop';
import { processImage, removeBackgroundAI } from '../engines/imageEngine';
import { transcodeOrTrimMedia } from '../engines/mediaEngine';

export async function runRecipeOnFile(
  file: PopFile,
  recipe: Recipe,
  onProgress?: (label: string, pct: number) => void,
  options?: { signal?: AbortSignal }
): Promise<ProcessedResult> {
  const signal = options?.signal;
  const checkAbort = () => {
    if (signal?.aborted) throw new DOMException('Recipe cancelled', 'AbortError');
  };
  let currentBlob = file.blob;
  let currentFormat = file.name.split('.').pop()?.toLowerCase() || 'bin';
  let currentCategory = file.category;
  let width = file.width;
  let height = file.height;
  const appliedLabels: string[] = [];

  const total = recipe.steps.length;

  for (let i = 0; i < total; i++) {
    checkAbort();
    const step = recipe.steps[i];
    if (onProgress) onProgress(step.label, Math.round((i / total) * 100));

    switch (step.action) {
      case 'remove-bg': {
        currentBlob = await removeBackgroundAI(currentBlob);
        currentFormat = 'png';
        appliedLabels.push('BG Removed');
        break;
      }
      case 'strip-exif': {
        const res = await processImage(currentBlob, { format: 'png', quality: 0.95 });
        currentBlob = res.blob;
        width = res.width;
        height = res.height;
        appliedLabels.push('EXIF Wiped');
        break;
      }
      case 'compress': {
        const fmt = currentFormat === 'png' ? 'webp' : (currentFormat as 'jpg' | 'webp') || 'webp';
        const res = await processImage(currentBlob, { format: fmt, quality: 0.72 });
        currentBlob = res.blob;
        currentFormat = res.format;
        width = res.width;
        height = res.height;
        appliedLabels.push('Compressed');
        break;
      }
      case 'convert-webp': {
        const res = await processImage(currentBlob, { format: 'webp', quality: 0.86 });
        currentBlob = res.blob;
        currentFormat = 'webp';
        width = res.width;
        height = res.height;
        appliedLabels.push('WebP');
        break;
      }
      case 'convert-jpg': {
        const res = await processImage(currentBlob, { format: 'jpg', quality: 0.88 });
        currentBlob = res.blob;
        currentFormat = 'jpg';
        width = res.width;
        height = res.height;
        appliedLabels.push('JPG');
        break;
      }
      case 'convert-png': {
        const res = await processImage(currentBlob, { format: 'png', quality: 1 });
        currentBlob = res.blob;
        currentFormat = 'png';
        width = res.width;
        height = res.height;
        appliedLabels.push('PNG');
        break;
      }
      case 'drop-shadow': {
        const res = await processImage(currentBlob, { format: 'png', dropShadow: true });
        currentBlob = res.blob;
        currentFormat = 'png';
        width = res.width;
        height = res.height;
        appliedLabels.push('Drop Shadow');
        break;
      }
      case 'vignette': {
        const res = await processImage(currentBlob, { format: 'png', vignette: 0.65 });
        currentBlob = res.blob;
        currentFormat = 'png';
        width = res.width;
        height = res.height;
        appliedLabels.push('Vignette');
        break;
      }
      case 'trim-silence':
      case 'normalize-audio': {
        currentBlob = await transcodeOrTrimMedia(currentBlob, file.name, {
          format: 'wav',
          voiceClean: true,
          signal,
        });
        currentFormat = 'wav';
        currentCategory = 'audio';
        appliedLabels.push('Voice Cleaned');
        break;
      }
      case 'convert-mp3': {
        currentBlob = await transcodeOrTrimMedia(currentBlob, `temp.${currentFormat}`, {
          format: 'mp3',
          signal,
        });
        currentFormat = 'mp3';
        currentCategory = 'audio';
        appliedLabels.push('MP3');
        break;
      }
      case 'convert-wav': {
        currentBlob = await transcodeOrTrimMedia(currentBlob, `temp.${currentFormat}`, {
          format: 'wav',
          signal,
        });
        currentFormat = 'wav';
        currentCategory = 'audio';
        appliedLabels.push('WAV');
        break;
      }
    }
  }

  if (onProgress) onProgress('Done', 100);

  const baseName = file.name.replace(/\.[^/.]+$/, '');
  const outputName = `${baseName}.${currentFormat}`;
  const outputUrl = URL.createObjectURL(currentBlob);

  return {
    id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}`,
    originalName: file.name,
    originalSize: file.size,
    originalUrl: file.url,
    outputName,
    outputFormat: currentFormat.toUpperCase(),
    outputSize: currentBlob.size,
    outputBlob: currentBlob,
    outputUrl,
    category: currentCategory,
    summary: `${recipe.name}: ${appliedLabels.join(' • ')}`,
    width,
    height,
    createdAt: Date.now(),
  };
}
