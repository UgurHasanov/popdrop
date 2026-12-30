import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  processImage,
  renderImageToCanvas,
  type AnnotationItem,
  type AnnotationType,
  type CropRect,
  type MockupFrameOptions,
  type PrivacyBox,
} from '../engines/imageEngine';
import { formatBytes } from '../engines/fileClassifier';

export type StudioTool =
  | 'select'
  | 'crop'
  | AnnotationType
  | 'blur'
  | 'pixelate'
  | 'redact';

interface HistorySnapshot {
  annotations: AnnotationItem[];
  privacyBoxes: PrivacyBox[];
  cropRect: CropRect;
  rotateDeg: number;
  straightenDeg: number;
  flipH: boolean;
  flipV: boolean;
}

interface ImageAnnotationEditorProps {
  open: boolean;
  fileBlob: Blob;
  fileName: string;
  fileWidth?: number;
  fileHeight?: number;
  initialRotateDeg: number;
  initialStraightenDeg: number;
  initialFlipH: boolean;
  initialFlipV: boolean;
  initialCrop: CropRect;
  initialAnnotations: AnnotationItem[];
  initialPrivacyBoxes: PrivacyBox[];
  mockup?: MockupFrameOptions;
  vignette: number;
  grain: number;
  dropShadow: boolean;
  onClose: () => void;
  onApplyState: (next: {
    annotations: AnnotationItem[];
    privacyBoxes: PrivacyBox[];
    cropRect: CropRect;
    rotateDeg: number;
    straightenDeg: number;
    flipH: boolean;
    flipV: boolean;
  }) => void;
  onExported: (blob: Blob, format: 'png' | 'jpg' | 'webp', width: number, height: number, summary: string) => void;
}

const SWATCHES = ['#FF6B4A', '#8B5CF6', '#10B981', '#F59E0B', '#0EA5E9', '#0F172A', '#FFFFFF'];

const TOOL_BUTTONS: { id: StudioTool; label: string; icon: string }[] = [
  { id: 'select', label: 'Select', icon: 'arrow_selector_tool' },
  { id: 'crop', label: 'Crop', icon: 'crop' },
  { id: 'rect', label: 'Rect', icon: 'rectangle' },
  { id: 'roundRect', label: 'Round', icon: 'rounded_corner' },
  { id: 'ellipse', label: 'Ellipse', icon: 'circle' },
  { id: 'line', label: 'Line', icon: 'horizontal_rule' },
  { id: 'arrow', label: 'Arrow', icon: 'north_east' },
  { id: 'pen', label: 'Pen', icon: 'draw' },
  { id: 'highlighter', label: 'Highlight', icon: 'ink_highlighter' },
  { id: 'text', label: 'Text', icon: 'title' },
  { id: 'step', label: 'Step #', icon: 'looks_one' },
  { id: 'blur', label: 'Blur', icon: 'blur_on' },
  { id: 'pixelate', label: 'Pixelate', icon: 'grid_on' },
  { id: 'redact', label: 'Blackout', icon: 'block' },
];

const CROP_PRESETS: { id: string; label: string; ratio: number | null }[] = [
  { id: 'free', label: 'Free', ratio: null },
  { id: '1:1', label: '1:1', ratio: 1 },
  { id: '16:9', label: '16:9', ratio: 16 / 9 },
  { id: '9:16', label: '9:16', ratio: 9 / 16 },
  { id: '4:3', label: '4:3', ratio: 4 / 3 },
  { id: '4:5', label: '4:5', ratio: 4 / 5 },
];

function getItemBounds(item: AnnotationItem): { x: number; y: number; w: number; h: number } {
  if (item.points && item.points.length > 0) {
    let minX = 1, minY = 1, maxX = 0, maxY = 0;
    for (const p of item.points) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }
    return { x: minX, y: minY, w: Math.max(0.03, maxX - minX), h: Math.max(0.03, maxY - minY) };
  }
  if (item.type === 'text') {
    return { x: item.x ?? 0.2, y: item.y ?? 0.2, w: 0.22, h: 0.08 };
  }
  if (item.type === 'step' || item.type === 'loupe') {
    const r = item.type === 'loupe' ? 0.13 : 0.045;
    return { x: (item.x ?? 0.5) - r, y: (item.y ?? 0.5) - r, w: r * 2, h: r * 2 };
  }
  const w = item.w ?? 0.12;
  const h = item.h ?? 0.12;
  return {
    x: w < 0 ? (item.x ?? 0) + w : item.x ?? 0,
    y: h < 0 ? (item.y ?? 0) + h : item.y ?? 0,
    w: Math.max(0.03, Math.abs(w)),
    h: Math.max(0.03, Math.abs(h)),
  };
}

export const ImageAnnotationEditor: React.FC<ImageAnnotationEditorProps> = ({
  open,
  fileBlob,
  fileName,
  fileWidth,
  fileHeight,
  initialRotateDeg,
  initialStraightenDeg,
  initialFlipH,
  initialFlipV,
  initialCrop,
  initialAnnotations,
  initialPrivacyBoxes,
  mockup,
  vignette,
  grain,
  dropShadow,
  onClose,
  onApplyState,
  onExported,
}) => {
  const [tool, setTool] = useState<StudioTool>('arrow');
  const [color, setColor] = useState('#FF6B4A');
  const [strokeWidth, setStrokeWidth] = useState(4);
  const [fontSize, setFontSize] = useState(22);
  const [opacity, setOpacity] = useState(1);
  const [pillBg, setPillBg] = useState(true);
  const [exportFmt, setExportFmt] = useState<'png' | 'jpg' | 'webp'>('png');
  const [quality, setQuality] = useState(90);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  const [annotations, setAnnotations] = useState<AnnotationItem[]>(initialAnnotations);
  const [privacyBoxes, setPrivacyBoxes] = useState<PrivacyBox[]>(initialPrivacyBoxes);
  const [cropRect, setCropRect] = useState<CropRect>(initialCrop);
  const [rotateDeg, setRotateDeg] = useState(initialRotateDeg);
  const [straightenDeg, setStraightenDeg] = useState(initialStraightenDeg);
  const [flipH, setFlipH] = useState(initialFlipH);
  const [flipV, setFlipV] = useState(initialFlipV);

  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const [selected, setSelected] = useState<{ kind: 'ann' | 'priv'; id: string } | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const previewUrlRef = useRef('');

  const [textDraft, setTextDraft] = useState<{ x: number; y: number; value: string } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{
    mode: 'draw' | 'move' | 'resize' | 'crop';
    startX: number;
    startY: number;
    origBox?: { x: number; y: number; w: number; h: number };
    penPoints?: { x: number; y: number }[];
  } | null>(null);

  const snapshotNow = useCallback(
    (): HistorySnapshot => ({
      annotations,
      privacyBoxes,
      cropRect,
      rotateDeg,
      straightenDeg,
      flipH,
      flipV,
    }),
    [annotations, privacyBoxes, cropRect, rotateDeg, straightenDeg, flipH, flipV]
  );

  const pushHistory = useCallback(
    (snap: HistorySnapshot) => {
      setUndoStack((prev) => [...prev.slice(-39), snap]);
      setRedoStack([]);
    },
    []
  );

  const handleUndo = useCallback(() => {
    setUndoStack((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      setRedoStack((r) => [...r, snapshotNow()]);
      setAnnotations(last.annotations);
      setPrivacyBoxes(last.privacyBoxes);
      setCropRect(last.cropRect);
      setRotateDeg(last.rotateDeg);
      setStraightenDeg(last.straightenDeg);
      setFlipH(last.flipH);
      setFlipV(last.flipV);
      setSelected(null);
      return prev.slice(0, -1);
    });
  }, [snapshotNow]);

  const handleRedo = useCallback(() => {
    setRedoStack((prev) => {
      if (prev.length === 0) return prev;
      const next = prev[prev.length - 1];
      setUndoStack((u) => [...u, snapshotNow()]);
      setAnnotations(next.annotations);
      setPrivacyBoxes(next.privacyBoxes);
      setCropRect(next.cropRect);
      setRotateDeg(next.rotateDeg);
      setStraightenDeg(next.straightenDeg);
      setFlipH(next.flipH);
      setFlipV(next.flipV);
      setSelected(null);
      return prev.slice(0, -1);
    });
  }, [snapshotNow]);

  // Render live canvas preview inside modal
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const t = window.setTimeout(async () => {
      try {
        const rendered = await renderImageToCanvas(
          fileBlob,
          {
            format: exportFmt,
            rotateDeg,
            straightenDeg,
            flipH,
            flipV,
            crop: cropRect,
            vignette: vignette / 100,
            grain: grain / 100,
            dropShadow,
            mockup,
            privacyBoxes,
            annotations,
          },
          960
        );
        if (cancelled) return;
        const blob = await new Promise<Blob | null>((res) => rendered.canvas.toBlob(res, 'image/png'));
        if (cancelled || !blob) return;
        const url = URL.createObjectURL(blob);
        if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = url;
        setPreviewUrl(url);
      } catch {
        // ignore
      }
    }, 35);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [
    open,
    fileBlob,
    exportFmt,
    rotateDeg,
    straightenDeg,
    flipH,
    flipV,
    cropRect,
    vignette,
    grain,
    dropShadow,
    mockup,
    privacyBoxes,
    annotations,
  ]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
    };
  }, []);

  const deleteSelected = useCallback(() => {
    if (!selected) return;
    pushHistory(snapshotNow());
    if (selected.kind === 'ann') {
      setAnnotations((prev) => prev.filter((a) => a.id !== selected.id));
    } else {
      setPrivacyBoxes((prev) => prev.filter((p) => p.id !== selected.id));
    }
    setSelected(null);
  }, [pushHistory, selected, snapshotNow]);

  // Keyboard shortcuts: Esc, Mod+Z, Mod+Shift+Z, Delete
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const mod = e.metaKey || e.ctrlKey;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (textDraft) setTextDraft(null);
        else onClose();
      } else if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        handleUndo();
      } else if ((mod && e.key.toLowerCase() === 'z' && e.shiftKey) || (mod && e.key.toLowerCase() === 'y')) {
        e.preventDefault();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected) {
        e.preventDefault();
        deleteSelected();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [deleteSelected, handleRedo, handleUndo, onClose, open, selected, textDraft]);

  const nextStepNum = useMemo(
    () =>
      annotations.reduce(
        (m, a) => (a.type === 'step' ? Math.max(m, (a.stepNumber ?? 0) + 1) : m),
        1
      ),
    [annotations]
  );

  const selectedBox = useMemo(() => {
    if (!selected) return null;
    if (selected.kind === 'ann') {
      const found = annotations.find((a) => a.id === selected.id);
      return found ? getItemBounds(found) : null;
    }
    const found = privacyBoxes.find((p) => p.id === selected.id);
    return found ? { x: found.x, y: found.y, w: found.w, h: found.h } : null;
  }, [annotations, privacyBoxes, selected]);

  if (!open) return null;

  const getNormPoint = (e: React.PointerEvent) => {
    const rect = stageRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const applyCropPreset = (ratio: number | null) => {
    pushHistory(snapshotNow());
    if (!ratio) {
      setCropRect({ x: 0, y: 0, w: 1, h: 1 });
      return;
    }
    const natW = fileWidth || 1000;
    const natH = fileHeight || 1000;
    const srcRatio = natW / natH;
    if (srcRatio > ratio) {
      const w = ratio / srcRatio;
      setCropRect({ x: (1 - w) / 2, y: 0, w, h: 1 });
    } else {
      const h = srcRatio / ratio;
      setCropRect({ x: 0, y: (1 - h) / 2, w: 1, h });
    }
  };

  const onStageDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current || textDraft) return;
    const pt = getNormPoint(e);

    if (tool === 'select') {
      // Hit-test privacy boxes then annotations (reverse z-order)
      for (let i = privacyBoxes.length - 1; i >= 0; i--) {
        const b = privacyBoxes[i];
        if (pt.x >= b.x && pt.x <= b.x + b.w && pt.y >= b.y && pt.y <= b.y + b.h) {
          setSelected({ kind: 'priv', id: b.id });
          dragRef.current = { mode: 'move', startX: pt.x, startY: pt.y, origBox: { x: b.x, y: b.y, w: b.w, h: b.h } };
          pushHistory(snapshotNow());
          return;
        }
      }
      for (let i = annotations.length - 1; i >= 0; i--) {
        const a = annotations[i];
        const b = getItemBounds(a);
        if (pt.x >= b.x - 0.01 && pt.x <= b.x + b.w + 0.01 && pt.y >= b.y - 0.01 && pt.y <= b.y + b.h + 0.01) {
          setSelected({ kind: 'ann', id: a.id });
          dragRef.current = { mode: 'move', startX: pt.x, startY: pt.y, origBox: b };
          pushHistory(snapshotNow());
          return;
        }
      }
      setSelected(null);
      return;
    }

    if (tool === 'text') {
      setTextDraft({ x: pt.x, y: pt.y, value: '' });
      return;
    }

    if (tool === 'step') {
      pushHistory(snapshotNow());
      const id = crypto.randomUUID();
      setAnnotations((prev) => [
        ...prev,
        { id, type: 'step', color, fontSize, opacity, stepNumber: nextStepNum, x: pt.x, y: pt.y },
      ]);
      setSelected({ kind: 'ann', id });
      return;
    }

    if (tool === 'loupe') {
      pushHistory(snapshotNow());
      setAnnotations((prev) => [
        ...prev,
        { id: crypto.randomUUID(), type: 'loupe', color, opacity, x: pt.x, y: pt.y },
      ]);
      return;
    }

    if (tool === 'crop') {
      dragRef.current = { mode: 'crop', startX: pt.x, startY: pt.y };
      return;
    }

    dragRef.current = {
      mode: 'draw',
      startX: pt.x,
      startY: pt.y,
      penPoints: tool === 'pen' || tool === 'highlighter' ? [pt] : undefined,
    };
  };

  const onStageMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !stageRef.current) return;
    const pt = getNormPoint(e);

    if (drag.mode === 'draw' && drag.penPoints) {
      drag.penPoints.push(pt);
      return;
    }

    if (drag.mode === 'move' && selected && drag.origBox) {
      const dx = pt.x - drag.startX;
      const dy = pt.y - drag.startY;
      if (selected.kind === 'priv') {
        setPrivacyBoxes((prev) =>
          prev.map((p) =>
            p.id === selected.id
              ? {
                  ...p,
                  x: Math.max(0, Math.min(1 - p.w, drag.origBox!.x + dx)),
                  y: Math.max(0, Math.min(1 - p.h, drag.origBox!.y + dy)),
                }
              : p
          )
        );
      } else {
        setAnnotations((prev) =>
          prev.map((a) => {
            if (a.id !== selected.id) return a;
            if (a.points) {
              const dpx = pt.x - drag.startX;
              const dpy = pt.y - drag.startY;
              drag.startX = pt.x;
              drag.startY = pt.y;
              return { ...a, points: a.points.map((p) => ({ x: p.x + dpx, y: p.y + dpy })) };
            }
            return {
              ...a,
              x: Math.max(0, Math.min(0.98, drag.origBox!.x + dx)),
              y: Math.max(0, Math.min(0.98, drag.origBox!.y + dy)),
            };
          })
        );
      }
    }

    if (drag.mode === 'resize' && selected && drag.origBox) {
      const nw = Math.max(0.03, Math.min(1 - drag.origBox.x, pt.x - drag.origBox.x));
      const nh = Math.max(0.03, Math.min(1 - drag.origBox.y, pt.y - drag.origBox.y));
      if (selected.kind === 'priv') {
        setPrivacyBoxes((prev) => prev.map((p) => (p.id === selected.id ? { ...p, w: nw, h: nh } : p)));
      } else {
        setAnnotations((prev) =>
          prev.map((a) =>
            a.id === selected.id && !a.points && a.type !== 'text' && a.type !== 'step'
              ? { ...a, w: nw, h: nh }
              : a
          )
        );
      }
    }
  };

  const onStageUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || !stageRef.current) return;
    dragRef.current = null;
    if (drag.mode === 'move' || drag.mode === 'resize') return;

    const pt = getNormPoint(e);
    const minX = Math.min(drag.startX, pt.x);
    const minY = Math.min(drag.startY, pt.y);
    const w = Math.abs(pt.x - drag.startX);
    const h = Math.abs(pt.y - drag.startY);

    if (drag.mode === 'crop' && w > 0.04 && h > 0.04) {
      pushHistory(snapshotNow());
      setCropRect({ x: minX, y: minY, w, h });
      return;
    }

    if (tool === 'blur' || tool === 'pixelate' || tool === 'redact') {
      if (w > 0.02 && h > 0.02) {
        pushHistory(snapshotNow());
        const id = crypto.randomUUID();
        setPrivacyBoxes((prev) => [...prev, { id, x: minX, y: minY, w, h, mode: tool }]);
        setSelected({ kind: 'priv', id });
      }
      return;
    }

    if ((tool === 'pen' || tool === 'highlighter') && drag.penPoints && drag.penPoints.length > 1) {
      pushHistory(snapshotNow());
      setAnnotations((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          type: tool,
          color,
          strokeWidth: tool === 'highlighter' ? Math.max(12, strokeWidth * 3) : strokeWidth,
          opacity: tool === 'highlighter' ? Math.min(0.45, opacity) : opacity,
          points: drag.penPoints,
        },
      ]);
      return;
    }

    if (
      (tool === 'rect' || tool === 'roundRect' || tool === 'ellipse' || tool === 'line' || tool === 'arrow') &&
      (w > 0.02 || h > 0.02)
    ) {
      pushHistory(snapshotNow());
      const id = crypto.randomUUID();
      const directional = tool === 'line' || tool === 'arrow';
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          type: tool,
          color,
          strokeWidth,
          opacity,
          x: directional ? drag.startX : minX,
          y: directional ? drag.startY : minY,
          w: directional ? pt.x - drag.startX : w,
          h: directional ? pt.y - drag.startY : h,
        },
      ]);
      setSelected({ kind: 'ann', id });
    }
  };

  const commitTextDraft = () => {
    if (!textDraft) return;
    if (textDraft.value.trim()) {
      pushHistory(snapshotNow());
      const id = crypto.randomUUID();
      setAnnotations((prev) => [
        ...prev,
        {
          id,
          type: 'text',
          color,
          fontSize,
          opacity,
          pillBg,
          x: textDraft.x,
          y: textDraft.y,
          text: textDraft.value.trim(),
        },
      ]);
      setSelected({ kind: 'ann', id });
    }
    setTextDraft(null);
  };

  const handleCopyPng = async () => {
    setStatusMsg(null);
    try {
      const res = await processImage(fileBlob, {
        format: 'png',
        quality: 1,
        rotateDeg,
        straightenDeg,
        flipH,
        flipV,
        crop: cropRect,
        vignette: vignette / 100,
        grain: grain / 100,
        dropShadow,
        mockup,
        privacyBoxes,
        annotations,
      });
      if ('ClipboardItem' in window) {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': res.blob })]);
        setStatusMsg('Copied annotated PNG to clipboard!');
      } else {
        setStatusMsg('Clipboard image copy is not supported in this browser.');
      }
    } catch (err) {
      setStatusMsg(`Copy failed: ${String(err)}`);
    }
  };

  const handleExport = async () => {
    setIsExporting(true);
    setStatusMsg(null);
    try {
      const res = await processImage(fileBlob, {
        format: exportFmt,
        quality: quality / 100,
        rotateDeg,
        straightenDeg,
        flipH,
        flipV,
        crop: cropRect,
        vignette: vignette / 100,
        grain: grain / 100,
        dropShadow,
        mockup,
        privacyBoxes,
        annotations,
      });
      onApplyState({
        annotations,
        privacyBoxes,
        cropRect,
        rotateDeg,
        straightenDeg,
        flipH,
        flipV,
      });
      onExported(
        res.blob,
        exportFmt,
        res.width,
        res.height,
        `Annotated • ${annotations.length} shapes, ${privacyBoxes.length} redactions • ${exportFmt.toUpperCase()} (${formatBytes(res.blob.size)})`
      );
      onClose();
    } catch (err) {
      setStatusMsg(`Export failed: ${String(err)}`);
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Crop and Annotation Studio"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-3 md:p-6"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-6xl max-h-[94vh] flex flex-col rounded-2xl bg-surface-card border border-outline-subtle shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-outline-subtle bg-surface">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="material-symbols-outlined text-primary">draw</span>
            <h2 className="font-headline text-title-md text-on-surface truncate">
              Crop &amp; Annotation Studio — {fileName}
            </h2>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={undoStack.length === 0}
              onClick={handleUndo}
              title="Undo (Ctrl+Z)"
              className="px-2.5 py-1 rounded-full bg-surface-card border border-outline-subtle font-mono text-[11px] text-on-surface disabled:opacity-40"
            >
              Undo
            </button>
            <button
              type="button"
              disabled={redoStack.length === 0}
              onClick={handleRedo}
              title="Redo (Ctrl+Shift+Z)"
              className="px-2.5 py-1 rounded-full bg-surface-card border border-outline-subtle font-mono text-[11px] text-on-surface disabled:opacity-40"
            >
              Redo
            </button>
            {selected && (
              <button
                type="button"
                onClick={deleteSelected}
                className="px-2.5 py-1 rounded-full bg-error/15 text-error font-label text-[11px]"
              >
                Delete
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onApplyState({
                  annotations,
                  privacyBoxes,
                  cropRect,
                  rotateDeg,
                  straightenDeg,
                  flipH,
                  flipV,
                });
                onClose();
              }}
              className="px-3 py-1 rounded-full bg-surface-muted text-on-surface font-label text-label-sm"
            >
              Done
            </button>
          </div>
        </div>

        {/* Tool Palette Bar */}
        <div className="flex flex-wrap items-center gap-1.5 px-4 py-2 border-b border-outline-subtle bg-surface-muted/60">
          {TOOL_BUTTONS.map((tb) => (
            <button
              key={tb.id}
              type="button"
              onClick={() => setTool(tb.id)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border font-label text-[11px] transition-colors ${
                tool === tb.id
                  ? 'bg-coral-tangerine text-white border-coral-tangerine shadow-sm'
                  : 'bg-surface-card text-on-surface border-outline-subtle hover:bg-coral-tint/60'
              }`}
            >
              <span className="material-symbols-outlined text-[14px]" aria-hidden="true">
                {tb.icon}
              </span>
              {tb.label}
            </button>
          ))}
        </div>

        {/* Style & Transform Controls */}
        <div className="flex flex-wrap items-center gap-3 px-4 py-2 border-b border-outline-subtle bg-surface text-on-surface">
          <div className="flex items-center gap-1">
            {SWATCHES.map((hex) => (
              <button
                key={hex}
                type="button"
                aria-label={`Color ${hex}`}
                onClick={() => setColor(hex)}
                style={{ backgroundColor: hex }}
                className={`w-5 h-5 rounded-full border-2 ${
                  color.toLowerCase() === hex.toLowerCase()
                    ? 'border-on-surface scale-110'
                    : 'border-outline-subtle'
                }`}
              />
            ))}
            <input
              type="color"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              aria-label="Custom color picker"
              className="w-6 h-6 rounded-full cursor-pointer border border-outline-subtle"
            />
          </div>

          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            Stroke
            <input
              type="range"
              min={1}
              max={16}
              value={strokeWidth}
              onChange={(e) => setStrokeWidth(Number(e.target.value))}
              className="w-16 accent-coral-tangerine"
            />
            {strokeWidth}
          </label>

          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            Font
            <input
              type="range"
              min={12}
              max={54}
              value={fontSize}
              onChange={(e) => setFontSize(Number(e.target.value))}
              className="w-16 accent-coral-tangerine"
            />
            {fontSize}
          </label>

          <label className="inline-flex items-center gap-1.5 font-mono text-[11px]">
            Opacity
            <input
              type="range"
              min={15}
              max={100}
              value={Math.round(opacity * 100)}
              onChange={(e) => setOpacity(Number(e.target.value) / 100)}
              className="w-16 accent-coral-tangerine"
            />
            {Math.round(opacity * 100)}%
          </label>

          {tool === 'text' && (
            <label className="inline-flex items-center gap-1 font-label text-[11px]">
              <input
                type="checkbox"
                checked={pillBg}
                onChange={(e) => setPillBg(e.target.checked)}
                className="rounded text-primary"
              />
              Pill BG
            </label>
          )}

          <div className="flex flex-wrap items-center gap-1.5 ml-auto">
            {CROP_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyCropPreset(p.ratio)}
                className="px-2 py-0.5 rounded-full bg-surface-muted hover:bg-outline-subtle font-mono text-[10px]"
              >
                {p.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                pushHistory(snapshotNow());
                setRotateDeg((r) => (r + 90) % 360);
              }}
              className="px-2 py-0.5 rounded-full bg-surface-muted hover:bg-outline-subtle font-mono text-[10px]"
            >
              90°
            </button>
            <button
              type="button"
              onClick={() => {
                pushHistory(snapshotNow());
                setFlipH((v) => !v);
              }}
              className="px-2 py-0.5 rounded-full bg-surface-muted hover:bg-outline-subtle font-mono text-[10px]"
            >
              Flip H
            </button>
            <button
              type="button"
              onClick={() => {
                pushHistory(snapshotNow());
                setFlipV((v) => !v);
              }}
              className="px-2 py-0.5 rounded-full bg-surface-muted hover:bg-outline-subtle font-mono text-[10px]"
            >
              Flip V
            </button>
            <label className="inline-flex items-center gap-1 font-mono text-[10px]">
              Level
              <input
                type="range"
                min={-15}
                max={15}
                step={0.5}
                value={straightenDeg}
                onChange={(e) => setStraightenDeg(Number(e.target.value))}
                className="w-16 accent-electric-violet"
              />
              {straightenDeg.toFixed(1)}°
            </label>
          </div>
        </div>

        {/* Canvas Stage */}
        <div className="flex-1 min-h-[300px] overflow-auto p-4 checkerboard-bg flex items-center justify-center">
          <div
            ref={stageRef}
            onPointerDown={onStageDown}
            onPointerMove={onStageMove}
            onPointerUp={onStageUp}
            className={`relative inline-block max-w-full max-h-[58vh] select-none rounded-lg overflow-hidden shadow-lg border border-outline-subtle ${
              tool === 'select' ? 'cursor-default' : 'cursor-crosshair'
            }`}
          >
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Annotated preview"
                draggable={false}
                className="block max-w-full max-h-[58vh] object-contain pointer-events-none"
              />
            ) : (
              <div className="w-[480px] h-[300px] flex items-center justify-center font-mono text-mono-sm text-on-surface-variant">
                Rendering canvas...
              </div>
            )}

            {/* Selected Bounding Box + Resize Handle */}
            {tool === 'select' && selectedBox && (
              <div
                style={{
                  left: `${selectedBox.x * 100}%`,
                  top: `${selectedBox.y * 100}%`,
                  width: `${selectedBox.w * 100}%`,
                  height: `${selectedBox.h * 100}%`,
                }}
                className="absolute border-2 border-dashed border-sky-cobalt pointer-events-none"
              >
                <button
                  type="button"
                  aria-label="Resize selected shape"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    const pt = getNormPoint(e);
                    pushHistory(snapshotNow());
                    dragRef.current = { mode: 'resize', startX: pt.x, startY: pt.y, origBox: selectedBox };
                  }}
                  className="pointer-events-auto absolute -right-2 -bottom-2 w-4 h-4 rounded-full bg-sky-cobalt border-2 border-white cursor-nwse-resize"
                />
              </div>
            )}

            {/* Inline Text Input Overlay */}
            {textDraft && (
              <div
                style={{ left: `${textDraft.x * 100}%`, top: `${textDraft.y * 100}%` }}
                className="absolute z-20 flex items-center gap-1 -translate-y-1/2"
              >
                <input
                  autoFocus
                  type="text"
                  value={textDraft.value}
                  onChange={(e) => setTextDraft({ ...textDraft, value: e.target.value })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitTextDraft();
                    else if (e.key === 'Escape') setTextDraft(null);
                  }}
                  placeholder="Type label..."
                  className="px-2.5 py-1 rounded-md bg-surface-card border border-primary text-on-surface font-body text-sm shadow-lg"
                />
                <button
                  type="button"
                  onClick={commitTextDraft}
                  className="px-2 py-1 rounded-md bg-primary text-on-primary text-xs font-label"
                >
                  Add
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Footer Export Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-outline-subtle bg-surface">
          <div className="flex items-center gap-2 font-mono text-[11px] text-on-surface-variant">
            <span>{annotations.length} shapes • {privacyBoxes.length} redactions</span>
            {statusMsg && <span className="text-primary font-label">{statusMsg}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={exportFmt}
              onChange={(e) => setExportFmt(e.target.value as 'png' | 'jpg' | 'webp')}
              aria-label="Annotation export format"
              className="rounded-full bg-surface-card border border-outline-subtle px-3 py-1.5 font-mono text-mono-sm text-on-surface"
            >
              <option value="png">PNG</option>
              <option value="jpg">JPG</option>
              <option value="webp">WebP</option>
            </select>
            {exportFmt !== 'png' && (
              <input
                type="range"
                min={50}
                max={100}
                value={quality}
                onChange={(e) => setQuality(Number(e.target.value))}
                aria-label="Annotation export quality"
                className="w-16 accent-coral-tangerine"
              />
            )}
            <button
              type="button"
              onClick={handleCopyPng}
              className="px-3.5 py-1.5 rounded-full bg-surface-muted hover:bg-outline-subtle text-on-surface font-label text-label-sm"
            >
              Copy PNG
            </button>
            <button
              type="button"
              disabled={isExporting}
              onClick={handleExport}
              className="px-5 py-1.5 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
            >
              {isExporting ? 'Exporting...' : `Export ${exportFmt.toUpperCase()}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
