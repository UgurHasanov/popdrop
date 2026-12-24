import { extractLosslessPcmWav16k } from './mediaEngine';

export type WhisperModelId = 'Xenova/whisper-tiny' | 'Xenova/whisper-base';
export type WhisperLanguage = 'auto' | 'en' | 'az' | 'tr' | 'ru' | 'fr';

const WHISPER_LANG_MAP: Record<Exclude<WhisperLanguage, 'auto'>, string> = {
  en: 'english',
  az: 'azerbaijani',
  tr: 'turkish',
  ru: 'russian',
  fr: 'french',
};

export interface TranscriptChunk {
  start: number;
  end: number;
  text: string;
}

export interface TranscriptionOutput {
  text: string;
  srt: string;
  vtt: string;
  chunks: TranscriptChunk[];
}

export interface TranscribeProgressInfo {
  label: string;
  pct: number; // Strictly monotonic 0..100
  phase: 'decode' | 'download' | 'transcribe' | 'done';
}

// Singleton pipeline cache + in-flight load lock keyed by model ID
const pipelineCache = new Map<WhisperModelId, any>();
const pipelineLoadPromises = new Map<WhisperModelId, Promise<any>>();

function formatSrtTime(sec: number): string {
  const safe = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = Math.floor(safe % 60);
  const ms = Math.round((safe % 1) * 1000);
  const normS = ms === 1000 ? s + 1 : s;
  const normMs = ms === 1000 ? 0 : ms;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(normS).padStart(2, '0')},${String(normMs).padStart(3, '0')}`;
}

function formatVttTime(sec: number): string {
  return formatSrtTime(sec).replace(',', '.');
}

function normalizeQuietSignal(pcm: Float32Array): Float32Array {
  let peak = 0;
  for (let i = 0; i < pcm.length; i++) {
    const a = Math.abs(pcm[i]);
    if (a > peak) peak = a;
  }
  // Only boost if extremely quiet; never clip or apply destructive noise gates
  if (peak > 0.0005 && peak < 0.2) {
    const gain = Math.min(8, 0.7 / peak);
    const out = new Float32Array(pcm.length);
    for (let i = 0; i < pcm.length; i++) {
      out[i] = Math.max(-0.98, Math.min(0.98, pcm[i] * gain));
    }
    return out;
  }
  return pcm;
}

export async function decodeAudioForWhisper(blob: Blob, inputName = 'audio.wav'): Promise<Float32Array> {
  const decodeViaWebAudio = async (srcBlob: Blob): Promise<Float32Array> => {
    const ctx = new AudioContext();
    try {
      const arr = await srcBlob.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      if (decoded.sampleRate === 16000 && decoded.numberOfChannels === 1) {
        return normalizeQuietSignal(decoded.getChannelData(0).slice());
      }
      // Mix down cleanly to 16 kHz mono via OfflineAudioContext
      const frameCount = Math.max(1, Math.ceil(decoded.duration * 16000));
      const offline = new OfflineAudioContext(1, frameCount, 16000);
      const src = offline.createBufferSource();
      src.buffer = decoded;
      src.connect(offline.destination);
      src.start(0);
      const rendered = await offline.startRendering();
      return normalizeQuietSignal(rendered.getChannelData(0).slice());
    } finally {
      await ctx.close();
    }
  };

  try {
    return await decodeViaWebAudio(blob);
  } catch {
    // Container/codec not directly decodable by WebAudio -> lossless 16 kHz mono PCM WAV via FFmpeg
    const wavBlob = await extractLosslessPcmWav16k(blob, inputName);
    return decodeViaWebAudio(wavBlob);
  }
}

async function getWhisperPipeline(
  modelId: WhisperModelId,
  onDownloadProgress?: (loadedBytes: number, totalBytes: number, pct01: number) => void
): Promise<any> {
  const cached = pipelineCache.get(modelId);
  if (cached) {
    onDownloadProgress?.(1, 1, 1);
    return cached;
  }

  const inflight = pipelineLoadPromises.get(modelId);
  if (inflight) {
    return inflight;
  }

  const loadPromise = (async () => {
    const { pipeline } = await import('@huggingface/transformers');
    const fileMap = new Map<string, { loaded: number; total: number }>();
    const fallbackTotal = modelId === 'Xenova/whisper-base' ? 75_000_000 : 42_000_000;

    const handleProgress = (info: {
      status?: string;
      file?: string;
      loaded?: number;
      total?: number;
      progress?: number;
    }) => {
      if (!info.file) return;
      const key = info.file;
      const prev = fileMap.get(key) || { loaded: 0, total: 0 };
      if (info.status === 'initiate') {
        if (!fileMap.has(key)) fileMap.set(key, { loaded: 0, total: prev.total });
      } else if (info.status === 'progress') {
        const total = typeof info.total === 'number' && info.total > 0 ? info.total : prev.total;
        const loaded = typeof info.loaded === 'number' && info.loaded >= 0 ? info.loaded : prev.loaded;
        fileMap.set(key, { loaded: Math.max(prev.loaded, loaded), total });
      } else if (info.status === 'done') {
        const total = Math.max(prev.total, prev.loaded, info.total || 0, 1);
        fileMap.set(key, { loaded: total, total });
      }

      let sumLoaded = 0;
      let sumTotal = 0;
      for (const entry of fileMap.values()) {
        sumLoaded += entry.loaded;
        sumTotal += entry.total > 0 ? entry.total : entry.loaded;
      }
      const denom = Math.max(sumTotal, fallbackTotal);
      const frac = denom > 0 ? Math.min(1, sumLoaded / denom) : 0;
      onDownloadProgress?.(sumLoaded, Math.max(sumTotal, sumLoaded), frac);
    };

    const hasWebGPU = typeof navigator !== 'undefined' && 'gpu' in navigator;
    let instance: any;
    try {
      instance = await pipeline('automatic-speech-recognition', modelId, {
        device: hasWebGPU ? 'webgpu' : 'wasm',
        progress_callback: handleProgress,
      });
    } catch {
      instance = await pipeline('automatic-speech-recognition', modelId, {
        device: 'wasm',
        progress_callback: handleProgress,
      });
    }
    pipelineCache.set(modelId, instance);
    return instance;
  })().finally(() => {
    pipelineLoadPromises.delete(modelId);
  });

  pipelineLoadPromises.set(modelId, loadPromise);
  return loadPromise;
}

export async function transcribeAudioBlob(
  blob: Blob,
  options: {
    inputName?: string;
    model?: WhisperModelId;
    language?: WhisperLanguage;
    signal?: AbortSignal;
    onProgress?: (msg: string, info?: TranscribeProgressInfo) => void;
  } = {}
): Promise<TranscriptionOutput> {
  const modelId: WhisperModelId = options.model ?? 'Xenova/whisper-tiny';
  const language: WhisperLanguage = options.language ?? 'auto';
  const signal = options.signal;

  let maxPct = 0;
  const emit = (phase: TranscribeProgressInfo['phase'], rawPct: number, label: string) => {
    const pct = Math.max(maxPct, Math.min(100, Math.round(rawPct)));
    maxPct = pct;
    options.onProgress?.(`${label} (${pct}%)`, { label, pct, phase });
  };

  const checkAbort = () => {
    if (signal?.aborted) {
      throw new DOMException('Transcription cancelled by user.', 'AbortError');
    }
  };

  checkAbort();
  emit('decode', 3, 'Preparing audio (16 kHz mono)...');
  const pcm = await decodeAudioForWhisper(blob, options.inputName);
  emit('decode', 10, 'Preparing audio (16 kHz mono)...');
  checkAbort();

  const alreadyCached = pipelineCache.has(modelId);
  if (alreadyCached) {
    emit('download', 80, `Loaded cached ${modelId.split('/')[1]}`);
  } else {
    emit('download', 12, 'Downloading local Whisper model (first time only)...');
  }

  const transcriber = await getWhisperPipeline(modelId, (loaded, total, frac) => {
    if (signal?.aborted) return;
    if (alreadyCached) return;
    const mappedPct = 12 + frac * 68;
    const mbInfo =
      total > 1024 * 1024
        ? ` ${(loaded / (1024 * 1024)).toFixed(1)} / ${(total / (1024 * 1024)).toFixed(1)} MB`
        : '';
    emit('download', mappedPct, `Downloading local Whisper model (first time only)...${mbInfo}`);
  });

  checkAbort();
  const durationSec = Math.max(1, pcm.length / 16000);
  const chunkLen = 30;
  const strideLen = 5;
  const estWindows = Math.max(1, Math.ceil(durationSec / (chunkLen - strideLen)));
  let seenChunks = 0;

  emit('transcribe', 81, 'Transcribing speech locally...');

  const txOpts: Record<string, unknown> = {
    chunk_length_s: chunkLen,
    stride_length_s: strideLen,
    return_timestamps: true,
    no_repeat_ngram_size: 3,
    task: 'transcribe',
    chunk_callback: () => {
      if (signal?.aborted) return;
      seenChunks++;
      const frac = Math.min(1, seenChunks / estWindows);
      emit('transcribe', 81 + frac * 17, 'Transcribing speech locally...');
    },
  };
  if (language !== 'auto') {
    txOpts.language = WHISPER_LANG_MAP[language];
  }

  const result = await transcriber(pcm, txOpts);
  checkAbort();

  const rawChunks: Array<{ text: string; timestamp: [number, number | null] }> =
    Array.isArray(result?.chunks) ? result.chunks : [];

  const chunks: TranscriptChunk[] =
    rawChunks.length > 0
      ? rawChunks
          .map((c, idx) => ({
            start: c.timestamp?.[0] ?? idx * 3,
            end: c.timestamp?.[1] ?? (c.timestamp?.[0] ?? idx * 3) + 3,
            text: (c.text || '').trim(),
          }))
          .filter((c) => c.text.length > 0)
      : [
          {
            start: 0,
            end: durationSec,
            text: String(result?.text || '').trim(),
          },
        ];

  const fullText = (result?.text || chunks.map((c) => c.text).join(' ')).trim();

  const srt = chunks
    .map(
      (c, i) =>
        `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}`
    )
    .join('\n\n');

  const vtt = `WEBVTT\n\n${chunks
    .map((c) => `${formatVttTime(c.start)} --> ${formatVttTime(c.end)}\n${c.text}`)
    .join('\n\n')}`;

  emit('done', 100, 'Done!');
  return { text: fullText, srt, vtt, chunks };
}
