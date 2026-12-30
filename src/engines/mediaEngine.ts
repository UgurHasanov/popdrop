import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { chooseMediaEngine, transcodeViaNativeHelper } from '../services/engineAdapter';

let ffmpegInstance: FFmpeg | null = null;
let ffmpegLoading: Promise<FFmpeg> | null = null;
let activeFfmpegProgress: ((pct: number) => void) | null = null;

export type MediaFormat =
  | 'mp4'
  | 'mov'
  | 'webm'
  | 'mkv'
  | 'mp3'
  | 'wav'
  | 'aac'
  | 'flac'
  | 'ogg'
  | 'm4a'
  | 'opus'
  | 'gif';

/**
 * Terminates the active ffmpeg.wasm worker cleanly so Cancel truly stops running encodes.
 */
export function cancelActiveMediaJob(): void {
  activeFfmpegProgress = null;
  if (ffmpegInstance) {
    try {
      ffmpegInstance.terminate();
    } catch {
      // ignore
    }
    ffmpegInstance = null;
    ffmpegLoading = null;
  }
}

function makeJobId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().slice(0, 8)
    : Math.random().toString(36).slice(2, 10);
}

async function getFFmpeg(): Promise<FFmpeg> {
  if (ffmpegInstance && ffmpegInstance.loaded) return ffmpegInstance;
  if (ffmpegLoading) return ffmpegLoading;

  ffmpegLoading = (async () => {
    const ffmpeg = new FFmpeg();
    ffmpeg.on('progress', ({ progress }) => {
      if (activeFfmpegProgress) {
        activeFfmpegProgress(Math.min(100, Math.max(0, Math.round(progress * 100))));
      }
    });
    const baseURL = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
    await ffmpeg.load({
      coreURL: await toBlobURL(`${baseURL}/ffmpeg-core.js`, 'text/javascript'),
      wasmURL: await toBlobURL(`${baseURL}/ffmpeg-core.wasm`, 'application/wasm'),
    });
    ffmpegInstance = ffmpeg;
    return ffmpeg;
  })().catch((err) => {
    ffmpegLoading = null;
    throw err;
  });

  return ffmpegLoading;
}

/**
 * Lossless 16 kHz mono PCM WAV extractor used ONLY as a fallback for Whisper
 * when AudioContext.decodeAudioData cannot decode a container (e.g. .mkv / codecs).
 */
export async function extractLosslessPcmWav16k(blob: Blob, inputName: string): Promise<Blob> {
  const ffmpeg = await getFFmpeg();
  const extIn = inputName.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'mp4';
  const job = makeJobId();
  const inFile = `job_${job}_in.${extIn}`;
  const outFile = `job_${job}_pcm16k.wav`;
  try {
    await ffmpeg.writeFile(inFile, await fetchFile(blob));
    await ffmpeg.exec(['-i', inFile, '-vn', '-ar', '16000', '-ac', '1', '-c:a', 'pcm_s16le', '-y', outFile]);
    const data = await ffmpeg.readFile(outFile);
    return new Blob([new Uint8Array(data as Uint8Array).buffer], { type: 'audio/wav' });
  } finally {
    await ffmpeg.deleteFile(inFile).catch(() => {});
    await ffmpeg.deleteFile(outFile).catch(() => {});
  }
}

export async function extractAudioPeaks(blob: Blob, bars = 48): Promise<number[]> {
  try {
    const ctx = new AudioContext();
    const arrayBuf = await blob.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arrayBuf);
    const channel = audioBuf.getChannelData(0);
    const step = Math.max(1, Math.floor(channel.length / bars));
    const peaks: number[] = [];
    for (let i = 0; i < bars; i++) {
      let max = 0;
      const start = i * step;
      for (let j = 0; j < step && start + j < channel.length; j += Math.max(1, Math.floor(step / 32))) {
        const val = Math.abs(channel[start + j]);
        if (val > max) max = val;
      }
      peaks.push(Math.max(0.12, Math.min(1, max)));
    }
    await ctx.close();
    return peaks;
  } catch {
    // Fallback deterministic waveform for video/codecs WebAudio can't decode directly
    return Array.from({ length: bars }, (_, i) => 0.25 + 0.65 * Math.abs(Math.sin(i * 0.45 + 0.7)));
  }
}

export async function transcodeOrTrimMedia(
  blob: Blob,
  inputName: string,
  options: {
    format: MediaFormat;
    startSec?: number;
    endSec?: number;
    sticker512?: boolean;
    voiceClean?: boolean;
    muteVideo?: boolean;
    speed?: number;
    audioFade?: boolean;
    bitrate?: string;
    sampleRate?: number;
    channels?: 1 | 2;
    maxWidth?: number;
    gifFps?: number;
    gifLoop?: number;
    gifPalette?: boolean;
    losslessCopy?: boolean;
    useGpu?: boolean;
    signal?: AbortSignal;
    onProgress?: (pct: number) => void;
    onEngineSelected?: (label: string) => void;
  }
): Promise<Blob> {
  const extIn = inputName.split('.').pop()?.toLowerCase() || 'mp4';

  // Prefer Native Helper automatically for large files (>150 MB), lossless stream-copy trim, or explicit GPU encode
  const preferHelper =
    options.losslessCopy ||
    Boolean(options.useGpu && ['mp4', 'mov', 'mkv'].includes(options.format));
  const chosen = chooseMediaEngine(blob.size, { requireLosslessCopy: preferHelper });
  options.onEngineSelected?.(chosen.label);
  if (chosen.engine === 'native-helper') {
    const res = await transcodeViaNativeHelper(blob, inputName, {
      format: options.format,
      startSec: options.startSec,
      endSec: options.endSec,
      bitrate: options.bitrate,
      sampleRate: options.sampleRate,
      channels: options.channels,
      maxWidth: options.maxWidth ?? (options.sticker512 ? 512 : undefined),
      fps: options.gifFps,
      gifLoop: options.gifLoop,
      gifPalette: options.gifPalette,
      voiceClean: options.voiceClean,
      mute: options.muteVideo,
      losslessCopy: options.losslessCopy,
      useGpu: options.useGpu,
      signal: options.signal,
    });
    options.onEngineSelected?.(
      res.encoder === 'h264_nvenc'
        ? 'Local Helper • NVENC'
        : res.encoder === 'h264_videotoolbox'
          ? 'Local Helper • VideoToolbox'
          : 'Local Helper • CPU'
    );
    options.onProgress?.(100);
    return res.blob;
  }

  // Fast WebAudio WAV fallback if trimming/cleaning audio to WAV without waiting for FFmpeg WASM
  if (
    options.format === 'wav' &&
    ['wav', 'mp3', 'ogg', 'm4a', 'webm'].includes(extIn) &&
    !options.sticker512 &&
    (!options.speed || options.speed === 1) &&
    !options.audioFade &&
    !options.sampleRate &&
    !options.channels
  ) {
    try {
      return await processAudioViaWebAudio(blob, options.startSec, options.endSec, options.voiceClean);
    } catch {
      // fall through to FFmpeg WASM
    }
  }

  if (options.signal?.aborted) {
    throw new DOMException('Media job cancelled', 'AbortError');
  }
  const onAbort = () => cancelActiveMediaJob();
  options.signal?.addEventListener('abort', onAbort, { once: true });

  const ffmpeg = await getFFmpeg();
  const safeExtIn = extIn.replace(/[^a-z0-9]/g, '') || 'mp4';
  const job = makeJobId();
  const inFile = `job_${job}_in.${safeExtIn}`;
  const outFile = `job_${job}_out.${options.format}`;

  activeFfmpegProgress = options.onProgress ?? null;
  try {
    await ffmpeg.writeFile(inFile, await fetchFile(blob));

    const args: string[] = [];
    if (options.startSec !== undefined && options.startSec > 0) {
      args.push('-ss', options.startSec.toFixed(2));
    }
    args.push('-i', inFile);
    if (options.endSec !== undefined && options.endSec > (options.startSec ?? 0)) {
      const dur = options.endSec - (options.startSec ?? 0);
      args.push('-t', dur.toFixed(2));
    }

    const speed = options.speed ?? 1;
    const isAudioOut = ['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a', 'opus'].includes(options.format);
    const needsTrim = Boolean(
      (options.startSec && options.startSec > 0) || options.endSec !== undefined
    );

    if (options.format === 'gif') {
      const fps = options.gifFps ?? 12;
      const loop = options.gifLoop ?? 0;
      const scale = options.sticker512
        ? 'scale=512:512:force_original_aspect_ratio=decrease'
        : `scale=${options.maxWidth ?? 480}:-1:flags=lanczos`;
      const spdFilter = speed !== 1 ? `,setpts=${(1 / speed).toFixed(3)}*PTS` : '';
      const vf = options.gifPalette
        ? `fps=${fps},${scale}${spdFilter},split[s0][s1];[s0]palettegen[p];[s1][p]paletteuse`
        : `fps=${fps},${scale}${spdFilter}`;
      args.push('-vf', vf, '-loop', String(loop));
    } else if (options.muteVideo && !isAudioOut && speed === 1 && !needsTrim && !options.maxWidth) {
      // Instant lossless audio track strip
      args.push('-c:v', 'copy', '-an');
    } else if (options.losslessCopy && !isAudioOut && speed === 1 && !options.maxWidth) {
      args.push('-c', 'copy');
      if (options.muteVideo) args.push('-an');
    } else {
      const vFilters: string[] = [];
      const aFilters: string[] = [];

      if (speed !== 1) {
        if (!isAudioOut) vFilters.push(`setpts=${(1 / speed).toFixed(3)}*PTS`);
        aFilters.push(`atempo=${speed}`);
      }
      if (options.maxWidth && !isAudioOut) {
        vFilters.push(`scale='min(${options.maxWidth},iw)':-2`);
      }
      if (options.voiceClean) {
        aFilters.push('loudnorm=I=-16:TP=-1.5:LRA=11,silenceremove=start_periods=1:start_threshold=-40dB');
      }
      if (options.audioFade && !options.muteVideo) {
        aFilters.push('afade=t=in:st=0:d=1.5');
        if (options.endSec && options.endSec > (options.startSec ?? 0) + 2) {
          const dur = (options.endSec - (options.startSec ?? 0)) / speed;
          aFilters.push(`afade=t=out:st=${Math.max(0, dur - 1.5).toFixed(2)}:d=1.5`);
        }
      }

      if (vFilters.length > 0) args.push('-vf', vFilters.join(','));
      if (options.muteVideo) {
        args.push('-an');
      } else {
        if (aFilters.length > 0) args.push('-af', aFilters.join(','));
        if (options.format === 'opus') args.push('-c:a', 'libopus');
        if (options.bitrate) args.push('-b:a', options.bitrate);
        if (options.sampleRate) args.push('-ar', String(options.sampleRate));
        if (options.channels) args.push('-ac', String(options.channels));
      }
    }

    args.push('-y', outFile);
    await ffmpeg.exec(args);
    if (options.signal?.aborted) {
      throw new DOMException('Media job cancelled', 'AbortError');
    }
    const data = await ffmpeg.readFile(outFile);
    const mimeMap: Record<MediaFormat, string> = {
      mp4: 'video/mp4',
      mov: 'video/quicktime',
      webm: 'video/webm',
      mkv: 'video/x-matroska',
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      aac: 'audio/aac',
      flac: 'audio/flac',
      ogg: 'audio/ogg',
      m4a: 'audio/mp4',
      opus: 'audio/ogg; codecs=opus',
      gif: 'image/gif',
    };
    return new Blob([new Uint8Array(data as Uint8Array).buffer], { type: mimeMap[options.format] });
  } finally {
    options.signal?.removeEventListener('abort', onAbort);
    activeFfmpegProgress = null;
    if (ffmpegInstance) {
      await ffmpeg.deleteFile(inFile).catch(() => {});
      await ffmpeg.deleteFile(outFile).catch(() => {});
    }
  }
}

async function processAudioViaWebAudio(
  blob: Blob,
  startSec?: number,
  endSec?: number,
  voiceClean?: boolean
): Promise<Blob> {
  const ctx = new AudioContext();
  const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
  const sr = decoded.sampleRate;
  const sIdx = Math.max(0, Math.floor((startSec ?? 0) * sr));
  const eIdx = endSec ? Math.min(decoded.length, Math.floor(endSec * sr)) : decoded.length;
  let length = Math.max(1, eIdx - sIdx);

  const channels = decoded.numberOfChannels;
  const sliced: Float32Array[] = [];
  for (let ch = 0; ch < channels; ch++) {
    sliced.push(decoded.getChannelData(ch).slice(sIdx, sIdx + length));
  }

  if (voiceClean) {
    // Auto-trim leading/trailing silence (< 0.015) and normalize peak to 0.92
    let first = 0;
    let last = length - 1;
    const thresh = 0.015;
    while (first < last && Math.abs(sliced[0][first]) < thresh) first++;
    while (last > first && Math.abs(sliced[0][last]) < thresh) last--;
    let peak = 0.001;
    for (let ch = 0; ch < channels; ch++) {
      sliced[ch] = sliced[ch].slice(first, last + 1);
      for (let i = 0; i < sliced[ch].length; i++) {
        const a = Math.abs(sliced[ch][i]);
        if (a > peak) peak = a;
      }
    }
    const gain = 0.92 / peak;
    for (let ch = 0; ch < channels; ch++) {
      for (let i = 0; i < sliced[ch].length; i++) {
        sliced[ch][i] *= gain;
      }
    }
    length = sliced[0].length;
  }

  const wavBlob = encodeWAV(sliced, sr);
  await ctx.close();
  return wavBlob;
}

function encodeWAV(channels: Float32Array[], sampleRate: number): Blob {
  const numCh = channels.length;
  const length = channels[0].length;
  const buffer = new ArrayBuffer(44 + length * numCh * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + length * numCh * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, length * numCh * 2, true);

  let offset = 44;
  for (let i = 0; i < length; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      const s = Math.max(-1, Math.min(1, channels[ch][i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

export function convertSubtitles(content: string): { output: string; targetExt: 'srt' | 'vtt' } {
  const trimmed = content.trim();
  if (trimmed.startsWith('WEBVTT')) {
    // VTT -> SRT
    const body = trimmed.replace(/^WEBVTT[^\n]*\n+/, '');
    const blocks = body.split(/\n\s*\n/).filter(Boolean);
    const srt = blocks
      .map((block, idx) => {
        const lines = block.split('\n');
        const hasIndex = /^\d+$/.test(lines[0].trim());
        const timeLineIdx = hasIndex ? 1 : 0;
        if (lines[timeLineIdx]) {
          lines[timeLineIdx] = lines[timeLineIdx].replace(/(\d{2}:\d{2}:\d{2})\.(\d{3})/g, '$1,$2');
          // Handle MM:SS.mmm -> 00:MM:SS,mmm
          lines[timeLineIdx] = lines[timeLineIdx].replace(/(^|\s)(\d{2}:\d{2})\.(\d{3})/g, '$100:$2,$3');
        }
        return hasIndex ? lines.join('\n') : `${idx + 1}\n${lines.join('\n')}`;
      })
      .join('\n\n');
    return { output: srt, targetExt: 'srt' };
  } else {
    // SRT -> VTT
    const vttBody = trimmed
      .replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
    return { output: `WEBVTT\n\n${vttBody}`, targetExt: 'vtt' };
  }
}
