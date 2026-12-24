import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import type { PopFile } from '../types/popdrop';
import {
  applyPdfOverlays,
  normalizeImageDataUrl,
  type PdfOverlayItem,
} from '../engines/pdfOverlayEngine';
import {
  docxToHtml,
  htmlToDocx,
  htmlToPdf,
  stripRtf,
} from '../engines/officeEngine';

interface DocEditorModalProps {
  open: boolean;
  file: PopFile;
  onClose: () => void;
  onExported: (outBlob: Blob, outName: string, outFormat: string, summary: string) => void;
}

type ActiveTool =
  | 'select'
  | 'whiteout'
  | 'text'
  | 'draw'
  | 'highlight'
  | 'rect'
  | 'circle'
  | 'arrow';

export const DocEditorModal: React.FC<DocEditorModalProps> = ({
  open,
  file,
  onClose,
  onExported,
}) => {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isPdf = file.category === 'pdf';

  // --- PDF Visual Editor State ---
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [thumbs, setThumbs] = useState<string[]>([]);
  const [pageIdx, setPageIdx] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [pageSize, setPageSize] = useState({ w: 595, h: 842 });
  const bgCanvasRef = useRef<HTMLCanvasElement>(null);
  const bgRenderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const stageRef = useRef<HTMLDivElement>(null);

  const [overlays, setOverlays] = useState<PdfOverlayItem[]>([]);
  const [undoStack, setUndoStack] = useState<PdfOverlayItem[][]>([]);
  const [redoStack, setRedoStack] = useState<PdfOverlayItem[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tool, setTool] = useState<ActiveTool>('select');
  const [toolColor, setToolColor] = useState('#111827');
  const [whiteoutColor, setWhiteoutColor] = useState('#FFFFFF');
  const [strokeWidth, setStrokeWidth] = useState(2.5);
  const [snapCenter, setSnapCenter] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [saving, setSaving] = useState(false);

  // Drag / Resize / Draw state
  const dragMode = useRef<null | {
    kind: 'move' | 'resize' | 'draw-pen' | 'draw-box';
    id?: string;
    handle?: string;
    startX: number;
    startY: number;
    orig?: PdfOverlayItem;
    points?: { x: number; y: number }[];
  }>(null);

  // --- Rich Text Pre-Conversion Editor State ---
  const richRef = useRef<HTMLDivElement>(null);
  const [findQuery, setFindQuery] = useState('');
  const [replaceQuery, setReplaceQuery] = useState('');

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  // Load PDF or Document content when opened
  useEffect(() => {
    if (!open) return;
    setOverlays([]);
    setUndoStack([]);
    setRedoStack([]);
    setSelectedId(null);
    setPageIdx(0);

    if (isPdf) {
      let cancelled = false;
      setThumbs([]);
      file.blob.arrayBuffer().then(async (buf) => {
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
        if (cancelled) return;
        setPdfDoc(doc);
        const th: string[] = [];
        for (let i = 1; i <= doc.numPages; i++) {
          if (cancelled) break;
          const pg = await doc.getPage(i);
          const vp = pg.getViewport({ scale: 0.25 });
          const c = document.createElement('canvas');
          c.width = vp.width;
          c.height = vp.height;
          await pg.render({ canvasContext: c.getContext('2d')!, viewport: vp, canvas: c }).promise;
          th.push(c.toDataURL('image/png'));
        }
        if (!cancelled) setThumbs(th);
      });
      return () => {
        cancelled = true;
      };
    } else {
      // Load DOCX / MD / HTML / TXT / RTF into contentEditable
      const loadRich = async () => {
        const lower = file.name.toLowerCase();
        let html = '';
        if (lower.endsWith('.docx')) {
          const raw = await docxToHtml(file.blob);
          const bodyMatch = raw.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
          html = bodyMatch ? bodyMatch[1] : raw;
        } else if (lower.endsWith('.rtf')) {
          html = `<p>${stripRtf(await file.blob.text()).replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`;
        } else {
          const txt = await file.blob.text();
          html = lower.endsWith('.html') || lower.endsWith('.htm')
            ? txt
            : `<p>${txt.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n\n+/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`;
        }
        if (richRef.current) richRef.current.innerHTML = html;
      };
      loadRich();
    }
  }, [open, file, isPdf]);

  // Render active PDF page background at crisp DPI via offscreen buffer to prevent concurrent canvas render errors
  useEffect(() => {
    if (!open || !isPdf || !pdfDoc || !bgCanvasRef.current) return;
    let cancelled = false;
    try {
      bgRenderTaskRef.current?.cancel();
    } catch {
      // ignore
    }
    pdfDoc.getPage(pageIdx + 1).then(async (pg) => {
      if (cancelled || !bgCanvasRef.current) return;
      const baseVp = pg.getViewport({ scale: 1 });
      setPageSize({ w: baseVp.width, h: baseVp.height });
      const dpr = Math.min(2, window.devicePixelRatio || 1.5);
      const renderVp = pg.getViewport({ scale: zoom * dpr });
      const offscreen = document.createElement('canvas');
      offscreen.width = renderVp.width;
      offscreen.height = renderVp.height;
      const task = pg.render({ canvasContext: offscreen.getContext('2d')!, viewport: renderVp, canvas: offscreen });
      bgRenderTaskRef.current = task;
      try {
        await task.promise;
      } catch {
        return;
      }
      if (cancelled || !bgCanvasRef.current) return;
      const c = bgCanvasRef.current;
      c.width = renderVp.width;
      c.height = renderVp.height;
      c.style.width = `${baseVp.width * zoom}px`;
      c.style.height = `${baseVp.height * zoom}px`;
      const ctx = c.getContext('2d');
      if (ctx) ctx.drawImage(offscreen, 0, 0);
    });
    return () => {
      cancelled = true;
      try {
        bgRenderTaskRef.current?.cancel();
      } catch {
        // ignore
      }
    };
  }, [open, isPdf, pdfDoc, pageIdx, zoom]);

  const commitOverlays = (next: PdfOverlayItem[]) => {
    setUndoStack((u) => [...u.slice(-25), overlays]);
    setRedoStack([]);
    setOverlays(next);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prev = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, overlays]);
    setUndoStack((u) => u.slice(0, -1));
    setOverlays(prev);
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, overlays]);
    setRedoStack((r) => r.slice(0, -1));
    setOverlays(next);
  };

  // Keyboard shortcuts inside PDF Editor
  useEffect(() => {
    if (!open || !isPdf) return;
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (['INPUT', 'TEXTAREA'].includes(tag)) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        commitOverlays(overlays.filter((o) => o.id !== selectedId));
        setSelectedId(null);
      } else if (selectedId && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const step = e.shiftKey ? 10 : 1;
        const dx = (e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0) / (pageSize.w * zoom);
        const dy = (e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0) / (pageSize.h * zoom);
        setOverlays((prev) =>
          prev.map((o) => (o.id === selectedId ? { ...o, x: o.x + dx, y: o.y + dy } : o))
        );
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const handleAddImage = async (imgFile: File, dropX = 0.25, dropY = 0.25) => {
    const norm = await normalizeImageDataUrl(imgFile);
    const maxW = 0.35;
    const aspect = norm.height / Math.max(1, norm.width);
    const w = maxW;
    const h = Math.min(0.45, (w * pageSize.w * aspect) / pageSize.h);
    const item: PdfOverlayItem = {
      id: crypto.randomUUID(),
      pageIndex: pageIdx,
      kind: 'image',
      x: Math.max(0, Math.min(1 - w, dropX)),
      y: Math.max(0, Math.min(1 - h, dropY)),
      w,
      h,
      opacity: 1,
      rotation: 0,
      imageDataUrl: norm.dataUrl,
    };
    commitOverlays([...overlays, item]);
    setSelectedId(item.id);
    setTool('select');
  };

  const addStamp = (text: string, color = '#111827', borderColor?: string) => {
    const item: PdfOverlayItem = {
      id: crypto.randomUUID(),
      pageIndex: pageIdx,
      kind: 'stamp',
      x: 0.35,
      y: 0.35,
      w: text.length > 3 ? 0.24 : 0.08,
      h: 0.055,
      text,
      color,
      borderColor,
      bold: text.length > 3,
      fontSize: text.length > 3 ? 13 : 16,
      opacity: 1,
    };
    commitOverlays([...overlays, item]);
    setSelectedId(item.id);
    setTool('select');
  };

  const onStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!stageRef.current || tool === 'select') {
      if (e.target === stageRef.current) setSelectedId(null);
      return;
    }
    const rect = stageRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (tool === 'draw') {
      dragMode.current = { kind: 'draw-pen', startX: nx, startY: ny, points: [{ x: nx, y: ny }] };
      return;
    }

    if (tool === 'text') {
      const txt = window.prompt('Enter text to add:', 'New Text');
      if (txt) {
        const item: PdfOverlayItem = {
          id: crypto.randomUUID(),
          pageIndex: pageIdx,
          kind: 'text',
          x: nx,
          y: ny,
          w: 0.28,
          h: 0.06,
          text: txt,
          color: toolColor,
          fontSize: 13,
          opacity: 1,
        };
        commitOverlays([...overlays, item]);
        setSelectedId(item.id);
      }
      setTool('select');
      return;
    }

    dragMode.current = { kind: 'draw-box', startX: nx, startY: ny };
  };

  const onStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragMode.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    if (dragMode.current.kind === 'draw-pen') {
      dragMode.current.points?.push({ x: nx, y: ny });
      return;
    }

    if (dragMode.current.kind === 'move' && dragMode.current.id && dragMode.current.orig) {
      const dx = nx - dragMode.current.startX;
      const dy = ny - dragMode.current.startY;
      let nextX = Math.max(0, Math.min(1 - dragMode.current.orig.w, dragMode.current.orig.x + dx));
      let nextY = Math.max(0, Math.min(1 - dragMode.current.orig.h, dragMode.current.orig.y + dy));
      const cx = nextX + dragMode.current.orig.w / 2;
      const cy = nextY + dragMode.current.orig.h / 2;
      const snapX = Math.abs(cx - 0.5) < 0.015;
      const snapY = Math.abs(cy - 0.5) < 0.015;
      if (snapX) nextX = 0.5 - dragMode.current.orig.w / 2;
      if (snapY) nextY = 0.5 - dragMode.current.orig.h / 2;
      setSnapCenter({ x: snapX, y: snapY });
      setOverlays((prev) =>
        prev.map((o) => (o.id === dragMode.current?.id ? { ...o, x: nextX, y: nextY } : o))
      );
    } else if (dragMode.current.kind === 'resize' && dragMode.current.id && dragMode.current.orig) {
      const orig = dragMode.current.orig;
      let nw = Math.max(0.03, nx - orig.x);
      let nh = Math.max(0.025, ny - orig.y);
      if (e.shiftKey) {
        const ratio = orig.h / Math.max(0.001, orig.w);
        nh = nw * ratio;
      }
      setOverlays((prev) =>
        prev.map((o) => (o.id === dragMode.current?.id ? { ...o, w: nw, h: nh } : o))
      );
    }
  };

  const onStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    setSnapCenter({ x: false, y: false });
    if (!dragMode.current || !stageRef.current) return;
    const rect = stageRef.current.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const dm = dragMode.current;
    dragMode.current = null;

    if (dm.kind === 'draw-pen' && dm.points && dm.points.length > 1) {
      const xs = dm.points.map((p) => p.x);
      const ys = dm.points.map((p) => p.y);
      const item: PdfOverlayItem = {
        id: crypto.randomUUID(),
        pageIndex: pageIdx,
        kind: 'draw',
        x: Math.min(...xs),
        y: Math.min(...ys),
        w: Math.max(0.02, Math.max(...xs) - Math.min(...xs)),
        h: Math.max(0.02, Math.max(...ys) - Math.min(...ys)),
        points: dm.points,
        color: toolColor,
        strokeWidth,
        opacity: 1,
      };
      commitOverlays([...overlays, item]);
      setSelectedId(item.id);
      setTool('select');
    } else if (dm.kind === 'draw-box') {
      const x = Math.min(dm.startX, nx);
      const y = Math.min(dm.startY, ny);
      const w = Math.max(0.05, Math.abs(nx - dm.startX));
      const h = Math.max(0.03, Math.abs(ny - dm.startY));
      let replacementText: string | undefined;
      if (tool === 'whiteout') {
        replacementText = window.prompt('Optional replacement text (leave blank for pure whiteout):', '') || undefined;
      }
      const item: PdfOverlayItem = {
        id: crypto.randomUUID(),
        pageIndex: pageIdx,
        kind: tool as PdfOverlayItem['kind'],
        x,
        y,
        w,
        h,
        color: toolColor,
        fillColor: tool === 'whiteout' ? whiteoutColor : tool === 'highlight' ? '#FDE047' : undefined,
        text: replacementText,
        fontSize: 11,
        strokeWidth,
        opacity: 1,
      };
      commitOverlays([...overlays, item]);
      setSelectedId(item.id);
      setTool('select');
    }
  };

  const selectedItem = overlays.find((o) => o.id === selectedId) || null;
  const visibleOverlays = overlays.filter((o) => o.applyToAllPages || o.pageIndex === pageIdx);

  const handleSavePdf = async () => {
    setSaving(true);
    try {
      const out = await applyPdfOverlays(file.blob, overlays);
      const base = file.name.replace(/\.[^/.]+$/, '');
      onExported(out, `${base}-edited.pdf`, 'PDF', `Edited PDF (${overlays.length} overlays)`);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleRichExport = async (target: 'pdf' | 'docx') => {
    if (!richRef.current) return;
    setSaving(true);
    try {
      const html = `<!DOCTYPE html><html><body>${richRef.current.innerHTML}</body></html>`;
      const base = file.name.replace(/\.[^/.]+$/, '');
      const blob = target === 'pdf' ? await htmlToPdf(html, file.name) : await htmlToDocx(html);
      onExported(
        blob,
        `${base}-edited.${target}`,
        target.toUpperCase(),
        `Edited Document → ${target.toUpperCase()}`
      );
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const runFindReplace = () => {
    if (!richRef.current || !findQuery) return;
    const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    richRef.current.innerHTML = richRef.current.innerHTML.replace(
      new RegExp(escaped, 'g'),
      replaceQuery
    );
  };

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      aria-labelledby="doc-editor-title"
      className="rounded-xl bg-surface-card text-on-surface border border-outline-subtle shadow-2xl p-0 max-w-6xl w-[96vw] h-[90vh] overflow-hidden"
    >
      <div className="h-full flex flex-col">
        {/* Modal Header */}
        <header className="px-5 py-3 border-b border-outline-subtle flex flex-wrap items-center justify-between gap-2 bg-surface-muted/50">
          <div className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-md bg-coral-tint text-on-coral-tint flex items-center justify-center">
              <span className="material-symbols-outlined text-title-md">
                {isPdf ? 'edit_document' : 'article'}
              </span>
            </span>
            <div>
              <h1 id="doc-editor-title" className="font-headline text-title-md text-on-surface">
                {isPdf ? 'Non-Destructive PDF Visual Editor' : 'Edit Document Before Convert'}
              </h1>
              <p className="font-mono text-[11px] text-on-surface-variant">{file.name}</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isPdf ? (
              <button
                type="button"
                disabled={saving}
                onClick={handleSavePdf}
                className="px-5 py-2 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90 disabled:opacity-50"
              >
                {saving ? 'Stamping PDF...' : 'Export Edited PDF'}
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleRichExport('pdf')}
                  className="px-4 py-2 rounded-full bg-amber-tint text-on-amber-tint border border-sunny-amber/40 font-label text-label-md disabled:opacity-50"
                >
                  Export PDF
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleRichExport('docx')}
                  className="px-4 py-2 rounded-full bg-primary text-on-primary font-label text-label-md disabled:opacity-50"
                >
                  Export Word (.docx)
                </button>
              </>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close editor"
              className="w-8 h-8 rounded-full bg-surface-muted flex items-center justify-center text-on-surface-variant hover:text-on-surface"
            >
              <span className="material-symbols-outlined text-title-md">close</span>
            </button>
          </div>
        </header>

        {/* ==================== PDF VISUAL EDITOR ==================== */}
        {isPdf ? (
          <div className="flex-1 flex flex-col overflow-hidden">
            {/* Toolbar */}
            <div className="px-4 py-2 border-b border-outline-subtle flex flex-wrap items-center gap-1.5 bg-surface">
              <label className="cursor-pointer px-3 py-1.5 rounded-full bg-coral-tint text-on-coral-tint font-label text-label-sm hover:opacity-85">
                + Image / Logo
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleAddImage(f);
                    e.target.value = '';
                  }}
                />
              </label>

              {(
                [
                  ['select', 'Select', 'near_me'],
                  ['whiteout', 'Whiteout & Text', 'ink_eraser'],
                  ['text', 'Text Box', 'title'],
                  ['draw', 'Sign / Draw', 'draw'],
                  ['highlight', 'Highlight', 'format_ink_highlighter'],
                  ['rect', 'Box', 'check_box_outline_blank'],
                  ['arrow', 'Arrow', 'arrow_forward'],
                ] as [ActiveTool, string, string][]
              ).map(([t, lbl, ic]) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTool(t)}
                  className={`px-2.5 py-1.5 rounded-full border font-label text-label-sm inline-flex items-center gap-1 ${
                    tool === t
                      ? 'bg-primary text-on-primary border-primary'
                      : 'bg-surface-card border-outline-subtle text-on-surface'
                  }`}
                >
                  <span className="material-symbols-outlined text-sm">{ic}</span>
                  {lbl}
                </button>
              ))}

              <input
                type="color"
                value={toolColor}
                onChange={(e) => setToolColor(e.target.value)}
                title="Ink / Text color"
                aria-label="Ink or text color"
                className="w-7 h-7 rounded-full border border-outline-subtle cursor-pointer"
              />
              <input
                type="color"
                value={whiteoutColor}
                onChange={(e) => setWhiteoutColor(e.target.value)}
                title="Whiteout patch color"
                aria-label="Whiteout patch color"
                className="w-7 h-7 rounded-full border border-outline-subtle cursor-pointer"
              />

              {/* 1-Click Stamps */}
              <div className="flex items-center gap-1 ml-1">
                {['☐', '☑', '✓', '✗'].map((sym) => (
                  <button
                    key={sym}
                    type="button"
                    onClick={() => addStamp(sym)}
                    className="px-2 py-1 rounded-md bg-surface-card border border-outline-subtle font-mono text-mono-sm hover:bg-surface-muted"
                  >
                    {sym}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => addStamp(new Date().toLocaleDateString())}
                  className="px-2 py-1 rounded-md bg-surface-card border border-outline-subtle font-mono text-[11px]"
                >
                  Date
                </button>
                <button
                  type="button"
                  onClick={() => addStamp('APPROVED', '#047857', '#047857')}
                  className="px-2 py-1 rounded-md bg-success-tint text-on-success-tint font-mono text-[11px]"
                >
                  APPROVED
                </button>
              </div>

              <div className="ml-auto flex items-center gap-1">
                <button type="button" onClick={handleUndo} disabled={!undoStack.length} className="px-2 py-1 rounded bg-surface-muted text-label-sm disabled:opacity-40">
                  Undo
                </button>
                <button type="button" onClick={handleRedo} disabled={!redoStack.length} className="px-2 py-1 rounded bg-surface-muted text-label-sm disabled:opacity-40">
                  Redo
                </button>
                <button type="button" onClick={() => setZoom((z) => Math.max(0.5, z - 0.25))} className="px-2 py-1 rounded bg-surface-muted font-mono text-mono-sm">
                  -
                </button>
                <span className="font-mono text-mono-sm w-12 text-center">{Math.round(zoom * 100)}%</span>
                <button type="button" onClick={() => setZoom((z) => Math.min(2, z + 0.25))} className="px-2 py-1 rounded bg-surface-muted font-mono text-mono-sm">
                  +
                </button>
              </div>
            </div>

            {/* Selected Overlay Quick Properties */}
            {selectedItem && (
              <div className="px-4 py-1.5 bg-coral-tint/35 border-b border-outline-subtle flex flex-wrap items-center gap-3 text-label-sm">
                <span className="font-mono uppercase text-on-coral-tint">{selectedItem.kind}</span>
                <label className="inline-flex items-center gap-1">
                  Opacity
                  <input
                    type="range"
                    min={10}
                    max={100}
                    value={Math.round((selectedItem.opacity ?? 1) * 100)}
                    onChange={(e) => {
                      const op = Number(e.target.value) / 100;
                      setOverlays((prev) => prev.map((o) => (o.id === selectedItem.id ? { ...o, opacity: op } : o)));
                    }}
                    className="w-20 accent-coral-tangerine"
                  />
                </label>
                {selectedItem.kind === 'image' && (
                  <button
                    type="button"
                    onClick={() =>
                      commitOverlays(
                        overlays.map((o) =>
                          o.id === selectedItem.id ? { ...o, rotation: ((o.rotation ?? 0) + 90) % 360 } : o
                        )
                      )
                    }
                    className="px-2.5 py-0.5 rounded-full bg-surface-card border border-outline-subtle"
                  >
                    Rotate 90°
                  </button>
                )}
                <label className="inline-flex items-center gap-1">
                  <input
                    type="checkbox"
                    checked={Boolean(selectedItem.applyToAllPages)}
                    onChange={(e) =>
                      commitOverlays(
                        overlays.map((o) =>
                          o.id === selectedItem.id ? { ...o, applyToAllPages: e.target.checked } : o
                        )
                      )
                    }
                  />
                  Apply to All Pages
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const idx = overlays.findIndex((o) => o.id === selectedItem.id);
                    if (idx < 0) return;
                    const copy = [...overlays];
                    const [it] = copy.splice(idx, 1);
                    copy.push(it);
                    commitOverlays(copy);
                  }}
                  className="px-2 py-0.5 rounded bg-surface-card border border-outline-subtle"
                >
                  Front
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const dup = { ...selectedItem, id: crypto.randomUUID(), x: Math.min(0.85, selectedItem.x + 0.03), y: Math.min(0.85, selectedItem.y + 0.03) };
                    commitOverlays([...overlays, dup]);
                    setSelectedId(dup.id);
                  }}
                  className="px-2 py-0.5 rounded bg-surface-card border border-outline-subtle"
                >
                  Duplicate
                </button>
                <button
                  type="button"
                  onClick={() => {
                    commitOverlays(overlays.filter((o) => o.id !== selectedItem.id));
                    setSelectedId(null);
                  }}
                  className="ml-auto px-2.5 py-0.5 rounded-full bg-error text-on-error"
                >
                  Delete
                </button>
              </div>
            )}

            {/* Main PDF Canvas + Thumbnail Rail */}
            <div className="flex-1 flex overflow-hidden">
              <aside className="w-28 border-r border-outline-subtle bg-surface-muted/40 overflow-y-auto p-2 flex flex-col gap-2 shrink-0">
                {thumbs.map((src, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setPageIdx(i)}
                    className={`rounded-md p-1 border transition-colors ${
                      pageIdx === i ? 'border-coral-tangerine bg-coral-tint/40' : 'border-outline-subtle bg-surface-card'
                    }`}
                  >
                    <img src={src} alt={`Page ${i + 1}`} className="w-full h-auto rounded-sm" />
                    <span className="font-mono text-[10px] text-on-surface-variant">#{i + 1}</span>
                  </button>
                ))}
              </aside>

              <div className="flex-1 overflow-auto bg-surface-muted/60 p-6 flex justify-center items-start">
                <div
                  ref={stageRef}
                  onPointerDown={onStagePointerDown}
                  onPointerMove={onStagePointerMove}
                  onPointerUp={onStagePointerUp}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const f = Array.from(e.dataTransfer.files).find((x) => x.type.startsWith('image/'));
                    if (f && stageRef.current) {
                      const r = stageRef.current.getBoundingClientRect();
                      handleAddImage(f, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
                    }
                  }}
                  className={`relative shadow-xl bg-white select-none ${tool !== 'select' ? 'cursor-crosshair' : ''}`}
                  style={{ width: pageSize.w * zoom, height: pageSize.h * zoom }}
                >
                  <canvas ref={bgCanvasRef} className="block pointer-events-none" />

                  {/* Center Snap Guides */}
                  {snapCenter.x && (
                    <div className="absolute inset-y-0 left-1/2 w-px bg-coral-tangerine/80 pointer-events-none" />
                  )}
                  {snapCenter.y && (
                    <div className="absolute inset-x-0 top-1/2 h-px bg-coral-tangerine/80 pointer-events-none" />
                  )}

                  {/* Normalized Overlay Layer */}
                  {visibleOverlays.map((ov) => {
                    const isSel = ov.id === selectedId;
                    return (
                      <div
                        key={ov.id}
                        onPointerDown={(e) => {
                          if (tool !== 'select' || !stageRef.current) return;
                          e.stopPropagation();
                          setSelectedId(ov.id);
                          const rect = stageRef.current.getBoundingClientRect();
                          dragMode.current = {
                            kind: 'move',
                            id: ov.id,
                            startX: (e.clientX - rect.left) / rect.width,
                            startY: (e.clientY - rect.top) / rect.height,
                            orig: { ...ov },
                          };
                        }}
                        style={{
                          left: `${ov.x * 100}%`,
                          top: `${ov.y * 100}%`,
                          width: `${ov.w * 100}%`,
                          height: `${ov.h * 100}%`,
                          opacity: ov.opacity ?? 1,
                          transform: ov.rotation ? `rotate(${ov.rotation}deg)` : undefined,
                        }}
                        className={`absolute cursor-move ${
                          isSel ? 'ring-2 ring-coral-tangerine' : 'hover:ring-1 hover:ring-sky-cobalt'
                        }`}
                      >
                        {ov.kind === 'image' && ov.imageDataUrl && (
                          <img src={ov.imageDataUrl} alt="Overlay" className="w-full h-full object-contain pointer-events-none" />
                        )}
                        {ov.kind === 'whiteout' && (
                          <div
                            className="w-full h-full flex items-center px-1 overflow-hidden"
                            style={{ backgroundColor: ov.fillColor || '#FFFFFF', color: ov.color || '#111827', fontSize: (ov.fontSize || 11) * zoom }}
                          >
                            {ov.text}
                          </div>
                        )}
                        {(ov.kind === 'text' || ov.kind === 'stamp') && (
                          <div
                            className="w-full h-full px-1 flex items-center"
                            style={{
                              color: ov.color || '#111827',
                              border: ov.borderColor ? `1.5px solid ${ov.borderColor}` : undefined,
                              fontWeight: ov.bold ? 700 : 400,
                              fontSize: (ov.fontSize || 13) * zoom,
                            }}
                          >
                            {ov.text}
                          </div>
                        )}
                        {ov.kind === 'highlight' && (
                          <div className="w-full h-full bg-yellow-300/40 pointer-events-none" />
                        )}
                        {ov.kind === 'rect' && (
                          <div className="w-full h-full pointer-events-none" style={{ border: `${ov.strokeWidth || 2}px solid ${ov.color || '#FF6B4A'}` }} />
                        )}
                        {ov.kind === 'arrow' && (
                          <div className="w-full h-full flex items-center pointer-events-none" style={{ color: ov.color || '#FF6B4A' }}>
                            <div className="flex-1 h-0.5 bg-current" />
                            <span className="text-sm leading-none">▶</span>
                          </div>
                        )}
                        {ov.kind === 'draw' && ov.points && (
                          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="w-full h-full overflow-visible pointer-events-none">
                            <polyline
                              fill="none"
                              stroke={ov.color || '#111827'}
                              strokeWidth={ov.strokeWidth || 2.5}
                              points={ov.points
                                .map((pt) => `${((pt.x - ov.x) / Math.max(0.001, ov.w)) * 100},${((pt.y - ov.y) / Math.max(0.001, ov.h)) * 100}`)
                                .join(' ')}
                            />
                          </svg>
                        )}

                        {isSel && (
                          <button
                            type="button"
                            aria-label="Resize overlay"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              if (!stageRef.current) return;
                              const rect = stageRef.current.getBoundingClientRect();
                              dragMode.current = {
                                kind: 'resize',
                                id: ov.id,
                                handle: 'se',
                                startX: (e.clientX - rect.left) / rect.width,
                                startY: (e.clientY - rect.top) / rect.height,
                                orig: { ...ov },
                              };
                            }}
                            className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-full bg-coral-tangerine border-2 border-white cursor-nwse-resize"
                          />
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* ==================== PRE-CONVERSION SIMPLE DOCUMENT EDITOR ==================== */
          <div className="flex-1 flex flex-col overflow-hidden">
            <div className="px-4 py-2 border-b border-outline-subtle flex flex-wrap items-center gap-1.5 bg-surface">
              {[
                ['H1', () => document.execCommand('formatBlock', false, 'h1')],
                ['H2', () => document.execCommand('formatBlock', false, 'h2')],
                ['B', () => document.execCommand('bold')],
                ['I', () => document.execCommand('italic')],
                ['U', () => document.execCommand('underline')],
                ['• List', () => document.execCommand('insertUnorderedList')],
                ['1. List', () => document.execCommand('insertOrderedList')],
                ['Clear', () => document.execCommand('removeFormat')],
              ].map(([lbl, fn]) => (
                <button
                  key={String(lbl)}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    if (richRef.current && document.activeElement !== richRef.current) {
                      richRef.current.focus();
                    }
                    (fn as () => void)();
                  }}
                  className="px-2.5 py-1 rounded-md bg-surface-card border border-outline-subtle font-label text-label-sm hover:bg-surface-muted"
                >
                  {String(lbl)}
                </button>
              ))}
              <label
                title="Text Color"
                onMouseDown={(e) => e.preventDefault()}
                className="flex items-center gap-1 px-2 py-1 rounded-md bg-surface-card border border-outline-subtle font-label text-label-sm cursor-pointer"
              >
                <span>A</span>
                <input
                  type="color"
                  defaultValue="#0D7A85"
                  aria-label="Text Color"
                  onChange={(e) => {
                    if (richRef.current && document.activeElement !== richRef.current) {
                      richRef.current.focus();
                    }
                    document.execCommand('foreColor', false, e.target.value);
                  }}
                  className="w-4 h-4 p-0 border-0 bg-transparent cursor-pointer"
                />
              </label>
              <button
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  if (richRef.current && document.activeElement !== richRef.current) {
                    richRef.current.focus();
                  }
                  const tableHtml = '<table><tr><th>Column 1</th><th>Column 2</th></tr><tr><td>Value 1</td><td>Value 2</td></tr></table>';
                  document.execCommand('insertHTML', false, tableHtml);
                }}
                className="px-2.5 py-1 rounded-md bg-surface-card border border-outline-subtle font-label text-label-sm"
              >
                + Table
              </button>
              <label className="cursor-pointer px-2.5 py-1 rounded-md bg-coral-tint text-on-coral-tint font-label text-label-sm">
                + Image
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const norm = await normalizeImageDataUrl(f);
                      document.execCommand('insertImage', false, norm.dataUrl);
                    }
                    e.target.value = '';
                  }}
                />
              </label>

              <div className="ml-auto flex items-center gap-1.5">
                <input
                  type="text"
                  value={findQuery}
                  onChange={(e) => setFindQuery(e.target.value)}
                  placeholder="Find..."
                  className="w-24 rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 text-label-sm"
                />
                <input
                  type="text"
                  value={replaceQuery}
                  onChange={(e) => setReplaceQuery(e.target.value)}
                  placeholder="Replace..."
                  className="w-24 rounded-full bg-surface-card border border-outline-subtle px-2.5 py-1 text-label-sm"
                />
                <button
                  type="button"
                  onClick={runFindReplace}
                  className="px-2.5 py-1 rounded-full bg-surface-muted font-label text-label-sm"
                >
                  Replace All
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-6 bg-surface-muted/40">
              <div
                ref={richRef}
                contentEditable
                suppressContentEditableWarning
                className="max-w-3xl mx-auto min-h-[420px] bg-white text-slate-900 rounded-xl border border-outline-subtle p-8 shadow-sm focus:outline-none [&_h1]:text-2xl [&_h1]:font-bold [&_h1]:mb-3 [&_h2]:text-xl [&_h2]:font-bold [&_h2]:mb-2 [&_p]:mb-2 [&_ul]:list-disc [&_ul]:pl-6 [&_ul]:mb-2 [&_ol]:list-decimal [&_ol]:pl-6 [&_ol]:mb-2 [&_table]:w-full [&_table]:border-collapse [&_table]:my-3 [&_th]:border [&_th]:border-slate-300 [&_th]:bg-slate-100 [&_th]:px-2.5 [&_th]:py-1.5 [&_th]:text-left [&_td]:border [&_td]:border-slate-300 [&_td]:px-2.5 [&_td]:py-1.5"
              />
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
};
