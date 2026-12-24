import React, { useRef, useState } from 'react';
import { MONETIZATION_CONFIG } from '../config/monetization';
import type { SeoRouteConfig } from '../config/seoRoutes';

interface DropZoneProps {
  seoConfig: SeoRouteConfig;
  helperOnline: boolean;
  onFilesSelected: (files: File[]) => void;
  onPasteClick: () => void;
  onGrabUrl: (url: string, opts?: { audioOnly?: boolean; cookiesFromBrowser?: string }) => void;
  onCancelGrab?: () => void;
  onOpenQrModal: () => void;
  onOpenRecordModal: () => void;
  onTrySample: (kind: 'photo' | 'audio' | 'pdf') => void;
  isGrabbing?: boolean;
  grabError?: { message: string; hint?: string } | null;
}

export const DropZone: React.FC<DropZoneProps> = ({
  seoConfig,
  helperOnline,
  onFilesSelected,
  onPasteClick,
  onGrabUrl,
  onCancelGrab,
  onOpenQrModal,
  onOpenRecordModal,
  onTrySample,
  isGrabbing = false,
  grabError = null,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [urlValue, setUrlValue] = useState('');
  const [audioOnly, setAudioOnly] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) onFilesSelected(files);
  };

  const handleSubmitUrl = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = urlValue.trim();
    if (!trimmed) {
      setUrlError('Paste a valid http:// or https:// link first.');
      return;
    }
    if (!/^https?:\/\/\S+$/i.test(trimmed)) {
      setUrlError('URL must start with http:// or https://');
      return;
    }
    setUrlError(null);
    onGrabUrl(trimmed, { audioOnly });
  };

  return (
    <div className="relative w-full max-w-5xl mx-auto">
      {/* Playful Floating Color-Coded Media Badges */}
      <div className="flex flex-wrap items-center justify-center gap-3 mb-gutter-lg">
        <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-coral-tint text-on-coral-tint border border-coral-tangerine/30 shadow-sm">
          <span className="w-2.5 h-2.5 rounded-full bg-coral-tangerine" aria-hidden="true" />
          <span className="font-mono text-mono-sm">IMG • HEIC / WEBP</span>
        </span>
        <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-violet-tint text-on-violet-tint border border-electric-violet/30 shadow-sm">
          <span className="w-2.5 h-2.5 rounded-full bg-electric-violet" aria-hidden="true" />
          <span className="font-mono text-mono-sm">VIDEO • MP4 / MOV</span>
        </span>
        <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/30 shadow-sm">
          <span className="w-2.5 h-2.5 rounded-full bg-mint-green" aria-hidden="true" />
          <span className="font-mono text-mono-sm">AUDIO • MP3 / WAV</span>
        </span>
        <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/30 shadow-sm">
          <span className="w-2.5 h-2.5 rounded-full bg-sunny-amber" aria-hidden="true" />
          <span className="font-mono text-mono-sm">DOCS • PDF / OCR</span>
        </span>
        <span className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/30 shadow-sm">
          <span className="w-2.5 h-2.5 rounded-full bg-sky-cobalt" aria-hidden="true" />
          <span className="font-mono text-mono-sm">LINKS • REEL / QR</span>
        </span>
      </div>

      {/* Frosted Glass Drop Canvas Card */}
      <section
        aria-label="Interactive file drop zone"
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`bg-surface-card/85 backdrop-blur-md border-2 border-dashed rounded-xl p-8 md:p-12 shadow-[0_20px_48px_-12px_rgba(17,24,39,0.08)] flex flex-col items-center text-center gap-gutter-lg transition-all duration-state-change ${
          isDragOver
            ? 'border-coral-tangerine bg-coral-tint/20 scale-[1.01]'
            : 'border-outline'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          multiple
          className="sr-only"
          aria-label="Choose files to drop into PopDrop"
          onChange={(e) => {
            const files = e.target.files ? Array.from(e.target.files) : [];
            if (files.length > 0) onFilesSelected(files);
            e.target.value = '';
          }}
        />

        {/* Tactile Drop Target Icon */}
        <button
          type="button"
          onClick={() => inputRef.current?.click()}
          aria-label="Browse files"
          className="w-20 h-20 rounded-xl bg-coral-tint border border-coral-tangerine/30 flex items-center justify-center shadow-sm hover:scale-105 active:scale-95 transition-transform focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <span className="material-symbols-outlined text-display-lg text-primary" aria-hidden="true">
            cloud_upload
          </span>
        </button>

        <div className="max-w-lg flex flex-col gap-gutter-sm">
          {seoConfig.path !== '/' && (
            <span className="self-center px-3 py-1 rounded-full bg-coral-tint text-on-coral-tint font-mono text-mono-sm">
              {seoConfig.badge}
            </span>
          )}
          <h1 className="font-display text-display-lg-mobile md:text-display-lg text-on-surface text-balance">
            {seoConfig.headline}
          </h1>
          <p className="font-body text-body-lg text-on-surface-variant text-pretty">
            {seoConfig.subheadline}
          </p>
        </div>

        {/* Primary Pill Actions */}
        <div className="flex flex-wrap items-center justify-center gap-gutter-md">
          <button
            type="button"
            onClick={onPasteClick}
            className="inline-flex items-center justify-center gap-2.5 px-7 py-3.5 rounded-full bg-primary text-on-primary shadow-md hover:opacity-90 active:scale-95 transition-transform duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              content_paste
            </span>
            <span className="font-label text-label-lg">Paste Link or File (Ctrl+V)</span>
          </button>

          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-full bg-surface-card text-on-surface border border-outline-subtle shadow-sm hover:bg-surface-muted active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              folder_open
            </span>
            <span className="font-label text-label-lg">Browse Files</span>
          </button>

          <button
            type="button"
            onClick={onOpenRecordModal}
            className="inline-flex items-center justify-center gap-2 px-5 py-3.5 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/35 shadow-sm hover:opacity-90 active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-mint-green"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              mic
            </span>
            <span className="font-label text-label-lg">Record</span>
          </button>
        </div>

        {/* URL Input Bar for Web Media / Reel Downloads & QR Scanning */}
        <form noValidate className="w-full max-w-xl mt-2" onSubmit={handleSubmitUrl}>
          <label htmlFor="media-url-input" className="sr-only">
            Paste a URL for web media download or QR scan
          </label>
          <div className="flex items-center gap-2 p-1.5 pl-4 rounded-full bg-surface border border-outline-subtle shadow-sm focus-within:border-sky-cobalt focus-within:ring-2 focus-within:ring-sky-cobalt/20">
            <span className="material-symbols-outlined text-title-lg text-sky-cobalt" aria-hidden="true">
              link
            </span>
            <input
              id="media-url-input"
              type="url"
              value={urlValue}
              onChange={(e) => setUrlValue(e.target.value)}
              placeholder="Paste Reel, YouTube, or image URL to grab or scan QR..."
              className="flex-1 bg-transparent border-none text-body-md text-on-surface placeholder:text-on-surface-variant focus:ring-0 p-0"
            />
            <button
              type="button"
              onClick={() => setAudioOnly((v) => !v)}
              aria-pressed={audioOnly}
              title="Extract MP3 audio only from video links"
              className={`px-2.5 py-1.5 rounded-full font-mono text-[10px] border transition-colors ${
                audioOnly
                  ? 'bg-mint-tint text-on-mint-tint border-mint-green/40'
                  : 'bg-surface-muted text-on-surface-variant border-outline-subtle hover:text-on-surface'
              }`}
            >
              MP3
            </button>
            <button
              type="button"
              onClick={onOpenQrModal}
              aria-label="Scan or generate QR code"
              title="QR Scanner & Generator"
              className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-cobalt-tint text-on-cobalt-tint hover:opacity-85 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-cobalt"
            >
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                qr_code_scanner
              </span>
            </button>
            {isGrabbing ? (
              <button
                type="button"
                onClick={onCancelGrab}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full bg-coral-tint border border-coral-tangerine/40 text-on-coral-tint hover:opacity-85 transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-coral-tangerine"
              >
                <span className="w-3.5 h-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" aria-hidden="true" />
                <span className="font-label text-label-md">Cancel</span>
              </button>
            ) : (
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-surface-card border border-outline-subtle text-on-surface hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-cobalt"
              >
                <span className="font-label text-label-md">Grab</span>
              </button>
            )}
          </div>
          {(urlError || grabError) && (
            <div role="alert" className="mt-2 px-3.5 py-2 rounded-lg bg-error/10 border border-error/25 text-center">
              <p className="font-body text-label-sm text-error">
                {urlError || grabError?.message}
              </p>
              {!urlError && grabError?.hint && (
                <p className="font-mono text-[11px] text-on-surface-variant mt-0.5">
                  {grabError.hint}
                </p>
              )}
            </div>
          )}
        </form>

        {/* Offline Desktop Helper Notice for Web Media Grabber */}
        {!helperOnline && (
          <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-muted border border-outline-subtle text-on-surface-variant">
            <span className="w-2 h-2 rounded-full bg-sunny-amber" aria-hidden="true" />
            <span className="font-mono text-[11px]">
              Desktop Helper Not Running — Run <code className="text-on-surface">npm run server</code> locally for video grabs
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText('npm run server').catch(() => {});
                setCopiedCmd(true);
                setTimeout(() => setCopiedCmd(false), 1500);
              }}
              className="px-2 py-0.5 rounded-full bg-surface-card border border-outline-subtle font-label text-[11px] text-on-surface hover:bg-coral-tint"
            >
              {copiedCmd ? 'Copied!' : 'Copy'}
            </button>
          </div>
        )}

        {/* 1-Click Demo Pills */}
        <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
          <span className="font-label text-label-sm text-on-surface-variant mr-1">
            No file handy?
          </span>
          <button
            type="button"
            onClick={() => onTrySample('photo')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-coral-tint text-on-coral-tint border border-coral-tangerine/30 font-label text-label-sm hover:opacity-85 transition-opacity"
          >
            <span className="w-2 h-2 rounded-full bg-coral-tangerine" aria-hidden="true" />
            Try Sample Photo
          </button>
          <button
            type="button"
            onClick={() => onTrySample('audio')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/30 font-label text-label-sm hover:opacity-85 transition-opacity"
          >
            <span className="w-2 h-2 rounded-full bg-mint-green" aria-hidden="true" />
            Try Sample Audio
          </button>
          <button
            type="button"
            onClick={() => onTrySample('pdf')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/30 font-label text-label-sm hover:opacity-85 transition-opacity"
          >
            <span className="w-2 h-2 rounded-full bg-sunny-amber" aria-hidden="true" />
            Try Sample PDF
          </button>
        </div>

        {/* Non-Intrusive Sponsor Slot */}
        {MONETIZATION_CONFIG.enableSponsorSlot && (
          <a
            href={MONETIZATION_CONFIG.sponsor.url}
            target="_blank"
            rel="noreferrer"
            className="self-end mt-1 inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface/80 border border-outline-subtle hover:border-coral-tangerine/50 transition-colors text-left"
          >
            <span className="px-2 py-0.5 rounded-full bg-surface-muted font-mono text-[10px] uppercase text-on-surface-variant">
              {MONETIZATION_CONFIG.sponsor.badge}
            </span>
            <span className="font-body text-[12px] text-on-surface-variant">
              {MONETIZATION_CONFIG.sponsor.text}
            </span>
          </a>
        )}
      </section>
    </div>
  );
};
