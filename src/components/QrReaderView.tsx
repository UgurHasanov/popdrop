import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  generateQRDataUrl,
  scanAllQRsFromCanvas,
  scanAllQRsFromImageBlob,
} from '../engines/utilityEngine';
import { parseQrPayload, type ParsedQrPayload } from '../utils/qrParser';

interface QrReaderViewProps {
  onSendToDownloader: (url: string) => void;
  onBackHome: () => void;
}

const MAX_PDF_SCAN_PAGES = 15;

export const QrReaderView: React.FC<QrReaderViewProps> = ({
  onSendToDownloader,
  onBackHome,
}) => {
  const [tab, setTab] = useState<'scan' | 'generate'>('scan');
  const [results, setResults] = useState<Array<{ source: string; payload: ParsedQrPayload }>>([]);
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanStatus, setScanStatus] = useState<string | null>(null);
  const [isScanningPdf, setIsScanningPdf] = useState(false);
  const pdfAbortRef = useRef<AbortController | null>(null);

  // Camera state
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameras, setCameras] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  // Safe URL confirm + Wi-Fi password mask
  const [confirmUrl, setConfirmUrl] = useState<string | null>(null);
  const [showWifiPass, setShowWifiPass] = useState<Record<number, boolean>>({});
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);

  // Generator state
  const [qrInput, setQrInput] = useState('https://popdrop-eta.vercel.app');
  const [qrPreview, setQrPreview] = useState('');

  useEffect(() => {
    if (tab !== 'generate' || !qrInput.trim()) return;
    generateQRDataUrl(qrInput).then(setQrPreview).catch(() => {});
  }, [qrInput, tab]);

  // Guaranteed MediaStream track cleanup on stop, unmount, tab hide, or route change
  const stopCamera = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) stopCamera();
    };
    const onPageHide = () => stopCamera();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      stopCamera();
      pdfAbortRef.current?.abort();
    };
  }, [stopCamera]);

  const addDecoded = useCallback((source: string, rawValues: string[]) => {
    if (rawValues.length === 0) return;
    setResults((prev) => {
      const seen = new Set(prev.map((p) => p.payload.raw));
      const next = [...prev];
      for (const raw of rawValues) {
        if (!seen.has(raw)) {
          seen.add(raw);
          next.unshift({ source, payload: parseQrPayload(raw) });
        }
      }
      return next;
    });
  }, []);

  const handleImageFile = useCallback(
    async (file: File | Blob, label = 'Image') => {
      setScanError(null);
      setScanStatus('Scanning image locally...');
      try {
        const codes = await scanAllQRsFromImageBlob(file);
        if (codes.length === 0) {
          setScanError(`No QR code detected in ${label}.`);
        } else {
          addDecoded(label, codes);
        }
      } catch (err) {
        setScanError(`QR scan failed: ${String(err)}`);
      } finally {
        setScanStatus(null);
      }
    },
    [addDecoded]
  );

  const handlePdfFile = useCallback(
    async (file: File) => {
      setScanError(null);
      pdfAbortRef.current?.abort();
      const ctrl = new AbortController();
      pdfAbortRef.current = ctrl;
      setIsScanningPdf(true);
      setScanStatus('Loading PDF renderer...');
      try {
        const { pdfToImages } = await import('../engines/pdfEngine');
        if (ctrl.signal.aborted) return;
        const pageBlobs = await pdfToImages(file, { format: 'png', dpi: 130 });
        const limit = Math.min(pageBlobs.length, MAX_PDF_SCAN_PAGES);
        let foundCount = 0;
        for (let i = 0; i < limit; i++) {
          if (ctrl.signal.aborted) break;
          setScanStatus(`Scanning PDF page ${i + 1} / ${limit}...`);
          const codes = await scanAllQRsFromImageBlob(pageBlobs[i]);
          if (codes.length > 0) {
            foundCount += codes.length;
            addDecoded(`${file.name} (p.${i + 1})`, codes);
          }
        }
        if (ctrl.signal.aborted) {
          setScanError('PDF QR scan cancelled.');
        } else if (foundCount === 0) {
          setScanError(
            `No QR codes found in the first ${limit} page${limit > 1 ? 's' : ''} of ${file.name}.`
          );
        } else if (pageBlobs.length > MAX_PDF_SCAN_PAGES) {
          setScanStatus(`Scanned first ${MAX_PDF_SCAN_PAGES} of ${pageBlobs.length} pages.`);
        }
      } catch (err) {
        setScanError(`PDF scan error: ${String(err)}`);
      } finally {
        if (pdfAbortRef.current === ctrl) pdfAbortRef.current = null;
        setIsScanningPdf(false);
        setScanStatus((prev) => (prev?.startsWith('Scanned first') ? prev : null));
      }
    },
    [addDecoded]
  );

  const handleFiles = useCallback(
    (files: File[]) => {
      for (const f of files) {
        if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) {
          handlePdfFile(f);
        } else if (f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(f.name)) {
          handleImageFile(f, f.name);
        } else {
          setScanError(`Unsupported file for QR scan: ${f.name}`);
        }
      }
    },
    [handleImageFile, handlePdfFile]
  );

  // Global Mod+V paste support while on /qr-reader
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag && ['INPUT', 'TEXTAREA'].includes(tag)) return;
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind === 'file') {
          const f = item.getAsFile();
          if (f) {
            e.preventDefault();
            handleImageFile(f, 'Clipboard Image');
            return;
          }
        }
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleImageFile]);

  const startCamera = async (deviceId?: string) => {
    setCameraError(null);
    stopCamera();
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is not supported in this browser.');
      return;
    }
    try {
      const constraints: MediaStreamConstraints = {
        video: deviceId
          ? { deviceId: { exact: deviceId } }
          : { facingMode: { ideal: 'environment' } },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraActive(true);

      // Enumerate available cameras after permission is granted
      const list = await navigator.mediaDevices.enumerateDevices().catch(() => []);
      const videoDevices = list.filter((d) => d.kind === 'videoinput');
      setCameras(videoDevices);
      if (!selectedDeviceId && videoDevices[0]) {
        setSelectedDeviceId(videoDevices[0].deviceId);
      }

      const probeCanvas = document.createElement('canvas');
      scanTimerRef.current = window.setInterval(async () => {
        const v = videoRef.current;
        if (!v || v.readyState < 2 || !v.videoWidth) return;
        probeCanvas.width = v.videoWidth;
        probeCanvas.height = v.videoHeight;
        const ctx = probeCanvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(v, 0, 0, probeCanvas.width, probeCanvas.height);
        try {
          const codes = await scanAllQRsFromCanvas(probeCanvas);
          if (codes.length > 0) {
            addDecoded('Webcam', codes);
          }
        } catch {
          // ignore transient frame decode errors
        }
      }, 450);
    } catch (err) {
      stopCamera();
      setCameraError(`Could not open camera: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const copyPayload = async (text: string, idx: number) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(idx);
      setTimeout(() => setCopiedIdx(null), 1500);
    } catch {
      // ignore
    }
  };

  const exportText = (raw: string, idx: number) => {
    const blob = new Blob([raw], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `qr-decoded-${idx + 1}.txt`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <section
      aria-label="Local QR Code Reader and Generator"
      className="w-full max-w-4xl mx-auto rounded-2xl bg-surface-card/92 backdrop-blur-md border border-outline-subtle p-5 md:p-7 shadow-xl flex flex-col gap-5"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onBackHome();
            }}
            aria-label="Back to Drop Zone"
            className="w-9 h-9 rounded-full bg-surface-muted hover:bg-outline-subtle flex items-center justify-center text-on-surface shrink-0"
          >
            <span className="material-symbols-outlined">arrow_back</span>
          </button>
          <div>
            <h1 className="font-headline text-headline-md text-on-surface">
              Local QR Code Reader
            </h1>
            <p className="font-mono text-[11px] text-on-surface-variant">
              100% local • Self-hosted ZXing WASM • Zero uploads • Safe URI checks
            </p>
          </div>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-full bg-surface-muted border border-outline-subtle">
          <button
            type="button"
            onClick={() => setTab('scan')}
            className={`px-4 py-1.5 rounded-full font-label text-label-sm ${
              tab === 'scan' ? 'bg-surface-card text-on-surface shadow-sm' : 'text-on-surface-variant'
            }`}
          >
            Scan QR
          </button>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              setTab('generate');
            }}
            className={`px-4 py-1.5 rounded-full font-label text-label-sm ${
              tab === 'generate' ? 'bg-surface-card text-on-surface shadow-sm' : 'text-on-surface-variant'
            }`}
          >
            Generate QR
          </button>
        </div>
      </div>

      {tab === 'scan' ? (
        <>
          {/* Drop / Upload / Camera Controls */}
          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFiles(Array.from(e.dataTransfer.files));
            }}
            className="rounded-xl border-2 border-dashed border-sky-cobalt/45 bg-cobalt-tint/25 p-6 text-center flex flex-col items-center gap-3"
          >
            <span className="w-12 h-12 rounded-xl bg-cobalt-tint text-on-cobalt-tint flex items-center justify-center">
              <span className="material-symbols-outlined text-3xl">qr_code_scanner</span>
            </span>
            <p className="font-body text-body-md text-on-surface">
              Drop an image or PDF, press <code className="font-mono text-[12px]">Ctrl+V</code> to paste a screenshot, or scan with your camera.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <label className="cursor-pointer px-5 py-2 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90">
                Choose Image or PDF
                <input
                  type="file"
                  accept="image/*,application/pdf"
                  multiple
                  className="sr-only"
                  onChange={(e) => {
                    const files = e.target.files ? Array.from(e.target.files) : [];
                    if (files.length) handleFiles(files);
                    e.target.value = '';
                  }}
                />
              </label>

              {!cameraActive ? (
                <button
                  type="button"
                  onClick={() => startCamera(selectedDeviceId || undefined)}
                  className="px-4 py-2 rounded-full bg-surface-card border border-outline-subtle text-on-surface font-label text-label-md hover:bg-surface-muted"
                >
                  Use Camera
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-4 py-2 rounded-full bg-error/15 border border-error/30 text-error font-label text-label-md"
                >
                  Stop Camera
                </button>
              )}

              {isScanningPdf && (
                <button
                  type="button"
                  onClick={() => pdfAbortRef.current?.abort()}
                  className="px-3.5 py-2 rounded-full bg-coral-tint text-on-coral-tint font-label text-label-sm"
                >
                  Cancel PDF Scan
                </button>
              )}
            </div>
          </div>

          {/* Live Webcam Preview */}
          {cameraActive && (
            <div className="rounded-xl bg-surface border border-outline-subtle p-3 flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-mono text-[11px] text-mint-green flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-mint-green animate-pulse" aria-hidden="true" />
                  Camera active locally — tracks stop immediately on exit
                </span>
                {cameras.length > 1 && (
                  <select
                    value={selectedDeviceId}
                    onChange={(e) => {
                      setSelectedDeviceId(e.target.value);
                      startCamera(e.target.value);
                    }}
                    aria-label="Select camera"
                    className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1 font-mono text-[11px]"
                  >
                    {cameras.map((cam, i) => (
                      <option key={cam.deviceId} value={cam.deviceId}>
                        {cam.label || `Camera ${i + 1}`}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <video
                ref={videoRef}
                muted
                playsInline
                className="w-full max-h-64 rounded-lg bg-black object-cover"
              />
            </div>
          )}

          {cameraError && (
            <div role="alert" className="rounded-lg bg-error/10 border border-error/25 px-4 py-2 text-error text-sm">
              {cameraError}
            </div>
          )}

          {scanStatus && (
            <div role="status" className="rounded-lg bg-cobalt-tint/60 border border-sky-cobalt/30 px-4 py-2 text-on-cobalt-tint font-mono text-mono-sm">
              {scanStatus}
            </div>
          )}

          {scanError && (
            <div role="alert" className="rounded-lg bg-error/10 border border-error/25 px-4 py-2 text-error text-sm">
              {scanError}
            </div>
          )}

          {/* Decoded Results */}
          {results.length > 0 && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between">
                <h2 className="font-title text-title-md text-on-surface">
                  Decoded QR Codes ({results.length})
                </h2>
                <button
                  type="button"
                  onClick={() => setResults([])}
                  className="font-label text-[11px] text-on-surface-variant hover:text-on-surface"
                >
                  Clear All
                </button>
              </div>
              {results.map(({ source, payload }, idx) => (
                <article
                  key={`${payload.raw}-${idx}`}
                  className={`rounded-xl border p-4 flex flex-col gap-2.5 ${
                    payload.type === 'unsafe'
                      ? 'bg-error/10 border-error/35'
                      : 'bg-surface border-outline-subtle'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full font-mono text-[11px] ${
                          payload.type === 'unsafe'
                            ? 'bg-error text-white'
                            : 'bg-cobalt-tint text-on-cobalt-tint'
                        }`}
                      >
                        {payload.label}
                      </span>
                      <span className="font-mono text-[11px] text-on-surface-variant">
                        from {source}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyPayload(payload.raw, idx)}
                        className="px-3 py-1 rounded-full bg-surface-card border border-outline-subtle font-label text-[11px] text-on-surface"
                      >
                        {copiedIdx === idx ? 'Copied!' : 'Copy'}
                      </button>
                      <button
                        type="button"
                        onClick={() => exportText(payload.raw, idx)}
                        className="px-3 py-1 rounded-full bg-surface-card border border-outline-subtle font-label text-[11px] text-on-surface"
                      >
                        Export .txt
                      </button>
                      {payload.safeUrl && (
                        <>
                          <button
                            type="button"
                            onClick={() => setConfirmUrl(payload.safeUrl!)}
                            className="px-3 py-1 rounded-full bg-primary text-on-primary font-label text-[11px]"
                          >
                            Open URL
                          </button>
                          <button
                            type="button"
                            onClick={() => onSendToDownloader(payload.safeUrl!)}
                            className="px-3 py-1 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/35 font-label text-[11px]"
                          >
                            Send to Video Downloader
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {payload.type === 'unsafe' && (
                    <p className="font-label text-xs text-error">
                      Blocked unsafe URI scheme ({payload.unsafeScheme}:). Shown as plain text only — never executed or opened.
                    </p>
                  )}

                  {payload.wifi && (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs font-mono bg-surface-card rounded-lg p-3 border border-outline-subtle">
                      <div><span className="text-on-surface-variant">SSID:</span> {payload.wifi.ssid || '(none)'}</div>
                      <div><span className="text-on-surface-variant">Security:</span> {payload.wifi.security}</div>
                      <div className="flex items-center gap-2">
                        <span className="text-on-surface-variant">Password:</span>
                        <span>{showWifiPass[idx] ? payload.wifi.password : '••••••••'}</span>
                        <button
                          type="button"
                          onClick={() => setShowWifiPass((p) => ({ ...p, [idx]: !p[idx] }))}
                          className="text-primary font-label"
                        >
                          {showWifiPass[idx] ? 'Hide' : 'Show'}
                        </button>
                      </div>
                    </div>
                  )}

                  {payload.vcard && (
                    <div className="text-xs font-mono bg-surface-card rounded-lg p-3 border border-outline-subtle flex flex-col gap-0.5">
                      {payload.vcard.fullName && <div>Name: {payload.vcard.fullName}</div>}
                      {payload.vcard.org && <div>Org: {payload.vcard.org}</div>}
                      {payload.vcard.tel && <div>Phone: {payload.vcard.tel}</div>}
                      {payload.vcard.email && <div>Email: {payload.vcard.email}</div>}
                      {payload.vcard.url && <div>URL: {payload.vcard.url}</div>}
                    </div>
                  )}

                  <pre className="font-mono text-mono-sm text-on-surface whitespace-pre-wrap break-all bg-surface-card/70 rounded-lg p-2.5 border border-outline-subtle">
                    {payload.raw}
                  </pre>
                </article>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="rounded-xl bg-surface border border-outline-subtle p-5 flex flex-col sm:flex-row items-center gap-5">
          <div className="flex-1 w-full flex flex-col gap-2">
            <label className="font-label text-label-md text-on-surface">
              Text, URL, or Wi-Fi string
              <textarea
                rows={4}
                value={qrInput}
                onChange={(e) => setQrInput(e.target.value)}
                className="mt-1.5 w-full rounded-xl bg-surface-card border border-outline-subtle p-3 font-mono text-mono-sm text-on-surface"
              />
            </label>
            {qrPreview && (
              <a
                href={qrPreview}
                download="popdrop-qr.png"
                className="self-start px-5 py-2 rounded-full bg-primary text-on-primary font-label text-label-md"
              >
                Download QR PNG
              </a>
            )}
          </div>
          {qrPreview && (
            <img
              src={qrPreview}
              alt="Generated QR code"
              className="w-40 h-40 rounded-xl border border-outline-subtle bg-white p-2 shadow-sm shrink-0"
            />
          )}
        </div>
      )}

      {/* Explicit URL Open Confirmation */}
      {confirmUrl && (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-label="Confirm opening scanned URL"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-sm p-4"
        >
          <div className="max-w-md w-full rounded-2xl bg-surface-card border border-outline-subtle p-5 shadow-2xl flex flex-col gap-3">
            <h2 className="font-headline text-title-lg text-on-surface">Open scanned link?</h2>
            <p className="font-mono text-xs text-on-surface-variant break-all bg-surface rounded-lg p-3 border border-outline-subtle">
              {confirmUrl}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmUrl(null)}
                className="px-4 py-1.5 rounded-full bg-surface-muted text-on-surface font-label text-label-sm"
              >
                Cancel
              </button>
              <a
                href={confirmUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => setConfirmUrl(null)}
                className="px-4 py-1.5 rounded-full bg-primary text-on-primary font-label text-label-sm"
              >
                Open in New Tab
              </a>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
