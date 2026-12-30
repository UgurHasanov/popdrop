import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import {
  CATEGORY_THEME,
  type PopFile,
  type ProcessedResult,
} from '../types/popdrop';
import { formatBytes, formatDuration } from '../engines/fileClassifier';
import {
  createFaviconBundleZip,
  extractColorPalette,
  inspectExif,
  processImage,
  removeBackgroundAI,
  renderImageToCanvas,
  runOCR,
  targetSizeCompress,
  type AnnotationItem,
  type CropRect,
  type ImageFormat,
  type MockupFrameOptions,
  type PrivacyBox,
} from '../engines/imageEngine';
import {
  convertSubtitles,
  extractAudioPeaks,
  transcodeOrTrimMedia,
  type MediaFormat,
} from '../engines/mediaEngine';
import {
  compressPdf,
  imagesToPdf,
  inspectPdf,
  pdfToImages,
  pdfToMarkdown,
  splitPdfByRange,
  stripPdfMetadata,
  textOrMarkdownToPdf,
  unlockPdfWithPassword,
  type PdfInspection,
  type PdfToImagesOptions,
} from '../engines/pdfEngine';
import { decodeHeicViaHelper, getCachedHelperHealth } from '../services/engineAdapter';
import type { MediaAdvancedOptions } from './MediaOptionsPanel';
import type { PopJob } from './JobQueueDrawer';

const ImageAnnotationEditor = lazy(() =>
  import('./ImageAnnotationEditor').then((m) => ({ default: m.ImageAnnotationEditor }))
);
const MediaOptionsPanel = lazy(() =>
  import('./MediaOptionsPanel').then((m) => ({ default: m.MediaOptionsPanel }))
);
const PdfOptionsPanel = lazy(() =>
  import('./PdfOptionsPanel').then((m) => ({ default: m.PdfOptionsPanel }))
);
import {
  csvToJson,
  decodeBase64Utf8,
  detectDataFormat,
  encodeBase64Utf8,
  envToJson,
  jsonToCsv,
  jsonToEnv,
  jsonToToml,
  jsonToYaml,
  latexToHtml,
  latexToPdf,
  markdownToHtml,
  markdownToPdf,
  minifyData,
  prettifyData,
  svgToCssDataUri,
  svgToReactJsx,
  tomlToJson,
  yamlToJson,
} from '../engines/dataEngine';
import { pdfToDocx, tabularToXlsx, type DocxLanguage, type PdfToDocxMode } from '../engines/officeEngine';
import { inspectTarOrGz, tabularToSqlite, tarGzToZip } from '../engines/dbEmailEngine';
import {
  DatabaseEditorCard,
  EmailEditorCard,
  FontEditorCard,
  Model3dEditorCard,
  OfficeEditorCard,
} from './UniversalCards';
const DocEditorModal = lazy(() =>
  import('./DocEditorModal').then((m) => ({ default: m.DocEditorModal }))
);
import { executeMultiHopRoute } from '../engines/routerEngine';
import {
  type TranscribeProgressInfo,
  type WhisperLanguage,
  type WhisperModelId,
  transcribeAudioBlob,
} from '../engines/transcribeEngine';
import { MONETIZATION_CONFIG } from '../config/monetization';
import { playSliderSnap } from '../utils/soundFx';
import { PdfPageGrid } from './PdfPageGrid';
import {
  computeFileHashes,
  createZipFromFiles,
  generateQRBlob,
  inspectZipBlob,
  scanQRFromImageBlob,
  type ZipEntryInfo,
} from '../engines/utilityEngine';

interface QuickEditorProps {
  file: PopFile;
  initialTool?: string;
  result: ProcessedResult | null;
  isBusy?: boolean;
  isPro: boolean;
  onRequirePro: (reason: string) => void;
  onResultReady: (res: ProcessedResult) => void;
  onProcessingChange: (busy: boolean, text?: string) => void;
  onRegisterJob?: (job: PopJob) => void;
  onUpdateJob?: (id: string, patch: Partial<PopJob>) => void;
  onDismissJob?: (id: string) => void;
  onOpenWheel: () => void;
  onOpenHelperSetup?: (reason?: string) => void;
  onPinToShelf: () => void;
}

type ImageSubTab = 'adjust' | 'crop' | 'effects' | 'ai';
type DrawTool = 'none' | 'blur' | 'redact' | 'pen' | 'arrow' | 'rect' | 'text' | 'loupe';

export const QuickEditor: React.FC<QuickEditorProps> = ({
  file,
  initialTool,
  result,
  isBusy = false,
  isPro,
  onRequirePro,
  onResultReady,
  onProcessingChange,
  onRegisterJob,
  onUpdateJob,
  onDismissJob,
  onOpenWheel,
  onOpenHelperSetup,
  onPinToShelf,
}) => {
  const [aiProgress, setAiProgress] = useState<{ label: string; pct: number | null } | null>(null);
  const [showResizePanel, setShowResizePanel] = useState(false);
  const [annotationStudioOpen, setAnnotationStudioOpen] = useState(false);
  const [straightenDeg, setStraightenDeg] = useState(0);
  const [targetSizeKb, setTargetSizeKb] = useState('');
  const [imgPdfSize, setImgPdfSize] = useState<'fit' | 'a4' | 'letter'>('fit');
  const [imgPdfOrient, setImgPdfOrient] = useState<'auto' | 'portrait' | 'landscape'>('auto');
  const [imgPdfMargin, setImgPdfMargin] = useState<number>(0);
  const [mediaAdv, setMediaAdv] = useState<MediaAdvancedOptions>({
    bitrate: '',
    sampleRate: 0,
    channels: 0,
    gifFps: 12,
    gifWidth: 480,
    gifLoop: 0,
    gifPalette: true,
    useGpu: true,
  });
  const mediaAbortRef = useRef<AbortController | null>(null);
  const theme = CATEGORY_THEME[file.category];

  // --- Shared Split Slider State ---
  const [splitPct, setSplitPct] = useState(50);
  const compareRef = useRef<HTMLDivElement>(null);
  const isDraggingSplit = useRef(false);

  // --- Image Studio State ---
  const [imgTab, setImgTab] = useState<ImageSubTab>('adjust');
  const [imgFormat, setImgFormat] = useState<ImageFormat>('webp');
  const [quality, setQuality] = useState(84);
  const [rotateDeg, setRotateDeg] = useState(0);
  const [flipH, setFlipH] = useState(false);
  const [flipV, setFlipV] = useState(false);
  const [aspectPreset, setAspectPreset] = useState<'free' | '1:1' | '16:9' | '9:16'>('free');
  const [cropRect, setCropRect] = useState<CropRect>({ x: 0, y: 0, w: 1, h: 1 });
  const [vignette, setVignette] = useState(0);
  const [grain, setGrain] = useState(0);
  const [dropShadow, setDropShadow] = useState(false);
  const [upscale2x, setUpscale2x] = useState(false);
  const [resizeW, setResizeW] = useState<number>(file.width || 0);
  const [resizeH, setResizeH] = useState<number>(file.height || 0);
  const [lockAspect, setLockAspect] = useState(true);
  const [mockupStyle, setMockupStyle] = useState<MockupFrameOptions['style']>('none');
  const [mockupGradient, setMockupGradient] = useState<MockupFrameOptions['gradient']>('coral-sunset');
  const [mockupTitle, setMockupTitle] = useState('popdrop.app');
  const [privacyBoxes, setPrivacyBoxes] = useState<PrivacyBox[]>([]);
  const [annotations, setAnnotations] = useState<AnnotationItem[]>([]);
  const [drawTool, setDrawTool] = useState<DrawTool>('none');
  const [drawColor, setDrawColor] = useState('#FF6B4A');
  const [exifData, setExifData] = useState<Record<string, unknown> | null>(null);
  const [workingBlob, setWorkingBlob] = useState<Blob>(file.blob);

  // Drawing drag refs
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  const activePenPoints = useRef<{ x: number; y: number }[]>([]);

  // --- Media Trimmer State ---
  const mediaRef = useRef<HTMLVideoElement | HTMLAudioElement | null>(null);
  const [duration, setDuration] = useState<number>(file.duration || 30);
  const [trimIn, setTrimIn] = useState<number>(0);
  const [trimOut, setTrimOut] = useState<number>(file.duration || 30);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [mediaFormat, setMediaFormat] = useState<MediaFormat>(
    file.category === 'audio' ? 'mp3' : 'mp4'
  );
  const [sticker512, setSticker512] = useState(false);
  const [voiceClean, setVoiceClean] = useState(false);
  const [muteVideo, setMuteVideo] = useState(false);
  const [mediaSpeed, setMediaSpeed] = useState<number>(1);
  const [audioFade, setAudioFade] = useState(false);
  const [pdfDpi, setPdfDpi] = useState<72 | 120 | 180>(120);
  const [docxLang, setDocxLang] = useState<DocxLanguage>('auto');
  const [docxMode, setDocxMode] = useState<PdfToDocxMode>('editable');
  const [keepWatermarks, setKeepWatermarks] = useState(false);
  const [autoEquationImages, setAutoEquationImages] = useState(true);
  const [docEditorOpen, setDocEditorOpen] = useState(false);
  const [whisperModel, setWhisperModel] = useState<WhisperModelId>('Xenova/whisper-tiny');
  const [whisperLang, setWhisperLang] = useState<WhisperLanguage>('auto');
  const transcribeAbortRef = useRef<AbortController | null>(null);
  const [livePreviewUrl, setLivePreviewUrl] = useState<string>('');
  const [preferImagePreview, setPreferImagePreview] = useState(false);
  const livePreviewUrlRef = useRef<string>('');
  const trimTrackRef = useRef<HTMLDivElement>(null);
  const draggingTrimHandle = useRef<'in' | 'out' | null>(null);

  // --- PDF / Archive / Text State ---
  const [pdfInfo, setPdfInfo] = useState<PdfInspection | null>(null);
  const [pdfRange, setPdfRange] = useState('1-2');
  const [pdfPassword, setPdfPassword] = useState('');
  const [zipEntries, setZipEntries] = useState<ZipEntryInfo[]>([]);
  const [textDraft, setTextDraft] = useState(file.textContent || '');
  const [statusError, setStatusError] = useState<string | null>(null);

  // Reset per-file state when file changes
  useEffect(() => {
    setWorkingBlob(file.blob);
    setRotateDeg(0);
    setStraightenDeg(0);
    setFlipH(false);
    setFlipV(false);
    setCropRect({ x: 0, y: 0, w: 1, h: 1 });
    setPrivacyBoxes([]);
    setAnnotations([]);
    setVignette(0);
    setGrain(0);
    setDropShadow(false);
    setMockupStyle('none');
    setPreferImagePreview(false);
    setUpscale2x(false);
    setResizeW(file.width || 0);
    setResizeH(file.height || 0);
    setMuteVideo(false);
    setMediaSpeed(1);
    setAudioFade(false);
    setExifData(null);
    setStatusError(null);
    setTextDraft(file.textContent || '');
    setMediaFormat(file.category === 'audio' ? 'mp3' : 'mp4');

    if (initialTool === 'open-crop') setImgTab('crop');
    else if (initialTool === 'strip-exif') setImgTab('effects');
    else if (initialTool === 'open-resize') {
      setImgTab('adjust');
      setShowResizePanel(true);
    } else if (initialTool === 'open-mockup') {
      setImgTab('effects');
      setMockupStyle('macos');
    } else if (initialTool === 'ai-remove-bg' || initialTool === 'run-ocr') setImgTab('ai');
    else setImgTab('adjust');

    if (file.category === 'image') {
      inspectExif(file.blob).then(setExifData);
    } else if (file.category === 'audio' || file.category === 'video') {
      extractAudioPeaks(file.blob).then(setPeaks);
      if (file.duration) {
        setDuration(file.duration);
        setTrimIn(0);
        setTrimOut(file.duration);
      }
    } else if (file.category === 'pdf') {
      inspectPdf(file.blob).then(setPdfInfo).catch(() => {});
    } else if (file.category === 'archive') {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.tar.gz') || lower.endsWith('.tgz') || lower.endsWith('.gz') || lower.endsWith('.tar')) {
        inspectTarOrGz(file.blob, file.name)
          .then((entries) =>
            setZipEntries(entries.map((e) => ({ name: e.name, size: e.size, dir: false, blob: e.blob })))
          )
          .catch(() => {});
      } else {
        inspectZipBlob(file.blob).then(setZipEntries).catch(() => {});
      }
    }
  }, [file, initialTool]);

  // Trigger initial wheel action if requested (deduped for React StrictMode)
  const triggeredRef = useRef<string>('');
  useEffect(() => {
    if (!initialTool) return;
    const key = `${file.id}:${initialTool}`;
    if (triggeredRef.current === key) return;
    triggeredRef.current = key;

    if (file.category === 'image') {
      if (initialTool === 'smart-compress') {
        handleApplyImage({ quality: 0.72, format: 'webp' }, 'Smart Compressed • WebP');
      } else if (initialTool === 'strip-exif') {
        handleApplyImage({ format: 'jpg', quality: 0.92 }, 'EXIF Stripped • Clean JPG');
      } else if (initialTool === 'ai-remove-bg') {
        handleAiRemoveBg();
      } else if (initialTool === 'run-ocr') {
        handleRunOcr();
      }
    } else if (initialTool === 'compute-hashes') {
      handleComputeHashes();
    } else if (initialTool === 'convert-subtitles') {
      handleConvertSubtitles();
    } else if (initialTool === 'text-to-pdf') {
      handleTextToPdf();
    } else if (initialTool === 'text-to-qr') {
      handleTextToQr();
    } else if (initialTool === 'transcribe-srt') {
      handleTranscribe();
    } else if (initialTool === 'json-csv') {
      handleDataAction('json-csv');
    } else if (initialTool === 'json-yaml') {
      handleDataAction('json-yaml');
    } else if (initialTool === 'prettify-minify') {
      handleDataAction('prettify');
    } else if (initialTool === 'base64-toggle') {
      handleDataAction('base64-encode');
    } else if (initialTool === 'md-export') {
      handleDataAction('md-html');
    } else if (initialTool === 'pdf-to-docx') {
      handlePdfToDocx();
    } else if (initialTool === 'pdf-to-images') {
      handlePdfToImages();
    } else if (initialTool === 'tabular-xlsx') {
      handleTabularToXlsx();
    } else if (initialTool === 'tabular-sqlite') {
      handleTabularToSqlite();
    } else if (initialTool === 'toml-json') {
      handleDataAction('toml-json');
    } else if (initialTool === 'svg-jsx') {
      handleSvgToReactJsx();
    } else if (initialTool === 'targz-zip') {
      handleTarGzToZip();
    } else if (initialTool === 'open-doc-editor') {
      setDocEditorOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file.id, initialTool]);

  const hasActiveImageEdits =
    rotateDeg !== 0 ||
    Math.abs(straightenDeg) > 0.1 ||
    flipH ||
    flipV ||
    vignette > 0 ||
    grain > 0 ||
    dropShadow ||
    mockupStyle !== 'none' ||
    privacyBoxes.length > 0 ||
    annotations.length > 0 ||
    cropRect.w < 0.99 ||
    cropRect.h < 0.99;

  // Live composite canvas preview for ALL image effects, geometry, annotations, shadow & mockup frame
  useEffect(() => {
    if (file.category !== 'image') {
      setLivePreviewUrl('');
      return;
    }
    if (!hasActiveImageEdits) {
      if (livePreviewUrlRef.current) {
        URL.revokeObjectURL(livePreviewUrlRef.current);
        livePreviewUrlRef.current = '';
      }
      setLivePreviewUrl('');
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const rendered = await renderImageToCanvas(
          workingBlob,
          {
            format: imgFormat,
            rotateDeg,
            straightenDeg,
            flipH,
            flipV,
            crop: cropRect,
            vignette: vignette / 100,
            grain: grain / 100,
            dropShadow,
            mockup:
              mockupStyle !== 'none'
                ? { style: mockupStyle, gradient: mockupGradient, title: mockupTitle }
                : undefined,
            privacyBoxes,
            annotations,
          },
          720
        );
        if (cancelled) return;
        const blob = await new Promise<Blob | null>((res) =>
          rendered.canvas.toBlob((b) => res(b), 'image/png')
        );
        if (cancelled || !blob) return;
        const nextUrl = URL.createObjectURL(blob);
        if (livePreviewUrlRef.current) URL.revokeObjectURL(livePreviewUrlRef.current);
        livePreviewUrlRef.current = nextUrl;
        setLivePreviewUrl(nextUrl);
      } catch {
        // ignore preview errors
      }
    }, 60);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    file.category,
    workingBlob,
    hasActiveImageEdits,
    imgFormat,
    rotateDeg,
    straightenDeg,
    flipH,
    flipV,
    cropRect,
    vignette,
    grain,
    dropShadow,
    mockupStyle,
    mockupGradient,
    mockupTitle,
    privacyBoxes,
    annotations,
  ]);

  // Revoke live preview blob on unmount
  useEffect(() => {
    return () => {
      if (livePreviewUrlRef.current) URL.revokeObjectURL(livePreviewUrlRef.current);
      transcribeAbortRef.current?.abort();
      mediaAbortRef.current?.abort();
    };
  }, []);

  // Split slider pointer events
  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (isDraggingSplit.current && compareRef.current) {
        const rect = compareRef.current.getBoundingClientRect();
        const pct = ((e.clientX - rect.left) / rect.width) * 100;
        const clamped = Math.max(5, Math.min(95, pct));
        setSplitPct((prev) => {
          if ((prev < 50 && clamped >= 50) || (prev > 50 && clamped <= 50)) {
            playSliderSnap();
          }
          return clamped;
        });
      }
      if (draggingTrimHandle.current && trimTrackRef.current) {
        const rect = trimTrackRef.current.getBoundingClientRect();
        const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        const sec = frac * duration;
        if (draggingTrimHandle.current === 'in') {
          setTrimIn(Math.min(sec, trimOut - 0.1));
        } else {
          setTrimOut(Math.max(sec, trimIn + 0.1));
        }
      }
    };
    const onUp = () => {
      isDraggingSplit.current = false;
      draggingTrimHandle.current = null;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [duration, trimIn, trimOut]);

  // Enter key applies crop when on Crop tab
  useEffect(() => {
    if (file.category !== 'image' || imgTab !== 'crop') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)) {
        e.preventDefault();
        handleApplyImage();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // Media trimmer keyboard shortcuts (Space, Left/Right, I, O)
  useEffect(() => {
    if (file.category !== 'audio' && file.category !== 'video') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return;
      const el = mediaRef.current;
      if (!el) return;

      if (e.code === 'Space') {
        e.preventDefault();
        if (el.paused) {
          el.play();
          setIsPlaying(true);
        } else {
          el.pause();
          setIsPlaying(false);
        }
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        el.currentTime = Math.max(0, el.currentTime - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        el.currentTime = Math.min(duration, el.currentTime + 1);
      } else if (e.key.toLowerCase() === 'i') {
        setTrimIn(Math.min(el.currentTime, trimOut - 0.2));
      } else if (e.key.toLowerCase() === 'o') {
        setTrimOut(Math.max(el.currentTime, trimIn + 0.2));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [file.category, duration, trimIn, trimOut]);

  // --- Image Actions ---
  const buildCurrentImageOptions = (override?: { format?: ImageFormat; quality?: number; upscaleFactor?: 1 | 2 | 4 }) => ({
    format: override?.format ?? imgFormat,
    quality: override?.quality ?? quality / 100,
    rotateDeg,
    straightenDeg,
    flipH,
    flipV,
    crop: cropRect,
    vignette: vignette / 100,
    grain: grain / 100,
    dropShadow,
    upscale2x,
    upscaleFactor: override?.upscaleFactor,
    resize:
      resizeW > 0 &&
      resizeH > 0 &&
      (resizeW !== file.width || resizeH !== file.height)
        ? { width: resizeW, height: resizeH }
        : undefined,
    mockup:
      mockupStyle !== 'none'
        ? { style: mockupStyle, gradient: mockupGradient, title: mockupTitle }
        : undefined,
    privacyBoxes,
    annotations,
  });

  const handleResetEffects = () => {
    setVignette(0);
    setGrain(0);
    setDropShadow(false);
    setMockupStyle('none');
    setPrivacyBoxes([]);
    setAnnotations([]);
    setRotateDeg(0);
    setStraightenDeg(0);
    setFlipH(false);
    setFlipV(false);
    setCropRect({ x: 0, y: 0, w: 1, h: 1 });
    setPreferImagePreview(true);
  };

  const handleExportImageToPdf = async () => {
    setStatusError(null);
    setPreferImagePreview(false);
    onProcessingChange(true, 'Baking effects & exporting PDF...');
    try {
      const composite = await processImage(workingBlob, buildCurrentImageOptions({ format: 'png', quality: 1 }));
      const pdfBlob = await imagesToPdf([composite.blob], {
        pageSize: imgPdfSize,
        orientation: imgPdfOrient,
        marginPt: imgPdfMargin,
      });
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.pdf`,
        outputFormat: 'PDF',
        outputSize: pdfBlob.size,
        outputBlob: pdfBlob,
        outputUrl: URL.createObjectURL(pdfBlob),
        category: 'pdf',
        summary: `Image → PDF (${imgPdfSize.toUpperCase()}${hasActiveImageEdits ? ' • effects baked' : ''})`,
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(`Image to PDF error: ${String(err)}`);
    } finally {
      onProcessingChange(false);
    }
  };

  const handleDecodeHeicViaHelper = async () => {
    setStatusError(null);
    const ctrl = new AbortController();
    const jobId = `heic-${Date.now()}`;
    onRegisterJob?.({
      id: jobId,
      title: `HEIC Decode • ${file.name}`,
      stage: 'Decoding via local ffmpeg helper...',
      status: 'running',
      progress: 35,
      startedAt: Date.now(),
      originalSize: file.size,
      engineLabel: 'Local Helper',
      onCancel: () => ctrl.abort(),
    });
    onProcessingChange(true, 'Decoding HEIC via Local Helper...');
    try {
      const decoded = await decodeHeicViaHelper(file.blob, file.name, 'png', ctrl.signal);
      setWorkingBlob(decoded);
      setPreferImagePreview(true);
      onDismissJob?.(jobId);
      handleApplyImage({ format: imgFormat, quality: quality / 100 }, 'HEIC decoded via Local Helper');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onUpdateJob?.(jobId, { status: 'cancelled', stage: 'Cancelled', endedAt: Date.now() });
      } else {
        onUpdateJob?.(jobId, { status: 'failed', stage: 'Failed', error: String(err), endedAt: Date.now() });
        setStatusError(`HEIC decode failed: ${String(err)}`);
      }
    } finally {
      onProcessingChange(false);
    }
  };

  const handleApplyTargetSize = async () => {
    const kb = Number(targetSizeKb);
    if (!Number.isFinite(kb) || kb < 5) {
      setStatusError('Enter a target size of at least 5 KB.');
      return;
    }
    const fmt: 'jpg' | 'webp' | 'avif' =
      imgFormat === 'jpg' || imgFormat === 'avif' ? imgFormat : 'webp';
    setStatusError(null);
    setPreferImagePreview(false);
    onProcessingChange(true, `Compressing toward ${kb} KB (${fmt.toUpperCase()})...`);
    try {
      const opts = buildCurrentImageOptions({ format: fmt });
      const { format: _f, quality: _q, ...baseOpts } = opts;
      const res = await targetSizeCompress(workingBlob, fmt, kb * 1024, baseOpts);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.${fmt}`,
        outputFormat: fmt.toUpperCase(),
        outputSize: res.blob.size,
        outputBlob: res.blob,
        outputUrl: URL.createObjectURL(res.blob),
        category: 'image',
        summary: `Target ${kb} KB • ${fmt.toUpperCase()} @ ${res.qualityUsed}% (EXIF stripped)`,
        width: res.width,
        height: res.height,
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handleApplyImage = async (
    override?: { format?: ImageFormat; quality?: number; upscaleFactor?: 1 | 2 | 4 },
    customSummary?: string
  ) => {
    setStatusError(null);
    setPreferImagePreview(false);
    onProcessingChange(true, 'Rendering image...');
    try {
      const opts = buildCurrentImageOptions(override);
      const q = opts.quality ?? quality / 100;
      const res = await processImage(workingBlob, opts);

      const base = file.name.replace(/\.[^/.]+$/, '');
      const outUrl = URL.createObjectURL(res.blob);
      const palette = await extractColorPalette(res.blob, 6);

      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.${res.format}`,
        outputFormat: res.format.toUpperCase(),
        outputSize: res.blob.size,
        outputBlob: res.blob,
        outputUrl: outUrl,
        category: 'image',
        summary:
          customSummary ||
          `EXIF stripped • ${res.format.toUpperCase()} (${Math.round(q * 100)}%)`,
        width: res.width,
        height: res.height,
        palette,
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handleAiRemoveBg = async () => {
    setStatusError(null);
    setAiProgress({ label: 'Downloading ONNX model / initializing...', pct: 0 });
    onProcessingChange(true, 'Running local AI background removal...');
    try {
      const transparentPng = await removeBackgroundAI(workingBlob, (pct) => {
        setAiProgress({ label: 'Downloading & running local AI BG removal...', pct });
        onProcessingChange(true, `AI Removing Background (${pct}%)...`);
      });
      setWorkingBlob(transparentPng);
      setImgFormat('png');
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-nobg.png`,
        outputFormat: 'PNG',
        outputSize: transparentPng.size,
        outputBlob: transparentPng,
        outputUrl: URL.createObjectURL(transparentPng),
        category: 'image',
        summary: 'AI Background Removed • Transparent PNG',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(`AI BG Removal error: ${String(err)}`);
    } finally {
      setAiProgress(null);
      onProcessingChange(false);
    }
  };

  const handleRunOcr = async () => {
    setStatusError(null);
    setPreferImagePreview(false);
    setAiProgress({ label: 'Enhancing photo & loading OCR...', pct: 4 });
    onProcessingChange(true, 'Enhancing photo & loading OCR...');
    try {
      const text = await runOCR(
        workingBlob,
        (pct) => {
          const lbl = pct < 25 ? 'Enhancing photo & loading OCR...' : 'OCR recognizing text locally...';
          setAiProgress({ label: lbl, pct });
          onProcessingChange(true, `${lbl} (${pct}%)`);
        },
        { cleanup: true }
      );
      const txtBlob = new Blob([text || '(No text detected)'], { type: 'text/plain;charset=utf-8' });
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-ocr.txt`,
        outputFormat: 'TXT',
        outputSize: txtBlob.size,
        outputBlob: txtBlob,
        outputUrl: URL.createObjectURL(txtBlob),
        category: 'text',
        summary: 'OCR Text Extracted',
        extractedText: text || 'No readable text detected in this image.',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(`OCR error: ${String(err)}`);
    } finally {
      setAiProgress(null);
      onProcessingChange(false);
    }
  };

  const handleScanQrFromImage = async () => {
    setStatusError(null);
    const decoded = await scanQRFromImageBlob(workingBlob);
    if (!decoded) {
      setStatusError('No QR code detected in this image.');
      return;
    }
    const txtBlob = new Blob([decoded], { type: 'text/plain' });
    onResultReady({
      id: crypto.randomUUID(),
      originalName: file.name,
      originalSize: file.size,
      originalUrl: file.url,
      outputName: 'qr-decoded.txt',
      outputFormat: 'QR',
      outputSize: txtBlob.size,
      outputBlob: txtBlob,
      outputUrl: URL.createObjectURL(txtBlob),
      category: 'url',
      summary: 'QR Code Decoded',
      extractedText: decoded,
      createdAt: Date.now(),
    });
  };

  const applyAspectPreset = (preset: 'free' | '1:1' | '16:9' | '9:16') => {
    setAspectPreset(preset);
    if (preset === 'free') {
      setCropRect({ x: 0, y: 0, w: 1, h: 1 });
      return;
    }
    const imgW = file.width || 16;
    const imgH = file.height || 9;
    const imgAspect = imgW / imgH;
    const targetAspect = preset === '1:1' ? 1 : preset === '16:9' ? 16 / 9 : 9 / 16;

    if (imgAspect > targetAspect) {
      const w = targetAspect / imgAspect;
      setCropRect({ x: (1 - w) / 2, y: 0, w, h: 1 });
    } else {
      const h = imgAspect / targetAspect;
      setCropRect({ x: 0, y: (1 - h) / 2, w: 1, h });
    }
  };

  // Canvas overlay pointer handlers for crop/privacy/annotate
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (drawTool === 'none' && imgTab !== 'crop') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    dragStart.current = { x: nx, y: ny };

    if (drawTool === 'pen') {
      activePenPoints.current = [{ x: nx, y: ny }];
    } else if (drawTool === 'text') {
      const txt = window.prompt('Enter annotation text:');
      if (txt) {
        setAnnotations((prev) => [
          ...prev,
          { id: crypto.randomUUID(), type: 'text', color: drawColor, x: nx, y: ny, text: txt },
        ]);
      }
      dragStart.current = null;
    } else if (drawTool === 'loupe') {
      setAnnotations((prev) => [
        ...prev,
        { id: crypto.randomUUID(), type: 'loupe', color: drawColor, x: nx, y: ny },
      ]);
      dragStart.current = null;
    }
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    if (drawTool === 'pen') {
      const rect = e.currentTarget.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
      activePenPoints.current.push({ x: nx, y: ny });
    }
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart.current) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const start = dragStart.current;
    dragStart.current = null;

    const minX = Math.min(start.x, nx);
    const minY = Math.min(start.y, ny);
    const w = Math.abs(nx - start.x);
    const h = Math.abs(ny - start.y);

    if (imgTab === 'crop' && drawTool === 'none' && w > 0.04 && h > 0.04) {
      let cw = w;
      let ch = h;
      if (e.shiftKey) {
        const side = Math.min(cw, ch);
        cw = side;
        ch = side;
      }
      setCropRect({ x: minX, y: minY, w: cw, h: ch });
      return;
    }

    if (drawTool === 'blur' || drawTool === 'redact') {
      if (w > 0.02 && h > 0.02) {
        setPrivacyBoxes((prev) => [
          ...prev,
          { id: crypto.randomUUID(), x: minX, y: minY, w, h, mode: drawTool },
        ]);
      }
    } else if (drawTool === 'pen') {
      if (activePenPoints.current.length > 1) {
        setAnnotations((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: 'pen',
            color: drawColor,
            points: [...activePenPoints.current],
          },
        ]);
      }
      activePenPoints.current = [];
    } else if (drawTool === 'rect' || drawTool === 'arrow') {
      if (w > 0.02 || h > 0.02) {
        setAnnotations((prev) => [
          ...prev,
          {
            id: crypto.randomUUID(),
            type: drawTool,
            color: drawColor,
            x: drawTool === 'arrow' ? start.x : minX,
            y: drawTool === 'arrow' ? start.y : minY,
            w: drawTool === 'arrow' ? nx - start.x : w,
            h: drawTool === 'arrow' ? ny - start.y : h,
          },
        ]);
      }
    }
  };

  // --- Media Actions ---
  const handleProcessMedia = async () => {
    setStatusError(null);
    mediaAbortRef.current?.abort();
    const ctrl = new AbortController();
    mediaAbortRef.current = ctrl;
    const jobId = `media-${Date.now()}`;
    onRegisterJob?.({
      id: jobId,
      title: `${file.name} → ${mediaFormat.toUpperCase()}`,
      stage: `Exporting ${mediaFormat.toUpperCase()}...`,
      status: 'running',
      progress: 8,
      startedAt: Date.now(),
      originalSize: file.size,
      engineLabel: 'Browser',
      onCancel: () => ctrl.abort(),
    });
    onProcessingChange(true, `Exporting ${mediaFormat.toUpperCase()}...`);
    try {
      const outBlob = await transcodeOrTrimMedia(file.blob, file.name, {
        format: mediaFormat,
        startSec: trimIn,
        endSec: trimOut,
        sticker512: mediaFormat === 'gif' && sticker512,
        voiceClean,
        muteVideo,
        speed: mediaSpeed,
        audioFade,
        bitrate: mediaAdv.bitrate || undefined,
        sampleRate: mediaAdv.sampleRate || undefined,
        channels: mediaAdv.channels || undefined,
        maxWidth: mediaFormat === 'gif' ? (sticker512 ? 512 : mediaAdv.gifWidth) : undefined,
        gifFps: mediaFormat === 'gif' ? mediaAdv.gifFps : undefined,
        gifLoop: mediaFormat === 'gif' ? mediaAdv.gifLoop : undefined,
        gifPalette: mediaFormat === 'gif' ? mediaAdv.gifPalette : undefined,
        useGpu: mediaAdv.useGpu,
        signal: ctrl.signal,
        onEngineSelected: (label) =>
          onUpdateJob?.(jobId, {
            engineLabel: label.includes('Helper')
              ? 'Local Helper'
              : label.includes('Desktop')
                ? 'Desktop'
                : 'Browser',
          }),
        onProgress: (pct) => {
          onProcessingChange(true, `Processing Media (${pct}%)...`);
          onUpdateJob?.(jobId, { stage: `Encoding ${mediaFormat.toUpperCase()}...`, progress: pct });
        },
      });
      onDismissJob?.(jobId);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-trimmed.${mediaFormat}`,
        outputFormat: mediaFormat.toUpperCase(),
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: ['mp3', 'wav', 'aac', 'flac', 'ogg', 'm4a', 'opus'].includes(mediaFormat)
          ? 'audio'
          : mediaFormat === 'gif'
            ? 'image'
            : 'video',
        summary: `${formatDuration(trimIn)} → ${formatDuration(trimOut)} • ${mediaFormat.toUpperCase()}${
          voiceClean ? ' • Voice Cleaned' : ''
        }`,
        createdAt: Date.now(),
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onUpdateJob?.(jobId, { status: 'cancelled', stage: 'Cancelled', endedAt: Date.now() });
        setStatusError('Export cancelled.');
      } else {
        onUpdateJob?.(jobId, { status: 'failed', stage: 'Failed', error: String(err), endedAt: Date.now() });
        setStatusError(String(err));
      }
    } finally {
      if (mediaAbortRef.current === ctrl) mediaAbortRef.current = null;
      onProcessingChange(false);
    }
  };

  const handleTranscribe = async () => {
    setStatusError(null);
    transcribeAbortRef.current?.abort();
    const ctrl = new AbortController();
    transcribeAbortRef.current = ctrl;
    const jobId = `whisper-${Date.now()}`;
    onRegisterJob?.({
      id: jobId,
      title: `Transcribe • ${file.name}`,
      stage: 'Preparing audio (16 kHz mono)...',
      status: 'running',
      progress: 2,
      startedAt: Date.now(),
      originalSize: file.size,
      engineLabel: 'Browser',
      onCancel: () => ctrl.abort(),
    });

    let maxPct = 0;
    const updateProgress = (msg: string, info?: TranscribeProgressInfo) => {
      const nextPct = typeof info?.pct === 'number' ? info.pct : maxPct;
      maxPct = Math.max(maxPct, Math.min(100, Math.round(nextPct)));
      const label = info?.label || msg.replace(/\s*\(\d+%\)$/, '');
      setAiProgress({ label, pct: maxPct });
      onProcessingChange(true, `${label} (${maxPct}%)`);
      onUpdateJob?.(jobId, { stage: label, progress: maxPct });
    };

    updateProgress('Preparing audio (16 kHz mono)...', { phase: 'decode', pct: 2, label: 'Preparing audio (16 kHz mono)...' });
    try {
      if (file.category === 'video') {
        const res = await executeMultiHopRoute('video-to-srt', file, updateProgress, {
          model: whisperModel,
          language: whisperLang,
          signal: ctrl.signal,
        });
        onDismissJob?.(jobId);
        onResultReady(res);
      } else {
        const tx = await transcribeAudioBlob(file.blob, {
          inputName: file.name,
          model: whisperModel,
          language: whisperLang,
          signal: ctrl.signal,
          onProgress: updateProgress,
        });
        onDismissJob?.(jobId);
        const base = file.name.replace(/\.[^/.]+$/, '');
        const srtBlob = new Blob([tx.srt], { type: 'text/plain;charset=utf-8' });
        const vttBlob = new Blob([tx.vtt], { type: 'text/vtt;charset=utf-8' });
        const txtBlob = new Blob([tx.text], { type: 'text/plain;charset=utf-8' });
        onResultReady({
          id: crypto.randomUUID(),
          originalName: file.name,
          originalSize: file.size,
          originalUrl: file.url,
          outputName: `${base}.srt`,
          outputFormat: 'SRT',
          outputSize: srtBlob.size,
          outputBlob: srtBlob,
          outputUrl: URL.createObjectURL(srtBlob),
          category: 'text',
          summary: `Whisper AI (${whisperModel.split('/')[1]})`,
          extractedText: tx.text || '(No speech detected)',
          extraDownloads: [
            { label: '.TXT', name: `${base}.txt`, blob: txtBlob },
            { label: '.SRT', name: `${base}.srt`, blob: srtBlob },
            { label: '.VTT', name: `${base}.vtt`, blob: vttBlob },
          ],
          createdAt: Date.now(),
        });
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        onUpdateJob?.(jobId, { status: 'cancelled', stage: 'Cancelled', endedAt: Date.now() });
        setStatusError('Transcription cancelled.');
      } else {
        onUpdateJob?.(jobId, { status: 'failed', stage: 'Failed', error: String(err), endedAt: Date.now() });
        setStatusError(`Transcription error: ${String(err)}`);
      }
    } finally {
      if (transcribeAbortRef.current === ctrl) {
        transcribeAbortRef.current = null;
      }
      setAiProgress(null);
      onProcessingChange(false);
    }
  };

  const handleDataAction = async (
    action:
      | 'json-csv'
      | 'json-yaml'
      | 'toml-json'
      | 'env-json'
      | 'prettify'
      | 'minify'
      | 'base64-encode'
      | 'base64-decode'
      | 'md-html'
      | 'md-pdf'
      | 'latex-html'
      | 'latex-pdf'
  ) => {
    setStatusError(null);
    try {
      const fmt = detectDataFormat(file.name, textDraft);
      const base = file.name.replace(/\.[^/.]+$/, '');
      let outText = textDraft;
      let outExt: string = fmt;
      let summary = '';

      if (action === 'json-csv') {
        if (fmt === 'csv') {
          outText = csvToJson(textDraft, true);
          outExt = 'json';
          summary = 'CSV → JSON';
        } else {
          outText = jsonToCsv(textDraft);
          outExt = 'csv';
          summary = 'JSON → CSV';
        }
      } else if (action === 'json-yaml') {
        if (fmt === 'yaml') {
          outText = yamlToJson(textDraft, true);
          outExt = 'json';
          summary = 'YAML → JSON';
        } else {
          outText = jsonToYaml(textDraft);
          outExt = 'yaml';
          summary = 'JSON → YAML';
        }
      } else if (action === 'toml-json') {
        if (fmt === 'toml') {
          outText = tomlToJson(textDraft, true);
          outExt = 'json';
          summary = 'TOML → JSON';
        } else {
          outText = jsonToToml(textDraft);
          outExt = 'toml';
          summary = 'JSON → TOML';
        }
      } else if (action === 'env-json') {
        if (fmt === 'env') {
          outText = envToJson(textDraft);
          outExt = 'json';
          summary = '.ENV → JSON';
        } else {
          outText = jsonToEnv(textDraft);
          outExt = 'env';
          summary = 'JSON → .ENV';
        }
      } else if (action === 'prettify') {
        outText = prettifyData(textDraft, fmt);
        summary = `Prettified ${fmt.toUpperCase()}`;
      } else if (action === 'minify') {
        outText = minifyData(textDraft, fmt);
        summary = `Minified ${fmt.toUpperCase()}`;
      } else if (action === 'base64-encode') {
        outText = encodeBase64Utf8(textDraft);
        outExt = 'b64.txt';
        summary = 'Base64 Encoded';
      } else if (action === 'base64-decode') {
        outText = decodeBase64Utf8(textDraft);
        outExt = 'txt';
        summary = 'Base64 Decoded';
      } else if (action === 'md-html') {
        outText = markdownToHtml(textDraft, file.name);
        outExt = 'html';
        summary = 'Markdown → HTML';
      } else if (action === 'latex-html') {
        outText = latexToHtml(textDraft, file.name);
        outExt = 'html';
        summary = 'LaTeX → HTML';
      } else if (action === 'md-pdf' || action === 'latex-pdf') {
        const pdfBlob =
          action === 'latex-pdf'
            ? await latexToPdf(textDraft, file.name)
            : await markdownToPdf(textDraft, file.name);
        onResultReady({
          id: crypto.randomUUID(),
          originalName: file.name,
          originalSize: file.size,
          originalUrl: file.url,
          outputName: `${base}.pdf`,
          outputFormat: 'PDF',
          outputSize: pdfBlob.size,
          outputBlob: pdfBlob,
          outputUrl: URL.createObjectURL(pdfBlob),
          category: 'pdf',
          summary: action === 'latex-pdf' ? 'LaTeX → PDF' : 'Markdown → PDF',
          createdAt: Date.now(),
        });
        return;
      }

      setTextDraft(outText);
      const outBlob = new Blob([outText], { type: 'text/plain;charset=utf-8' });
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.${outExt}`,
        outputFormat: outExt.toUpperCase(),
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'data',
        summary,
        extractedText: outText,
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(`Data conversion error: ${String(err)}`);
    }
  };

  const handleFaviconBundle = async () => {
    setStatusError(null);
    onProcessingChange(true, 'Building Favicon Bundle ZIP...');
    try {
      const zipBlob = await createFaviconBundleZip(workingBlob);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-favicons.zip`,
        outputFormat: 'ZIP',
        outputSize: zipBlob.size,
        outputBlob: zipBlob,
        outputUrl: URL.createObjectURL(zipBlob),
        category: 'archive',
        summary: 'Favicon Bundle (16, 32, 180, 512 + ICO)',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handleCompressPdf = async () => {
    setStatusError(null);
    onProcessingChange(true, `Compressing PDF (${pdfDpi} DPI)...`);
    try {
      const outBlob = await compressPdf(file.blob, pdfDpi);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-compressed-${pdfDpi}dpi.pdf`,
        outputFormat: 'PDF',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'pdf',
        summary: `Compressed PDF (${pdfDpi} DPI)`,
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handlePdfToDocx = async () => {
    setStatusError(null);
    onProcessingChange(true, 'Converting PDF → Word (.docx)...');
    try {
      const outBlob = await pdfToDocx(file.blob, (_p, l) => onProcessingChange(true, l), docxLang, {
        mode: docxMode,
        keepWatermarks,
        autoEquationImages,
      });
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.docx`,
        outputFormat: 'DOCX',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'office',
        summary: docxMode === 'exact' ? 'PDF → Word (Exact Visual)' : 'PDF → Word (.docx)',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handleTabularToXlsx = async () => {
    setStatusError(null);
    onProcessingChange(true, 'Building Excel (.xlsx)...');
    try {
      const outBlob = await tabularToXlsx(new Blob([textDraft], { type: 'text/plain' }), file.name);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.xlsx`,
        outputFormat: 'XLSX',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'office',
        summary: 'Tabular → Excel (.xlsx)',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handleTabularToSqlite = async () => {
    setStatusError(null);
    onProcessingChange(true, 'Building SQLite (.sqlite)...');
    try {
      const outBlob = await tabularToSqlite(new Blob([textDraft], { type: 'text/plain' }), file.name);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.sqlite`,
        outputFormat: 'SQLITE',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'database',
        summary: 'Tabular → SQLite (.sqlite)',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handleSvgToReactJsx = async () => {
    const svgText = await file.blob.text();
    const jsx = svgToReactJsx(svgText);
    const cssUri = svgToCssDataUri(svgText);
    const jsxBlob = new Blob([jsx], { type: 'text/plain;charset=utf-8' });
    const cssBlob = new Blob([cssUri], { type: 'text/css;charset=utf-8' });
    const base = file.name.replace(/\.[^/.]+$/, '');
    onResultReady({
      id: crypto.randomUUID(),
      originalName: file.name,
      originalSize: file.size,
      originalUrl: file.url,
      outputName: `${base}.tsx`,
      outputFormat: 'TSX',
      outputSize: jsxBlob.size,
      outputBlob: jsxBlob,
      outputUrl: URL.createObjectURL(jsxBlob),
      category: 'data',
      summary: 'SVG → React JSX Component',
      extractedText: jsx,
      extraDownloads: [{ label: 'CSS Data URI', name: `${base}.css`, blob: cssBlob }],
      createdAt: Date.now(),
    });
  };

  const handleTarGzToZip = async () => {
    setStatusError(null);
    onProcessingChange(true, 'Converting TAR.GZ → .ZIP...');
    try {
      const zipBlob = await tarGzToZip(file.blob, file.name);
      const base = file.name.replace(/(\.tar\.gz|\.tgz|\.gz|\.tar)$/i, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.zip`,
        outputFormat: 'ZIP',
        outputSize: zipBlob.size,
        outputBlob: zipBlob,
        outputUrl: URL.createObjectURL(zipBlob),
        category: 'archive',
        summary: 'Converted Archive → .ZIP',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  // --- PDF Actions ---
  const handleSplitPdf = async () => {
    setStatusError(null);
    onProcessingChange(true, 'Splitting PDF...');
    try {
      const outBlob = await splitPdfByRange(file.blob, pdfRange);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-pages-${pdfRange.replace(/[^0-9,-]/g, '')}.pdf`,
        outputFormat: 'PDF',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'pdf',
        summary: `Split Pages (${pdfRange})`,
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handleUnlockPdf = async () => {
    if (!pdfPassword) return;
    setStatusError(null);
    onProcessingChange(true, 'Unlocking PDF...');
    try {
      const outBlob = await unlockPdfWithPassword(file.blob, pdfPassword);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-unlocked.pdf`,
        outputFormat: 'PDF',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'pdf',
        summary: 'Unlocked PDF',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(`Unlock failed: ${String(err)}`);
    } finally {
      onProcessingChange(false);
    }
  };

  const handlePdfToImages = async (opts?: PdfToImagesOptions) => {
    setStatusError(null);
    const fmt = opts?.format ?? 'png';
    const ext = fmt === 'jpeg' ? 'jpg' : fmt;
    onProcessingChange(true, `Rendering PDF pages to ${ext.toUpperCase()}...`);
    try {
      const imgs = await pdfToImages(file.blob, opts);
      const base = file.name.replace(/\.[^/.]+$/, '');
      if (imgs.length === 1) {
        onResultReady({
          id: crypto.randomUUID(),
          originalName: file.name,
          originalSize: file.size,
          originalUrl: file.url,
          outputName: `${base}-page-1.${ext}`,
          outputFormat: ext.toUpperCase(),
          outputSize: imgs[0].size,
          outputBlob: imgs[0],
          outputUrl: URL.createObjectURL(imgs[0]),
          category: 'image',
          summary: `PDF Page 1 → ${ext.toUpperCase()}${opts?.dpi ? ` (${opts.dpi} DPI)` : ''}`,
          createdAt: Date.now(),
        });
      } else {
        const zipBlob = await createZipFromFiles(
          imgs.map((b, i) => ({ name: `${base}-page-${i + 1}.${ext}`, blob: b }))
        );
        onResultReady({
          id: crypto.randomUUID(),
          originalName: file.name,
          originalSize: file.size,
          originalUrl: file.url,
          outputName: `${base}-pages.zip`,
          outputFormat: 'ZIP',
          outputSize: zipBlob.size,
          outputBlob: zipBlob,
          outputUrl: URL.createObjectURL(zipBlob),
          category: 'archive',
          summary: `${imgs.length} PDF Pages → ${ext.toUpperCase()} ZIP${opts?.dpi ? ` (${opts.dpi} DPI)` : ''}`,
          createdAt: Date.now(),
        });
      }
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handleStripPdfMeta = async () => {
    setStatusError(null);
    onProcessingChange(true, 'Stripping PDF metadata...');
    try {
      const outBlob = await stripPdfMetadata(file.blob);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}-clean.pdf`,
        outputFormat: 'PDF',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'pdf',
        summary: 'PDF Metadata Stripped (Title/Author/Creator)',
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  const handlePdfToMd = async () => {
    setStatusError(null);
    onProcessingChange(true, 'Extracting Markdown from PDF...');
    try {
      const md = await pdfToMarkdown(file.blob);
      const outBlob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.md`,
        outputFormat: 'MD',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'data',
        summary: 'PDF → Markdown (.md)',
        extractedText: md,
        createdAt: Date.now(),
      });
    } catch (err) {
      setStatusError(String(err));
    } finally {
      onProcessingChange(false);
    }
  };

  // --- Text / Archive / Hash Actions ---
  const handleConvertSubtitles = () => {
    const { output, targetExt } = convertSubtitles(textDraft);
    const outBlob = new Blob([output], { type: 'text/plain' });
    const base = file.name.replace(/\.[^/.]+$/, '');
    onResultReady({
      id: crypto.randomUUID(),
      originalName: file.name,
      originalSize: file.size,
      originalUrl: file.url,
      outputName: `${base}.${targetExt}`,
      outputFormat: targetExt.toUpperCase(),
      outputSize: outBlob.size,
      outputBlob: outBlob,
      outputUrl: URL.createObjectURL(outBlob),
      category: 'text',
      summary: `Converted Subtitles → .${targetExt}`,
      extractedText: output,
      createdAt: Date.now(),
    });
  };

  const handleTextToPdf = async () => {
    onProcessingChange(true, 'Generating PDF...');
    try {
      const outBlob = await textOrMarkdownToPdf(textDraft, file.name);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${base}.pdf`,
        outputFormat: 'PDF',
        outputSize: outBlob.size,
        outputBlob: outBlob,
        outputUrl: URL.createObjectURL(outBlob),
        category: 'pdf',
        summary: 'Text / Markdown → PDF',
        createdAt: Date.now(),
      });
    } finally {
      onProcessingChange(false);
    }
  };

  const handleTextToQr = async () => {
    const payload = file.sourceUrl || textDraft.slice(0, 400) || file.name;
    const qrBlob = await generateQRBlob(payload);
    onResultReady({
      id: crypto.randomUUID(),
      originalName: file.name,
      originalSize: file.size,
      originalUrl: file.url,
      outputName: 'popdrop-qr.png',
      outputFormat: 'PNG',
      outputSize: qrBlob.size,
      outputBlob: qrBlob,
      outputUrl: URL.createObjectURL(qrBlob),
      category: 'image',
      summary: 'Custom QR Code Generated',
      createdAt: Date.now(),
    });
  };

  const handleComputeHashes = async () => {
    onProcessingChange(true, 'Calculating SHA-256, SHA-1, MD5...');
    try {
      const hashes = await computeFileHashes(file.blob);
      const report = `File: ${file.name}\nSize: ${file.size} bytes\nSHA-256: ${hashes.sha256}\nSHA-1: ${hashes.sha1}\nMD5: ${hashes.md5}`;
      const txtBlob = new Blob([report], { type: 'text/plain' });
      onResultReady({
        id: crypto.randomUUID(),
        originalName: file.name,
        originalSize: file.size,
        originalUrl: file.url,
        outputName: `${file.name}.sha256.txt`,
        outputFormat: 'HASH',
        outputSize: txtBlob.size,
        outputBlob: txtBlob,
        outputUrl: URL.createObjectURL(txtBlob),
        category: file.category,
        summary: 'SHA-256 / SHA-1 / MD5 Verified',
        hashes,
        createdAt: Date.now(),
      });
    } finally {
      onProcessingChange(false);
    }
  };

  return (
    <section
      aria-label="Inline Quick Editor"
      className="lg:col-span-7 bg-surface-card/90 backdrop-blur-md border border-outline-subtle rounded-xl p-gutter-lg shadow-[0_16px_40px_-12px_rgba(17,24,39,0.08)] flex flex-col justify-start gap-gutter-md"
    >
      {/* Editor Header */}
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <div className="flex items-center gap-3 min-w-0">
          <span className={`w-9 h-9 rounded-md ${theme.tintBg} ${theme.tintText} flex items-center justify-center shrink-0`}>
            <span className="material-symbols-outlined text-title-lg" aria-hidden="true">
              tune
            </span>
          </span>
          <div className="min-w-0">
            <h1 className="font-headline text-title-lg text-on-surface">Quick Editor</h1>
            <p className="font-mono text-mono-sm text-on-surface-variant tabular-nums truncate">
              {file.name} → {result ? `.${result.outputFormat.toLowerCase()}` : theme.label}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {file.category === 'image' && (
            <div
              className="inline-flex items-center gap-1 p-1 rounded-full bg-surface-muted border border-outline-subtle"
              role="group"
              aria-label="Aspect ratio presets"
            >
              {(['free', '1:1', '16:9', '9:16'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyAspectPreset(preset)}
                  className={`px-2.5 py-1 rounded-full font-mono text-mono-sm transition-colors ${
                    aspectPreset === preset
                      ? 'bg-surface-card text-on-surface shadow-sm'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {preset === 'free' ? 'Free' : preset}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={onPinToShelf}
            className="px-3 py-1.5 rounded-full bg-surface-muted hover:bg-outline-subtle text-on-surface font-label text-label-sm"
            title="Add to Float Shelf"
          >
            + Shelf
          </button>
          <button
            type="button"
            onClick={onOpenWheel}
            className="px-3 py-1.5 rounded-full bg-coral-tint text-on-coral-tint hover:opacity-85 font-label text-label-sm"
            title="Open Radial Wheel (Ctrl+Space)"
          >
            Wheel
          </button>
        </div>
      </div>

      {aiProgress && (
        <div role="status" className="rounded-lg bg-violet-tint/70 border border-electric-violet/30 px-4 py-2.5 flex flex-col gap-1.5">
          <div className="flex items-center justify-between gap-2 text-on-violet-tint font-mono text-mono-sm">
            <span className="truncate">{aiProgress.label}</span>
            <div className="flex items-center gap-2 shrink-0">
              {aiProgress.pct !== null && <span className="tabular-nums">{aiProgress.pct}%</span>}
              {transcribeAbortRef.current && (
                <button
                  type="button"
                  onClick={() => transcribeAbortRef.current?.abort()}
                  className="px-2 py-0.5 rounded-full bg-surface-card border border-outline-subtle text-on-surface hover:bg-coral-tint text-[10px] font-label"
                >
                  Cancel
                </button>
              )}
            </div>
          </div>
          <div className="w-full h-2 rounded-full bg-surface-card overflow-hidden">
            <div
              className={`h-full bg-electric-violet transition-all duration-150 ${aiProgress.pct === null ? 'w-1/2 animate-pulse' : ''}`}
              style={aiProgress.pct !== null ? { width: `${aiProgress.pct}%` } : undefined}
            />
          </div>
        </div>
      )}

      {statusError && (
        <div role="alert" className="rounded-lg bg-error/10 border border-error/30 px-4 py-2.5 text-error font-body text-body-md">
          {statusError}
        </div>
      )}

      {/* ==================== IMAGE STUDIO ==================== */}
      {file.category === 'image' && (() => {
        const isNonImageResult =
          Boolean(result) &&
          !result!.outputBlob?.type?.startsWith('image/') &&
          !preferImagePreview &&
          !hasActiveImageEdits;
        const afterSrc = livePreviewUrl
          ? livePreviewUrl
          : !preferImagePreview && result?.outputBlob?.type?.startsWith('image/')
            ? result.outputUrl
            : file.url;

        return (
        <div className="flex flex-col gap-gutter-md">
          {/* Graceful HEIC Browser-vs-Helper notice (no GPL/LGPL HEIC WASM bundled) */}
          {/\.(heic|heif)$/i.test(file.name) && !file.width && workingBlob === file.blob && (
            <div className="rounded-lg bg-amber-tint/70 border border-sunny-amber/40 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-on-amber-tint">
              <span className="font-body text-xs">
                {getCachedHelperHealth()?.ffmpegAvailable
                  ? 'Chrome/Windows does not decode HEIC natively. Use your local ffmpeg helper to convert cleanly.'
                  : 'HEIC decodes natively on Safari/macOS. On Chrome/Windows, run `npm run server` with ffmpeg to decode locally.'}
              </span>
              {getCachedHelperHealth()?.ffmpegAvailable ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleDecodeHeicViaHelper}
                  className="px-3 py-1 rounded-full bg-surface-card border border-sunny-amber/40 font-label text-[11px] hover:opacity-85 disabled:opacity-50"
                >
                  Decode via Local Helper
                </button>
              ) : (
                onOpenHelperSetup && (
                  <button
                    type="button"
                    onClick={() => onOpenHelperSetup('HEIC on Chrome/Windows uses your local ffmpeg helper.')}
                    className="px-3 py-1 rounded-full bg-surface-card border border-sunny-amber/40 font-label text-[11px] hover:opacity-85"
                  >
                    Helper Setup
                  </button>
                )
              )}
            </div>
          )}
          {isNonImageResult ? (
            /* Clean Preview when Image action outputs non-image (.txt OCR, .tsx JSX, .css, hashes, PDF) */
            <div className="relative w-full h-72 rounded-lg overflow-hidden border border-outline-subtle checkerboard-bg flex items-center justify-center p-3">
              <img
                src={livePreviewUrl || file.url}
                alt="Source image"
                className="max-w-full max-h-full object-contain rounded"
              />
              <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-surface-card border border-outline font-mono text-mono-sm text-on-surface shadow-md">
                Source • {formatBytes(file.size)}
              </span>
              <span className="absolute top-3 right-3 px-3 py-1 rounded-full bg-amber-tint border border-sunny-amber/40 font-mono text-mono-sm text-on-amber-tint shadow-md">
                Output: {result!.outputFormat}
              </span>
            </div>
          ) : (
          /* Interactive Before/After Split-Screen Comparison Slider */
          <div
            ref={compareRef}
            id="compare-stage"
            onPointerDown={handleStagePointerDown}
            onPointerMove={handleStagePointerMove}
            onPointerUp={handleStagePointerUp}
            className={`relative w-full h-72 rounded-lg overflow-hidden border border-outline-subtle select-none checkerboard-bg ${
              drawTool !== 'none' || imgTab === 'crop' ? 'cursor-crosshair' : ''
            }`}
          >
            {/* After Image (Full width underneath — live composite canvas or processed output) */}
            <img
              src={afterSrc}
              alt="Processed output preview"
              className="w-full h-full object-contain"
            />

            {/* Before Image (Clipped left half) */}
            <div
              id="before-layer"
              className="absolute inset-y-0 left-0 overflow-hidden border-r-2 border-surface-card pointer-events-none"
              style={{ width: `${splitPct}%` }}
            >
              <img
                src={file.url}
                alt="Original image"
                className="h-full object-contain max-w-none"
                style={{ width: compareRef.current?.clientWidth || 620 }}
              />
            </div>

            {/* Visual Crop / Privacy Overlay */}
            {(cropRect.w < 0.99 || cropRect.h < 0.99) && (
              <div
                className="absolute border-2 border-dashed border-coral-tangerine bg-coral-tangerine/10 pointer-events-none"
                style={{
                  left: `${cropRect.x * 100}%`,
                  top: `${cropRect.y * 100}%`,
                  width: `${cropRect.w * 100}%`,
                  height: `${cropRect.h * 100}%`,
                }}
              />
            )}

            {/* Corner Labels */}
            <span className="absolute top-3 left-3 px-3 py-1 rounded-full bg-surface-card border border-outline font-mono text-mono-sm text-on-surface shadow-md pointer-events-none">
              Original • {formatBytes(file.size)}
            </span>
            <span className="absolute top-3 right-3 px-3 py-1 rounded-full bg-surface-card border border-mint-green font-mono text-mono-sm text-on-success-tint shadow-md pointer-events-none">
              {livePreviewUrl
                ? 'Live Edit Preview'
                : !preferImagePreview && result?.outputBlob?.type?.startsWith('image/')
                  ? `${result.outputFormat} • ${formatBytes(result.outputSize)}`
                  : `${imgFormat.toUpperCase()} Preview`}
            </span>

            {/* Draggable Split Handle */}
            <button
              type="button"
              aria-label="Drag comparison slider"
              onPointerDown={(e) => {
                e.stopPropagation();
                isDraggingSplit.current = true;
              }}
              style={{ left: `${splitPct}%` }}
              className="absolute inset-y-0 -translate-x-1/2 flex items-center justify-center cursor-ew-resize focus-visible:outline-none"
            >
              <div className="w-9 h-9 rounded-full bg-surface-card border-2 border-coral-tangerine shadow-md flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">
                  compare_arrows
                </span>
              </div>
            </button>
          </div>
          )}

          {/* Image Studio Sub-Tabs (4 Clean Scannable Tabs) */}
          <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-full bg-surface-muted border border-outline-subtle self-start">
            {(
              [
                ['adjust', 'Quick Actions'],
                ['crop', 'Adjust & Crop'],
                ['effects', 'Effects & Privacy'],
                ['ai', 'AI & Extract'],
              ] as [ImageSubTab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                disabled={isBusy}
                onClick={() => {
                  setImgTab(id);
                  setDrawTool('none');
                  if (id === 'effects' || id === 'crop') {
                    setPreferImagePreview(true);
                  }
                }}
                className={`px-3.5 py-1.5 rounded-full font-label text-label-md transition-colors disabled:opacity-50 ${
                  imgTab === id
                    ? 'bg-surface-card text-on-surface shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {isBusy && !aiProgress && (
            <div role="status" className="rounded-lg bg-amber-tint/70 border border-sunny-amber/40 px-4 py-2 text-on-amber-tint font-mono text-mono-sm">
              Processing locally in your browser (no uploads)...
            </div>
          )}

          {/* Sub-Tab Controls */}
          {imgTab === 'adjust' && (
            <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 font-label text-label-md text-on-surface">
                  Format:
                  <select
                    value={imgFormat}
                    onChange={(e) => setImgFormat(e.target.value as ImageFormat)}
                    className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1 font-mono text-mono-sm text-on-surface"
                  >
                    {(['webp', 'png', 'jpg', 'avif', 'bmp', 'gif', 'ico', 'svg'] as ImageFormat[]).map(
                      (f) => (
                        <option key={f} value={f}>
                          {f.toUpperCase()}
                        </option>
                      )
                    )}
                  </select>
                </label>

                <label className="flex items-center gap-2 flex-1 min-w-[160px] font-label text-label-md text-on-surface">
                  Quality: <span className="font-mono text-mono-sm tabular-nums">{quality}%</span>
                  <input
                    type="range"
                    min={15}
                    max={100}
                    value={quality}
                    onChange={(e) => setQuality(Number(e.target.value))}
                    className="flex-1 accent-coral-tangerine"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setShowResizePanel((v) => !v)}
                  className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-sm text-on-surface hover:bg-surface-muted"
                >
                  {showResizePanel ? 'Hide Resize ▴' : 'Resize & Social ▾'}
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleExportImageToPdf}
                  className="px-3.5 py-2 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-sm hover:opacity-85 disabled:opacity-50"
                >
                  Export as PDF
                </button>

                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => handleApplyImage()}
                  className="px-5 py-2 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
                >
                  Apply &amp; Pop
                </button>
              </div>

              {/* Target File Size (KB), PDF Page Layout & EXIF strip note */}
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-outline-subtle text-on-surface">
                <div className="inline-flex items-center gap-1.5">
                  <input
                    type="number"
                    min={5}
                    value={targetSizeKb}
                    onChange={(e) => setTargetSizeKb(e.target.value)}
                    placeholder="Target KB"
                    aria-label="Target file size in KB"
                    className="w-24 rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={isBusy || !targetSizeKb}
                    onClick={handleApplyTargetSize}
                    className="px-2.5 py-1 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/35 font-label text-[11px] disabled:opacity-45"
                  >
                    Hit Size
                  </button>
                </div>

                <div className="inline-flex items-center gap-1 font-mono text-[10px]">
                  <span className="text-on-surface-variant">PDF:</span>
                  <select
                    value={imgPdfSize}
                    onChange={(e) => setImgPdfSize(e.target.value as 'fit' | 'a4' | 'letter')}
                    aria-label="Image to PDF page size"
                    className="rounded-full bg-surface-card border border-outline-subtle px-2 py-0.5"
                  >
                    <option value="fit">Fit</option>
                    <option value="a4">A4</option>
                    <option value="letter">Letter</option>
                  </select>
                  {imgPdfSize !== 'fit' && (
                    <select
                      value={imgPdfOrient}
                      onChange={(e) => setImgPdfOrient(e.target.value as 'auto' | 'portrait' | 'landscape')}
                      aria-label="Image to PDF orientation"
                      className="rounded-full bg-surface-card border border-outline-subtle px-2 py-0.5"
                    >
                      <option value="auto">Auto</option>
                      <option value="portrait">Portrait</option>
                      <option value="landscape">Landscape</option>
                    </select>
                  )}
                  <select
                    value={imgPdfMargin}
                    onChange={(e) => setImgPdfMargin(Number(e.target.value))}
                    aria-label="Image to PDF margin"
                    className="rounded-full bg-surface-card border border-outline-subtle px-2 py-0.5"
                  >
                    <option value={0}>0pt</option>
                    <option value={24}>24pt</option>
                    <option value={48}>48pt</option>
                  </select>
                </div>

                <span className="ml-auto font-mono text-[10px] text-on-surface-variant">
                  EXIF/GPS stripped automatically on export
                </span>
              </div>

              {/* Progressive Disclosure: Smart Image Resizer & Social Preset Pack */}
              {showResizePanel && (
                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-outline-subtle">
                  <span className="font-label text-label-sm text-on-surface">Size:</span>
                  <input
                    type="number"
                    min={1}
                    value={resizeW || ''}
                    onChange={(e) => {
                      const w = Math.max(1, Number(e.target.value));
                      setResizeW(w);
                      if (lockAspect && file.width && file.height) {
                        setResizeH(Math.max(1, Math.round((w * file.height) / file.width)));
                      }
                    }}
                    aria-label="Resize width"
                    className="w-20 rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 font-mono text-mono-sm text-on-surface"
                  />
                  <span className="font-mono text-mono-sm text-on-surface-variant">×</span>
                  <input
                    type="number"
                    min={1}
                    value={resizeH || ''}
                    onChange={(e) => {
                      const h = Math.max(1, Number(e.target.value));
                      setResizeH(h);
                      if (lockAspect && file.width && file.height) {
                        setResizeW(Math.max(1, Math.round((h * file.width) / file.height)));
                      }
                    }}
                    aria-label="Resize height"
                    className="w-20 rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 font-mono text-mono-sm text-on-surface"
                  />
                  <button
                    type="button"
                    onClick={() => setLockAspect((v) => !v)}
                    title={lockAspect ? 'Aspect ratio locked' : 'Aspect ratio unlocked'}
                    className={`px-2.5 py-1 rounded-full border font-mono text-[11px] ${
                      lockAspect
                        ? 'bg-coral-tint border-coral-tangerine text-on-coral-tint'
                        : 'bg-surface-card border-outline-subtle text-on-surface-variant'
                    }`}
                  >
                    {lockAspect ? 'Lock' : 'Free'}
                  </button>
                  {[
                    ['50%', 0.5],
                    ['75%', 0.75],
                    ['200%', 2],
                  ].map(([lbl, factor]) => (
                    <button
                      key={String(lbl)}
                      type="button"
                      onClick={() => {
                        const baseW = file.width || 256;
                        const baseH = file.height || 256;
                        setResizeW(Math.round(baseW * Number(factor)));
                        setResizeH(Math.round(baseH * Number(factor)));
                      }}
                      className="px-2.5 py-1 rounded-full bg-surface-card border border-outline-subtle font-mono text-[11px] hover:bg-surface-muted"
                    >
                      {lbl}
                    </button>
                  ))}
                  {[
                    ['IG Story', 1080, 1920],
                    ['YT Thumb', 1280, 720],
                    ['Social', 1200, 675],
                  ].map(([lbl, w, h]) => (
                    <button
                      key={String(lbl)}
                      type="button"
                      onClick={() => {
                        setResizeW(Number(w));
                        setResizeH(Number(h));
                      }}
                      className="px-2.5 py-1 rounded-full bg-violet-tint text-on-violet-tint font-label text-[11px] hover:opacity-85"
                    >
                      {lbl}
                    </button>
                  ))}
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleFaviconBundle}
                    className="ml-auto px-3 py-1 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-[11px] hover:opacity-85 disabled:opacity-50"
                  >
                    Favicon Bundle ZIP
                  </button>
                </div>
              )}
            </div>
          )}

          {imgTab === 'crop' && (
            <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setRotateDeg((r) => (r + 90) % 360)}
                className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md hover:bg-surface-muted"
              >
                Rotate 90°
              </button>
              <button
                type="button"
                onClick={() => setRotateDeg((r) => (r + 180) % 360)}
                className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md hover:bg-surface-muted"
              >
                Rotate 180°
              </button>
              <button
                type="button"
                onClick={() => setFlipH((f) => !f)}
                className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md hover:bg-surface-muted"
              >
                Flip H
              </button>
              <button
                type="button"
                onClick={() => setFlipV((f) => !f)}
                className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md hover:bg-surface-muted"
              >
                Flip V
              </button>
              <button
                type="button"
                onClick={() => applyAspectPreset('free')}
                className="px-3 py-1.5 rounded-full text-on-surface-variant font-label text-label-md hover:text-on-surface"
              >
                Reset Crop
              </button>
              <button
                type="button"
                onClick={() => setAnnotationStudioOpen(true)}
                className="px-3.5 py-1.5 rounded-full bg-coral-tint text-on-coral-tint border border-coral-tangerine/35 font-label text-label-sm hover:opacity-85"
              >
                Crop &amp; Annotate Studio
              </button>
              <button
                type="button"
                onClick={() => handleApplyImage()}
                className="ml-auto px-5 py-1.5 rounded-full bg-primary text-on-primary font-label text-label-md"
              >
                Apply Crop
              </button>
            </div>
          )}

          {imgTab === 'effects' && (
            <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-col gap-3">
              {/* Privacy Row */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setDrawTool(drawTool === 'blur' ? 'none' : 'blur')}
                  className={`px-3 py-1.5 rounded-full border font-label text-label-sm ${
                    drawTool === 'blur'
                      ? 'bg-amber-tint border-sunny-amber text-on-amber-tint'
                      : 'bg-surface-card border-outline-subtle text-on-surface'
                  }`}
                >
                  Blur Area
                </button>
                <button
                  type="button"
                  onClick={() => setDrawTool(drawTool === 'redact' ? 'none' : 'redact')}
                  className={`px-3 py-1.5 rounded-full border font-label text-label-sm ${
                    drawTool === 'redact'
                      ? 'bg-amber-tint border-sunny-amber text-on-amber-tint'
                      : 'bg-surface-card border-outline-subtle text-on-surface'
                  }`}
                >
                  Blackout Box
                </button>
                {(['pen', 'arrow', 'text', 'loupe'] as DrawTool[]).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setDrawTool(drawTool === t ? 'none' : t)}
                    className={`px-2.5 py-1.5 rounded-full border font-label text-label-sm capitalize ${
                      drawTool === t
                        ? 'bg-coral-tint border-coral-tangerine text-on-coral-tint'
                        : 'bg-surface-card border-outline-subtle text-on-surface'
                    }`}
                  >
                    {t}
                  </button>
                ))}
                <input
                  type="color"
                  value={drawColor}
                  onChange={(e) => setDrawColor(e.target.value)}
                  aria-label="Annotation color"
                  className="w-7 h-7 rounded-full border border-outline-subtle cursor-pointer"
                />
                {(privacyBoxes.length > 0 || annotations.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (annotations.length > 0) setAnnotations((a) => a.slice(0, -1));
                      else setPrivacyBoxes((p) => p.slice(0, -1));
                    }}
                    className="px-2.5 py-1 rounded-full text-on-surface-variant font-label text-label-sm"
                  >
                    Undo
                  </button>
                )}
              </div>

              {/* Effects & Mockup Frame Row */}
              <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-outline-subtle">
                <label className="flex items-center gap-1.5 font-label text-label-sm text-on-surface">
                  Vignette
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={vignette}
                    onChange={(e) => {
                      setPreferImagePreview(true);
                      setVignette(Number(e.target.value));
                    }}
                    className="w-20 accent-coral-tangerine"
                  />
                  <span className="font-mono text-[10px] w-7 tabular-nums">{vignette}%</span>
                </label>
                <label className="flex items-center gap-1.5 font-label text-label-sm text-on-surface">
                  Grain
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={grain}
                    onChange={(e) => {
                      setPreferImagePreview(true);
                      setGrain(Number(e.target.value));
                    }}
                    className="w-20 accent-coral-tangerine"
                  />
                  <span className="font-mono text-[10px] w-7 tabular-nums">{grain}%</span>
                </label>
                <label className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface">
                  <input
                    type="checkbox"
                    checked={dropShadow}
                    onChange={(e) => {
                      setPreferImagePreview(true);
                      setDropShadow(e.target.checked);
                    }}
                    className="rounded text-primary"
                  />
                  Shadow
                </label>
                <select
                  value={mockupStyle}
                  onChange={(e) => {
                    setPreferImagePreview(true);
                    setMockupStyle(e.target.value as MockupFrameOptions['style']);
                  }}
                  aria-label="Mockup frame style"
                  className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1 font-label text-label-sm text-on-surface"
                >
                  <option value="none">No Frame</option>
                  <option value="macos">macOS Window</option>
                  <option value="device">Device Bezel</option>
                </select>
                {mockupStyle !== 'none' && (
                  <select
                    value={mockupGradient}
                    onChange={(e) =>
                      setMockupGradient(e.target.value as MockupFrameOptions['gradient'])
                    }
                    aria-label="Mockup background gradient"
                    className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1 font-label text-label-sm text-on-surface"
                  >
                    <option value="coral-sunset">Coral Sunset</option>
                    <option value="violet-pulse">Violet Pulse</option>
                    <option value="mint-breeze">Mint Breeze</option>
                    <option value="cobalt-sky">Cobalt Sky</option>
                    <option value="slate-dark">Slate Dark</option>
                  </select>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-outline-subtle">
                <span className="font-mono text-[11px] text-on-surface-variant" title="Hidden camera and GPS metadata">
                  {exifData && Object.keys(exifData).length > 0
                    ? `Camera/GPS tags found (${Object.keys(exifData).length})`
                    : 'No hidden GPS/camera info found'}
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {hasActiveImageEdits && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleResetEffects}
                      className="px-3 py-1.5 rounded-full bg-surface-card border border-outline-subtle text-on-surface-variant font-label text-label-sm hover:text-on-surface"
                    >
                      Reset Effects
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setAnnotationStudioOpen(true)}
                    className="px-3 py-1.5 rounded-full bg-coral-tint text-on-coral-tint border border-coral-tangerine/35 font-label text-label-sm hover:opacity-85"
                  >
                    Full Studio (Shapes &amp; Steps)
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={handleExportImageToPdf}
                    className="px-3.5 py-1.5 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-sm disabled:opacity-50"
                  >
                    Export as PDF
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    title="Strips hidden EXIF location and camera metadata"
                    onClick={() => handleApplyImage(undefined, 'Privacy-safe (GPS & camera info removed)')}
                    className="px-4 py-1.5 rounded-full bg-primary text-on-primary font-label text-label-md disabled:opacity-50"
                  >
                    Apply &amp; Strip GPS
                  </button>
                </div>
              </div>
            </div>
          )}

          {imgTab === 'ai' && (
            <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={handleAiRemoveBg}
                className="px-4 py-2 rounded-full bg-violet-tint text-on-violet-tint border border-electric-violet/30 font-label text-label-md hover:opacity-85"
              >
                AI Remove BG
              </button>
              <button
                type="button"
                onClick={() => {
                  setUpscale2x(true);
                  handleApplyImage({ format: 'png', quality: 1, upscaleFactor: 2 }, '2x Smart Upscale');
                }}
                className="px-4 py-2 rounded-full bg-coral-tint text-on-coral-tint border border-coral-tangerine/30 font-label text-label-md hover:opacity-85"
              >
                2x Smart Upscale
              </button>
              <button
                type="button"
                onClick={() => {
                  if (MONETIZATION_CONFIG.enableProGate && !isPro) {
                    onRequirePro(
                      `4x AI Image Upscaling requires PopDrop Pro (${MONETIZATION_CONFIG.proPriceLabel}). 2x Upscaling remains free.`
                    );
                    return;
                  }
                  handleApplyImage({ format: 'png', quality: 1, upscaleFactor: 4 }, '4x AI Upscale (Pro)');
                }}
                className="px-4 py-2 rounded-full bg-violet-tint text-on-violet-tint border border-electric-violet/30 font-label text-label-md hover:opacity-85 inline-flex items-center gap-1"
              >
                <span>4x AI Upscale</span>
                {!isPro && <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-surface-card">Pro</span>}
              </button>
              <button
                type="button"
                onClick={handleRunOcr}
                className="px-4 py-2 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/30 font-label text-label-md hover:opacity-85"
              >
                OCR Extract Text
              </button>
              <button
                type="button"
                onClick={handleScanQrFromImage}
                className="px-4 py-2 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/30 font-label text-label-md hover:opacity-85"
              >
                Scan QR in Image
              </button>
              <button
                type="button"
                onClick={handleComputeHashes}
                className="px-4 py-2 rounded-full bg-surface-card text-on-surface border border-outline-subtle font-label text-label-md hover:bg-surface-muted"
              >
                Checksums
              </button>
              {file.name.toLowerCase().endsWith('.svg') && (
                <button
                  type="button"
                  onClick={handleSvgToReactJsx}
                  className="px-4 py-2 rounded-full bg-teal-tint text-on-teal-tint border border-teal-data/40 font-label text-label-md hover:opacity-85"
                >
                  SVG → React JSX
                </button>
              )}
            </div>
          )}
        </div>
        );
      })()}

      {/* ==================== VIDEO / AUDIO SUITE ==================== */}
      {(file.category === 'video' || file.category === 'audio') && (
        <div className="flex flex-col gap-gutter-md">
          {file.category === 'video' ? (
            <video
              ref={(el) => {
                mediaRef.current = el;
              }}
              src={file.url}
              controls
              onLoadedMetadata={(e) => {
                const d = e.currentTarget.duration;
                if (Number.isFinite(d) && d > 0) {
                  setDuration(d);
                  setTrimOut(d);
                }
              }}
              onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
              className="w-full h-60 rounded-lg bg-black object-contain border border-outline-subtle"
            />
          ) : (
            <div className="w-full rounded-lg bg-surface border border-outline-subtle p-4 flex items-center gap-4">
              <button
                type="button"
                onClick={() => {
                  const el = mediaRef.current;
                  if (!el) return;
                  if (el.paused) {
                    el.play();
                    setIsPlaying(true);
                  } else {
                    el.pause();
                    setIsPlaying(false);
                  }
                }}
                aria-label={isPlaying ? 'Pause audio' : 'Play audio'}
                className="w-12 h-12 rounded-full bg-mint-green text-white flex items-center justify-center shrink-0 shadow-sm"
              >
                <span className="material-symbols-outlined text-2xl">
                  {isPlaying ? 'pause' : 'play_arrow'}
                </span>
              </button>
              <audio
                ref={(el) => {
                  mediaRef.current = el;
                }}
                src={file.url}
                onLoadedMetadata={(e) => {
                  const d = e.currentTarget.duration;
                  if (Number.isFinite(d) && d > 0) {
                    setDuration(d);
                    setTrimOut(d);
                  }
                }}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                onEnded={() => setIsPlaying(false)}
                className="flex-1"
                controls
              />
            </div>
          )}

          {/* Timeline Trimmer with Waveform & Glowing In/Out Handles */}
          <div className="bg-surface rounded-lg border border-outline-subtle p-gutter-md flex flex-col gap-gutter-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-electric-violet" aria-hidden="true" />
                <span className="font-label text-label-md text-on-surface">
                  Timeline Trimmer (Space • I/O • ←/→)
                </span>
              </div>
              <span className="font-mono text-mono-sm text-on-violet-tint bg-violet-tint px-2.5 py-0.5 rounded-full tabular-nums">
                {formatDuration(trimIn)} — {formatDuration(trimOut)} ({(trimOut - trimIn).toFixed(1)}s)
              </span>
            </div>

            {/* Waveform & Range Track */}
            <div
              ref={trimTrackRef}
              className="relative h-14 rounded-md bg-surface-muted border border-outline-subtle flex items-center px-2 overflow-hidden select-none"
            >
              <div className="w-full flex items-center justify-between gap-1 opacity-55" aria-hidden="true">
                {(peaks.length ? peaks : Array.from({ length: 36 }, () => 0.4)).map((p, idx) => (
                  <span
                    key={idx}
                    className="w-1 rounded-full bg-electric-violet"
                    style={{ height: `${Math.round(p * 42)}px` }}
                  />
                ))}
              </div>

              {/* Active Selected Range with Draggable Glowing In/Out Handles */}
              <div
                className="absolute inset-y-1 rounded-sm border-2 border-electric-violet bg-electric-violet/15 flex items-center justify-between"
                style={{
                  left: `${(trimIn / Math.max(0.1, duration)) * 100}%`,
                  right: `${100 - (trimOut / Math.max(0.1, duration)) * 100}%`,
                }}
              >
                <button
                  type="button"
                  aria-label="Trim in handle"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    draggingTrimHandle.current = 'in';
                  }}
                  className="w-3 h-8 -ml-1.5 rounded-full bg-electric-violet shadow-[0_0_12px_rgba(139,92,246,0.7)] cursor-ew-resize"
                />
                <button
                  type="button"
                  aria-label="Trim out handle"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    draggingTrimHandle.current = 'out';
                  }}
                  className="w-3 h-8 -mr-1.5 rounded-full bg-electric-violet shadow-[0_0_12px_rgba(139,92,246,0.7)] cursor-ew-resize"
                />
              </div>

              {/* Playhead */}
              <div
                className="absolute inset-y-0 w-0.5 bg-coral-tangerine pointer-events-none"
                style={{ left: `${(currentTime / Math.max(0.1, duration)) * 100}%` }}
              />
            </div>

            {/* Exact Timecode Inputs & Dual Sliders */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <label className="flex items-center gap-2 font-mono text-mono-sm text-on-surface">
                In:
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, duration - 0.1)}
                  step={0.1}
                  value={trimIn}
                  onChange={(e) => setTrimIn(Math.min(Number(e.target.value), trimOut - 0.1))}
                  className="flex-1 accent-electric-violet"
                />
                <span className="w-16 text-right tabular-nums">{formatDuration(trimIn)}</span>
              </label>
              <label className="flex items-center gap-2 font-mono text-mono-sm text-on-surface">
                Out:
                <input
                  type="range"
                  min={0.1}
                  max={duration}
                  step={0.1}
                  value={trimOut}
                  onChange={(e) => setTrimOut(Math.max(Number(e.target.value), trimIn + 0.1))}
                  className="flex-1 accent-electric-violet"
                />
                <span className="w-16 text-right tabular-nums">{formatDuration(trimOut)}</span>
              </label>
            </div>

            {/* Export Options */}
            <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-outline-subtle">
              <select
                value={mediaFormat}
                onChange={(e) => setMediaFormat(e.target.value as MediaFormat)}
                aria-label="Output media format"
                className="rounded-full bg-surface-card border border-outline-subtle px-3.5 py-1.5 font-mono text-mono-sm text-on-surface"
              >
                {file.category === 'video' && (
                  <>
                    <option value="mp4">MP4</option>
                    <option value="mov">MOV</option>
                    <option value="webm">WebM</option>
                    <option value="mkv">MKV</option>
                    <option value="gif">Animated GIF</option>
                  </>
                )}
                <option value="mp3">MP3</option>
                <option value="wav">WAV</option>
                <option value="aac">AAC</option>
                <option value="flac">FLAC</option>
                  <option value="ogg">OGG</option>
                  <option value="m4a">M4A</option>
                  <option value="opus">OPUS</option>
                </select>

              {mediaFormat === 'gif' && (
                <label className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface">
                  <input
                    type="checkbox"
                    checked={sticker512}
                    onChange={(e) => setSticker512(e.target.checked)}
                    className="rounded text-primary"
                  />
                  512×512 Sticker
                </label>
              )}

              <label
                className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface"
                title="Normalizes loudness (LUFS) and trims leading/trailing silence"
              >
                <input
                  type="checkbox"
                  checked={voiceClean}
                  onChange={(e) => setVoiceClean(e.target.checked)}
                  className="rounded text-mint-green"
                />
                Voice Cleaner (Clear Speech)
              </label>

              {file.category === 'video' && (
                <label className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface">
                  <input
                    type="checkbox"
                    checked={muteVideo}
                    onChange={(e) => setMuteVideo(e.target.checked)}
                    className="rounded text-primary"
                  />
                  Mute Video
                </label>
              )}

              <label className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface">
                <input
                  type="checkbox"
                  checked={audioFade}
                  onChange={(e) => setAudioFade(e.target.checked)}
                  className="rounded text-electric-violet"
                />
                Fade In/Out (1.5s)
              </label>

              <label className="inline-flex items-center gap-1.5 font-label text-label-sm text-on-surface">
                Speed:
                <select
                  value={mediaSpeed}
                  onChange={(e) => setMediaSpeed(Number(e.target.value))}
                  aria-label="Playback speed"
                  className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 font-mono text-mono-sm text-on-surface"
                >
                  {[0.5, 1, 1.25, 1.5, 2].map((sp) => (
                    <option key={sp} value={sp}>
                      {sp}×
                    </option>
                  ))}
                </select>
              </label>

              <button
                type="button"
                onClick={handleProcessMedia}
                className="ml-auto px-5 py-2 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90"
              >
                Trim &amp; Export
              </button>
            </div>

            <Suspense fallback={null}>
              <MediaOptionsPanel
                mediaFormat={mediaFormat}
                isVideo={file.category === 'video'}
                options={mediaAdv}
                onChange={setMediaAdv}
              />
            </Suspense>

            {/* Local AI Whisper Transcription & Auto-Subtitles */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-outline-subtle">
              <span className="font-label text-label-sm text-on-surface">
                Whisper AI Transcription:
              </span>
              <select
                value={whisperModel}
                onChange={(e) => {
                  const val = e.target.value as WhisperModelId;
                  if (val === 'Xenova/whisper-base' && MONETIZATION_CONFIG.enableProGate && !isPro) {
                    onRequirePro(
                      `High-accuracy whisper-base transcription requires PopDrop Pro (${MONETIZATION_CONFIG.proPriceLabel}). whisper-tiny remains free.`
                    );
                    return;
                  }
                  setWhisperModel(val);
                }}
                aria-label="Whisper model"
                className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1 font-mono text-mono-sm text-on-surface"
              >
                <option value="Xenova/whisper-tiny">whisper-tiny (Free)</option>
                <option value="Xenova/whisper-base">
                  whisper-base {!isPro ? '(Pro)' : '(Accurate)'}
                </option>
              </select>
              <select
                value={whisperLang}
                onChange={(e) => setWhisperLang(e.target.value as WhisperLanguage)}
                aria-label="Whisper language"
                className="rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 font-mono text-mono-sm text-on-surface"
              >
                <option value="auto">Auto Lang</option>
                <option value="en">EN</option>
                <option value="az">AZ</option>
                <option value="tr">TR</option>
                <option value="ru">RU</option>
                <option value="fr">FR</option>
              </select>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleTranscribe}
                className="ml-auto px-4 py-1.5 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/40 font-label text-label-md hover:opacity-85 disabled:opacity-50"
              >
                Transcribe / SRT
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================== PDF SUITE ==================== */}
      {file.category === 'pdf' && (
        <div className="flex flex-col gap-gutter-md bg-surface rounded-lg border border-outline-subtle p-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="font-title text-title-md text-on-surface">
                {pdfInfo ? `${pdfInfo.pageCount} Pages` : 'Inspecting PDF...'}
              </span>
              {pdfInfo?.isSigned && (
                <span className="px-2.5 py-0.5 rounded-full bg-success-tint text-on-success-tint font-mono text-mono-sm">
                  Digitally Signed
                </span>
              )}
              {pdfInfo?.isEncrypted && (
                <span className="px-2.5 py-0.5 rounded-full bg-amber-tint text-on-amber-tint font-mono text-mono-sm">
                  Password Protected
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={handleComputeHashes}
              className="px-3 py-1 rounded-full bg-surface-card border border-outline-subtle font-label text-label-sm"
            >
              Compute Checksums
            </button>
          </div>

          {pdfInfo?.isEncrypted && (
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={pdfPassword}
                onChange={(e) => setPdfPassword(e.target.value)}
                placeholder="Enter PDF password to unlock..."
                className="flex-1 rounded-full bg-surface-card border border-outline-subtle px-4 py-2 text-body-md"
              />
              <button
                type="button"
                onClick={handleUnlockPdf}
                className="px-4 py-2 rounded-full bg-primary text-on-primary font-label text-label-md"
              >
                Unlock PDF
              </button>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 font-label text-label-md text-on-surface">
              Split Pages:
              <input
                type="text"
                value={pdfRange}
                onChange={(e) => setPdfRange(e.target.value)}
                placeholder="e.g. 1-3, 5"
                className="w-32 rounded-full bg-surface-card border border-outline-subtle px-3 py-1.5 font-mono text-mono-sm"
              />
            </label>
            <button
              type="button"
              onClick={handleSplitPdf}
              className="px-4 py-2 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-md"
            >
              Split PDF
            </button>
            <button
              type="button"
              onClick={() => handlePdfToImages()}
              className="px-4 py-2 rounded-full bg-coral-tint text-on-coral-tint border border-coral-tangerine/40 font-label text-label-md"
            >
              Export Pages → PNG
            </button>
            <div className="inline-flex flex-wrap items-center gap-1 rounded-full bg-cobalt-tint border border-sky-cobalt/40 p-0.5">
              <select
                value={docxMode}
                onChange={(e) => setDocxMode(e.target.value as PdfToDocxMode)}
                aria-label="PDF to Word mode"
                className="rounded-full bg-transparent border-none pl-2.5 pr-6 py-1 font-mono text-[11px] text-on-cobalt-tint focus:ring-0"
              >
                <option value="editable">Editable</option>
                <option value="exact">Exact Visual</option>
              </select>
              <select
                value={docxLang}
                onChange={(e) => setDocxLang(e.target.value as DocxLanguage)}
                aria-label="Document language"
                className="rounded-full bg-transparent border-none pl-2 pr-6 py-1 font-mono text-[11px] text-on-cobalt-tint focus:ring-0"
              >
                <option value="auto">Auto</option>
                <option value="az">AZ</option>
                <option value="en">EN</option>
                <option value="tr">TR</option>
                <option value="ru">RU</option>
                <option value="fr">FR</option>
              </select>
              <label
                className="inline-flex items-center gap-1 px-2 font-mono text-[10px] text-on-cobalt-tint cursor-pointer"
                title="Keep diagonal or background watermarks"
              >
                <input
                  type="checkbox"
                  checked={keepWatermarks}
                  onChange={(e) => setKeepWatermarks(e.target.checked)}
                  className="rounded text-primary"
                />
                WM
              </label>
              {docxMode === 'editable' && (
                <label
                  className="inline-flex items-center gap-1 px-2 font-mono text-[10px] text-on-cobalt-tint cursor-pointer"
                  title="Render stacked math formulas & fractions as crisp high-DPI images while keeping text editable"
                >
                  <input
                    type="checkbox"
                    checked={autoEquationImages}
                    onChange={(e) => setAutoEquationImages(e.target.checked)}
                    className="rounded text-primary"
                  />
                  Eq Img
                </label>
              )}
              <button
                type="button"
                disabled={isBusy}
                onClick={handlePdfToDocx}
                className="px-3.5 py-1.5 rounded-full bg-surface-card text-on-cobalt-tint font-label text-label-md disabled:opacity-50"
              >
                PDF → Word (.docx)
              </button>
            </div>
            {docxMode === 'editable' && (
              <span className="font-mono text-[10px] text-on-surface-variant" title="Switch to Exact Visual when a PDF has dense text wrapped around diagrams">
                Dense diagrams? Try Exact Visual
              </span>
            )}
            <button
              type="button"
              disabled={isBusy}
              onClick={() => setDocEditorOpen(true)}
              className="px-4 py-2 rounded-full bg-coral-tint text-on-coral-tint border border-coral-tangerine/40 font-label text-label-md disabled:opacity-50"
            >
              Edit PDF / Add Image
            </button>
          </div>

          {/* PDF Size Compressor */}
          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-outline-subtle">
            <span className="font-label text-label-sm text-on-surface">Compress PDF:</span>
            <select
              value={pdfDpi}
              onChange={(e) => setPdfDpi(Number(e.target.value) as 72 | 120 | 180)}
              aria-label="PDF compression quality"
              className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1 font-mono text-mono-sm text-on-surface"
            >
              <option value={72}>Small (Web &amp; Email • 72 DPI)</option>
              <option value={120}>Balanced (Everyday • 120 DPI)</option>
              <option value={180}>High Quality (Print • 180 DPI)</option>
            </select>
            <button
              type="button"
              disabled={isBusy}
              onClick={handleCompressPdf}
              className="px-4 py-1.5 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/40 font-label text-label-md hover:opacity-85 disabled:opacity-50"
            >
              Compress PDF
            </button>
          </div>

          <Suspense fallback={null}>
            <PdfOptionsPanel
              isBusy={isBusy}
              onExportImages={handlePdfToImages}
              onStripMetadata={handleStripPdfMeta}
              onPdfToMarkdown={handlePdfToMd}
            />
          </Suspense>

          {!pdfInfo?.isEncrypted && (
            <PdfPageGrid
              blob={file.blob}
              fileName={file.name}
              onProcessingChange={(b, m) => onProcessingChange(b, m)}
              onExported={(outBlob, summary) => {
                const base = file.name.replace(/\.[^/.]+$/, '');
                onResultReady({
                  id: crypto.randomUUID(),
                  originalName: file.name,
                  originalSize: file.size,
                  originalUrl: file.url,
                  outputName: `${base}-organized.pdf`,
                  outputFormat: 'PDF',
                  outputSize: outBlob.size,
                  outputBlob: outBlob,
                  outputUrl: URL.createObjectURL(outBlob),
                  category: 'pdf',
                  summary,
                  createdAt: Date.now(),
                });
              }}
            />
          )}
        </div>
      )}

      {/* ==================== STRUCTURED DATA & DEV SUITE ==================== */}
      {file.category === 'data' && (
        <div className="flex flex-col gap-gutter-md bg-surface rounded-lg border border-outline-subtle p-gutter-md">
          <textarea
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            rows={8}
            className="w-full rounded-lg bg-surface-card border border-outline-subtle p-3 font-mono text-mono-sm text-on-surface"
            placeholder="JSON, CSV, YAML, XML, or Markdown content..."
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleDataAction('json-csv')}
              className="px-3.5 py-1.5 rounded-full bg-teal-tint text-on-teal-tint border border-teal-data/40 font-label text-label-md"
            >
              JSON ↔ CSV
            </button>
            <button
              type="button"
              onClick={() => handleDataAction('json-yaml')}
              className="px-3.5 py-1.5 rounded-full bg-violet-tint text-on-violet-tint border border-electric-violet/40 font-label text-label-md"
            >
              JSON ↔ YAML
            </button>
            <button
              type="button"
              onClick={() => handleDataAction('toml-json')}
              className="px-3.5 py-1.5 rounded-full bg-indigo-tint text-on-indigo-tint border border-indigo-3d/40 font-label text-label-md"
            >
              TOML ↔ JSON
            </button>
            <button
              type="button"
              onClick={() => handleDataAction('env-json')}
              className="px-3.5 py-1.5 rounded-full bg-cyan-tint text-on-cyan-tint border border-cyan-db/40 font-label text-label-md"
            >
              .ENV ↔ JSON
            </button>
            <button
              type="button"
              onClick={handleTabularToXlsx}
              className="px-3.5 py-1.5 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/40 font-label text-label-md"
            >
              To Excel (.xlsx)
            </button>
            <button
              type="button"
              onClick={handleTabularToSqlite}
              className="px-3.5 py-1.5 rounded-full bg-cyan-tint text-on-cyan-tint border border-cyan-db/40 font-label text-label-md"
            >
              To SQLite
            </button>
            <button
              type="button"
              onClick={() => handleDataAction('prettify')}
              className="px-3.5 py-1.5 rounded-full bg-mint-tint text-on-mint-tint border border-mint-green/40 font-label text-label-md"
            >
              Prettify
            </button>
            <button
              type="button"
              onClick={() => handleDataAction('minify')}
              className="px-3.5 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md"
            >
              Minify
            </button>
            <button
              type="button"
              title="Convert text to URL-safe Base64"
              onClick={() => handleDataAction('base64-encode')}
              className="px-3.5 py-1.5 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/40 font-label text-label-md"
            >
              Encode Base64
            </button>
            <button
              type="button"
              title="Decode Base64 back to readable text"
              onClick={() => handleDataAction('base64-decode')}
              className="px-3.5 py-1.5 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/40 font-label text-label-md"
            >
              Decode Base64
            </button>
            <button
              type="button"
              onClick={() => handleDataAction('md-html')}
              className="px-3.5 py-1.5 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-md"
            >
              MD → HTML
            </button>
            <button
              type="button"
              onClick={() => handleDataAction('md-pdf')}
              className="px-3.5 py-1.5 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-md"
            >
              MD → PDF
            </button>
            {file.name.toLowerCase().endsWith('.tex') && (
              <>
                <button
                  type="button"
                  onClick={() => handleDataAction('latex-html')}
                  className="px-3.5 py-1.5 rounded-full bg-rose-tint text-on-rose-tint border border-rose-font/40 font-label text-label-md"
                >
                  LaTeX → HTML
                </button>
                <button
                  type="button"
                  onClick={() => handleDataAction('latex-pdf')}
                  className="px-3.5 py-1.5 rounded-full bg-rose-tint text-on-rose-tint border border-rose-font/40 font-label text-label-md"
                >
                  LaTeX → PDF
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => setDocEditorOpen(true)}
              className="px-3.5 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md hover:bg-coral-tint"
            >
              Edit Before Convert
            </button>
            <button
              type="button"
              onClick={handleComputeHashes}
              className="ml-auto px-3.5 py-1.5 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md"
            >
              Checksums
            </button>
          </div>
        </div>
      )}

      {/* ==================== TEXT / SUBTITLES / URL ==================== */}
      {(file.category === 'text' || file.category === 'url') && (
        <div className="flex flex-col gap-gutter-md bg-surface rounded-lg border border-outline-subtle p-gutter-md">
          <textarea
            value={textDraft}
            onChange={(e) => setTextDraft(e.target.value)}
            rows={7}
            className="w-full rounded-lg bg-surface-card border border-outline-subtle p-3 font-mono text-mono-sm text-on-surface"
            placeholder="Edit text, Markdown, HTML, or SRT/VTT subtitles..."
          />
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleTextToPdf}
              className="px-4 py-2 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-md"
            >
              Export as PDF
            </button>
            <button
              type="button"
              onClick={handleConvertSubtitles}
              className="px-4 py-2 rounded-full bg-violet-tint text-on-violet-tint border border-electric-violet/40 font-label text-label-md"
            >
              Convert SRT ↔ VTT
            </button>
            <button
              type="button"
              onClick={handleTextToQr}
              className="px-4 py-2 rounded-full bg-cobalt-tint text-on-cobalt-tint border border-sky-cobalt/40 font-label text-label-md"
            >
              Generate QR Code
            </button>
            <button
              type="button"
              onClick={() => setDocEditorOpen(true)}
              className="px-4 py-2 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md hover:bg-coral-tint"
            >
              Edit Before Convert
            </button>
            <button
              type="button"
              onClick={handleComputeHashes}
              className="ml-auto px-4 py-2 rounded-full bg-surface-card border border-outline-subtle font-label text-label-md"
            >
              Checksums
            </button>
          </div>
        </div>
      )}

      {/* ==================== UNIVERSAL CONVERTER SUITES ==================== */}
      {file.category === 'office' && (
        <OfficeEditorCard
          file={file}
          initialTool={initialTool}
          isBusy={isBusy}
          onResultReady={onResultReady}
          onProcessingChange={onProcessingChange}
          onError={(m) => setStatusError(m || null)}
          onOpenDocEditor={() => setDocEditorOpen(true)}
        />
      )}
      {file.category === 'font' && (
        <FontEditorCard
          file={file}
          initialTool={initialTool}
          isBusy={isBusy}
          onResultReady={onResultReady}
          onProcessingChange={onProcessingChange}
          onError={(m) => setStatusError(m || null)}
        />
      )}
      {file.category === 'model3d' && (
        <Model3dEditorCard
          file={file}
          initialTool={initialTool}
          isBusy={isBusy}
          onResultReady={onResultReady}
          onProcessingChange={onProcessingChange}
          onError={(m) => setStatusError(m || null)}
        />
      )}
      {file.category === 'database' && (
        <DatabaseEditorCard
          file={file}
          initialTool={initialTool}
          isBusy={isBusy}
          onResultReady={onResultReady}
          onProcessingChange={onProcessingChange}
          onError={(m) => setStatusError(m || null)}
        />
      )}
      {file.category === 'email' && (
        <EmailEditorCard
          file={file}
          initialTool={initialTool}
          isBusy={isBusy}
          onResultReady={onResultReady}
          onProcessingChange={onProcessingChange}
          onError={(m) => setStatusError(m || null)}
        />
      )}

      {/* ==================== ARCHIVE (ZIP / TAR.GZ / GZ) ==================== */}
      {file.category === 'archive' && (
        <div className="flex flex-col gap-3 bg-surface rounded-lg border border-outline-subtle p-gutter-md">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-title text-title-md text-on-surface">
              Archive Contents ({zipEntries.length} items)
            </span>
            <div className="flex items-center gap-2">
              {/\.(tar\.gz|tgz|gz|tar)$/i.test(file.name) && (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={handleTarGzToZip}
                  className="px-3 py-1 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-sm disabled:opacity-50"
                >
                  Convert → .ZIP
                </button>
              )}
              <button
                type="button"
                onClick={handleComputeHashes}
                className="px-3 py-1 rounded-full bg-surface-card border border-outline-subtle font-label text-label-sm"
              >
                Checksums
              </button>
            </div>
          </div>
          <ul className="max-h-56 overflow-y-auto divide-y divide-outline-subtle">
            {zipEntries.map((entry) => (
              <li key={entry.name} className="py-2 flex items-center justify-between gap-2">
                <span className="font-mono text-mono-sm text-on-surface truncate">
                  {entry.dir ? `📁 ${entry.name}` : `📄 ${entry.name}`}
                </span>
                {!entry.dir && entry.blob && (
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono text-[11px] text-on-surface-variant">
                      {formatBytes(entry.size)}
                    </span>
                    <a
                      href={URL.createObjectURL(entry.blob)}
                      download={entry.name.split('/').pop()}
                      className="px-2.5 py-1 rounded-full bg-coral-tint text-on-coral-tint font-label text-label-sm"
                    >
                      Extract
                    </a>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {/* ==================== UNSUPPORTED / BINARY FILE ==================== */}
      {file.category === 'unknown' && (
        <div className="flex flex-col gap-3 bg-surface rounded-lg border border-outline-subtle p-gutter-md">
          <div className="flex items-start gap-3">
            <span className="material-symbols-outlined text-3xl text-sunny-amber" aria-hidden="true">
              info
            </span>
            <div>
              <p className="font-title text-title-md text-on-surface">
                Direct editing isn&apos;t supported for this file type
              </p>
              <p className="font-body text-body-md text-on-surface-variant">
                You can still verify its cryptographic checksums (SHA-256 / SHA-1 / MD5) or pack it into a .zip archive locally.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pt-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleComputeHashes}
              className="px-4 py-2 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-md disabled:opacity-50"
            >
              Compute Checksums
            </button>
          </div>
        </div>
      )}
      <Suspense fallback={null}>
        {annotationStudioOpen && file.category === 'image' && (
          <ImageAnnotationEditor
            open={annotationStudioOpen}
            fileBlob={workingBlob}
            fileName={file.name}
            fileWidth={file.width}
            fileHeight={file.height}
            initialRotateDeg={rotateDeg}
            initialStraightenDeg={straightenDeg}
            initialFlipH={flipH}
            initialFlipV={flipV}
            initialCrop={cropRect}
            initialAnnotations={annotations}
            initialPrivacyBoxes={privacyBoxes}
            mockup={
              mockupStyle !== 'none'
                ? { style: mockupStyle, gradient: mockupGradient, title: mockupTitle }
                : undefined
            }
            vignette={vignette}
            grain={grain}
            dropShadow={dropShadow}
            onClose={() => setAnnotationStudioOpen(false)}
            onApplyState={(next) => {
              setAnnotations(next.annotations);
              setPrivacyBoxes(next.privacyBoxes);
              setCropRect(next.cropRect);
              setRotateDeg(next.rotateDeg);
              setStraightenDeg(next.straightenDeg);
              setFlipH(next.flipH);
              setFlipV(next.flipV);
              setPreferImagePreview(true);
            }}
            onExported={(outBlob, fmt, w, h, summary) => {
              const base = file.name.replace(/\.[^/.]+$/, '');
              onResultReady({
                id: crypto.randomUUID(),
                originalName: file.name,
                originalSize: file.size,
                originalUrl: file.url,
                outputName: `${base}-annotated.${fmt}`,
                outputFormat: fmt.toUpperCase(),
                outputSize: outBlob.size,
                outputBlob: outBlob,
                outputUrl: URL.createObjectURL(outBlob),
                category: 'image',
                summary,
                width: w,
                height: h,
                createdAt: Date.now(),
              });
            }}
          />
        )}
      </Suspense>
      <Suspense fallback={null}>
        {docEditorOpen && (
          <DocEditorModal
            open={docEditorOpen}
            file={file}
            onClose={() => setDocEditorOpen(false)}
            onExported={(outBlob, outName, outFormat, summary) => {
              onResultReady({
                id: crypto.randomUUID(),
                originalName: file.name,
                originalSize: file.size,
                originalUrl: file.url,
                outputName: outName,
                outputFormat: outFormat,
                outputSize: outBlob.size,
                outputBlob: outBlob,
                outputUrl: URL.createObjectURL(outBlob),
                category: outFormat === 'PDF' ? 'pdf' : 'office',
                summary,
                createdAt: Date.now(),
              });
            }}
          />
        )}
      </Suspense>
    </section>
  );
};
