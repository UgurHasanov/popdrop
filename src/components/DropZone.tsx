import React, { useEffect, useMemo, useRef, useState } from 'react';
import { MONETIZATION_CONFIG } from '../config/monetization';
import type { SeoRouteConfig } from '../config/seoRoutes';
import { formatShortcut } from '../config/shortcuts';
import { HELPER_BASE_URL } from '../services/engineAdapter';
import {
  getEngineBadgeLabel,
  getPinnedToolIds,
  getToolUsage,
  recordToolUse,
  togglePinTool,
  TOOL_CATALOG,
  type CatalogTool,
  type ToolCategory,
} from '../config/toolCatalog';

export interface GrabOptions {
  audioOnly?: boolean;
  quality?: 'best' | '1080' | '720' | 'mp3' | 'm4a';
  subtitles?: boolean;
  cookiesFromBrowser?: string;
}

interface InspectMetadata {
  url: string;
  title: string;
  thumbnail: string | null;
  duration: number | null;
  uploader: string | null;
  extractor: string | null;
  availableHeights: number[];
  subtitlesAvailable: boolean;
  subtitleLangs: string[];
}

interface DropZoneProps {
  seoConfig: SeoRouteConfig;
  helperOnline: boolean;
  prefillUrl?: string;
  onPrefillConsumed?: () => void;
  onFilesSelected: (files: File[]) => void;
  onPasteClick: () => void;
  onGrabUrl: (url: string, opts?: GrabOptions) => void;
  onCancelGrab?: () => void;
  onOpenQrModal: () => void;
  onOpenRecordModal: () => void;
  onOpenHelperSetup?: (reason?: string) => void;
  onSelectCatalogTool?: (tool: CatalogTool) => void;
  onTrySample: (kind: 'photo' | 'audio' | 'pdf') => void;
  isGrabbing?: boolean;
  grabError?: { message: string; hint?: string } | null;
}

export const DropZone: React.FC<DropZoneProps> = ({
  seoConfig,
  helperOnline,
  prefillUrl,
  onPrefillConsumed,
  onFilesSelected,
  onPasteClick,
  onGrabUrl,
  onCancelGrab,
  onOpenQrModal,
  onOpenRecordModal,
  onOpenHelperSetup,
  onSelectCatalogTool,
  onTrySample,
  isGrabbing = false,
  grabError = null,
}) => {
  const inputRef = useRef<HTMLInputElement>(null);
  const [urlValue, setUrlValue] = useState('');
  const [quality, setQuality] = useState<'best' | '1080' | '720' | 'mp3' | 'm4a'>('best');
  const [wantSubs, setWantSubs] = useState(false);
  const [isInspecting, setIsInspecting] = useState(false);
  const [inspected, setInspected] = useState<InspectMetadata | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [urlError, setUrlError] = useState<string | null>(null);
  const [toolQuery, setToolQuery] = useState('');
  const [toolCat, setToolCat] = useState<'all' | ToolCategory>('all');
  const [pinnedIds, setPinnedIds] = useState<string[]>(getPinnedToolIds);
  const [usageMap, setUsageMap] = useState<Record<string, number>>(getToolUsage);

  useEffect(() => {
    if (prefillUrl) {
      setUrlValue(prefillUrl);
      setInspected(null);
      setUrlError(null);
      document.getElementById('media-url-input')?.focus();
      onPrefillConsumed?.();
    }
  }, [onPrefillConsumed, prefillUrl]);

  const handleInspectUrl = async () => {
    const trimmed = urlValue.trim();
    if (!/^https?:\/\/\S+$/i.test(trimmed)) {
      setUrlError('Paste a valid http:// or https:// link first.');
      return;
    }
    if (!helperOnline) {
      setUrlError('Local helper is offline. Run `node server/index.mjs` to inspect links.');
      return;
    }
    setUrlError(null);
    setInspected(null);
    setThumbFailed(false);
    setIsInspecting(true);
    try {
      const resp = await fetch(`${HELPER_BASE_URL}/api/inspect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) {
        setUrlError(data.error || `Could not inspect link (HTTP ${resp.status}).`);
        return;
      }
      setInspected(data as InspectMetadata);
    } catch (err) {
      setUrlError(`Inspect failed: ${String(err)}`);
    } finally {
      setIsInspecting(false);
    }
  };

  const pinnedAndFrequent = useMemo(() => {
    return [...TOOL_CATALOG]
      .filter((t) => pinnedIds.includes(t.id) || (usageMap[t.id] || 0) > 0)
      .sort((a, b) => {
        const aPin = pinnedIds.includes(a.id) ? 1 : 0;
        const bPin = pinnedIds.includes(b.id) ? 1 : 0;
        if (bPin !== aPin) return bPin - aPin;
        return (usageMap[b.id] || 0) - (usageMap[a.id] || 0);
      })
      .slice(0, 6);
  }, [pinnedIds, usageMap]);

  const filteredTools = useMemo(() => {
    const q = toolQuery.trim().toLowerCase();
    return TOOL_CATALOG.filter((t) => {
      if (toolCat !== 'all' && t.category !== toolCat) return false;
      if (!q) return true;
      return (
        t.label.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.keywords.some((k) => k.includes(q))
      );
    });
  }, [toolCat, toolQuery]);

  const handleCatalogClick = (tool: CatalogTool) => {
    recordToolUse(tool.id);
    setUsageMap(getToolUsage());
    if (tool.id === 'video-downloader') {
      document.getElementById('media-url-input')?.focus();
      return;
    }
    if (tool.modal === 'qr') {
      onOpenQrModal();
      return;
    }
    if (tool.modal === 'record') {
      onOpenRecordModal();
      return;
    }
    if (onSelectCatalogTool) {
      onSelectCatalogTool(tool);
      return;
    }
    inputRef.current?.click();
  };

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
    onGrabUrl(trimmed, {
      audioOnly: quality === 'mp3' || quality === 'm4a',
      quality,
      subtitles: wantSubs,
    });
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
            <span className="font-label text-label-lg">
              Paste Link or File ({formatShortcut('Mod+V')})
            </span>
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
            <select
              value={quality}
              onChange={(e) => setQuality(e.target.value as 'best' | '1080' | '720' | 'mp3' | 'm4a')}
              aria-label="Download quality preset"
              className="rounded-full bg-surface-muted text-on-surface border border-outline-subtle px-2.5 py-1.5 font-mono text-[10px]"
            >
              <option value="best">Best MP4</option>
              <option value="1080">1080p</option>
              <option value="720">720p</option>
              <option value="mp3">MP3</option>
              <option value="m4a">M4A</option>
            </select>
            <button
              type="button"
              onClick={handleInspectUrl}
              disabled={isInspecting || isGrabbing}
              title="Preview video title, duration, and available formats before downloading"
              className="hidden sm:inline-flex items-center px-2.5 py-1.5 rounded-full bg-surface-muted text-on-surface-variant border border-outline-subtle hover:text-on-surface font-label text-[11px] disabled:opacity-50"
            >
              {isInspecting ? '...' : 'Inspect'}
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
          {inspected && (
            <div className="mt-2 rounded-xl bg-surface border border-outline-subtle p-3 flex items-center gap-3 text-left shadow-sm">
              {inspected.thumbnail && !thumbFailed ? (
                <img
                  src={inspected.thumbnail}
                  alt={inspected.title}
                  onError={() => setThumbFailed(true)}
                  className="w-20 h-12 rounded-md object-cover shrink-0 bg-surface-muted"
                />
              ) : (
                <div className="w-20 h-12 rounded-md bg-cobalt-tint text-on-cobalt-tint flex items-center justify-center shrink-0">
                  <span className="material-symbols-outlined">movie</span>
                </div>
              )}
              <div className="min-w-0 flex-1">
                <p className="font-title text-xs text-on-surface truncate">{inspected.title}</p>
                <p className="font-mono text-[10px] text-on-surface-variant truncate">
                  {[
                    inspected.uploader,
                    inspected.duration ? `${Math.floor(inspected.duration / 60)}:${String(Math.floor(inspected.duration % 60)).padStart(2, '0')}` : null,
                    inspected.availableHeights.length ? `up to ${inspected.availableHeights[0]}p` : null,
                  ]
                    .filter(Boolean)
                    .join(' • ')}
                </p>
                {inspected.subtitlesAvailable && (
                  <label className="mt-1 inline-flex items-center gap-1 font-mono text-[10px] text-on-surface cursor-pointer">
                    <input
                      type="checkbox"
                      checked={wantSubs}
                      onChange={(e) => setWantSubs(e.target.checked)}
                      className="rounded text-primary"
                    />
                    Include subtitles
                  </label>
                )}
              </div>
              <button
                type="button"
                onClick={() => setInspected(null)}
                aria-label="Dismiss preview"
                className="text-on-surface-variant hover:text-on-surface p-1"
              >
                <span className="material-symbols-outlined text-base">close</span>
              </button>
            </div>
          )}
          <p className="mt-1.5 font-mono text-[10px] text-on-surface-variant">
            Only download public media you have permission to save.
          </p>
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

        {/* Helper Status Pill (auto-polled silently; click opens Guided Setup Wizard) */}
        {helperOnline ? (
          <button
            type="button"
            onClick={() => onOpenHelperSetup?.()}
            className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-mint-tint/70 border border-mint-green/35 text-on-mint-tint hover:opacity-90 transition-opacity"
          >
            <span className="w-2 h-2 rounded-full bg-mint-green" aria-hidden="true" />
            <span className="font-mono text-[11px]">Local Helper Connected (127.0.0.1:8787)</span>
          </button>
        ) : (
          <div className="inline-flex flex-wrap items-center justify-center gap-2 px-3.5 py-1.5 rounded-full bg-surface-muted border border-outline-subtle text-on-surface-variant">
            <span className="w-2 h-2 rounded-full bg-sunny-amber" aria-hidden="true" />
            <span className="font-mono text-[11px]">
              Helper Offline — Run <code className="text-on-surface">node server/index.mjs</code> locally
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText('node server/index.mjs').catch(() => {});
                setCopiedCmd(true);
                setTimeout(() => setCopiedCmd(false), 1500);
              }}
              className="px-2 py-0.5 rounded-full bg-surface-card border border-outline-subtle font-label text-[11px] text-on-surface hover:bg-coral-tint"
            >
              {copiedCmd ? 'Copied!' : 'Copy'}
            </button>
            {onOpenHelperSetup && (
              <button
                type="button"
                onClick={() => onOpenHelperSetup('Connect your local helper for video grabs, lossless trims, and GPU encoding.')}
                className="px-2.5 py-0.5 rounded-full bg-coral-tint text-on-coral-tint font-label text-[11px] hover:opacity-90"
              >
                Setup Guide
              </button>
            )}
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

      {/* Most Used / Pinned Row */}
      {pinnedAndFrequent.length > 0 && (
        <section aria-label="Pinned and most used tools" className="mt-8">
          <div className="flex items-center justify-between mb-3 px-1">
            <h2 className="font-headline text-title-md text-on-surface flex items-center gap-2">
              <span className="material-symbols-outlined text-title-md text-primary" aria-hidden="true">
                push_pin
              </span>
              Most Used &amp; Pinned
            </h2>
            <span className="font-mono text-[11px] text-on-surface-variant">
              Ranked locally on this device
            </span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {pinnedAndFrequent.map((tool) => {
              const badge = getEngineBadgeLabel(tool.engine);
              const isPinned = pinnedIds.includes(tool.id);
              return (
                <div
                  key={tool.id}
                  className="group relative rounded-xl bg-surface-card/90 backdrop-blur-md border border-outline-subtle hover:border-coral-tangerine/50 p-3.5 shadow-sm transition-all flex items-start gap-3"
                >
                  <button
                    type="button"
                    onClick={() => handleCatalogClick(tool)}
                    className="flex items-start gap-3 text-left flex-1 min-w-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
                  >
                    <span className="w-9 h-9 rounded-lg bg-surface-muted text-on-surface flex items-center justify-center shrink-0">
                      <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                        {tool.icon}
                      </span>
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-title text-label-lg text-on-surface truncate">
                          {tool.label}
                        </span>
                        <span className={`px-2 py-0.5 rounded-full border font-mono text-[10px] ${badge.className}`}>
                          {badge.short}
                        </span>
                      </div>
                      <p className="font-body text-[12px] text-on-surface-variant line-clamp-1 mt-0.5">
                        {tool.description}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPinnedIds(togglePinTool(tool.id))}
                    aria-label={isPinned ? `Unpin ${tool.label}` : `Pin ${tool.label}`}
                    title={isPinned ? 'Unpin' : 'Pin'}
                    className={`p-1 rounded-full shrink-0 transition-colors ${
                      isPinned ? 'text-primary' : 'text-on-surface-variant/40 hover:text-on-surface'
                    }`}
                  >
                    <span className="material-symbols-outlined text-base" aria-hidden="true">
                      push_pin
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Searchable All-Tools Catalog with Engine & Free/Pro Badges */}
      <section aria-label="All tools catalog" className="mt-7">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-3 px-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {(['all', 'image', 'pdf', 'media', 'data', 'utility'] as const).map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setToolCat(cat)}
                className={`px-3 py-1 rounded-full font-label text-label-sm capitalize transition-colors ${
                  toolCat === cat
                    ? 'bg-primary text-on-primary shadow-sm'
                    : 'bg-surface-card border border-outline-subtle text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {cat === 'all' ? `All (${TOOL_CATALOG.length})` : cat}
              </button>
            ))}
          </div>
          <label className="relative flex items-center">
            <span className="material-symbols-outlined text-title-md text-on-surface-variant absolute left-3 pointer-events-none" aria-hidden="true">
              search
            </span>
            <input
              type="search"
              value={toolQuery}
              onChange={(e) => setToolQuery(e.target.value)}
              placeholder="Filter tools..."
              aria-label="Filter tools"
              className="pl-9 pr-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle text-body-md text-on-surface placeholder:text-on-surface-variant w-52 focus:ring-2 focus:ring-primary/30 focus:border-primary"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {filteredTools.map((tool) => {
            const badge = getEngineBadgeLabel(tool.engine);
            const isPinned = pinnedIds.includes(tool.id);
            return (
              <div
                key={tool.id}
                className="rounded-lg bg-surface-card/80 border border-outline-subtle hover:border-outline px-3 py-2.5 flex items-center justify-between gap-2 transition-colors"
              >
                <button
                  type="button"
                  onClick={() => handleCatalogClick(tool)}
                  className="flex items-center gap-2.5 min-w-0 flex-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                >
                  <span className="material-symbols-outlined text-title-lg text-on-surface-variant shrink-0" aria-hidden="true">
                    {tool.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="font-label text-label-md text-on-surface truncate">
                      {tool.label}
                    </p>
                    <div className="flex flex-wrap items-center gap-1 mt-0.5">
                      <span className={`px-1.5 py-0 rounded-full border font-mono text-[9px] ${badge.className}`}>
                        {badge.text}
                      </span>
                      <span className="px-1.5 py-0 rounded-full bg-surface-muted font-mono text-[9px] text-on-surface-variant">
                        {tool.tier === 'free' ? 'Free' : tool.tierNote || 'Pro'}
                      </span>
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setPinnedIds(togglePinTool(tool.id))}
                  aria-label={isPinned ? `Unpin ${tool.label}` : `Pin ${tool.label}`}
                  className={`p-1 rounded-full shrink-0 ${
                    isPinned ? 'text-primary' : 'text-on-surface-variant/35 hover:text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-sm" aria-hidden="true">
                    push_pin
                  </span>
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
