/**
 * Thin, lazy-loaded Tauri 2 desktop bridge.
 *
 * Every `@tauri-apps/*` import is dynamic so web builds (Vercel) never bundle
 * desktop IPC code into `index-*.js` or `QuickEditor-*.js`.
 */

import type { HelperHealth } from './engineAdapter';
import { SUPPORT_CONFIG } from '../config/support';

export function isTauriDesktop(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export interface DesktopInspectResult {
  ok: boolean;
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

export interface DesktopBinaryConfig {
  ffmpegPath?: string | null;
  ytDlpPath?: string | null;
}

export interface DesktopUpdateInfo {
  version: string;
  body?: string;
  date?: string;
}

/** Validate `http:` / `https:` strictly before opening in system browser. */
export function isSafeExternalUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export async function openExternalUrl(raw: string): Promise<boolean> {
  if (!isSafeExternalUrl(raw)) return false;
  if (isTauriDesktop()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(raw.trim());
      return true;
    } catch {
      return false;
    }
  }
  window.open(raw.trim(), '_blank', 'noopener,noreferrer');
  return true;
}

/**
 * Dedicated mailto: opener locked strictly to PopDrop's configured support email.
 * Keeps `isSafeExternalUrl()` strictly http:/https:-only for QR Reader safety.
 */
export async function openSupportEmail(mailtoUrl: string): Promise<boolean> {
  const expectedPrefix = `mailto:${SUPPORT_CONFIG.supportEmail}`;
  if (!mailtoUrl.startsWith(expectedPrefix)) return false;
  const nextChar = mailtoUrl.charAt(expectedPrefix.length);
  if (nextChar !== '' && nextChar !== '?') return false;

  if (isTauriDesktop()) {
    try {
      const { openUrl } = await import('@tauri-apps/plugin-opener');
      await openUrl(mailtoUrl);
      return true;
    } catch {
      return false;
    }
  }
  window.location.href = mailtoUrl;
  return true;
}

export async function revealInFolder(path: string): Promise<boolean> {
  if (!isTauriDesktop() || !path) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('reveal_in_folder', { path });
    return true;
  } catch {
    return false;
  }
}

export async function probeDesktopTools(): Promise<HelperHealth | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<HelperHealth>('probe_tools');
  } catch {
    return null;
  }
}

export async function pickBinaryPath(tool: 'ffmpeg' | 'yt-dlp'): Promise<string | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { open } = await import('@tauri-apps/plugin-dialog');
    const selected = await open({
      title: `Select ${tool} executable`,
      multiple: false,
      directory: false,
    });
    if (!selected || typeof selected !== 'string') return null;
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('pick_binary_path', { tool, path: selected });
    return selected;
  } catch {
    return null;
  }
}

export async function inspectMediaUrlDesktop(
  url: string,
  playlist = false
): Promise<DesktopInspectResult> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<DesktopInspectResult>('inspect_media_url', { url, playlist });
}

export async function grabMediaUrlDesktop(params: {
  jobId: string;
  url: string;
  quality?: string;
  audioOnly?: boolean;
  subtitles?: boolean;
}): Promise<{ filePath: string; fileName: string; mimeType: string; bytesBase64: string }> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('grab_media_url', params);
}

export async function transcodeMediaDesktop(params: {
  jobId: string;
  inputBytesBase64: string;
  inputName: string;
  format: string;
  startSec?: number;
  endSec?: number;
  bitrate?: string;
  sampleRate?: number;
  channels?: number;
  maxWidth?: number;
  fps?: number;
  gifLoop?: number;
  gifPalette?: boolean;
  voiceClean?: boolean;
  mute?: boolean;
  losslessCopy?: boolean;
  useGpu?: boolean;
}): Promise<{ fileName: string; mimeType: string; encoder: string; bytesBase64: string }> {
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke('transcode_media', params);
}

export async function cancelDesktopJob(jobId: string): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('cancel_job', { jobId });
  } catch {
    // ignore
  }
}

export async function updateYtDlpDesktop(): Promise<{ ok: boolean; output: string }> {
  if (!isTauriDesktop()) {
    return { ok: false, output: 'Updating yt-dlp is only available in the PopDrop desktop app.' };
  }
  const { invoke } = await import('@tauri-apps/api/core');
  return invoke<{ ok: boolean; output: string }>('update_ytdlp');
}

export async function checkDesktopUpdate(): Promise<DesktopUpdateInfo | null> {
  if (!isTauriDesktop()) return null;
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) return null;
    return {
      version: update.version,
      body: update.body ?? undefined,
      date: update.date ?? undefined,
    };
  } catch {
    // Offline or unsigned dry-run build — fail gracefully
    return null;
  }
}

export async function downloadAndInstallDesktopUpdate(
  onProgress?: (pct: number | null) => void
): Promise<boolean> {
  if (!isTauriDesktop()) return false;
  try {
    const { check } = await import('@tauri-apps/plugin-updater');
    const update = await check();
    if (!update) return false;
    let total = 0;
    let downloaded = 0;
    await update.downloadAndInstall((event) => {
      if (event.event === 'Started') {
        total = event.data.contentLength ?? 0;
        onProgress?.(total > 0 ? 0 : null);
      } else if (event.event === 'Progress') {
        downloaded += event.data.chunkLength;
        if (total > 0) {
          onProgress?.(Math.min(100, Math.round((downloaded / total) * 100)));
        }
      } else if (event.event === 'Finished') {
        onProgress?.(100);
      }
    });
    return true;
  } catch {
    return false;
  }
}

export async function relaunchDesktopApp(): Promise<void> {
  if (!isTauriDesktop()) return;
  try {
    const { relaunch } = await import('@tauri-apps/plugin-process');
    await relaunch();
  } catch {
    // ignore
  }
}
