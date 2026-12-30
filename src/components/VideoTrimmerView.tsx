import React, { useEffect, useRef, useState } from 'react';
import type { PopFile, ProcessedResult } from '../types/popdrop';
import { formatBytes } from '../engines/fileClassifier';
import { extractAudioPeaks, transcodeOrTrimMedia } from '../engines/mediaEngine';
import { getCachedHelperHealth } from '../services/engineAdapter';

interface VideoTrimmerViewProps {
  file: PopFile | null;
  helperOnline: boolean;
  onSelectVideoFile: (file: File) => void;
  onResultReady: (res: ProcessedResult) => void;
  onOpenHelperSetup?: (reason?: string) => void;
  onBackHome: () => void;
}

function formatTimecodeMs(sec: number): string {
  const s = Math.max(0, Number.isFinite(sec) ? sec : 0);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const wholeS = Math.floor(rem);
  const ms = Math.round((rem - wholeS) * 1000);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(wholeS).padStart(2, '0')}.${String(ms).padStart(3, '0')}`;
}

function parseTimecodeMs(str: string, fallback: number): number {
  const clean = str.trim();
  const parts = clean.split(':').map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return fallback;
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 1) return parts[0];
  return fallback;
}

export const VideoTrimmerView: React.FC<VideoTrimmerViewProps> = ({
  file,
  helperOnline,
  onSelectVideoFile,
  onResultReady,
  onOpenHelperSetup,
  onBackHome,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef<'in' | 'out' | 'playhead' | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const [duration, setDuration] = useState(file?.duration || 10);
  const [trimIn, setTrimIn] = useState(0);
  const [trimOut, setTrimOut] = useState(file?.duration || 10);
  const [inInput, setInInput] = useState('00:00:00.000');
  const [outInput, setOutInput] = useState(formatTimecodeMs(file?.duration || 10));
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [loopSelection, setLoopSelection] = useState(true);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [useGpu, setUseGpu] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [activeEngineLabel, setActiveEngineLabel] = useState('Browser Local (WASM)');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const health = getCachedHelperHealth();
  const hasNativeFfmpeg = Boolean(helperOnline && health?.ffmpegAvailable);
  const hasGpu = Boolean(
    hasNativeFfmpeg && (health?.gpuEncoders?.nvenc || health?.gpuEncoders?.videotoolbox)
  );

  // Sync text inputs when handles move
  useEffect(() => {
    setInInput(formatTimecodeMs(trimIn));
  }, [trimIn]);
  useEffect(() => {
    setOutInput(formatTimecodeMs(trimOut));
  }, [trimOut]);

  // Extract audio waveform + filmstrip thumbnails when video changes
  useEffect(() => {
    if (!file) return;
    setErrorMsg(null);
    setThumbs([]);
    extractAudioPeaks(file.blob, 64).then(setPeaks).catch(() => {});

    let cancelled = false;
    const captureFilmstrip = async () => {
      try {
        const probe = document.createElement('video');
        probe.src = file.url;
        probe.muted = true;
        probe.playsInline = true;
        probe.crossOrigin = 'anonymous';
        await new Promise<void>((res, rej) => {
          probe.onloadedmetadata = () => res();
          probe.onerror = () => rej(new Error('metadata'));
        });
        const dur = probe.duration;
        if (!Number.isFinite(dur) || dur <= 0) return;
        const count = 8;
        const canvas = document.createElement('canvas');
        canvas.width = 128;
        canvas.height = 72;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        const shots: string[] = [];
        for (let i = 0; i < count; i++) {
          if (cancelled) return;
          probe.currentTime = Math.min(dur - 0.05, ((i + 0.5) / count) * dur);
          await new Promise<void>((res) => {
            const done = () => res();
            probe.addEventListener('seeked', done, { once: true });
            setTimeout(done, 450);
          });
          ctx.drawImage(probe, 0, 0, canvas.width, canvas.height);
          shots.push(canvas.toDataURL('image/jpeg', 0.65));
        }
        if (!cancelled) setThumbs(shots);
      } catch {
        // Ignore if browser codec cannot seek thumbnails
      }
    };
    captureFilmstrip();
    return () => {
      cancelled = true;
    };
  }, [file]);

  // Keyboard shortcuts matching src/config/shortcuts.ts (Space, I, O, ArrowLeft/Right, Shift+Arrows)
  useEffect(() => {
    if (!file) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag && ['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) return;
      const v = videoRef.current;
      if (!v) return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (v.paused) {
          if (loopSelection && (v.currentTime < trimIn || v.currentTime >= trimOut)) {
            v.currentTime = trimIn;
          }
          v.play().catch(() => {});
        } else {
          v.pause();
        }
      } else if (e.key.toLowerCase() === 'i') {
        e.preventDefault();
        setTrimIn(Math.max(0, Math.min(v.currentTime, trimOut - 0.1)));
      } else if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        setTrimOut(Math.min(duration, Math.max(v.currentTime, trimIn + 0.1)));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1;
        v.currentTime = Math.max(0, v.currentTime - step);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        const step = e.shiftKey ? 5 : 1;
        v.currentTime = Math.min(duration, v.currentTime + step);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [duration, file, loopSelection, trimIn, trimOut]);

  // Pointer dragging for In/Out handles & playhead
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current || !trackRef.current) return;
      const rect = trackRef.current.getBoundingClientRect();
      const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const sec = frac * duration;
      if (draggingRef.current === 'in') {
        setTrimIn(Math.min(sec, trimOut - 0.1));
      } else if (draggingRef.current === 'out') {
        setTrimOut(Math.max(sec, trimIn + 0.1));
      } else if (draggingRef.current === 'playhead' && videoRef.current) {
        videoRef.current.currentTime = sec;
        setCurrentTime(sec);
      }
    };
    const onUp = () => {
      draggingRef.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [duration, trimIn, trimOut]);

  const runExport = async (mode: 'lossless' | 'reencode' | 'gif' | 'audio') => {
    if (!file) return;
    setErrorMsg(null);
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setIsExporting(true);
    setProgressText(
      mode === 'lossless'
        ? 'Running Fast Lossless Trim...'
        : mode === 'gif'
          ? 'Encoding animated GIF...'
          : mode === 'audio'
            ? 'Extracting MP3 audio...'
            : 'Frame-accurate trimming...'
    );

    const targetFmt = mode === 'gif' ? 'gif' : mode === 'audio' ? 'mp3' : 'mp4';
    try {
      const outBlob = await transcodeOrTrimMedia(file.blob, file.name, {
        format: targetFmt,
        startSec: trimIn,
        endSec: trimOut,
        losslessCopy: mode === 'lossless',
        useGpu: mode === 'reencode' && useGpu && hasGpu,
        gifFps: mode === 'gif' ? 12 : undefined,
        gifPalette: mode === 'gif' ? true : undefined,
        maxWidth: mode === 'gif' ? 480 : undefined,
        signal: ctrl.signal,
        onEngineSelected: (label) => setActiveEngineLabel(label),
        onProgress: (pct) => setProgressText(`${targetFmt.toUpperCase()} (${pct}%)`),
      });
      const base = file.name.replace(/\.[^/.]+$/, '');
      const suffix = mode === 'lossless' ? 'fast-trim' : mode === 'gif' ? 'clip' : mode === 'audio' ? 'audio' : 'trim';
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-${suffix}.${targetFmt}`,
        outputFormat: targetFmt.toUpperCase(),
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: mode === 'audio' ? 'audio' : mode === 'gif' ? 'image' : 'video',
        summary: `${formatTimecodeMs(trimIn)} → ${formatTimecodeMs(trimOut)} • ${
          mode === 'lossless' ? 'Fast Lossless (-c copy)' : mode === 'gif' ? 'GIF Clip' : mode === 'audio' ? 'Extracted MP3' : 'Re-encoded MP4'
        }`,
        createdAt: Date.now(),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setErrorMsg('Export cancelled.');
      } else {
        const msg = String(err);
        if (
          mode === 'reencode' &&
          !hasNativeFfmpeg &&
          /failed to fetch|networkerror|offline|importScripts|core\.wasm/i.test(msg)
        ) {
          setErrorMsg(
            'Browser-only FFmpeg WASM is not cached offline yet. Connect to the internet once or run `node server/index.mjs` locally for native trimming.'
          );
        } else {
          setErrorMsg(msg);
        }
      }
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null;
      setIsExporting(false);
    }
  };

  if (!file || (file.category !== 'video' && file.category !== 'audio')) {
    return (
      <section className="w-full max-w-3xl mx-auto rounded-2xl bg-surface-card/90 backdrop-blur-md border border-outline-subtle p-8 shadow-lg text-center flex flex-col items-center gap-4">
        <span className="w-16 h-16 rounded-2xl bg-violet-tint text-on-violet-tint flex items-center justify-center">
          <span className="material-symbols-outlined text-4xl">content_cut</span>
        </span>
        <h1 className="font-headline text-display-sm text-on-surface">Video &amp; Audio Trimmer</h1>
        <p className="font-body text-body-lg text-on-surface-variant max-w-md">
          Filmstrip scrubber, audio waveform, exact In/Out timecodes, lossless stream-copy trim, GIF clip export &amp; MP3 extraction. 100% private.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <label className="cursor-pointer px-6 py-3 rounded-full bg-primary text-on-primary font-label text-label-lg hover:opacity-90">
            Choose Video / Audio
            <input
              type="file"
              accept="video/*,audio/*"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onSelectVideoFile(f);
                e.target.value = '';
              }}
            />
          </label>
          <button
            type="button"
            onClick={onBackHome}
            className="px-5 py-3 rounded-full bg-surface-muted text-on-surface font-label text-label-md"
          >
            Back to Drop Zone
          </button>
        </div>
      </section>
    );
  }

  const selDur = Math.max(0, trimOut - trimIn);

  return (
    <section
      aria-label="Dedicated Video Trimmer"
      className="w-full max-w-5xl mx-auto rounded-2xl bg-surface-card/92 backdrop-blur-md border border-outline-subtle p-5 md:p-6 shadow-xl flex flex-col gap-5"
    >
      {/* Top Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBackHome}
            className="w-9 h-9 rounded-full bg-surface-muted hover:bg-outline-subtle flex items-center justify-center text-on-surface shrink-0"
            aria-label="Back to home"
          >
            <span className="material-symbols-outlined">arrow_back</span>
          </button>
          <div className="min-w-0">
            <h1 className="font-headline text-title-lg text-on-surface truncate">{file.name}</h1>
            <p className="font-mono text-[11px] text-on-surface-variant">
              {formatBytes(file.size)} • Engine: {activeEngineLabel}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="px-3 py-1 rounded-full bg-violet-tint text-on-violet-tint font-mono text-mono-sm tabular-nums">
            Selected: {selDur.toFixed(2)}s
          </span>
          <label className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-muted font-label text-[11px] text-on-surface cursor-pointer">
            <input
              type="checkbox"
              checked={loopSelection}
              onChange={(e) => setLoopSelection(e.target.checked)}
              className="rounded text-electric-violet"
            />
            Loop Selection
          </label>
        </div>
      </div>

      {/* Preview Player */}
      <div className="rounded-xl overflow-hidden bg-black border border-outline-subtle flex items-center justify-center">
        {file.category === 'video' ? (
          <video
            ref={videoRef}
            src={file.url}
            controls
            playsInline
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) {
                setDuration(d);
                setTrimIn(0);
                setTrimOut(d);
              }
            }}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={(e) => {
              const t = e.currentTarget.currentTime;
              setCurrentTime(t);
              if (loopSelection && !e.currentTarget.paused && t >= trimOut) {
                e.currentTarget.currentTime = trimIn;
              }
            }}
            className="w-full max-h-[380px] object-contain"
          />
        ) : (
          <audio
            ref={videoRef as React.RefObject<HTMLAudioElement>}
            src={file.url}
            controls
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) {
                setDuration(d);
                setTrimIn(0);
                setTrimOut(d);
              }
            }}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            className="w-full p-6"
          />
        )}
      </div>

      {/* Visual Filmstrip + Waveform Timeline */}
      <div className="flex flex-col gap-2">
        <div
          ref={trackRef}
          onPointerDown={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            const sec = frac * duration;
            draggingRef.current = 'playhead';
            if (videoRef.current) videoRef.current.currentTime = sec;
            setCurrentTime(sec);
          }}
          className="relative h-20 rounded-xl bg-surface-muted border border-outline-subtle overflow-hidden select-none cursor-pointer"
        >
          {/* Filmstrip Thumbnails */}
          {thumbs.length > 0 && (
            <div className="absolute inset-0 flex">
              {thumbs.map((src, i) => (
                <img
                  key={i}
                  src={src}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="flex-1 h-full object-cover opacity-75 pointer-events-none"
                />
              ))}
            </div>
          )}

          {/* Audio Waveform Overlay */}
          <div className="absolute inset-0 flex items-end justify-between px-1 pb-1 gap-0.5 pointer-events-none opacity-80">
            {(peaks.length ? peaks : Array.from({ length: 48 }, () => 0.35)).map((p, idx) => (
              <span
                key={idx}
                className="flex-1 rounded-full bg-electric-violet/70"
                style={{ height: `${Math.max(10, Math.round(p * 65))}%` }}
              />
            ))}
          </div>

          {/* Active In/Out Selection Window */}
          <div
            style={{
              left: `${(trimIn / Math.max(0.1, duration)) * 100}%`,
              right: `${100 - (trimOut / Math.max(0.1, duration)) * 100}%`,
            }}
            className="absolute inset-y-0 border-2 border-electric-violet bg-electric-violet/15 flex items-center justify-between pointer-events-none"
          >
            <button
              type="button"
              aria-label="Trim In handle"
              onPointerDown={(e) => {
                e.stopPropagation();
                draggingRef.current = 'in';
              }}
              className="pointer-events-auto w-3.5 h-full -ml-1.5 bg-electric-violet rounded-l-md cursor-ew-resize flex items-center justify-center text-white text-[10px] font-bold shadow-lg"
            >
              ‹
            </button>
            <button
              type="button"
              aria-label="Trim Out handle"
              onPointerDown={(e) => {
                e.stopPropagation();
                draggingRef.current = 'out';
              }}
              className="pointer-events-auto w-3.5 h-full -mr-1.5 bg-electric-violet rounded-r-md cursor-ew-resize flex items-center justify-center text-white text-[10px] font-bold shadow-lg"
            >
              ›
            </button>
          </div>

          {/* Playhead */}
          <div
            style={{ left: `${(currentTime / Math.max(0.1, duration)) * 100}%` }}
            className="absolute inset-y-0 w-0.5 bg-coral-tangerine shadow-[0_0_8px_#FF6B4A] pointer-events-none"
          />
        </div>

        {/* Exact HH:MM:SS.mmm Timecodes */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-on-surface">
          <div className="flex flex-wrap items-center gap-2 font-mono text-mono-sm">
            <label className="inline-flex items-center gap-1.5">
              In
              <input
                type="text"
                value={inInput}
                onChange={(e) => setInInput(e.target.value)}
                onBlur={() => setTrimIn(Math.max(0, Math.min(parseTimecodeMs(inInput, trimIn), trimOut - 0.1)))}
                aria-label="In timecode"
                className="w-28 rounded-full bg-surface border border-outline-subtle px-2.5 py-1 text-[11px] tabular-nums"
              />
            </label>
            <label className="inline-flex items-center gap-1.5">
              Out
              <input
                type="text"
                value={outInput}
                onChange={(e) => setOutInput(e.target.value)}
                onBlur={() => setTrimOut(Math.min(duration, Math.max(parseTimecodeMs(outInput, trimOut), trimIn + 0.1)))}
                aria-label="Out timecode"
                className="w-28 rounded-full bg-surface border border-outline-subtle px-2.5 py-1 text-[11px] tabular-nums"
              />
            </label>
            <span className="text-[11px] text-on-surface-variant hidden sm:inline">
              Space play • I/O mark • ←/→ 1s • Shift+←/→ 5s
            </span>
          </div>
          <span className="font-mono text-[11px] text-on-surface-variant tabular-nums">
            {isPlaying ? 'Playing' : 'Paused'} • {formatTimecodeMs(currentTime)}
          </span>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-lg bg-error/10 border border-error/30 px-4 py-2 text-error font-body text-sm">
          {errorMsg}
        </div>
      )}

      {/* Export Controls */}
      <div className="flex flex-wrap items-center gap-2.5 pt-3 border-t border-outline-subtle">
        <button
          type="button"
          disabled={isExporting || !hasNativeFfmpeg}
          onClick={() => runExport('lossless')}
          title={
            hasNativeFfmpeg
              ? 'Instant stream-copy (-c copy) via local ffmpeg helper'
              : 'Requires local helper (npm run server) with ffmpeg installed'
          }
          className="px-4 py-2 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/40 font-label text-label-md hover:opacity-85 disabled:opacity-45"
        >
          Fast Lossless Trim
        </button>
        {!hasNativeFfmpeg && onOpenHelperSetup && (
          <button
            type="button"
            onClick={() => onOpenHelperSetup('Connect your local helper with ffmpeg for instant lossless (-c copy) video trims.')}
            className="px-3 py-1.5 rounded-full bg-surface-muted border border-outline-subtle text-on-surface-variant font-label text-[11px] hover:text-on-surface"
          >
            Enable Lossless Trim
          </button>
        )}

        <button
          type="button"
          disabled={isExporting}
          onClick={() => runExport('reencode')}
          className="px-4 py-2 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
        >
          Frame-Accurate Export
        </button>

        <button
          type="button"
          disabled={isExporting}
          onClick={() => runExport('gif')}
          className="px-4 py-2 rounded-full bg-coral-tint text-on-coral-tint border border-coral-tangerine/35 font-label text-label-md hover:opacity-85 disabled:opacity-50"
        >
          Export as GIF
        </button>

        <button
          type="button"
          disabled={isExporting}
          onClick={() => runExport('audio')}
          className="px-4 py-2 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/35 font-label text-label-md hover:opacity-85 disabled:opacity-50"
        >
          Extract Audio (MP3)
        </button>

        {hasGpu && (
          <label className="inline-flex items-center gap-1.5 font-label text-[11px] text-on-surface ml-1">
            <input
              type="checkbox"
              checked={useGpu}
              onChange={(e) => setUseGpu(e.target.checked)}
              className="rounded text-mint-green"
            />
            GPU
          </label>
        )}

        {isExporting && (
          <div className="ml-auto flex items-center gap-2 font-mono text-[11px] text-on-surface-variant">
            <span>{progressText}</span>
            <button
              type="button"
              onClick={() => abortRef.current?.abort()}
              className="px-2.5 py-1 rounded-full bg-error/15 text-error font-label"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
