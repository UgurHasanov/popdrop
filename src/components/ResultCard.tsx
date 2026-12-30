import React, { useEffect, useState } from 'react';
import type { ProcessedResult } from '../types/popdrop';
import { formatBytes } from '../engines/fileClassifier';
import { generateQRDataUrl } from '../engines/utilityEngine';
import { MONETIZATION_CONFIG } from '../config/monetization';
import { HELPER_BASE_URL } from '../services/engineAdapter';

interface ResultCardProps {
  result: ProcessedResult | null;
  helperOnline: boolean;
  isProcessing?: boolean;
  progressText?: string;
  onSaveFile: (res: ProcessedResult) => void;
  onCopyOutput: (res: ProcessedResult) => void;
  onBackToWheel?: () => void;
  onChainNext?: (res: ProcessedResult) => void;
  onNewFile?: () => void;
}

export const ResultCard: React.FC<ResultCardProps> = ({
  result,
  helperOnline,
  isProcessing = false,
  progressText = '',
  onSaveFile,
  onCopyOutput,
  onBackToWheel,
  onChainNext,
  onNewFile,
}) => {
  const [beamQrUrl, setBeamQrUrl] = useState<string>('');
  const [beamAddress, setBeamAddress] = useState<string>('Local Wi-Fi Ready');
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!result || !helperOnline) {
      setBeamQrUrl('');
      return;
    }

    const setupBeam = async () => {
      try {
        const resp = await fetch(
          `${HELPER_BASE_URL}/api/beam?name=${encodeURIComponent(result.outputName)}&type=${encodeURIComponent(
            result.outputBlob.type || 'application/octet-stream'
          )}`,
          {
            method: 'POST',
            body: result.outputBlob,
          }
        );
        if (resp.ok) {
          const data = await resp.json();
          if (!cancelled) {
            setBeamAddress(data.lanAddress);
            const qr = await generateQRDataUrl(data.beamUrl, '#111827', '#FFFFFF');
            if (!cancelled) setBeamQrUrl(qr);
          }
        }
      } catch {
        // helper went offline
      }
    };

    setupBeam();
    return () => {
      cancelled = true;
    };
  }, [result, helperOnline]);

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      setTimeout(() => setCopiedLabel(null), 1600);
    } catch {
      // ignore
    }
  };

  if (!result) {
    return (
      <article className="lg:col-span-5 bg-surface-card/90 backdrop-blur-md border border-outline-subtle rounded-xl p-gutter-lg shadow-[0_16px_40px_-12px_rgba(17,24,39,0.08)] flex flex-col items-center justify-center text-center gap-4 min-h-[360px]">
        <div className="w-16 h-16 rounded-xl bg-surface-muted flex items-center justify-center text-on-surface-variant">
          <span className="material-symbols-outlined text-3xl" aria-hidden="true">
            {isProcessing ? 'hourglass_top' : 'auto_awesome'}
          </span>
        </div>
        <div>
          <h2 className="font-headline text-headline-md text-on-surface">
            {isProcessing ? 'Popping your file...' : 'Instant Result'}
          </h2>
          <p className="font-body text-body-md text-on-surface-variant mt-1">
            {isProcessing
              ? progressText || 'Processing locally in your browser...'
              : 'Apply any tool in the Quick Editor to see live savings and export options.'}
          </p>
        </div>
      </article>
    );
  }

  const nonComparableFormats = new Set([
    'TXT', 'SRT', 'VTT', 'TSX', 'JSX', 'CSS', 'HTML', 'MD', 'HASH', 'QR',
    'CSV', 'JSON', 'YAML', 'TOML', 'SQL', 'XML', 'ENV', 'DOCX', 'DOC', 'XLSX',
    'PPTX', 'EPUB', 'RTF', 'SQLITE', 'DB', 'EML', 'SVG',
  ]);
  const isCrossFormatPdfToDocx =
    result.outputFormat.toUpperCase() === 'DOCX' ||
    /^PDF\s*→\s*Word/i.test(result.summary || '');
  const isComparableSize =
    !nonComparableFormats.has(result.outputFormat.toUpperCase()) &&
    !isCrossFormatPdfToDocx &&
    !result.extractedText &&
    !result.hashes &&
    result.outputSize > 0 &&
    result.originalSize > 0;

  const savedPct = isComparableSize
    ? Math.round(((result.originalSize - result.outputSize) / result.originalSize) * 100)
    : 0;

  return (
    <article className="lg:col-span-5 bg-surface-card/90 backdrop-blur-md border border-outline-subtle rounded-xl p-gutter-lg shadow-[0_16px_40px_-12px_rgba(17,24,39,0.08)] flex flex-col justify-between gap-gutter-md">
      <div className="flex flex-col gap-gutter-md">
        {/* Export Header + Green Saved Badge */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="font-headline text-headline-md text-on-surface">Ready to Pop</h2>
            <p className="font-body text-body-md text-on-surface-variant truncate">
              {result.summary}
            </p>
          </div>

          <span
            role="status"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-success-tint text-on-success-tint shrink-0"
          >
            <span className="material-symbols-outlined text-label-md" aria-hidden="true">
              check_circle
            </span>
            <span className="font-mono text-mono-sm tabular-nums">
              {isComparableSize && savedPct > 0 ? `-${savedPct}% Saved` : `${result.outputFormat}`}
            </span>
          </span>
        </div>

        {/* Draggable File Handle Card */}
        <div
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData(
              'DownloadURL',
              `${result.outputBlob.type || 'application/octet-stream'}:${result.outputName}:${result.outputUrl}`
            );
          }}
          className="group rounded-lg bg-surface border border-outline-subtle p-gutter-md flex items-center justify-between gap-3 cursor-grab active:cursor-grabbing hover:border-coral-tangerine transition-colors"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {result.outputBlob.type.startsWith('image/') ? (
              <img
                src={result.outputUrl}
                alt={`${result.outputName} preview`}
                className="w-11 h-11 rounded-md object-cover border border-outline-subtle shrink-0 checkerboard-bg"
              />
            ) : (
              <div className="w-11 h-11 rounded-md bg-coral-tint text-on-coral-tint flex items-center justify-center shrink-0">
                <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
                  description
                </span>
              </div>
            )}
            <div className="min-w-0">
              <p className="font-title text-title-md text-on-surface truncate">
                {result.outputName}
              </p>
              <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums">
                {formatBytes(result.outputSize)}
                {result.width && result.height ? ` • ${result.width}×${result.height}` : ''}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-coral-tint text-on-coral-tint shrink-0">
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">
              drag_indicator
            </span>
            <span className="font-label text-label-md">Drag Out File</span>
          </span>
        </div>

        {/* Optional OCR Extracted Text Box */}
        {result.extractedText && (
          <div className="rounded-lg bg-amber-tint/60 border border-sunny-amber/30 p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="font-label text-label-md text-on-amber-tint">Extracted Text (OCR)</span>
              <button
                type="button"
                onClick={() => copyText(result.extractedText!, 'ocr')}
                className="px-2.5 py-1 rounded-full bg-surface-card text-on-surface font-label text-label-sm border border-outline-subtle"
              >
                {copiedLabel === 'ocr' ? 'Copied!' : 'Copy Text'}
              </button>
            </div>
            <pre className="font-mono text-mono-sm text-on-surface whitespace-pre-wrap max-h-28 overflow-y-auto">
              {result.extractedText}
            </pre>
          </div>
        )}

        {/* Optional 6-Swatch Color Palette */}
        {result.palette && result.palette.length > 0 && (
          <div className="rounded-lg bg-surface border border-outline-subtle p-3 flex flex-col gap-2">
            <span className="font-label text-label-md text-on-surface">
              Dominant Color Palette {copiedLabel?.startsWith('#') ? `(${copiedLabel} copied)` : ''}
            </span>
            <div className="grid grid-cols-6 gap-2">
              {result.palette.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => copyText(hex, hex)}
                  title={`Copy ${hex}`}
                  className="flex flex-col items-center gap-1 group"
                >
                  <span
                    className="w-full h-8 rounded-sm border border-outline-subtle shadow-sm group-hover:scale-105 transition-transform"
                    style={{ backgroundColor: hex }}
                  />
                  <span className="font-mono text-[10px] text-on-surface-variant">{hex}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Optional Checksums */}
        {result.hashes && (
          <div className="rounded-lg bg-surface border border-outline-subtle p-3 flex flex-col gap-1.5">
            <span className="font-label text-label-md text-on-surface">File Checksums</span>
            {(['sha256', 'sha1', 'md5'] as const).map((alg) => (
              <div key={alg} className="flex items-center justify-between gap-2">
                <span className="font-mono text-[11px] uppercase text-on-surface-variant w-14 shrink-0">
                  {alg}
                </span>
                <code className="font-mono text-[11px] text-on-surface truncate flex-1">
                  {result.hashes![alg]}
                </code>
                <button
                  type="button"
                  onClick={() => copyText(result.hashes![alg], alg)}
                  className="font-label text-[11px] text-primary hover:underline shrink-0"
                >
                  {copiedLabel === alg ? 'Copied' : 'Copy'}
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Optional Extra Downloads (e.g. Whisper .txt/.srt/.vtt or MD .html/.pdf) */}
        {result.extraDownloads && result.extraDownloads.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-label text-label-sm text-on-surface-variant">
              Also export:
            </span>
            {result.extraDownloads.map((dl) => (
              <a
                key={dl.name}
                href={URL.createObjectURL(dl.blob)}
                download={dl.name}
                className="px-3 py-1 rounded-full bg-surface-muted hover:bg-coral-tint hover:text-on-coral-tint font-mono text-mono-sm text-on-surface transition-colors"
              >
                {dl.label}
              </a>
            ))}
          </div>
        )}

        {/* Mini "Beam to Phone" QR Code Popover */}
        {helperOnline ? (
          <div className="rounded-lg bg-cobalt-tint/70 border border-sky-cobalt/30 p-gutter-md flex items-center gap-gutter-md">
            <div className="w-20 h-20 rounded-md bg-surface-card p-1.5 border border-outline-subtle shrink-0 flex items-center justify-center shadow-sm overflow-hidden">
              {beamQrUrl ? (
                <img src={beamQrUrl} alt="QR code to beam file to phone" className="w-full h-full object-contain" />
              ) : (
                <span className="material-symbols-outlined text-3xl text-sky-cobalt">qr_code_2</span>
              )}
            </div>
            <div className="flex flex-col gap-1 min-w-0">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-sky-cobalt" aria-hidden="true" />
                <span className="font-title text-title-md text-on-cobalt-tint">Beam to Phone</span>
              </div>
              <p className="font-body text-body-md text-on-cobalt-tint/90">
                Scan for instant local Wi-Fi transfer.
              </p>
              <span className="font-mono text-mono-sm text-on-cobalt-tint/80 tabular-nums truncate">
                {beamAddress}
              </span>
            </div>
          </div>
        ) : (
          <div className="rounded-lg bg-surface-muted border border-outline-subtle p-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-sunny-amber shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="font-label text-label-md text-on-surface truncate">
                  Desktop Helper Offline
                </p>
                <p className="font-mono text-[11px] text-on-surface-variant truncate">
                  Run <code className="text-on-surface">npm run server</code> locally for Wi-Fi Beam
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => copyText('npm run server', 'helper-cmd')}
              className="px-3 py-1 rounded-full bg-surface-card border border-outline-subtle font-label text-label-sm text-on-surface hover:bg-coral-tint shrink-0"
            >
              {copiedLabel === 'helper-cmd' ? 'Copied!' : 'Copy'}
            </button>
          </div>
        )}
      </div>

      {/* Primary Save Action & Contextual Tip */}
      <footer className="flex flex-col gap-2.5 pt-2">
        <div className="flex items-center gap-gutter-sm">
          <button
            type="button"
            onClick={() => onSaveFile(result)}
            className="flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full bg-primary text-on-primary shadow-sm hover:opacity-90 active:scale-95 transition-transform duration-state-change ease-state-change focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              download_done
            </span>
            <span className="font-label text-label-lg">Save to Folder</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onCopyOutput(result);
              setCopiedLabel('btn');
              setTimeout(() => setCopiedLabel(null), 1500);
            }}
            className="inline-flex items-center justify-center px-5 py-3 rounded-full bg-surface-card text-on-surface border border-outline-subtle shadow-sm hover:bg-surface-muted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <span className="font-label text-label-lg">
              {copiedLabel === 'btn' ? 'Copied!' : 'Copy'}
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2">
          {MONETIZATION_CONFIG.enableTipButton && (
            <a
              href={MONETIZATION_CONFIG.tipUrl}
              target="_blank"
              rel="noreferrer"
              className="px-3 py-1 rounded-full bg-amber-tint/70 hover:bg-amber-tint text-on-amber-tint font-label text-label-sm transition-colors"
            >
              Saved you time? Tip $3 ☕
            </a>
          )}
          {isComparableSize && savedPct > 40 && (
            <button
              type="button"
              onClick={() =>
                copyText(
                  `Shrunk my file by ${savedPct}% (${formatBytes(result.originalSize)} → ${formatBytes(
                    result.outputSize
                  )}) in 1 second with zero server uploads using PopDrop`,
                  'share-savings'
                )
              }
              className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-success-tint/80 hover:bg-success-tint text-on-success-tint font-label text-label-sm transition-colors"
            >
              <span className="material-symbols-outlined text-sm" aria-hidden="true">
                share
              </span>
              {copiedLabel === 'share-savings' ? 'Copied!' : 'Share Savings'}
            </button>
          )}
          {onChainNext && (
            <button
              type="button"
              onClick={() => onChainNext(result)}
              title="Feed this output straight into the next tool or Radial Wheel"
              className="px-3 py-1 rounded-full bg-violet-tint text-on-violet-tint border border-electric-violet/30 font-label text-label-sm hover:opacity-85 transition-opacity"
            >
              Chain Next →
            </button>
          )}
          {onBackToWheel && (
            <button
              type="button"
              onClick={onBackToWheel}
              className="px-3 py-1 rounded-full bg-surface-muted hover:bg-outline-subtle text-on-surface font-label text-label-sm transition-colors"
            >
              Back to Wheel
            </button>
          )}
          {onNewFile && (
            <button
              type="button"
              onClick={onNewFile}
              className="px-3 py-1 rounded-full bg-surface-muted hover:bg-coral-tint hover:text-on-coral-tint text-on-surface font-label text-label-sm transition-colors"
            >
              New File
            </button>
          )}
        </div>
      </footer>
    </article>
  );
};
