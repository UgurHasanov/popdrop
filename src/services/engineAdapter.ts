export interface HelperHealth {
  ok: boolean;
  port: number;
  bind?: string;
  nodeVersion?: string;
  denoAvailable?: boolean;
  denoVersion?: string | null;
  jsRuntime?: 'deno' | 'node' | null;
  ytDlpAvailable: boolean;
  ytDlpVersion: string | null;
  ffmpegAvailable: boolean;
  ffmpegVersion: string | null;
  ffprobeAvailable?: boolean;
  ffprobeVersion?: string | null;
  gpuEncoders?: {
    nvenc: boolean;
    videotoolbox: boolean;
  };
  libreOfficeAvailable?: boolean;
  libreOfficeVersion?: string | null;
}

export type ActiveEngineKind = 'browser-wasm' | 'native-helper' | 'desktop-tauri';

export const HELPER_BASE_URL = 'http://127.0.0.1:8787';
/** Files larger than this warn / prefer Native Helper to prevent browser WASM OOM crashes */
export const LARGE_MEDIA_THRESHOLD_BYTES = 150 * 1024 * 1024; // 150 MB

let cachedHealth: HelperHealth | null = null;

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export async function probeHelperHealth(timeoutMs = 1500): Promise<HelperHealth | null> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${HELPER_BASE_URL}/api/health`, { signal: controller.signal });
    if (!resp.ok) {
      cachedHealth = null;
      return null;
    }
    const data = (await resp.json()) as HelperHealth;
    cachedHealth = data.ok ? data : null;
    return cachedHealth;
  } catch {
    cachedHealth = null;
    return null;
  } finally {
    window.clearTimeout(timer);
  }
}

export function getCachedHelperHealth(): HelperHealth | null {
  return cachedHealth;
}

export function chooseMediaEngine(
  fileSizeBytes: number,
  options?: { requireLosslessCopy?: boolean; health?: HelperHealth | null }
): {
  engine: ActiveEngineKind;
  label: string;
  warnLargeBrowserFile: boolean;
} {
  if (isTauriDesktop()) {
    return {
      engine: 'desktop-tauri',
      label: 'Desktop Native (FFmpeg)',
      warnLargeBrowserFile: false,
    };
  }
  const h = options?.health ?? cachedHealth;
  if (h?.ffmpegAvailable && (fileSizeBytes >= LARGE_MEDIA_THRESHOLD_BYTES || options?.requireLosslessCopy)) {
    const gpuTag = h.gpuEncoders?.nvenc
      ? ' • NVENC'
      : h.gpuEncoders?.videotoolbox
        ? ' • VideoToolbox'
        : '';
    return {
      engine: 'native-helper',
      label: `Local Helper${gpuTag}`,
      warnLargeBrowserFile: false,
    };
  }
  return {
    engine: 'browser-wasm',
    label: 'Browser Local (WASM)',
    warnLargeBrowserFile: fileSizeBytes >= LARGE_MEDIA_THRESHOLD_BYTES,
  };
}

export async function transcodeViaNativeHelper(
  blob: Blob,
  inputName: string,
  params: {
    format: string;
    startSec?: number;
    endSec?: number;
    bitrate?: string;
    sampleRate?: number;
    channels?: 1 | 2;
    maxWidth?: number;
    fps?: number;
    gifLoop?: number;
    gifPalette?: boolean;
    voiceClean?: boolean;
    mute?: boolean;
    losslessCopy?: boolean;
    useGpu?: boolean;
    signal?: AbortSignal;
  }
): Promise<{ blob: Blob; encoder: string }> {
  const q = new URLSearchParams({
    name: inputName,
    format: params.format,
    gpu: params.useGpu === false ? 'cpu' : 'auto',
  });
  if (params.startSec && params.startSec > 0) q.set('start', String(params.startSec));
  if (params.endSec && params.endSec > 0) q.set('end', String(params.endSec));
  if (params.bitrate) q.set('bitrate', params.bitrate);
  if (params.sampleRate) q.set('sr', String(params.sampleRate));
  if (params.channels) q.set('ch', String(params.channels));
  if (params.maxWidth) q.set('width', String(params.maxWidth));
  if (params.fps) q.set('fps', String(params.fps));
  if (params.gifLoop !== undefined) q.set('loop', String(params.gifLoop));
  if (params.gifPalette !== undefined) q.set('palette', params.gifPalette ? '1' : '0');
  if (params.voiceClean) q.set('loudnorm', '1');
  if (params.mute) q.set('mute', '1');
  if (params.losslessCopy) q.set('copy', '1');

  const resp = await fetch(`${HELPER_BASE_URL}/api/transcode?${q.toString()}`, {
    method: 'POST',
    body: blob,
    signal: params.signal,
  });
  if (!resp.ok) {
    const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || `Native helper returned HTTP ${resp.status}`);
  }
  const outBlob = await resp.blob();
  const encoder = resp.headers.get('X-PopDrop-Encoder') || 'cpu';
  return { blob: outBlob, encoder };
}

export async function decodeHeicViaHelper(
  blob: Blob,
  inputName: string,
  targetFormat: 'png' | 'jpg' | 'webp' = 'webp',
  signal?: AbortSignal
): Promise<Blob> {
  const { blob: out } = await transcodeViaNativeHelper(blob, inputName, {
    format: targetFormat,
    useGpu: false,
    signal,
  });
  return out;
}
