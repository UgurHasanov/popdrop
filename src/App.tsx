import React, { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import {
  type DropStage,
  type HistoryEntry,
  type PopFile,
  type ProcessedResult,
  type Recipe,
  type WorkspaceTab,
} from './types/popdrop';
import { createPopFile } from './engines/fileClassifier';
import {
  clearHistoryEntries,
  deleteHistoryEntry,
  listHistoryEntries,
  saveHistoryEntry,
} from './engines/historyStore';
import {
  BUILTIN_RECIPES,
  loadCustomRecipes,
  saveCustomRecipes,
} from './recipes/presets';
import { TopBar } from './components/TopBar';
import { DropZone } from './components/DropZone';
import { RadialWheel } from './components/RadialWheel';
import { QuickRecipesBar } from './components/QuickRecipesBar';
import { FloatShelf } from './components/FloatShelf';
import { JobQueueDrawer, type PopJob } from './components/JobQueueDrawer';
import type { RouteAction } from './engines/routerEngine';
import { isSoundMuted, playExportPop, setSoundMuted } from './utils/soundFx';
import {
  getStoredProLicense,
  MONETIZATION_CONFIG,
  type ProLicenseState,
} from './config/monetization';
import { getSeoRoute, type SeoRouteConfig } from './config/seoRoutes';
import type { CatalogTool } from './config/toolCatalog';
import { HELPER_BASE_URL, probeHelperHealth } from './services/engineAdapter';

// Lazy-loaded heavy views & modals (keeps initial Home shell ultra-fast)
const QuickEditor = lazy(() =>
  import('./components/QuickEditor').then((m) => ({ default: m.QuickEditor }))
);
const ResultCard = lazy(() =>
  import('./components/ResultCard').then((m) => ({ default: m.ResultCard }))
);
const QuickRecipesTab = lazy(() =>
  import('./components/QuickRecipesTab').then((m) => ({ default: m.QuickRecipesTab }))
);
const HistoryShelfTab = lazy(() =>
  import('./components/HistoryShelfTab').then((m) => ({ default: m.HistoryShelfTab }))
);
const QrModal = lazy(() =>
  import('./components/QrModal').then((m) => ({ default: m.QrModal }))
);
const MediaCaptureModal = lazy(() =>
  import('./components/MediaCaptureModal').then((m) => ({ default: m.MediaCaptureModal }))
);
const CommandPalette = lazy(() =>
  import('./components/CommandPalette').then((m) => ({ default: m.CommandPalette }))
);
const ProModal = lazy(() =>
  import('./components/ProModal').then((m) => ({ default: m.ProModal }))
);
const ShortcutsModal = lazy(() =>
  import('./components/ShortcutsModal').then((m) => ({ default: m.ShortcutsModal }))
);
const VideoTrimmerView = lazy(() =>
  import('./components/VideoTrimmerView').then((m) => ({ default: m.VideoTrimmerView }))
);
const QrReaderView = lazy(() =>
  import('./components/QrReaderView').then((m) => ({ default: m.QrReaderView }))
);
const HelperSetupModal = lazy(() =>
  import('./components/HelperSetupModal').then((m) => ({ default: m.HelperSetupModal }))
);
const DesktopUpdaterBanner = lazy(() =>
  import('./components/DesktopUpdaterBanner').then((m) => ({ default: m.DesktopUpdaterBanner }))
);
const FeedbackModal = lazy(() =>
  import('./components/FeedbackModal').then((m) => ({ default: m.FeedbackModal }))
);

const LazyFallback: React.FC<{ label?: string }> = ({ label = 'Loading module...' }) => (
  <div className="w-full max-w-md mx-auto rounded-xl bg-surface-card/90 border border-outline-subtle p-6 shadow-sm flex items-center justify-center gap-3 text-on-surface-variant">
    <span className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin" aria-hidden="true" />
    <span className="font-mono text-mono-sm">{label}</span>
  </div>
);

function getInitialDark(): boolean {
  try {
    const stored = localStorage.getItem('popdrop-color-scheme');
    if (stored === 'dark') return true;
    if (stored === 'light') return false;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
  } catch {
    return false;
  }
}

export const App: React.FC = () => {
  const [isDark, setIsDark] = useState<boolean>(getInitialDark);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('drop-zone');
  const [dropStage, setDropStage] = useState<DropStage>('home');

  const [activeFile, setActiveFile] = useState<PopFile | null>(null);
  const [shelfFiles, setShelfFiles] = useState<PopFile[]>([]);
  const [initialTool, setInitialTool] = useState<string | undefined>(undefined);
  const [result, setResult] = useState<ProcessedResult | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progressText, setProgressText] = useState('');
  const [isGrabbing, setIsGrabbing] = useState(false);
  const [grabError, setGrabError] = useState<{ message: string; hint?: string } | null>(null);
  const grabAbortRef = useRef<AbortController | null>(null);
  const [jobs, setJobs] = useState<PopJob[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [cmdPaletteOpen, setCmdPaletteOpen] = useState(false);
  const [proLicense, setProLicense] = useState<ProLicenseState | null>(getStoredProLicense);
  const [proModalOpen, setProModalOpen] = useState(false);
  const [proReason, setProReason] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [isMuted, setIsMuted] = useState<boolean>(isSoundMuted);
  const [isWindowDragging, setIsWindowDragging] = useState(false);
  const [helperOnline, setHelperOnline] = useState(false);
  const [helperSetupOpen, setHelperSetupOpen] = useState(false);
  const [helperSetupReason, setHelperSetupReason] = useState<string | null>(null);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [feedbackContext, setFeedbackContext] = useState<{ tool?: string; error?: string }>({});
  const [prefillDownloadUrl, setPrefillDownloadUrl] = useState<string>('');
  const [seoConfig, setSeoConfig] = useState<SeoRouteConfig>(() =>
    getSeoRoute(typeof window !== 'undefined' ? window.location.pathname : '/')
  );

  const isPro = Boolean(proLicense?.active);

  const [customRecipes, setCustomRecipes] = useState<Recipe[]>(loadCustomRecipes);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const historySearchRef = useRef<HTMLInputElement | null>(null);
  const pendingRecipeRef = useRef<Recipe | null>(null);
  const recipeFileInputRef = useRef<HTMLInputElement | null>(null);

  const allRecipes = [...BUILTIN_RECIPES, ...customRecipes];

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  // Load IndexedDB history
  useEffect(() => {
    listHistoryEntries().then(setHistory);
  }, []);

  // Check local desktop helper health silently on startup + gentle auto-poll every 15s
  useEffect(() => {
    let active = true;
    const poll = () => {
      probeHelperHealth(1500).then((health) => {
        if (active) setHelperOnline(Boolean(health?.ok));
      });
    };
    poll();
    const timer = window.setInterval(poll, 15000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  // Sync SEO route title, meta description & browser popstate
  useEffect(() => {
    document.title = seoConfig.title;
    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) metaDesc.setAttribute('content', seoConfig.description);
  }, [seoConfig]);

  useEffect(() => {
    const onPopState = () => setSeoConfig(getSeoRoute(window.location.pathname));
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const openProModal = useCallback((reason?: string) => {
    setProReason(reason ?? null);
    setProModalOpen(true);
  }, []);

  // Theme sync
  const toggleTheme = useCallback(() => {
    setIsDark((prev) => {
      const next = !prev;
      const prefersDark =
        window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
      const meta = document.querySelector('meta[name="color-scheme"]');
      try {
        if (next === prefersDark) {
          localStorage.removeItem('popdrop-color-scheme');
          if (meta) meta.setAttribute('content', 'light dark');
        } else {
          localStorage.setItem('popdrop-color-scheme', next ? 'dark' : 'light');
          if (meta) meta.setAttribute('content', next ? 'dark' : 'light');
        }
      } catch {
        // ignore
      }
      document.documentElement.classList.toggle('dark', next);
      return next;
    });
  }, []);

  const addJob = useCallback((job: PopJob) => {
    setJobs((prev) => [job, ...prev].slice(0, 12));
  }, []);

  const updateJob = useCallback((id: string, patch: Partial<PopJob>) => {
    setJobs((prev) => prev.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  }, []);

  const handleResultReady = useCallback(async (res: ProcessedResult) => {
    setResult(res);
    playExportPop();
    addJob({
      id: res.id,
      title: res.outputName,
      stage: res.summary,
      status: 'completed',
      progress: 100,
      startedAt: res.createdAt,
      endedAt: Date.now(),
      originalSize: res.originalSize,
      outputSize: res.outputSize,
      engineLabel: 'Browser',
      result: res,
    });
    const entry: HistoryEntry = {
      id: res.id,
      outputName: res.outputName,
      originalName: res.originalName,
      outputFormat: res.outputFormat,
      category: res.category,
      originalSize: res.originalSize,
      outputSize: res.outputSize,
      summary: res.summary,
      blob: res.outputBlob,
      createdAt: res.createdAt,
    };
    await saveHistoryEntry(entry);
    const updated = await listHistoryEntries();
    setHistory(updated);
  }, [addJob]);

  const ingestFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      const nonEmpty = files.filter((f) => f.size > 0);
      const emptyCount = files.length - nonEmpty.length;
      if (emptyCount > 0) {
        showToast(
          `Skipped ${emptyCount} empty (0-byte) file${emptyCount > 1 ? 's' : ''}.`
        );
      }
      if (nonEmpty.length === 0) return;
      const created = await Promise.all(nonEmpty.map((f) => createPopFile(f, f.name)));
      setActiveFile(created[0]);
      setResult(null);
      setInitialTool(undefined);
      if (created.length > 1) {
        setShelfFiles((prev) => [...prev, ...created]);
      }
      setActiveTab('drop-zone');
      setDropStage('wheel');
    },
    [showToast]
  );

  // Global window drag-drop with Full-Window Drag-Over Halo
  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e: DragEvent) => {
      e.preventDefault();
      if (e.dataTransfer?.types?.includes('Files')) {
        dragCounter++;
        setIsWindowDragging(true);
      }
    };
    const onDragOver = (e: DragEvent) => e.preventDefault();
    const onDragLeave = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setIsWindowDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragCounter = 0;
      setIsWindowDragging(false);
      const files = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
      if (files.length > 0) ingestFiles(files);
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [ingestFiles]);

  // Global Clipboard Paste (Ctrl+V / Cmd+V)
  const processClipboardData = useCallback(
    async (items: DataTransferItemList | null, textFallback?: string) => {
      if (items) {
        const files: File[] = [];
        for (const item of Array.from(items)) {
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f) {
              const name =
                f.name && f.name !== 'image.png'
                  ? f.name
                  : `pasted-${Date.now()}.png`;
              files.push(new File([f], name, { type: f.type || 'image/png' }));
            }
          }
        }
        if (files.length > 0) {
          await ingestFiles(files);
          return;
        }
      }

      if (textFallback && textFallback.trim()) {
        const txt = textFallback.trim();
        if (/^https?:\/\/\S+$/i.test(txt)) {
          const blob = new Blob([txt], { type: 'text/plain' });
          const pf = await createPopFile(blob, 'pasted-link.txt', txt);
          pf.category = 'url';
          pf.textContent = txt;
          setActiveFile(pf);
          setResult(null);
          setActiveTab('drop-zone');
          setDropStage('wheel');
        } else {
          const blob = new Blob([txt], { type: 'text/plain;charset=utf-8' });
          const pf = await createPopFile(blob, `pasted-${Date.now()}.txt`);
          setActiveFile(pf);
          setResult(null);
          setActiveTab('drop-zone');
          setDropStage('wheel');
        }
      }
    },
    [ingestFiles]
  );

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
      const text = e.clipboardData?.getData('text/plain');
      processClipboardData(e.clipboardData?.items ?? null, text);
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [processClipboardData]);

  const handlePasteButton = async () => {
    try {
      if (navigator.clipboard?.read) {
        const clipItems = await navigator.clipboard.read();
        for (const ci of clipItems) {
          const imgType = ci.types.find((t) => t.startsWith('image/'));
          if (imgType) {
            const blob = await ci.getType(imgType);
            const file = new File([blob], `clipboard-${Date.now()}.png`, { type: 'image/png' });
            await ingestFiles([file]);
            return;
          }
        }
      }
      const text = await navigator.clipboard.readText();
      if (text) {
        await processClipboardData(null, text);
        return;
      }
    } catch {
      showToast('Press Ctrl+V / Cmd+V anywhere to paste a file, image, or URL.');
    }
  };

  // Global Keyboard Shortcuts (Ctrl+Space, Ctrl+2, Ctrl+F, Ctrl+Shift+D)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'Space') {
        if (activeFile) {
          e.preventDefault();
          setActiveTab('drop-zone');
          setDropStage((s) => (s === 'wheel' ? 'editor' : 'wheel'));
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key === '2') {
        e.preventDefault();
        setActiveTab('history-shelf');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setActiveTab('history-shelf');
        setTimeout(() => historySearchRef.current?.focus(), 50);
      } else if (
        e.key === '?' &&
        !['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)
      ) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        setActiveTab('drop-zone');
        setDropStage('home');
        setTimeout(() => document.getElementById('media-url-input')?.focus(), 50);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeFile]);

  // Web Media Grabber (/api/grab or direct fetch)
  const handleCancelGrab = () => {
    grabAbortRef.current?.abort();
    grabAbortRef.current = null;
    setIsGrabbing(false);
  };

  const handleGrabUrl = async (
    url: string,
    opts?: {
      audioOnly?: boolean;
      quality?: 'best' | '1080' | '720' | 'mp3' | 'm4a';
      subtitles?: boolean;
      cookiesFromBrowser?: string;
    }
  ) => {
    if (!helperOnline) {
      setGrabError({
        message: 'Desktop Helper Not Running.',
        hint: 'Run `npm run server` locally in your terminal to grab web media URLs.',
      });
      return;
    }
    grabAbortRef.current?.abort();
    setGrabError(null);
    setIsGrabbing(true);
    const controller = new AbortController();
    grabAbortRef.current = controller;
    const jobId = `grab-${Date.now()}`;
    addJob({
      id: jobId,
      title: url.replace(/^https?:\/\//i, '').slice(0, 42),
      stage: 'Connecting to local helper...',
      status: 'running',
      progress: 25,
      startedAt: Date.now(),
      engineLabel: 'Local Helper',
      onCancel: () => handleCancelGrab(),
    });
    const timer = window.setTimeout(() => controller.abort(), 125000);
    try {
      const resp = await fetch(`${HELPER_BASE_URL}/api/grab`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          audioOnly: Boolean(opts?.audioOnly),
          quality: opts?.quality,
          subtitles: Boolean(opts?.subtitles),
          cookiesFromBrowser: opts?.cookiesFromBrowser,
        }),
        signal: controller.signal,
      });
      if (!resp.ok) {
        const errJson = await resp.json().catch(() => ({}));
        const err = new Error(errJson.error || `Server returned HTTP ${resp.status}`) as Error & {
          hint?: string;
        };
        if (errJson.hint) err.hint = errJson.hint;
        throw err;
      }
      updateJob(jobId, { stage: 'Receiving media stream...', progress: 80 });
      const blob = await resp.blob();
      if (!blob.size) {
        throw new Error('Downloaded file was empty (0 bytes).');
      }
      const hdrName = resp.headers.get('X-PopDrop-Filename');
      const dispMatch = resp.headers.get('Content-Disposition')?.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i)?.[1];
      const name = hdrName
        ? decodeURIComponent(hdrName)
        : dispMatch
          ? decodeURIComponent(dispMatch)
          : url.split('/').pop()?.split('?')[0] || 'grabbed-media';
      const pf = await createPopFile(blob, name, url);
      updateJob(jobId, {
        title: name,
        stage: 'Ready in wheel',
        status: 'completed',
        progress: 100,
        endedAt: Date.now(),
        outputSize: blob.size,
      });
      setActiveFile(pf);
      setResult(null);
      setActiveTab('drop-zone');
      setDropStage('wheel');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        updateJob(jobId, { stage: 'Cancelled', status: 'cancelled', endedAt: Date.now() });
        showToast('Download cancelled.');
        return;
      }
      const e = err as Error & { hint?: string };
      updateJob(jobId, {
        stage: 'Failed',
        status: 'failed',
        error: e?.message || String(err),
        endedAt: Date.now(),
      });
      setGrabError({
        message: e?.message || String(err),
        hint: e?.hint,
      });
    } finally {
      window.clearTimeout(timer);
      if (grabAbortRef.current === controller) grabAbortRef.current = null;
      setIsGrabbing(false);
    }
  };

  // Batch actions (enforces Polar freeLimits.maxBatchFiles consistently across Wheel & FloatShelf)
  const handleBatchAction = async (action: string) => {
    const targets = shelfFiles.length > 0 ? shelfFiles : activeFile ? [activeFile] : [];
    if (targets.length === 0) return;

    if (
      action.startsWith('batch-') &&
      MONETIZATION_CONFIG.enableProGate &&
      !isPro &&
      targets.length > MONETIZATION_CONFIG.freeLimits.maxBatchFiles
    ) {
      openProModal(
        `Batch-processing ${targets.length} files simultaneously requires PopDrop Pro (${MONETIZATION_CONFIG.proPriceLabel}). Up to ${MONETIZATION_CONFIG.freeLimits.maxBatchFiles} files are free.`
      );
      return;
    }

    const abortCtrl = new AbortController();
    const jobId = `batch-${Date.now()}`;
    const totalInSize = targets.reduce((s, f) => s + f.size, 0);
    setActiveTab('drop-zone');
    setDropStage('editor');
    setIsProcessing(true);
    setProgressText('Running batch operation...');
    addJob({
      id: jobId,
      title: action === 'compute-hashes' && activeFile ? activeFile.name : `${targets.length} files (${action})`,
      stage: 'Loading local engine...',
      status: 'running',
      progress: 12,
      startedAt: Date.now(),
      originalSize: totalInSize,
      engineLabel: 'Browser',
      onCancel: () => abortCtrl.abort(),
    });

    try {
      if (action === 'batch-zip') {
        const { createZipFromFiles } = await import('./engines/utilityEngine');
        if (abortCtrl.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        updateJob(jobId, { stage: 'Compressing archive...', progress: 60 });
        const zipBlob = await createZipFromFiles(
          targets.map((t) => ({ name: t.name, blob: t.blob }))
        );
        updateJob(jobId, { status: 'completed', progress: 100, stage: 'Done', endedAt: Date.now(), outputSize: zipBlob.size });
        await handleResultReady({
          id: crypto.randomUUID(),
          originalName: `${targets.length} files`,
          originalSize: totalInSize,
          originalUrl: targets[0].url,
          outputName: `popdrop-bundle-${Date.now()}.zip`,
          outputFormat: 'ZIP',
          outputSize: zipBlob.size,
          outputBlob: zipBlob,
          outputUrl: URL.createObjectURL(zipBlob),
          category: 'archive',
          summary: `Zipped ${targets.length} files`,
          createdAt: Date.now(),
        });
      } else if (action === 'batch-images-pdf') {
        const { imagesToPdf } = await import('./engines/pdfEngine');
        const imgs = targets.filter((t) => t.category === 'image');
        if (imgs.length === 0) throw new Error('No image files in selection.');
        updateJob(jobId, { stage: 'Building PDF pages...', progress: 55 });
        const pdfBlob = await imagesToPdf(imgs.map((i) => i.blob));
        updateJob(jobId, { status: 'completed', progress: 100, stage: 'Done', endedAt: Date.now(), outputSize: pdfBlob.size });
        await handleResultReady({
          id: crypto.randomUUID(),
          originalName: `${imgs.length} images`,
          originalSize: imgs.reduce((s, f) => s + f.size, 0),
          originalUrl: imgs[0].url,
          outputName: `popdrop-images.pdf`,
          outputFormat: 'PDF',
          outputSize: pdfBlob.size,
          outputBlob: pdfBlob,
          outputUrl: URL.createObjectURL(pdfBlob),
          category: 'pdf',
          summary: `${imgs.length} Images → PDF`,
          createdAt: Date.now(),
        });
      } else if (action === 'batch-merge-pdf') {
        const { mergePdfs } = await import('./engines/pdfEngine');
        const pdfs = targets.filter((t) => t.category === 'pdf');
        if (pdfs.length === 0) throw new Error('No PDF files in selection.');
        updateJob(jobId, { stage: 'Merging PDF pages...', progress: 55 });
        const merged = await mergePdfs(pdfs.map((p) => p.blob));
        updateJob(jobId, { status: 'completed', progress: 100, stage: 'Done', endedAt: Date.now(), outputSize: merged.size });
        await handleResultReady({
          id: crypto.randomUUID(),
          originalName: `${pdfs.length} PDFs`,
          originalSize: pdfs.reduce((s, f) => s + f.size, 0),
          originalUrl: pdfs[0].url,
          outputName: `popdrop-merged.pdf`,
          outputFormat: 'PDF',
          outputSize: merged.size,
          outputBlob: merged,
          outputUrl: URL.createObjectURL(merged),
          category: 'pdf',
          summary: `Merged ${pdfs.length} PDFs`,
          createdAt: Date.now(),
        });
      } else if (action === 'batch-collage') {
        const { createCollage } = await import('./engines/imageEngine');
        const imgs = targets.filter((t) => t.category === 'image');
        if (imgs.length === 0) throw new Error('No image files in selection.');
        updateJob(jobId, { stage: 'Arranging collage...', progress: 55 });
        const colBlob = await createCollage(imgs.map((i) => i.blob));
        updateJob(jobId, { status: 'completed', progress: 100, stage: 'Done', endedAt: Date.now(), outputSize: colBlob.size });
        await handleResultReady({
          id: crypto.randomUUID(),
          originalName: `${imgs.length} images`,
          originalSize: imgs.reduce((s, f) => s + f.size, 0),
          originalUrl: imgs[0].url,
          outputName: `popdrop-collage.png`,
          outputFormat: 'PNG',
          outputSize: colBlob.size,
          outputBlob: colBlob,
          outputUrl: URL.createObjectURL(colBlob),
          category: 'image',
          summary: `${imgs.length}-Photo Collage`,
          createdAt: Date.now(),
        });
      } else if (action === 'batch-webp') {
        const [{ processImage }, { createZipFromFiles }] = await Promise.all([
          import('./engines/imageEngine'),
          import('./engines/utilityEngine'),
        ]);
        const imgs = targets.filter((t) => t.category === 'image');
        if (imgs.length === 0) throw new Error('No image files in selection.');
        const converted: { name: string; blob: Blob }[] = [];
        for (let i = 0; i < imgs.length; i++) {
          if (abortCtrl.signal.aborted) throw new DOMException('Aborted', 'AbortError');
          updateJob(jobId, {
            stage: `Converting ${i + 1}/${imgs.length} → WebP...`,
            progress: Math.round(((i + 0.5) / imgs.length) * 85),
          });
          const img = imgs[i];
          const r = await processImage(img.blob, { format: 'webp', quality: 0.84 });
          const base = img.name.replace(/\.[^/.]+$/, '');
          converted.push({ name: `${base}.webp`, blob: r.blob });
        }
        const zipBlob = await createZipFromFiles(converted);
        updateJob(jobId, { status: 'completed', progress: 100, stage: 'Done', endedAt: Date.now(), outputSize: zipBlob.size });
        await handleResultReady({
          id: crypto.randomUUID(),
          originalName: `${imgs.length} images`,
          originalSize: imgs.reduce((s, f) => s + f.size, 0),
          originalUrl: imgs[0].url,
          outputName: `popdrop-webp-batch.zip`,
          outputFormat: 'ZIP',
          outputSize: zipBlob.size,
          outputBlob: zipBlob,
          outputUrl: URL.createObjectURL(zipBlob),
          category: 'archive',
          summary: `${imgs.length} Images → WebP ZIP`,
          createdAt: Date.now(),
        });
      } else if (action === 'compute-hashes' && activeFile) {
        const { computeFileHashes } = await import('./engines/utilityEngine');
        const hashes = await computeFileHashes(activeFile.blob);
        const txtBlob = new Blob(
          [`SHA-256: ${hashes.sha256}\nSHA-1: ${hashes.sha1}\nMD5: ${hashes.md5}`],
          { type: 'text/plain' }
        );
        updateJob(jobId, { status: 'completed', progress: 100, stage: 'Done', endedAt: Date.now(), outputSize: txtBlob.size });
        await handleResultReady({
          id: crypto.randomUUID(),
          originalName: activeFile.name,
          originalSize: activeFile.size,
          originalUrl: activeFile.url,
          outputName: `${activeFile.name}.hashes.txt`,
          outputFormat: 'HASH',
          outputSize: txtBlob.size,
          outputBlob: txtBlob,
          outputUrl: URL.createObjectURL(txtBlob),
          category: activeFile.category,
          summary: 'SHA-256 / SHA-1 / MD5',
          hashes,
          createdAt: Date.now(),
        });
      }
      setJobs((prev) => prev.filter((j) => j.id !== jobId));
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        updateJob(jobId, { status: 'cancelled', stage: 'Cancelled', endedAt: Date.now() });
        showToast('Batch cancelled.');
      } else {
        updateJob(jobId, { status: 'failed', stage: 'Failed', error: String(err), endedAt: Date.now() });
        showToast(`Batch error: ${String(err)}`);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  // Wheel slice selection
  const handleWheelAction = async (action: string) => {
    if (!activeFile) return;

    if (action.startsWith('batch-')) {
      return handleBatchAction(action);
    }
    if (action === 'pin-shelf') {
      setShelfFiles((prev) =>
        prev.some((f) => f.id === activeFile.id) ? prev : [...prev, activeFile]
      );
      showToast(`Pinned ${activeFile.name} to Float Shelf`);
      return;
    }
    if (action === 'grab-url' && activeFile.sourceUrl) {
      return handleGrabUrl(activeFile.sourceUrl);
    }
    if (action === 'open-trim' && activeFile.category === 'video') {
      if (window.location.pathname !== '/video-trimmer') {
        window.history.pushState({}, '', '/video-trimmer');
        setSeoConfig(getSeoRoute('/video-trimmer'));
      }
      setActiveTab('drop-zone');
      return;
    }

    setInitialTool(action);
    setDropStage('editor');
  };

  // Command Palette Route Execution
  const handleExecuteRoute = async (route: RouteAction) => {
    if (route.targetAction === 'open-qr-modal') {
      setQrModalOpen(true);
      return;
    }
    if (route.targetAction === 'open-record-modal') {
      setRecordModalOpen(true);
      return;
    }
    if (route.targetAction === 'open-shortcuts-modal') {
      setShortcutsOpen(true);
      return;
    }
    if (route.targetAction === 'open-helper-setup') {
      setHelperSetupReason(null);
      setHelperSetupOpen(true);
      return;
    }
    if (route.targetAction === 'open-feedback-modal') {
      setFeedbackContext({});
      setFeedbackOpen(true);
      return;
    }
    if (!activeFile) {
      showToast('Drop or paste a file first, then run any route via Ctrl+K.');
      return;
    }
    if (route.multiHopRoute) {
      const abortCtrl = new AbortController();
      const jobId = `hop-${Date.now()}`;
      setActiveTab('drop-zone');
      setDropStage('editor');
      setIsProcessing(true);
      setProgressText(`Running ${route.label}...`);
      addJob({
        id: jobId,
        title: `${route.label} • ${activeFile.name}`,
        stage: 'Loading multi-hop pipeline...',
        status: 'running',
        progress: 10,
        startedAt: Date.now(),
        originalSize: activeFile.size,
        engineLabel: 'Browser',
        onCancel: () => abortCtrl.abort(),
      });
      try {
        const { executeMultiHopRoute } = await import('./engines/routerEngine');
        const res = await executeMultiHopRoute(
          route.multiHopRoute,
          activeFile,
          (msg, info) => {
            setProgressText(msg);
            updateJob(jobId, { stage: msg, progress: info?.pct ?? 55 });
          },
          { signal: abortCtrl.signal }
        );
        setJobs((prev) => prev.filter((j) => j.id !== jobId));
        await handleResultReady(res);
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          updateJob(jobId, { status: 'cancelled', stage: 'Cancelled', endedAt: Date.now() });
          showToast('Route cancelled.');
        } else {
          updateJob(jobId, { status: 'failed', stage: 'Failed', error: String(err), endedAt: Date.now() });
          showToast(`Multi-hop route failed: ${String(err)}`);
        }
      } finally {
        setIsProcessing(false);
      }
      return;
    }
    if (route.targetAction) {
      setInitialTool(route.targetAction);
      setActiveTab('drop-zone');
      setDropStage('editor');
    }
  };

  const handleTrySample = useCallback(
    async (kind: 'photo' | 'audio' | 'pdf') => {
      const demoMod = await import('./engines/demoFiles');
      const f =
        kind === 'photo'
          ? await demoMod.createSamplePhotoFile()
          : kind === 'audio'
            ? await demoMod.createSampleAudioFile()
            : await demoMod.createSamplePdfFile();
      await ingestFiles([f]);
    },
    [ingestFiles]
  );

  // Run a Quick Recipe
  const executeRecipe = async (recipe: Recipe, target: PopFile) => {
    const abortCtrl = new AbortController();
    const jobId = `rec-${Date.now()}`;
    setActiveTab('drop-zone');
    setDropStage('editor');
    setIsProcessing(true);
    setProgressText(`Running ${recipe.name}...`);
    addJob({
      id: jobId,
      title: `${recipe.name} • ${target.name}`,
      stage: 'Starting recipe...',
      status: 'running',
      progress: 10,
      startedAt: Date.now(),
      originalSize: target.size,
      engineLabel: 'Browser',
      onCancel: () => abortCtrl.abort(),
    });
    try {
      const { runRecipeOnFile } = await import('./recipes/runner');
      const res = await runRecipeOnFile(
        target,
        recipe,
        (lbl, pct) => {
          setProgressText(`${lbl} (${pct}%)`);
          updateJob(jobId, { stage: lbl, progress: pct });
        },
        { signal: abortCtrl.signal }
      );
      setJobs((prev) => prev.filter((j) => j.id !== jobId));
      await handleResultReady(res);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        updateJob(jobId, { status: 'cancelled', stage: 'Cancelled', endedAt: Date.now() });
        showToast('Recipe cancelled.');
      } else {
        updateJob(jobId, { status: 'failed', stage: 'Failed', error: String(err), endedAt: Date.now() });
        showToast(`Recipe failed: ${String(err)}`);
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleRunRecipe = (recipe: Recipe) => {
    if (activeFile) {
      executeRecipe(recipe, activeFile);
    } else {
      pendingRecipeRef.current = recipe;
      recipeFileInputRef.current?.click();
    }
  };

  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleChainOutput = useCallback(async (res: ProcessedResult) => {
    const nextFile = await createPopFile(res.outputBlob, res.outputName);
    setActiveFile(nextFile);
    setResult(null);
    setInitialTool(undefined);
    setActiveTab('drop-zone');
    setDropStage('wheel');
    showToast(`Chained ${res.outputName} into Radial Wheel`);
  }, [showToast]);

  const handleSelectCatalogTool = useCallback((tool: CatalogTool) => {
    if (tool.seoPath && window.location.pathname !== tool.seoPath) {
      window.history.pushState({}, '', tool.seoPath);
      setSeoConfig(getSeoRoute(tool.seoPath));
    }
    if (tool.seoPath === '/video-trimmer' || tool.seoPath === '/qr-reader') {
      setActiveTab('drop-zone');
      return;
    }
    if (activeFile) {
      setInitialTool(tool.targetAction);
      setActiveTab('drop-zone');
      setDropStage('editor');
    } else {
      setInitialTool(tool.targetAction);
      document.querySelector<HTMLInputElement>('input[type="file"][multiple]')?.click();
    }
  }, [activeFile]);

  const handleCopyOutput = async (res: ProcessedResult) => {
    try {
      if (res.extractedText) {
        await navigator.clipboard.writeText(res.extractedText);
        return;
      }
      if (res.outputBlob.type === 'image/png' && 'ClipboardItem' in window) {
        await navigator.clipboard.write([
          new ClipboardItem({ 'image/png': res.outputBlob }),
        ]);
        return;
      }
      await navigator.clipboard.writeText(res.outputName);
    } catch {
      // ignore
    }
  };

  return (
    <div className="relative min-h-screen flex flex-col justify-between overflow-x-hidden">
      {/* Ambient Neo-Pop Soft Color Washes */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div className="absolute -top-32 left-1/4 w-96 h-96 rounded-full bg-coral-tint opacity-70 blur-3xl" />
        <div className="absolute top-1/3 -right-24 w-80 h-80 rounded-full bg-violet-tint opacity-70 blur-3xl" />
        <div className="absolute -bottom-24 left-1/3 w-96 h-96 rounded-full bg-cobalt-tint opacity-60 blur-3xl" />
      </div>

      {/* Hidden file picker for Quick Recipes when no file is active */}
      <input
        ref={recipeFileInputRef}
        type="file"
        className="sr-only"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          const rec = pendingRecipeRef.current;
          pendingRecipeRef.current = null;
          e.target.value = '';
          if (f && rec) {
            const pf = await createPopFile(f, f.name);
            setActiveFile(pf);
            setResult(null);
            executeRecipe(rec, pf);
          }
        }}
      />

      <TopBar
        activeTab={activeTab}
        onSelectTab={(t) => setActiveTab(t)}
        isDark={isDark}
        onToggleTheme={toggleTheme}
        isMuted={isMuted}
        onToggleMute={() => {
          setIsMuted((prev) => {
            const next = !prev;
            setSoundMuted(next);
            return next;
          });
        }}
        onLogoClick={() => {
          if (window.location.pathname !== '/') {
            window.history.pushState({}, '', '/');
            setSeoConfig(getSeoRoute('/'));
          }
          setActiveTab('drop-zone');
          setDropStage('home');
        }}
        onOpenCommandPalette={() => setCmdPaletteOpen(true)}
        onOpenFeedback={() => {
          setFeedbackContext({});
          setFeedbackOpen(true);
        }}
        isPro={isPro}
        onOpenProModal={() => openProModal()}
        historyCount={history.length}
      />

      {/* Toast Notification */}
      {toastMsg && (
        <div
          role="status"
          className="fixed top-20 left-1/2 -translate-x-1/2 z-50 px-5 py-2.5 rounded-full bg-surface-card border border-outline-subtle shadow-lg font-label text-label-md text-on-surface"
        >
          {toastMsg}
        </div>
      )}

      {/* Main Content */}
      <main className="relative z-10 flex-1 flex items-center justify-center w-full max-w-6xl mx-auto px-4 md:px-gutter-xl py-gutter-lg">
        {activeTab === 'drop-zone' && seoConfig.path === '/video-trimmer' && (
          <Suspense fallback={<LazyFallback label="Loading Video Trimmer..." />}>
            <div className="w-full flex flex-col gap-gutter-lg">
              <VideoTrimmerView
                file={activeFile}
                helperOnline={helperOnline}
                onSelectVideoFile={(f) => ingestFiles([f])}
                onResultReady={(res) => handleResultReady(res)}
                onOpenHelperSetup={(reason) => {
                  setHelperSetupReason(reason ?? null);
                  setHelperSetupOpen(true);
                }}
                onBackHome={() => {
                  if (window.location.pathname !== '/') {
                    window.history.pushState({}, '', '/');
                    setSeoConfig(getSeoRoute('/'));
                  }
                  setDropStage('home');
                }}
              />
              {result && (
                <ResultCard
                  result={result}
                  helperOnline={helperOnline}
                  isProcessing={isProcessing}
                  progressText={progressText}
                  onSaveFile={(res) => downloadBlob(res.outputBlob, res.outputName)}
                  onCopyOutput={handleCopyOutput}
                  onBackToWheel={() => {
                    if (window.location.pathname !== '/') {
                      window.history.pushState({}, '', '/');
                      setSeoConfig(getSeoRoute('/'));
                    }
                    setDropStage('wheel');
                  }}
                  onChainNext={(res) => {
                    if (window.location.pathname !== '/') {
                      window.history.pushState({}, '', '/');
                      setSeoConfig(getSeoRoute('/'));
                    }
                    handleChainOutput(res);
                  }}
                  onNewFile={() => {
                    setActiveFile(null);
                    setResult(null);
                    if (window.location.pathname !== '/') {
                      window.history.pushState({}, '', '/');
                      setSeoConfig(getSeoRoute('/'));
                    }
                    setDropStage('home');
                  }}
                />
              )}
            </div>
          </Suspense>
        )}

        {activeTab === 'drop-zone' && seoConfig.path === '/qr-reader' && (
          <Suspense fallback={<LazyFallback label="Loading Local QR Reader..." />}>
            <QrReaderView
              onSendToDownloader={(url) => {
                setPrefillDownloadUrl(url);
                if (window.location.pathname !== '/') {
                  window.history.pushState({}, '', '/');
                  setSeoConfig(getSeoRoute('/'));
                }
                setActiveTab('drop-zone');
                setDropStage('home');
              }}
              onBackHome={() => {
                if (window.location.pathname !== '/') {
                  window.history.pushState({}, '', '/');
                  setSeoConfig(getSeoRoute('/'));
                }
                setDropStage('home');
              }}
            />
          </Suspense>
        )}

        {activeTab === 'drop-zone' && seoConfig.path !== '/video-trimmer' && seoConfig.path !== '/qr-reader' && (
          <>
            {dropStage === 'home' && (
              <DropZone
                seoConfig={seoConfig}
                helperOnline={helperOnline}
                prefillUrl={prefillDownloadUrl}
                onPrefillConsumed={() => setPrefillDownloadUrl('')}
                onFilesSelected={ingestFiles}
                onPasteClick={handlePasteButton}
                onGrabUrl={handleGrabUrl}
                onCancelGrab={handleCancelGrab}
                onOpenQrModal={() => setQrModalOpen(true)}
                onOpenRecordModal={() => setRecordModalOpen(true)}
                onOpenHelperSetup={(reason) => {
                  setHelperSetupReason(reason ?? null);
                  setHelperSetupOpen(true);
                }}
                onSelectCatalogTool={handleSelectCatalogTool}
                onTrySample={handleTrySample}
                isGrabbing={isGrabbing}
                grabError={grabError}
              />
            )}

            {dropStage === 'wheel' && activeFile && (
              <RadialWheel
                file={activeFile}
                multiCount={shelfFiles.length > 1 ? shelfFiles.length : 1}
                isPro={isPro}
                onSelectAction={handleWheelAction}
                onOpenEditor={() => {
                  setInitialTool(undefined);
                  setDropStage('editor');
                }}
                onOpenCommandPalette={() => setCmdPaletteOpen(true)}
                onPinToShelf={() => {
                  setShelfFiles((prev) =>
                    prev.some((f) => f.id === activeFile.id) ? prev : [...prev, activeFile]
                  );
                  showToast(`Pinned ${activeFile.name} to Float Shelf`);
                }}
                onBackToDrop={() => setDropStage('home')}
              />
            )}

            {dropStage === 'editor' && activeFile && (
              <Suspense fallback={<LazyFallback label="Opening Quick Editor..." />}>
                <div className="w-full grid grid-cols-1 lg:grid-cols-12 gap-gutter-lg items-stretch">
                  <QuickEditor
                    file={activeFile}
                    initialTool={initialTool}
                    result={result}
                    isBusy={isProcessing}
                    isPro={isPro}
                    onRequirePro={(reason) => openProModal(reason)}
                    onResultReady={handleResultReady}
                    onProcessingChange={(busy, txt) => {
                      setIsProcessing(busy);
                      if (txt) setProgressText(txt);
                    }}
                    onRegisterJob={addJob}
                    onUpdateJob={updateJob}
                    onDismissJob={(id) => setJobs((prev) => prev.filter((j) => j.id !== id))}
                    onOpenWheel={() => setDropStage('wheel')}
                    onOpenHelperSetup={(reason) => {
                      setHelperSetupReason(reason ?? null);
                      setHelperSetupOpen(true);
                    }}
                    onPinToShelf={() => {
                      setShelfFiles((prev) =>
                        prev.some((f) => f.id === activeFile.id)
                          ? prev
                          : [...prev, activeFile]
                      );
                      showToast(`Pinned ${activeFile.name} to Float Shelf`);
                    }}
                  />
                  <ResultCard
                    result={result}
                    helperOnline={helperOnline}
                    isProcessing={isProcessing}
                    progressText={progressText}
                    onSaveFile={(res) => downloadBlob(res.outputBlob, res.outputName)}
                    onCopyOutput={handleCopyOutput}
                    onBackToWheel={() => setDropStage('wheel')}
                    onChainNext={handleChainOutput}
                    onNewFile={() => {
                      setActiveFile(null);
                      setResult(null);
                      setDropStage('home');
                    }}
                  />
                </div>
              </Suspense>
            )}
          </>
        )}

        {activeTab === 'quick-recipes' && (
          <Suspense fallback={<LazyFallback label="Loading recipes..." />}>
            <QuickRecipesTab
              recipes={allRecipes}
              isPro={isPro}
              onRequirePro={(reason) => openProModal(reason)}
              onRunRecipe={handleRunRecipe}
              onAddRecipe={(rec) => {
                const next = [...customRecipes, rec];
                setCustomRecipes(next);
                saveCustomRecipes(next);
              }}
              onDeleteRecipe={(id) => {
                const next = customRecipes.filter((r) => r.id !== id);
                setCustomRecipes(next);
                saveCustomRecipes(next);
              }}
            />
          </Suspense>
        )}

        {activeTab === 'history-shelf' && (
          <Suspense fallback={<LazyFallback label="Loading history..." />}>
            <HistoryShelfTab
              entries={history}
              searchInputRef={historySearchRef}
              onDownload={(entry) => downloadBlob(entry.blob, entry.outputName)}
              onDelete={async (id) => {
                await deleteHistoryEntry(id);
                setHistory(await listHistoryEntries());
              }}
              onClearAll={async () => {
                await clearHistoryEntries();
                setHistory([]);
              }}
            />
          </Suspense>
        )}
      </main>

      <QuickRecipesBar recipes={allRecipes} onRunRecipe={handleRunRecipe} />

      <FloatShelf
        items={shelfFiles}
        isPro={isPro}
        onRequirePro={(reason) => openProModal(reason)}
        onRemove={(id) => setShelfFiles((prev) => prev.filter((f) => f.id !== id))}
        onMove={(id, dir) => {
          setShelfFiles((prev) => {
            const idx = prev.findIndex((f) => f.id === id);
            if (idx < 0) return prev;
            const targetIdx = idx + dir;
            if (targetIdx < 0 || targetIdx >= prev.length) return prev;
            const copy = [...prev];
            [copy[idx], copy[targetIdx]] = [copy[targetIdx], copy[idx]];
            return copy;
          });
        }}
        onClear={() => setShelfFiles([])}
        onBatchAction={handleBatchAction}
        onSelectSingle={(f) => {
          setActiveFile(f);
          setResult(null);
          setActiveTab('drop-zone');
          setDropStage('editor');
        }}
      />

      <JobQueueDrawer
        jobs={jobs}
        onCancelJob={(id) => {
          const j = jobs.find((x) => x.id === id);
          j?.onCancel?.();
        }}
        onDismissJob={(id) => setJobs((prev) => prev.filter((j) => j.id !== id))}
        onClearFinished={() =>
          setJobs((prev) => prev.filter((j) => j.status === 'running' || j.status === 'queued'))
        }
        onDownloadJob={(job) => {
          if (job.result) downloadBlob(job.result.outputBlob, job.result.outputName);
        }}
        onSaveAllZip={async (list) => {
          const { createZipFromFiles } = await import('./engines/utilityEngine');
          const files = list
            .filter((j) => j.result?.outputBlob)
            .map((j) => ({ name: j.result!.outputName, blob: j.result!.outputBlob }));
          if (files.length === 0) return;
          const zip = await createZipFromFiles(files);
          downloadBlob(zip, `popdrop-jobs-${Date.now()}.zip`);
        }}
        onCopyJob={(job) => {
          if (job.result) handleCopyOutput(job.result);
        }}
        onChainJob={(job) => {
          if (job.result) handleChainOutput(job.result);
        }}
        onReportJob={(job) => {
          setFeedbackContext({
            tool:
              job.engineLabel === 'Local Helper'
                ? 'Local Video/Media Downloader (Helper)'
                : 'General / App Shell',
            error: job.error,
          });
          setFeedbackOpen(true);
        }}
      />

      <Suspense fallback={null}>
        {qrModalOpen && (
          <QrModal
            open={qrModalOpen}
            onClose={() => setQrModalOpen(false)}
            onOpenFullReader={() => {
              if (window.location.pathname !== '/qr-reader') {
                window.history.pushState({}, '', '/qr-reader');
                setSeoConfig(getSeoRoute('/qr-reader'));
              }
              setActiveTab('drop-zone');
            }}
            onSendToDownloader={(url) => {
              setPrefillDownloadUrl(url);
              if (window.location.pathname !== '/') {
                window.history.pushState({}, '', '/');
                setSeoConfig(getSeoRoute('/'));
              }
              setActiveTab('drop-zone');
              setDropStage('home');
            }}
          />
        )}

        {recordModalOpen && (
          <MediaCaptureModal
            open={recordModalOpen}
            onClose={() => setRecordModalOpen(false)}
            onCaptured={(file) => ingestFiles([file])}
          />
        )}

        {cmdPaletteOpen && (
          <CommandPalette
            open={cmdPaletteOpen}
            recipes={allRecipes}
            hasActiveFile={Boolean(activeFile)}
            onClose={() => setCmdPaletteOpen(false)}
            onExecuteRoute={handleExecuteRoute}
            onRunRecipe={handleRunRecipe}
          />
        )}

        {proModalOpen && (
          <ProModal
            open={proModalOpen}
            license={proLicense}
            reason={proReason}
            onClose={() => setProModalOpen(false)}
            onLicenseChange={(next) => {
              setProLicense(next);
              if (next) showToast('PopDrop Pro unlocked!');
            }}
          />
        )}

        {shortcutsOpen && (
          <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
        )}

        {helperSetupOpen && (
          <HelperSetupModal
            open={helperSetupOpen}
            initialReason={helperSetupReason}
            onClose={() => setHelperSetupOpen(false)}
            onHealthChange={(h) => setHelperOnline(Boolean(h?.ok))}
            onOpenFeedback={(tool, error) => {
              setFeedbackContext({ tool, error });
              setFeedbackOpen(true);
            }}
          />
        )}

        {feedbackOpen && (
          <FeedbackModal
            open={feedbackOpen}
            helperOnline={helperOnline}
            initialTool={feedbackContext.tool}
            initialError={feedbackContext.error}
            onClose={() => setFeedbackOpen(false)}
          />
        )}

        {typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window && (
          <DesktopUpdaterBanner
            hasActiveJobs={jobs.some((j) => j.status === 'running' || j.status === 'queued')}
          />
        )}
      </Suspense>

      {/* Full-Window Drag-Over Halo */}
      {isWindowDragging && (
        <div
          aria-live="polite"
          className="fixed inset-0 z-50 pointer-events-none flex items-center justify-center bg-coral-tint/65 backdrop-blur-md border-4 border-dashed border-coral-tangerine m-3 rounded-2xl shadow-2xl"
        >
          <div className="bg-surface-card/95 px-8 py-6 rounded-2xl shadow-xl border border-coral-tangerine/40 flex flex-col items-center gap-2 text-center">
            <span className="material-symbols-outlined text-5xl text-primary" aria-hidden="true">
              cloud_upload
            </span>
            <p className="font-display text-headline-lg text-on-surface">
              Drop anywhere to pop open
            </p>
            <p className="font-mono text-mono-sm text-on-surface-variant">
              100% Local • Zero Bytes Uploaded
            </p>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;
