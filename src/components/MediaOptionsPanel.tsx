import React from 'react';
import type { MediaFormat } from '../engines/mediaEngine';
import { getCachedHelperHealth } from '../services/engineAdapter';

export interface MediaAdvancedOptions {
  bitrate: string;
  sampleRate: number;
  channels: 0 | 1 | 2;
  gifFps: number;
  gifWidth: number;
  gifLoop: number;
  gifPalette: boolean;
  useGpu: boolean;
}

interface MediaOptionsPanelProps {
  mediaFormat: MediaFormat;
  isVideo: boolean;
  options: MediaAdvancedOptions;
  onChange: (next: MediaAdvancedOptions) => void;
}

export const MediaOptionsPanel: React.FC<MediaOptionsPanelProps> = ({
  mediaFormat,
  isVideo,
  options,
  onChange,
}) => {
  const health = getCachedHelperHealth();
  const hasGpu = Boolean(
    health?.ffmpegAvailable && (health.gpuEncoders?.nvenc || health.gpuEncoders?.videotoolbox)
  );
  const gpuName = health?.gpuEncoders?.nvenc
    ? 'NVENC'
    : health?.gpuEncoders?.videotoolbox
      ? 'VideoToolbox'
      : '';
  const isAudioOut = ['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a', 'opus'].includes(mediaFormat);
  const isGif = mediaFormat === 'gif';

  return (
    <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-outline-subtle text-on-surface">
      {isGif && (
        <>
          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            FPS
            <select
              value={options.gifFps}
              onChange={(e) => onChange({ ...options, gifFps: Number(e.target.value) })}
              aria-label="GIF FPS"
              className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 text-[11px]"
            >
              {[8, 10, 12, 15, 20, 24].map((f) => (
                <option key={f} value={f}>{f}</option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            Width
            <select
              value={options.gifWidth}
              onChange={(e) => onChange({ ...options, gifWidth: Number(e.target.value) })}
              aria-label="GIF width"
              className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 text-[11px]"
            >
              {[320, 480, 512, 640, 800].map((w) => (
                <option key={w} value={w}>{w}px</option>
              ))}
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            Loop
            <select
              value={options.gifLoop}
              onChange={(e) => onChange({ ...options, gifLoop: Number(e.target.value) })}
              aria-label="GIF loop mode"
              className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 text-[11px]"
            >
              <option value={0}>Forever</option>
              <option value={1}>Once</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 font-label text-[11px]">
            <input
              type="checkbox"
              checked={options.gifPalette}
              onChange={(e) => onChange({ ...options, gifPalette: e.target.checked })}
              className="rounded text-primary"
            />
            High-Color Palette
          </label>
        </>
      )}

      {isAudioOut && (
        <>
          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            Bitrate
            <select
              value={options.bitrate}
              onChange={(e) => onChange({ ...options, bitrate: e.target.value })}
              aria-label="Audio bitrate"
              className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 text-[11px]"
            >
              <option value="">Auto</option>
              <option value="64k">64 kbps</option>
              <option value="128k">128 kbps</option>
              <option value="192k">192 kbps</option>
              <option value="256k">256 kbps</option>
              <option value="320k">320 kbps</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            Rate
            <select
              value={options.sampleRate}
              onChange={(e) => onChange({ ...options, sampleRate: Number(e.target.value) })}
              aria-label="Sample rate"
              className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 text-[11px]"
            >
              <option value={0}>Auto</option>
              <option value={16000}>16 kHz</option>
              <option value={44100}>44.1 kHz</option>
              <option value={48000}>48 kHz</option>
            </select>
          </label>
          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            Ch
            <select
              value={options.channels}
              onChange={(e) => onChange({ ...options, channels: Number(e.target.value) as 0 | 1 | 2 })}
              aria-label="Audio channels"
              className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 text-[11px]"
            >
              <option value={0}>Auto</option>
              <option value={1}>Mono</option>
              <option value={2}>Stereo</option>
            </select>
          </label>
        </>
      )}

      {isVideo && !isAudioOut && !isGif && hasGpu && (
        <label
          className="inline-flex items-center gap-1.5 font-label text-[11px] px-2.5 py-1 rounded-full bg-mint-tint/70 border border-mint-green/35 text-on-mint-tint cursor-pointer"
          title={`Uses native helper GPU encoding (${gpuName}) with automatic CPU libx264 fallback`}
        >
          <input
            type="checkbox"
            checked={options.useGpu}
            onChange={(e) => onChange({ ...options, useGpu: e.target.checked })}
            className="rounded text-mint-green"
          />
          GPU ({gpuName})
        </label>
      )}
    </div>
  );
};
