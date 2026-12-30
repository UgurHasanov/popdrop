import React, { useEffect, useState } from 'react';
import {
  checkDesktopUpdate,
  downloadAndInstallDesktopUpdate,
  isTauriDesktop,
  relaunchDesktopApp,
  type DesktopUpdateInfo,
} from '../services/desktopBridge';

interface DesktopUpdaterBannerProps {
  hasActiveJobs: boolean;
}

const AUTO_CHECK_KEY = 'popdrop-desktop-auto-update';

export const DesktopUpdaterBanner: React.FC<DesktopUpdaterBannerProps> = ({ hasActiveJobs }) => {
  const [available, setAvailable] = useState<DesktopUpdateInfo | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [downloadPct, setDownloadPct] = useState<number | null>(null);
  const [readyToRestart, setReadyToRestart] = useState(false);
  const [dismissed, setDismissed] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [autoCheck, setAutoCheck] = useState<boolean>(() => {
    try {
      return localStorage.getItem(AUTO_CHECK_KEY) !== '0';
    } catch {
      return true;
    }
  });

  useEffect(() => {
    if (!isTauriDesktop() || !autoCheck) return;
    let active = true;
    checkDesktopUpdate().then((info) => {
      if (active && info) setAvailable(info);
    });
    return () => {
      active = false;
    };
  }, [autoCheck]);

  if (!isTauriDesktop()) return null;

  const handleManualCheck = async () => {
    setStatusMsg('Checking for updates...');
    const info = await checkDesktopUpdate();
    if (info) {
      setAvailable(info);
      setDismissed(false);
      setStatusMsg(null);
    } else {
      setStatusMsg('You are up to date (or offline).');
      setTimeout(() => setStatusMsg(null), 3000);
    }
  };

  const handleDownload = async () => {
    setDownloading(true);
    setStatusMsg(null);
    const ok = await downloadAndInstallDesktopUpdate((pct) => setDownloadPct(pct));
    setDownloading(false);
    if (ok) {
      setReadyToRestart(true);
    } else {
      setStatusMsg('Update download failed. Please retry later.');
    }
  };

  const toggleAutoCheck = () => {
    const next = !autoCheck;
    setAutoCheck(next);
    try {
      localStorage.setItem(AUTO_CHECK_KEY, next ? '1' : '0');
    } catch {
      // ignore
    }
  };

  if (readyToRestart) {
    return (
      <div
        role="status"
        className="fixed bottom-4 right-4 z-50 max-w-sm rounded-2xl bg-surface-card border border-mint-green/40 shadow-2xl p-4 flex flex-col gap-2"
      >
        <p className="font-title text-sm text-on-surface">
          Update Ready{available?.version ? ` (v${available.version})` : ''}
        </p>
        <p className="font-body text-xs text-on-surface-variant">
          {hasActiveJobs
            ? 'Jobs are still running — restart when they finish so nothing is interrupted.'
            : 'Restart now to finish installing the signed update.'}
        </p>
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => setReadyToRestart(false)}
            className="px-3 py-1 rounded-full bg-surface-muted font-label text-xs text-on-surface"
          >
            Later
          </button>
          <button
            type="button"
            disabled={hasActiveJobs}
            onClick={relaunchDesktopApp}
            className="px-3.5 py-1 rounded-full bg-primary text-on-primary font-label text-xs disabled:opacity-45"
          >
            Restart Now
          </button>
        </div>
      </div>
    );
  }

  if (available && !dismissed) {
    return (
      <div
        role="status"
        className="fixed bottom-4 right-4 z-50 max-w-sm rounded-2xl bg-surface-card border border-outline-subtle shadow-2xl p-4 flex flex-col gap-2"
      >
        <div className="flex items-start justify-between gap-2">
          <p className="font-title text-sm text-on-surface">
            PopDrop v{available.version} available
          </p>
          <button
            type="button"
            onClick={() => setDismissed(true)}
            aria-label="Dismiss update banner"
            className="text-on-surface-variant hover:text-on-surface text-xs"
          >
            ✕
          </button>
        </div>
        {available.body && (
          <p className="font-body text-xs text-on-surface-variant max-h-20 overflow-y-auto whitespace-pre-wrap">
            {available.body}
          </p>
        )}
        <div className="flex items-center justify-between gap-2 pt-1">
          <label className="inline-flex items-center gap-1.5 font-mono text-[10px] text-on-surface-variant cursor-pointer">
            <input type="checkbox" checked={autoCheck} onChange={toggleAutoCheck} />
            Auto-check
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDismissed(true)}
              className="px-3 py-1 rounded-full bg-surface-muted font-label text-xs text-on-surface"
            >
              Later
            </button>
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownload}
              className="px-3.5 py-1 rounded-full bg-primary text-on-primary font-label text-xs disabled:opacity-50"
            >
              {downloading
                ? downloadPct !== null
                  ? `Downloading ${downloadPct}%`
                  : 'Downloading...'
                : 'Download Update'}
            </button>
          </div>
        </div>
        {statusMsg && <p className="font-mono text-[10px] text-error">{statusMsg}</p>}
      </div>
    );
  }

  return (
    <div className="fixed bottom-2 right-3 z-30 flex items-center gap-2">
      {statusMsg && (
        <span className="font-mono text-[10px] text-on-surface-variant bg-surface-card/90 border border-outline-subtle px-2.5 py-1 rounded-full">
          {statusMsg}
        </span>
      )}
      <button
        type="button"
        onClick={handleManualCheck}
        className="px-2.5 py-1 rounded-full bg-surface-card/85 border border-outline-subtle font-mono text-[10px] text-on-surface-variant hover:text-on-surface"
      >
        Check for Updates
      </button>
    </div>
  );
};
