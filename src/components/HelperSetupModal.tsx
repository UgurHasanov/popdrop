import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  HELPER_BASE_URL,
  isTauriDesktop,
  probeHelperHealth,
  type HelperHealth,
} from '../services/engineAdapter';

interface HelperSetupModalProps {
  open: boolean;
  initialReason?: string | null;
  onClose: () => void;
  onHealthChange?: (health: HelperHealth | null) => void;
  onOpenFeedback?: (tool?: string, error?: string) => void;
}

type OsTab = 'windows' | 'macos';

function detectDefaultOs(): OsTab {
  if (typeof navigator === 'undefined') return 'windows';
  const uaData = (navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData;
  const plat = (uaData?.platform || navigator.platform || navigator.userAgent || '').toLowerCase();
  if (plat.includes('mac')) return 'macos';
  return 'windows';
}

export const HelperSetupModal: React.FC<HelperSetupModalProps> = ({
  open,
  initialReason,
  onClose,
  onHealthChange,
  onOpenFeedback,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [osTab, setOsTab] = useState<OsTab>(detectDefaultOs);
  const [health, setHealth] = useState<HelperHealth | null>(null);
  const [checking, setChecking] = useState(false);
  const [lastChecked, setLastChecked] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ytUpdateOutput, setYtUpdateOutput] = useState<string | null>(null);
  const [ytUpdating, setYtUpdating] = useState(false);

  const desktopMode = isTauriDesktop();

  const runCheck = useCallback(async () => {
    setChecking(true);
    try {
      const h = await probeHelperHealth(1500);
      setHealth(h);
      setLastChecked(new Date().toLocaleTimeString());
      onHealthChange?.(h);
    } finally {
      setChecking(false);
    }
  }, [onHealthChange]);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) {
      d.showModal();
      runCheck();
    } else if (!open && d.open) {
      d.close();
    }
  }, [open, runCheck]);

  // Auto-poll ONLY while the Setup Wizard is open
  useEffect(() => {
    if (!open) return;
    const timer = window.setInterval(() => {
      if (!health?.ok) runCheck();
    }, 2500);
    return () => window.clearInterval(timer);
  }, [open, health?.ok, runCheck]);

  const copyCmd = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1500);
    } catch {
      // ignore
    }
  };

  const installCmd =
    osTab === 'windows'
      ? 'winget install --id Gyan.FFmpeg -e; winget install --id yt-dlp.yt-dlp -e'
      : 'brew install ffmpeg yt-dlp';

  const startCmd = 'npm run server';
  const startCmdAlt = 'node server/index.mjs';
  const updateCmd =
    osTab === 'windows'
      ? 'winget upgrade --id yt-dlp.yt-dlp -e'
      : 'brew upgrade yt-dlp';

  const CopyRow: React.FC<{ id: string; label: string; cmd: string }> = ({ id, label, cmd }) => (
    <div className="rounded-xl bg-surface border border-outline-subtle p-3 flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <span className="font-label text-[11px] text-on-surface-variant">{label}</span>
        <button
          type="button"
          onClick={() => copyCmd(cmd, id)}
          className="px-2.5 py-0.5 rounded-full bg-surface-card border border-outline-subtle font-label text-[11px] text-on-surface hover:bg-coral-tint"
        >
          {copiedId === id ? 'Copied!' : 'Copy'}
        </button>
      </div>
      <code className="font-mono text-[11px] text-on-surface break-all select-all">{cmd}</code>
    </div>
  );

  const online = Boolean(health?.ok);
  const gpuText = health?.gpuEncoders?.nvenc
    ? 'NVENC Ready'
    : health?.gpuEncoders?.videotoolbox
      ? 'VideoToolbox Ready'
      : 'CPU Fallback';

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="helper-setup-title"
      className="rounded-2xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-0 max-w-2xl w-[94vw] overflow-hidden"
    >
      <div className="p-5 border-b border-outline-subtle bg-surface flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span
              className={`w-2.5 h-2.5 rounded-full ${online ? 'bg-mint-green' : 'bg-sunny-amber'}`}
              aria-hidden="true"
            />
            <h1 id="helper-setup-title" className="font-headline text-headline-md text-on-surface">
              Local Helper Setup Wizard
            </h1>
          </div>
          <p className="font-body text-xs text-on-surface-variant mt-0.5">
            {initialReason ||
              `Optional companion server on ${HELPER_BASE_URL} (loopback only) for yt-dlp links, lossless -c copy trims, HEIC on Chrome/Windows, and GPU encoding.`}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Helper Setup Wizard"
          className="w-8 h-8 rounded-full bg-surface-muted flex items-center justify-center text-on-surface-variant hover:text-on-surface shrink-0"
        >
          <span className="material-symbols-outlined text-title-md">close</span>
        </button>
      </div>

      <div className="p-5 flex flex-col gap-4 max-h-[75vh] overflow-y-auto">
        {/* Live Connection Status Card */}
        <div
          className={`rounded-xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
            online
              ? 'bg-mint-tint/55 border-mint-green/40'
              : 'bg-amber-tint/45 border-sunny-amber/40'
          }`}
        >
          <div className="min-w-0">
            <p className="font-title text-sm text-on-surface">
              {online
                ? `Connected to ${HELPER_BASE_URL}`
                : `Waiting for ${HELPER_BASE_URL}...`}
            </p>
            <p className="font-mono text-[11px] text-on-surface-variant">
              {online
                ? `Node ${health?.nodeVersion || '?'} • GPU: ${gpuText}`
                : 'Auto-checking every 2.5s while this dialog is open'}
              {lastChecked ? ` • Last checked ${lastChecked}` : ''}
            </p>
          </div>
          <button
            type="button"
            disabled={checking}
            onClick={runCheck}
            className="px-3.5 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-sm text-on-surface hover:bg-surface-muted disabled:opacity-50"
          >
            {checking ? 'Checking...' : 'Re-check Now'}
          </button>
        </div>

        {/* Detected Tool Versions Grid when connected */}
        {online && health && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 font-mono text-[11px]">
            {[
              ['ffmpeg', health.ffmpegAvailable, health.ffmpegVersion],
              ['ffprobe', Boolean(health.ffprobeAvailable), health.ffprobeVersion],
              ['yt-dlp', health.ytDlpAvailable, health.ytDlpVersion],
              ['deno / JS', Boolean(health.denoAvailable || health.jsRuntime), health.denoVersion || health.jsRuntime || 'node'],
              ['GPU', Boolean(health.gpuEncoders?.nvenc || health.gpuEncoders?.videotoolbox), gpuText],
              ['LibreOffice', Boolean(health.libreOfficeAvailable), health.libreOfficeVersion],
            ].map(([name, ok, ver]) => (
              <div
                key={String(name)}
                className="rounded-lg bg-surface border border-outline-subtle p-2.5 flex flex-col gap-0.5"
              >
                <span className="font-bold text-on-surface flex items-center justify-between">
                  {name}
                  <span className={ok ? 'text-mint-green' : 'text-on-surface-variant'}>
                    {ok ? 'OK' : '—'}
                  </span>
                </span>
                <span className="text-[10px] text-on-surface-variant truncate">
                  {ok ? String(ver || 'Detected on PATH') : 'Optional / not found'}
                </span>
              </div>
            ))}
          </div>
        )}

        {/* Web Companion Mode vs Desktop Placeholder */}
        {!desktopMode ? (
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="font-title text-sm text-on-surface">
                Web Companion Setup (Copy &amp; Run Locally)
              </span>
              <div className="inline-flex p-1 rounded-full bg-surface-muted border border-outline-subtle">
                <button
                  type="button"
                  onClick={() => setOsTab('windows')}
                  className={`px-3 py-1 rounded-full font-label text-[11px] ${
                    osTab === 'windows' ? 'bg-surface-card text-on-surface shadow-sm' : 'text-on-surface-variant'
                  }`}
                >
                  Windows PowerShell
                </button>
                <button
                  type="button"
                  onClick={() => setOsTab('macos')}
                  className={`px-3 py-1 rounded-full font-label text-[11px] ${
                    osTab === 'macos' ? 'bg-surface-card text-on-surface shadow-sm' : 'text-on-surface-variant'
                  }`}
                >
                  macOS Terminal
                </button>
              </div>
            </div>

            <CopyRow
              id="install"
              label={`1. Install FFmpeg (includes ffprobe) & yt-dlp (${osTab === 'windows' ? 'winget' : 'Homebrew'})`}
              cmd={installCmd}
            />
            {osTab === 'windows' && (
              <p className="font-mono text-[10px] text-on-surface-variant -mt-1.5 px-1">
                After <code className="text-on-surface">winget install</code>, open a <strong>new</strong> PowerShell terminal so <code className="text-on-surface">PATH</code> refreshes.
              </p>
            )}
            <CopyRow
              id="start"
              label="2. Start the loopback helper inside the PopDrop folder"
              cmd={startCmd}
            />
            <CopyRow
              id="start-alt"
              label="Alternative direct command"
              cmd={startCmdAlt}
            />
            <CopyRow
              id="update"
              label="Keep yt-dlp up to date manually (no remote HTTP updater)"
              cmd={updateCmd}
            />
          </div>
        ) : (
          <div className="rounded-xl bg-surface border border-outline-subtle p-4 flex flex-col gap-3 text-xs text-on-surface-variant">
            <p>
              Desktop binary management: configure custom <code className="text-on-surface">ffmpeg</code> / <code className="text-on-surface">yt-dlp</code> paths or update <code className="text-on-surface">yt-dlp</code> independently of app binary updates.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  const mod = await import('../services/desktopBridge');
                  const p = await mod.pickBinaryPath('ffmpeg');
                  if (p) runCheck();
                }}
                className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-on-surface hover:bg-surface-muted"
              >
                Pick ffmpeg Path
              </button>
              <button
                type="button"
                onClick={async () => {
                  const mod = await import('../services/desktopBridge');
                  const p = await mod.pickBinaryPath('yt-dlp');
                  if (p) runCheck();
                }}
                className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-on-surface hover:bg-surface-muted"
              >
                Pick yt-dlp Path
              </button>
              <button
                type="button"
                disabled={ytUpdating}
                onClick={async () => {
                  setYtUpdating(true);
                  setYtUpdateOutput('Running yt-dlp -U...');
                  try {
                    const mod = await import('../services/desktopBridge');
                    const res = await mod.updateYtDlpDesktop();
                    setYtUpdateOutput(res.output || (res.ok ? 'Updated.' : 'Update failed.'));
                    runCheck();
                  } catch (err) {
                    setYtUpdateOutput(String(err));
                  } finally {
                    setYtUpdating(false);
                  }
                }}
                className="px-3 py-1.5 rounded-full bg-coral-tint text-on-coral-tint font-label disabled:opacity-50"
              >
                {ytUpdating ? 'Updating yt-dlp...' : 'Update yt-dlp'}
              </button>
            </div>
            {ytUpdateOutput && (
              <pre className="font-mono text-[10px] bg-surface-card border border-outline-subtle rounded-lg p-2.5 whitespace-pre-wrap max-h-28 overflow-y-auto text-on-surface">
                {ytUpdateOutput}
              </pre>
            )}
          </div>
        )}

        {/* Browser-Only vs Helper Comparison */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          <div className="rounded-xl bg-surface border border-outline-subtle p-3">
            <p className="font-label text-on-surface mb-1">100% Local in Browser (No Helper)</p>
            <p className="text-on-surface-variant leading-relaxed">
              Images, Background Removal, OCR, PDF Organizer &amp; PDF→Word, QR Reader, Whisper Audio→SRT, SQLite, Fonts, 3D Meshes, and small-video trims.
            </p>
          </div>
          <div className="rounded-xl bg-surface border border-outline-subtle p-3">
            <p className="font-label text-on-surface mb-1">Enhanced by Local Helper</p>
            <p className="text-on-surface-variant leading-relaxed">
              Public link downloads (`yt-dlp`), instant lossless `-c copy` video trims, HEIC decoding on Chrome/Windows, large videos (&gt;150 MB), and GPU encoding.
            </p>
          </div>
        </div>
      </div>

      <div className="px-5 py-3.5 border-t border-outline-subtle bg-surface flex flex-wrap items-center justify-between gap-2">
        {onOpenFeedback ? (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenFeedback('Local Helper Setup Wizard', online ? undefined : 'Local helper offline');
            }}
            className="font-label text-xs text-on-surface-variant hover:text-primary underline underline-offset-2"
          >
            Still stuck? Report issue
          </button>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onClose}
          className="px-5 py-2 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90"
        >
          {online ? 'Done' : 'Continue in Browser-Only Mode'}
        </button>
      </div>
    </dialog>
  );
};
