import React, { useCallback, useEffect, useRef, useState } from 'react';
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
import { createCollage, processImage } from './engines/imageEngine';
import { imagesToPdf, mergePdfs } from './engines/pdfEngine';
import { computeFileHashes, createZipFromFiles } from './engines/utilityEngine';
import {
  BUILTIN_RECIPES,
  loadCustomRecipes,
  saveCustomRecipes,
} from './recipes/presets';
import { runRecipeOnFile } from './recipes/runner';
import { TopBar } from './components/TopBar';
import { DropZone } from './components/DropZone';
import { RadialWheel } from './components/RadialWheel';
import { QuickEditor } from './components/QuickEditor';
import { ResultCard } from './components/ResultCard';
import { QuickRecipesBar } from './components/QuickRecipesBar';
import { QuickRecipesTab } from './components/QuickRecipesTab';
import { HistoryShelfTab } from './components/HistoryShelfTab';
import { FloatShelf } from './components/FloatShelf';
import { QrModal } from './components/QrModal';
import { MediaCaptureModal } from './components/MediaCaptureModal';
import { CommandPalette } from './components/CommandPalette';
import { ProModal } from './components/ProModal';
import { ShortcutsModal } from './components/ShortcutsModal';
import { executeMultiHopRoute, type RouteAction } from './engines/routerEngine';
import { isSoundMuted, playExportPop, setSoundMuted } from './utils/soundFx';
import {
  createSampleAudioFile,
  createSamplePdfFile,
  createSamplePhotoFile,
} from './engines/demoFiles';
import { getStoredProLicense, type ProLicenseState } from './config/monetization';
import { getSeoRoute, type SeoRouteConfig } from './config/seoRoutes';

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

  // Check local desktop helper health with 1.5s timeout
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 1500);
    fetch('http://localhost:8787/api/health', { signal: controller.signal })
      .then((r) => setHelperOnline(r.ok))
      .catch(() => setHelperOnline(false))
      .finally(() => window.clearTimeout(timer));
    return () => {
      controller.abort();
      window.clearTimeout(timer);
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

  const handleResultReady = useCallback(async (res: ProcessedResult) => {
    setResult(res);
    playExportPop();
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
  }, []);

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
    opts?: { audioOnly?: boolean; cookiesFromBrowser?: string }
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
    const timer = window.setTimeout(() => controller.abort(), 125000);
    try {
      const resp = await fetch('http://localhost:8787/api/grab', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url,
          audioOnly: Boolean(opts?.audioOnly),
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
      setActiveFile(pf);
      setResult(null);
      setActiveTab('drop-zone');
      setDropStage('wheel');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        showToast('Download cancelled.');
        return;
      }
      const e = err as Error & { hint?: string };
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

  // Batch actions
  const handleBatchAction = async (action: string) => {
    const targets = shelfFiles.length > 0 ? shelfFiles : activeFile ? [activeFile] : [];
    if (targets.length === 0) return;

    setActiveTab('drop-zone');
    setDropStage('editor');
    setIsProcessing(true);
    setProgressText('Running batch operation...');

    try {
      if (action === 'batch-zip') {
        const zipBlob = await createZipFromFiles(
          targets.map((t) => ({ name: t.name, blob: t.blob }))
        );
        await handleResultReady({
          id: crypto.randomUUID(),
          originalName: `${targets.length} files`,
          originalSize: targets.reduce((s, f) => s + f.size, 0),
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
        const imgs = targets.filter((t) => t.category === 'image');
        const pdfBlob = await imagesToPdf(imgs.map((i) => i.blob));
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
        const pdfs = targets.filter((t) => t.category === 'pdf');
        const merged = await mergePdfs(pdfs.map((p) => p.blob));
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
        const imgs = targets.filter((t) => t.category === 'image');
        const colBlob = await createCollage(imgs.map((i) => i.blob));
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
        const imgs = targets.filter((t) => t.category === 'image');
        const converted = await Promise.all(
          imgs.map(async (img) => {
            const r = await processImage(img.blob, { format: 'webp', quality: 0.84 });
            const base = img.name.replace(/\.[^/.]+$/, '');
            return { name: `${base}.webp`, blob: r.blob };
          })
        );
        const zipBlob = await createZipFromFiles(converted);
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
        const hashes = await computeFileHashes(activeFile.blob);
        const txtBlob = new Blob(
          [`SHA-256: ${hashes.sha256}\nSHA-1: ${hashes.sha1}\nMD5: ${hashes.md5}`],
          { type: 'text/plain' }
        );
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
    } catch (err) {
      showToast(`Batch error: ${String(err)}`);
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
    if (!activeFile) {
      showToast('Drop or paste a file first, then run any route via Ctrl+K.');
      return;
    }
    if (route.multiHopRoute) {
      setActiveTab('drop-zone');
      setDropStage('editor');
      setIsProcessing(true);
      setProgressText(`Running ${route.label}...`);
      try {
        const res = await executeMultiHopRoute(route.multiHopRoute, activeFile, (msg) =>
          setProgressText(msg)
        );
        await handleResultReady(res);
      } catch (err) {
        showToast(`Multi-hop route failed: ${String(err)}`);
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
      const f =
        kind === 'photo'
          ? await createSamplePhotoFile()
          : kind === 'audio'
            ? await createSampleAudioFile()
            : await createSamplePdfFile();
      await ingestFiles([f]);
    },
    [ingestFiles]
  );

  // Run a Quick Recipe
  const executeRecipe = async (recipe: Recipe, target: PopFile) => {
    setActiveTab('drop-zone');
    setDropStage('editor');
    setIsProcessing(true);
    setProgressText(`Running ${recipe.name}...`);
    try {
      const res = await runRecipeOnFile(target, recipe, (lbl, pct) =>
        setProgressText(`${lbl} (${pct}%)`)
      );
      await handleResultReady(res);
    } catch (err) {
      showToast(`Recipe failed: ${String(err)}`);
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
        {activeTab === 'drop-zone' && (
          <>
            {dropStage === 'home' && (
              <DropZone
                seoConfig={seoConfig}
                helperOnline={helperOnline}
                onFilesSelected={ingestFiles}
                onPasteClick={handlePasteButton}
                onGrabUrl={handleGrabUrl}
                onCancelGrab={handleCancelGrab}
                onOpenQrModal={() => setQrModalOpen(true)}
                onOpenRecordModal={() => setRecordModalOpen(true)}
                onTrySample={handleTrySample}
                isGrabbing={isGrabbing}
                grabError={grabError}
              />
            )}

            {dropStage === 'wheel' && activeFile && (
              <RadialWheel
                file={activeFile}
                multiCount={shelfFiles.length > 1 ? shelfFiles.length : 1}
                onSelectAction={handleWheelAction}
                onOpenEditor={() => {
                  setInitialTool(undefined);
                  setDropStage('editor');
                }}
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
                  onOpenWheel={() => setDropStage('wheel')}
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
                  onNewFile={() => {
                    setActiveFile(null);
                    setResult(null);
                    setDropStage('home');
                  }}
                />
              </div>
            )}
          </>
        )}

        {activeTab === 'quick-recipes' && (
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
        )}

        {activeTab === 'history-shelf' && (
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

      <QrModal open={qrModalOpen} onClose={() => setQrModalOpen(false)} />

      <MediaCaptureModal
        open={recordModalOpen}
        onClose={() => setRecordModalOpen(false)}
        onCaptured={(file) => ingestFiles([file])}
      />

      <CommandPalette
        open={cmdPaletteOpen}
        recipes={allRecipes}
        hasActiveFile={Boolean(activeFile)}
        onClose={() => setCmdPaletteOpen(false)}
        onExecuteRoute={handleExecuteRoute}
        onRunRecipe={handleRunRecipe}
      />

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

      <ShortcutsModal open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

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
