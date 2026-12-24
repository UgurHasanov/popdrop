import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableLayoutType,
  TableRow,
  TextRun,
  VerticalAlign,
  VerticalMergeType,
  WidthType,
} from 'docx';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import Papa from 'papaparse';
import * as pdfjsLib from 'pdfjs-dist';
import { renderStructuredPdf, textOrMarkdownToPdf, type StructuredPdfBlock } from './pdfEngine';
import { runOCR } from './imageEngine';

export type ProgressCb = (pct: number, label: string) => void;
export type DocxLanguage = 'auto' | 'az' | 'en' | 'tr' | 'ru' | 'fr';
export type PdfToDocxMode = 'editable' | 'exact';

export interface PdfToDocxOptions {
  mode?: PdfToDocxMode;
  keepWatermarks?: boolean;
  autoEquationImages?: boolean;
}

interface PdfToken {
  id: number;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  text: string;
  bold: boolean;
  italic: boolean;
  colorHex: string;
  bgHex?: string;
  subScript?: boolean;
  superScript?: boolean;
  isCheckbox?: boolean;
  hasEOL?: boolean;
}

interface PdfImageBox {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  pixelW: number;
  pixelH: number;
}

interface VectorRect {
  x: number;
  y: number;
  w: number;
  h: number;
  isFilled: boolean;
  isStroked: boolean;
  fillHex: string;
  strokeHex: string;
  lineWidth: number;
}

interface VectorSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  colorHex: string;
  lineWidth: number;
  consumed?: boolean;
}

interface StrokeClusterBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  hasDiag: boolean;
  hasCurve: boolean;
}

interface GState {
  ctm: number[];
  fillHex: string;
  strokeHex: string;
  lineWidth: number;
}

function hexLuminance(hex: string): number {
  const clean = hex.replace('#', '').padEnd(6, '0');
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function normalizeColorHex(raw: string): string {
  const clean = raw.replace('#', '').trim().toUpperCase();
  if (clean.length === 3) {
    return `${clean[0]}${clean[0]}${clean[1]}${clean[1]}${clean[2]}${clean[2]}`;
  }
  return clean.slice(0, 6).padEnd(6, '0');
}

function rgbToHex(r: number, g: number, b: number): string {
  const isFloat = r <= 1 && g <= 1 && b <= 1 && r >= 0 && g >= 0 && b >= 0;
  const norm = (v: number) => {
    const c = isFloat ? Math.round(v * 255) : Math.round(v);
    return Math.max(0, Math.min(255, c)).toString(16).padStart(2, '0');
  };
  return `${norm(r)}${norm(g)}${norm(b)}`.toUpperCase();
}

function cmykToHex(c: number, m: number, y: number, k: number): string {
  const r = 255 * (1 - c) * (1 - k);
  const g = 255 * (1 - m) * (1 - k);
  const b = 255 * (1 - y) * (1 - k);
  return rgbToHex(r, g, b);
}

function parseColorArgs(args: unknown[]): string | null {
  if (!Array.isArray(args) || args.length === 0) return null;
  if (typeof args[0] === 'string') {
    return normalizeColorHex(args[0]);
  }
  if (args.length === 1 && typeof args[0] === 'number') {
    const v = args[0] <= 1 ? Math.round(args[0] * 255) : Math.round(args[0]);
    const h = Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0');
    return `${h}${h}${h}`.toUpperCase();
  }
  if (args.length >= 3 && typeof args[0] === 'number') {
    return rgbToHex(Number(args[0]), Number(args[1]), Number(args[2]));
  }
  return null;
}

function multiplyMatrix(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function applyCtm(ctm: number[], x: number, y: number): [number, number] {
  return [ctm[0] * x + ctm[2] * y + ctm[4], ctm[1] * x + ctm[3] * y + ctm[5]];
}

function ctmScaleOf(ctm: number[]): number {
  const s = Math.hypot(ctm[0], ctm[1]);
  return Number.isFinite(s) && s > 0 ? s : 1;
}

function effectiveLineWidthPt(rawLw: number, ctm: number[]): number {
  const eff = rawLw * ctmScaleOf(ctm);
  if (!Number.isFinite(eff) || eff <= 0) return 0.75;
  return Math.min(6, Math.max(0.25, eff));
}

function isWatermarkGrayHex(hex: string): boolean {
  const clean = normalizeColorHex(hex);
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const maxC = Math.max(r, g, b);
  const minC = Math.min(r, g, b);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return maxC - minC <= 18 && lum >= 0.65 && lum <= 0.94;
}

// pdfjs-dist v5 encodes constructPath sub-commands using DrawOPS (0..4), NOT OPS (13..19)!
const DRAW_MOVE_TO = 0;
const DRAW_LINE_TO = 1;
const DRAW_CURVE_TO = 2;
const DRAW_QUAD_TO = 3;
const DRAW_CLOSE_PATH = 4;

// Standard Adobe Symbol Private Use Area (U+F0xx) -> real Unicode math symbols
const SYMBOL_PUA_MAP: Record<number, string> = {
  0xf020: ' ',
  0xf028: '(',
  0xf029: ')',
  0xf02a: '*',
  0xf02b: '+',
  0xf02c: ',',
  0xf02d: '−',
  0xf02e: '.',
  0xf02f: '/',
  0xf03c: '<',
  0xf03d: '=',
  0xf03e: '>',
  0xf05e: '⊥',
  0xf061: 'α',
  0xf062: 'β',
  0xf063: 'χ',
  0xf064: 'δ',
  0xf065: 'ε',
  0xf066: 'φ',
  0xf067: 'γ',
  0xf068: 'η',
  0xf06a: 'φ',
  0xf06b: 'κ',
  0xf06c: 'λ',
  0xf06d: 'μ',
  0xf06e: 'ν',
  0xf070: 'π',
  0xf071: 'θ',
  0xf072: 'ρ',
  0xf073: 'σ',
  0xf074: 'τ',
  0xf077: 'ω',
  0xf0a3: '≤',
  0xf0a5: '∞',
  0xf0b0: '°',
  0xf0b1: '±',
  0xf0b2: '″',
  0xf0b3: '≥',
  0xf0b4: '×',
  0xf0b7: '·',
  0xf0b8: '÷',
  0xf0b9: '≠',
  0xf0ba: '≡',
  0xf0bb: '≈',
  0xf0c6: '∅',
  0xf0c7: '∩',
  0xf0c8: '∪',
  0xf0cc: '⊂',
  0xf0cd: '⊆',
  0xf0ce: '∈',
  0xf0cf: '∉',
  0xf0d0: '∠',
  0xf0d5: '∏',
  0xf0d6: '√',
  0xf0d7: '·',
  0xf0de: '⇒',
  0xf0db: '⇔',
};

function normalizeMathUnicode(str: string): { text: string; impliedBold: boolean; impliedItalic: boolean } {
  let impliedBold = false;
  let impliedItalic = false;
  let hasMathAlpha = false;
  let puaMapped = '';
  let hadPua = false;
  for (const ch of str) {
    const cp = ch.codePointAt(0) ?? 0;
    if (SYMBOL_PUA_MAP[cp]) {
      puaMapped += SYMBOL_PUA_MAP[cp];
      hadPua = true;
      continue;
    }
    if (cp >= 0x1d400 && cp <= 0x1d7ff) {
      hasMathAlpha = true;
      // Mathematical Bold Italic (U+1D468..U+1D49B, U+1D71C..U+1D755)
      if ((cp >= 0x1d468 && cp <= 0x1d49b) || (cp >= 0x1d71c && cp <= 0x1d755)) {
        impliedBold = true;
        impliedItalic = true;
      } else if ((cp >= 0x1d434 && cp <= 0x1d467) || (cp >= 0x1d6e2 && cp <= 0x1d71b)) {
        impliedItalic = true;
      } else if ((cp >= 0x1d400 && cp <= 0x1d433) || (cp >= 0x1d6a8 && cp <= 0x1d6e1)) {
        impliedBold = true;
      }
    }
    puaMapped += ch;
  }
  const src = hadPua ? puaMapped : str;
  const text = hasMathAlpha ? src.normalize('NFKC') : src;
  return { text, impliedBold, impliedItalic };
}

function decodeBrokenMathFontText(str: string): string {
  // Common shifted ASCII-0x10 / Equation Editor subset glyph table seen in math PDFs
  const map: Record<string, string> = {
    '!': '1',
    '$': '2',
    '&': '3',
    "'": '5',
    '"': 'a',
    '*': 'm',
  };
  let out = '';
  for (const ch of str) {
    out += map[ch] ?? ch;
  }
  return out;
}

async function extractPageGraphics(
  page: pdfjsLib.PDFPageProxy,
  keepWatermarks = false
): Promise<{
  checkboxCandidates: VectorRect[];
  hLines: VectorSegment[];
  vLines: VectorSegment[];
  shadedRects: VectorRect[];
  textColors: { x: number; y: number; colorHex: string }[];
  imageBoxes: PdfImageBox[];
  strokeBoxes: StrokeClusterBox[];
  diagSegments: VectorSegment[];
  curvePoints: { x: number; y: number }[];
  columnDividers: VectorSegment[];
  fractionBars: VectorSegment[];
}> {
  const viewport = page.getViewport({ scale: 1 });
  const opList = await page.getOperatorList();
  const OPS = pdfjsLib.OPS;
  const stack: GState[] = [];
  let state: GState = {
    ctm: [1, 0, 0, 1, 0, 0],
    fillHex: '111827',
    strokeHex: '475569',
    lineWidth: 1,
  };

  const checkboxCandidates: VectorRect[] = [];
  const hLines: VectorSegment[] = [];
  const vLines: VectorSegment[] = [];
  const shadedRects: VectorRect[] = [];
  const textColors: { x: number; y: number; colorHex: string }[] = [];
  const imageBoxes: PdfImageBox[] = [];
  const strokeBoxes: StrokeClusterBox[] = [];
  const diagSegments: VectorSegment[] = [];
  const curvePoints: { x: number; y: number }[] = [];
  const columnDividers: VectorSegment[] = [];
  const fractionBars: VectorSegment[] = [];

  let textMatrix = [1, 0, 0, 1, 0, 0];

  const classifyRect = (
    rx: number,
    ry: number,
    rw: number,
    rh: number,
    isFilled: boolean,
    isStroked: boolean
  ) => {
    const [x1, y1] = applyCtm(state.ctm, rx, ry);
    const [x2, y2] = applyCtm(state.ctm, rx + rw, ry + rh);
    const minX = Math.min(x1, x2);
    const minY = Math.min(y1, y2);
    const w = Math.abs(x2 - x1);
    const h = Math.abs(y2 - y1);
    const effLw = effectiveLineWidthPt(state.lineWidth, state.ctm);

    // Full-height page column divider line (do NOT feed into table grids!)
    if (w <= 4 && h > viewport.height * 0.4) {
      columnDividers.push({
        x1: minX + w / 2,
        y1: minY,
        x2: minX + w / 2,
        y2: minY + h,
        colorHex: isFilled ? state.fillHex : state.strokeHex,
        lineWidth: Math.max(0.5, Math.min(2, w || effLw)),
      });
      return;
    }

    // Thin filled or stroked rectangles -> H-lines / V-lines
    if (h <= 3.5 && w >= 20) {
      hLines.push({
        x1: minX,
        y1: minY + h / 2,
        x2: minX + w,
        y2: minY + h / 2,
        colorHex: isFilled ? state.fillHex : state.strokeHex,
        lineWidth: Math.max(0.5, Math.min(3, h || effLw)),
      });
      return;
    }
    if (w <= 3.5 && h >= 10) {
      vLines.push({
        x1: minX + w / 2,
        y1: minY,
        x2: minX + w / 2,
        y2: minY + h,
        colorHex: isFilled ? state.fillHex : state.strokeHex,
        lineWidth: Math.max(0.5, Math.min(3, w || effLw)),
      });
      return;
    }

    // Strict checkbox candidate: closed stroked square 7..16pt, aspect 0.85..1.18, thin outline, not dark filled
    const aspect = h > 0 ? w / h : 0;
    const isDarkFill = isFilled && state.fillHex !== 'FFFFFF' && state.fillHex !== 'F8FAFC';
    if (
      w >= 7 &&
      w <= 16 &&
      h >= 7 &&
      h <= 16 &&
      aspect >= 0.85 &&
      aspect <= 1.18 &&
      isStroked &&
      !isDarkFill &&
      effLw >= 0.2 &&
      effLw <= 2.2
    ) {
      checkboxCandidates.push({
        x: minX,
        y: minY,
        w,
        h,
        isFilled,
        isStroked,
        fillHex: state.fillHex,
        strokeHex: state.strokeHex,
        lineWidth: effLw,
      });
      return;
    }

    // Table frame or shaded cell rect
    if (w >= 20 && h >= 8) {
      if (isStroked) {
        hLines.push(
          { x1: minX, y1: minY, x2: minX + w, y2: minY, colorHex: state.strokeHex, lineWidth: effLw },
          { x1: minX, y1: minY + h, x2: minX + w, y2: minY + h, colorHex: state.strokeHex, lineWidth: effLw }
        );
        vLines.push(
          { x1: minX, y1: minY, x2: minX, y2: minY + h, colorHex: state.strokeHex, lineWidth: effLw },
          { x1: minX + w, y1: minY, x2: minX + w, y2: minY + h, colorHex: state.strokeHex, lineWidth: effLw }
        );
      }
      if (isFilled && state.fillHex !== 'FFFFFF') {
        const isPageBgGray = !keepWatermarks && isWatermarkGrayHex(state.fillHex) && w * h > viewport.width * viewport.height * 0.1;
        const isTopCornerBadge = minX >= viewport.width * 0.7 && minY >= viewport.height * 0.84;
        const isBottomFooterBar = minY + h <= 85;
        if (isPageBgGray || isTopCornerBadge || isBottomFooterBar) {
          return;
        }
        shadedRects.push({
          x: minX,
          y: minY,
          w,
          h,
          isFilled,
          isStroked,
          fillHex: state.fillHex,
          strokeHex: state.strokeHex,
          lineWidth: effLw,
        });
      }
    }
  };

  let curX = 0;
  let curY = 0;

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];

    if (fn === OPS.save) {
      stack.push({ ...state, ctm: [...state.ctm] });
    } else if (fn === OPS.restore) {
      state = stack.pop() || { ctm: [1, 0, 0, 1, 0, 0], fillHex: '111827', strokeHex: '475569', lineWidth: 1 };
    } else if (fn === OPS.transform && Array.isArray(args) && args.length >= 6) {
      state.ctm = multiplyMatrix(state.ctm, args as number[]);
    } else if (fn === OPS.setLineWidth && Array.isArray(args) && typeof args[0] === 'number') {
      state.lineWidth = args[0];
    } else if (
      (fn === OPS.setFillRGBColor || fn === OPS.setFillGray || fn === OPS.setFillColor || fn === OPS.setFillColorN) &&
      Array.isArray(args)
    ) {
      const hex = parseColorArgs(args);
      if (hex) state.fillHex = hex;
    } else if (fn === OPS.setFillCMYKColor && Array.isArray(args) && args.length >= 4) {
      state.fillHex = cmykToHex(Number(args[0]), Number(args[1]), Number(args[2]), Number(args[3]));
    } else if (
      (fn === OPS.setStrokeRGBColor || fn === OPS.setStrokeGray || fn === OPS.setStrokeColor || fn === OPS.setStrokeColorN) &&
      Array.isArray(args)
    ) {
      const hex = parseColorArgs(args);
      if (hex) state.strokeHex = hex;
    } else if (fn === OPS.setTextMatrix && Array.isArray(args)) {
      if (args.length >= 6 && typeof args[0] === 'number') {
        textMatrix = [Number(args[0]), Number(args[1]), Number(args[2]), Number(args[3]), Number(args[4]), Number(args[5])];
      } else if (args[0] && typeof (args[0] as ArrayLike<number>).length === 'number' && (args[0] as ArrayLike<number>).length >= 6) {
        const m = args[0] as ArrayLike<number>;
        textMatrix = [Number(m[0]), Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5])];
      }
    } else if (fn === OPS.moveText && Array.isArray(args) && args.length >= 2) {
      textMatrix = multiplyMatrix(textMatrix, [1, 0, 0, 1, Number(args[0]), Number(args[1])]);
    } else if ((fn === OPS.showText || fn === OPS.showSpacedText) && Array.isArray(args)) {
      const [tx, ty] = applyCtm(state.ctm, textMatrix[4], textMatrix[5]);
      textColors.push({ x: tx, y: ty, colorHex: state.fillHex });
    } else if (fn === OPS.rectangle && Array.isArray(args) && args.length >= 4) {
      const nextOp = opList.fnArray[i + 1];
      const isFill = nextOp === OPS.fill || nextOp === OPS.eoFill || nextOp === OPS.fillStroke || nextOp === OPS.eoFillStroke;
      const isStroke = nextOp === OPS.stroke || nextOp === OPS.closeStroke || nextOp === OPS.fillStroke || nextOp === OPS.eoFillStroke || !isFill;
      classifyRect(args[0], args[1], args[2], args[3], isFill, isStroke);
    } else if (fn === OPS.moveTo && Array.isArray(args) && args.length >= 2) {
      curX = args[0];
      curY = args[1];
    } else if (fn === OPS.lineTo && Array.isArray(args) && args.length >= 2) {
      const [ax1, ay1] = applyCtm(state.ctm, curX, curY);
      const [ax2, ay2] = applyCtm(state.ctm, args[0], args[1]);
      const dx = Math.abs(ax2 - ax1);
      const dy = Math.abs(ay2 - ay1);
      const effLw = effectiveLineWidthPt(state.lineWidth, state.ctm);
      if (dx > 2 && dy > 2) {
        diagSegments.push({ x1: ax1, y1: ay1, x2: ax2, y2: ay2, colorHex: state.strokeHex, lineWidth: effLw });
        strokeBoxes.push({ x1: Math.min(ax1, ax2), y1: Math.min(ay1, ay2), x2: Math.max(ax1, ax2), y2: Math.max(ay1, ay2), hasDiag: true, hasCurve: false });
      } else if (dx >= 20 && dy <= 3.5) {
        hLines.push({ x1: Math.min(ax1, ax2), y1: (ay1 + ay2) / 2, x2: Math.max(ax1, ax2), y2: (ay1 + ay2) / 2, colorHex: state.strokeHex, lineWidth: effLw });
      } else if (dy >= 10 && dx <= 3.5) {
        if (dy > viewport.height * 0.4) {
          columnDividers.push({ x1: (ax1 + ax2) / 2, y1: Math.min(ay1, ay2), x2: (ax1 + ax2) / 2, y2: Math.max(ay1, ay2), colorHex: state.strokeHex, lineWidth: effLw });
        } else {
          vLines.push({ x1: (ax1 + ax2) / 2, y1: Math.min(ay1, ay2), x2: (ax1 + ax2) / 2, y2: Math.max(ay1, ay2), colorHex: state.strokeHex, lineWidth: effLw });
        }
      }
      curX = args[0];
      curY = args[1];
    } else if (fn === OPS.constructPath && Array.isArray(args)) {
      const paintOp = typeof args[0] === 'number' ? args[0] : OPS.stroke;
      if (paintOp === OPS.clip || paintOp === OPS.eoClip || paintOp === OPS.endPath) {
        continue;
      }
      const isFill = paintOp === OPS.fill || paintOp === OPS.eoFill || paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke;
      const isStroke = paintOp === OPS.stroke || paintOp === OPS.closeStroke || paintOp === OPS.fillStroke || paintOp === OPS.eoFillStroke;
      const effLw = effectiveLineWidthPt(state.lineWidth, state.ctm);
      const flatArr = Array.isArray(args[1]) && args[1][0] && typeof args[1][0].length === 'number' ? (args[1][0] as ArrayLike<number>) : null;

      // Skip light-gray vector watermark letter paths (e.g. outlined "Heydarli" / "mathney" #c0c0c0 with opsLen >= 60)
      if (!keepWatermarks && isFill && !isStroke && flatArr && flatArr.length >= 60 && isWatermarkGrayHex(state.fillHex)) {
        continue;
      }

      // Check if non-rectangular polygon / slanted fill (e.g. corner triangle ribbons) so it NEVER becomes a solid rectangular <w:shd>!
      let fillHasNonOrtho = false;
      if (isFill && flatArr && flatArr.length > 0) {
        let fk = 0;
        let fsx = 0;
        let fsy = 0;
        let fStartX = 0;
        let fStartY = 0;
        while (fk < flatArr.length) {
          const fop = flatArr[fk++];
          if (fop === DRAW_MOVE_TO && fk + 1 < flatArr.length) {
            fsx = flatArr[fk++];
            fsy = flatArr[fk++];
            fStartX = fsx;
            fStartY = fsy;
          } else if (fop === DRAW_LINE_TO && fk + 1 < flatArr.length) {
            const fnx = flatArr[fk++];
            const fny = flatArr[fk++];
            const [p1x, p1y] = applyCtm(state.ctm, fsx, fsy);
            const [p2x, p2y] = applyCtm(state.ctm, fnx, fny);
            if (Math.abs(p2x - p1x) > 2 && Math.abs(p2y - p1y) > 2) fillHasNonOrtho = true;
            fsx = fnx;
            fsy = fny;
          } else if (fop === DRAW_CURVE_TO && fk + 5 < flatArr.length) {
            fillHasNonOrtho = true;
            fsx = flatArr[fk + 4];
            fsy = flatArr[fk + 5];
            fk += 6;
          } else if (fop === DRAW_QUAD_TO && fk + 3 < flatArr.length) {
            fillHasNonOrtho = true;
            fsx = flatArr[fk + 2];
            fsy = flatArr[fk + 3];
            fk += 4;
          } else if (fop === DRAW_CLOSE_PATH) {
            const [p1x, p1y] = applyCtm(state.ctm, fsx, fsy);
            const [p2x, p2y] = applyCtm(state.ctm, fStartX, fStartY);
            if (Math.abs(p2x - p1x) > 2 && Math.abs(p2y - p1y) > 2) fillHasNonOrtho = true;
            fsx = fStartX;
            fsy = fStartY;
          } else {
            break;
          }
        }
      }
      let pathHasDiag = false;
      let pathHasCurve = false;
      let parsedAny = false;
      let lineSegCount = 0;

      // Check if constructPath bbox itself is a small square checkbox (before lineTo splits its 10pt edges into vLines)
      if (typeof args[0] === 'number' && args[2] && args[2].length >= 4) {
        const bbox = args[2] as ArrayLike<number>;
        const [bx1, by1] = applyCtm(state.ctm, bbox[0], bbox[1]);
        const [bx2, by2] = applyCtm(state.ctm, bbox[2], bbox[3]);
        const bw = Math.abs(bx2 - bx1);
        const bh = Math.abs(by2 - by1);
        const aspect = bh > 0 ? bw / bh : 0;
        if (bw >= 7 && bw <= 16 && bh >= 7 && bh <= 16 && aspect >= 0.85 && aspect <= 1.18 && !isFill) {
          classifyRect(bbox[0], bbox[1], bbox[2] - bbox[0], bbox[3] - bbox[1], isFill, isStroke);
          parsedAny = true;
        }
      }

      if (!parsedAny && flatArr && flatArr.length > 0 && typeof args[0] === 'number') {
        let k = 0;
        let sx = 0;
        let sy = 0;
        let subStartX = 0;
        let subStartY = 0;
        const recordSegment = (p1x: number, p1y: number, p2x: number, p2y: number) => {
          const [ax1, ay1] = applyCtm(state.ctm, p1x, p1y);
          const [ax2, ay2] = applyCtm(state.ctm, p2x, p2y);
          const dx = Math.abs(ax2 - ax1);
          const dy = Math.abs(ay2 - ay1);
          if (dx < 0.5 && dy < 0.5) return;
          lineSegCount++;
          if (!isStroke) return;
          if (dx > 2 && dy > 2) {
            pathHasDiag = true;
            diagSegments.push({ x1: ax1, y1: ay1, x2: ax2, y2: ay2, colorHex: state.strokeHex, lineWidth: effLw });
            parsedAny = true;
          } else if (dx >= 6 && dx <= 120 && dy <= 2.5) {
            if (dx >= 20) {
              hLines.push({ x1: Math.min(ax1, ax2), y1: (ay1 + ay2) / 2, x2: Math.max(ax1, ax2), y2: (ay1 + ay2) / 2, colorHex: state.strokeHex, lineWidth: effLw });
            }
            fractionBars.push({ x1: Math.min(ax1, ax2), y1: (ay1 + ay2) / 2, x2: Math.max(ax1, ax2), y2: (ay1 + ay2) / 2, colorHex: state.strokeHex, lineWidth: effLw });
            parsedAny = true;
          } else if (dx >= 20 && dy <= 3.5) {
            hLines.push({ x1: Math.min(ax1, ax2), y1: (ay1 + ay2) / 2, x2: Math.max(ax1, ax2), y2: (ay1 + ay2) / 2, colorHex: state.strokeHex, lineWidth: effLw });
            parsedAny = true;
          } else if (dy >= 10 && dx <= 3.5) {
            if (dy > viewport.height * 0.4) {
              columnDividers.push({ x1: (ax1 + ax2) / 2, y1: Math.min(ay1, ay2), x2: (ax1 + ax2) / 2, y2: Math.max(ay1, ay2), colorHex: state.strokeHex, lineWidth: effLw });
            } else {
              vLines.push({ x1: (ax1 + ax2) / 2, y1: Math.min(ay1, ay2), x2: (ax1 + ax2) / 2, y2: Math.max(ay1, ay2), colorHex: state.strokeHex, lineWidth: effLw });
            }
            parsedAny = true;
          }
        };

        while (k < flatArr.length) {
          const op = flatArr[k++];
          if (op === DRAW_MOVE_TO && k + 1 < flatArr.length) {
            sx = flatArr[k++];
            sy = flatArr[k++];
            subStartX = sx;
            subStartY = sy;
          } else if (op === DRAW_LINE_TO && k + 1 < flatArr.length) {
            const nx = flatArr[k++];
            const ny = flatArr[k++];
            recordSegment(sx, sy, nx, ny);
            sx = nx;
            sy = ny;
          } else if (op === DRAW_CURVE_TO && k + 5 < flatArr.length) {
            if (isStroke) {
              pathHasCurve = true;
              const [cx, cy] = applyCtm(state.ctm, flatArr[k + 4], flatArr[k + 5]);
              curvePoints.push({ x: cx, y: cy });
              parsedAny = true;
            }
            sx = flatArr[k + 4];
            sy = flatArr[k + 5];
            k += 6;
          } else if (op === DRAW_QUAD_TO && k + 3 < flatArr.length) {
            if (isStroke) {
              pathHasCurve = true;
              const [cx, cy] = applyCtm(state.ctm, flatArr[k + 2], flatArr[k + 3]);
              curvePoints.push({ x: cx, y: cy });
              parsedAny = true;
            }
            sx = flatArr[k + 2];
            sy = flatArr[k + 3];
            k += 4;
          } else if (op === DRAW_CLOSE_PATH) {
            recordSegment(sx, sy, subStartX, subStartY);
            sx = subStartX;
            sy = subStartY;
          } else {
            break;
          }
        }
        // Treat closed polygons (3+ edges, e.g., square / triangle / hexagon) even without an explicit closePath as multi-edge shapes
        if (isFill && !fillHasNonOrtho && !parsedAny && args[2] && args[2].length >= 4) {
          const bbox = args[2] as ArrayLike<number>;
          classifyRect(bbox[0], bbox[1], bbox[2] - bbox[0], bbox[3] - bbox[1], true, isStroke);
          parsedAny = true;
        }
      }

      if (isStroke && args[2] && args[2].length >= 4) {
        const bbox = args[2] as ArrayLike<number>;
        const [bx1, by1] = applyCtm(state.ctm, bbox[0], bbox[1]);
        const [bx2, by2] = applyCtm(state.ctm, bbox[2], bbox[3]);
        const x1 = Math.min(bx1, bx2);
        const y1 = Math.min(by1, by2);
        const x2 = Math.max(bx1, bx2);
        const y2 = Math.max(by1, by2);
        const bw = x2 - x1;
        const bh = y2 - y1;
        const isFullDivider = bw <= 4 && bh > viewport.height * 0.4;
        const isHorizontalRule = bh <= 3.5 && bw >= 120 && !pathHasDiag && !pathHasCurve;
        const isShortFractionBar = bh <= 2.5 && bw >= 5 && bw <= 120 && !pathHasDiag && !pathHasCurve;
        const isTopCornerChrome = x1 >= viewport.width * 0.72 && y1 >= viewport.height * 0.86;
        const isOutOfPage = x2 > viewport.width + 15 || x1 < -15;
        const isCheckbox = bw >= 7 && bw <= 16 && bh >= 7 && bh <= 16 && !pathHasDiag && !pathHasCurve;
        const isClosedPolygon = lineSegCount >= 3 && bw >= 18 && bh >= 16;
        if (!isFullDivider && !isHorizontalRule && !isShortFractionBar && !isTopCornerChrome && !isOutOfPage && !isCheckbox && (bw >= 4 || bh >= 4)) {
          strokeBoxes.push({ x1, y1, x2, y2, hasDiag: pathHasDiag || isClosedPolygon, hasCurve: pathHasCurve });
        }
      }

      if (!parsedAny && !fillHasNonOrtho && typeof args[0] === 'number' && args[2] && args[2].length >= 4) {
        const bbox = args[2] as ArrayLike<number>;
        classifyRect(bbox[0], bbox[1], bbox[2] - bbox[0], bbox[3] - bbox[1], isFill, isStroke);
      }
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageXObjectRepeat
    ) {
      const [x1, y1] = applyCtm(state.ctm, 0, 0);
      const [x2, y2] = applyCtm(state.ctm, 1, 1);
      const minX = Math.min(x1, x2);
      const minY = Math.min(y1, y2);
      const w = Math.abs(x2 - x1);
      const h = Math.abs(y2 - y1);
      const pixelW = typeof args?.[1] === 'number' ? args[1] : Math.round(w);
      const pixelH = typeof args?.[2] === 'number' ? args[2] : Math.round(h);
      // Skip 1px..4px hairline/spacer images (e.g. pw:2718, ph:1 masks in exam PDFs!), but KEEP small embedded equation PNGs (e.g. h=15, w=13)!
      if (pixelW > 4 && pixelH > 4 && w >= 8 && h >= 10) {
        imageBoxes.push({
          name: typeof args?.[0] === 'string' ? args[0] : `inline_${imageBoxes.length}`,
          x: minX,
          y: minY,
          w,
          h,
          pixelW,
          pixelH,
        });
      }
    }
  }

  return {
    checkboxCandidates,
    hLines,
    vLines,
    shadedRects,
    textColors,
    imageBoxes,
    strokeBoxes,
    diagSegments,
    curvePoints,
    columnDividers,
    fractionBars,
  };
}

function clusterValues(vals: number[], tol = 2.5): number[] {
  if (vals.length === 0) return [];
  const sorted = [...vals].sort((a, b) => a - b);
  const clusters: number[][] = [[sorted[0]]];
  for (let i = 1; i < sorted.length; i++) {
    const last = clusters[clusters.length - 1];
    if (sorted[i] - last[last.length - 1] <= tol) {
      last.push(sorted[i]);
    } else {
      clusters.push([sorted[i]]);
    }
  }
  return clusters.map((c) => c.reduce((s, v) => s + v, 0) / c.length);
}

interface VectorTableGrid {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  colXs: number[]; // ascending
  rowYs: number[]; // descending (top to bottom in PDF Y)
  hLines: VectorSegment[];
  vLines: VectorSegment[];
  shadedRects: VectorRect[];
}

function detectVectorTables(
  hLines: VectorSegment[],
  vLines: VectorSegment[],
  shadedRects: VectorRect[],
  diagSegments: VectorSegment[] = [],
  curvePoints: { x: number; y: number }[] = [],
  tokens: PdfToken[] = []
): VectorTableGrid[] {
  const nH = hLines.length;
  const nV = vLines.length;
  if (nH < 2 || nV < 2) return [];

  const tol = 3.5;
  const intersects = (h: VectorSegment, v: VectorSegment) =>
    v.x1 >= h.x1 - tol && v.x1 <= h.x2 + tol && h.y1 >= v.y1 - tol && h.y1 <= v.y2 + tol;

  // Build bipartite connected components of H-lines and V-lines
  const visitedH = new Array(nH).fill(false);
  const visitedV = new Array(nV).fill(false);
  const grids: VectorTableGrid[] = [];

  for (let startH = 0; startH < nH; startH++) {
    if (visitedH[startH]) continue;
    const compH: VectorSegment[] = [];
    const compV: VectorSegment[] = [];
    const q: Array<{ type: 'H' | 'V'; idx: number }> = [{ type: 'H', idx: startH }];
    visitedH[startH] = true;

    while (q.length > 0) {
      const cur = q.shift()!;
      if (cur.type === 'H') {
        const h = hLines[cur.idx];
        compH.push(h);
        for (let vi = 0; vi < nV; vi++) {
          if (!visitedV[vi] && intersects(h, vLines[vi])) {
            visitedV[vi] = true;
            q.push({ type: 'V', idx: vi });
          }
        }
      } else {
        const v = vLines[cur.idx];
        compV.push(v);
        for (let hi = 0; hi < nH; hi++) {
          if (!visitedH[hi] && intersects(hLines[hi], v)) {
            visitedH[hi] = true;
            q.push({ type: 'H', idx: hi });
          }
        }
      }
    }

    const colXs = clusterValues(compV.map((v) => v.x1), 2.5);
    const rowYs = clusterValues(compH.map((h) => h.y1), 2.5).sort((a, b) => b - a);

    // Must have at least 2 columns and >= 2 data/header rows (3 horizontal gridlines)
    if (colXs.length >= 3 && rowYs.length >= 3) {
      const minX = colXs[0];
      const maxX = colXs[colXs.length - 1];
      const maxY = rowYs[0];
      const minY = rowYs[rowYs.length - 1];
      if (maxX - minX <= 40 || maxY - minY <= 18) continue;

      // Reject geometry diagrams: ANY diagonal segment or curve inside the grid bbox disqualifies it as a table!
      const hasDiagInside = diagSegments.some((d) => {
        const mx = (d.x1 + d.x2) / 2;
        const my = (d.y1 + d.y2) / 2;
        return mx >= minX - 6 && mx <= maxX + 6 && my >= minY - 6 && my <= maxY + 6;
      });
      const hasCurveInside = curvePoints.some(
        (cp) => cp.x >= minX - 6 && cp.x <= maxX + 6 && cp.y >= minY - 6 && cp.y <= maxY + 6
      );
      if (hasDiagInside || hasCurveInside) continue;

      // Require actual cell text with at least one multi-character word/number (not pure 1-char vertex labels)
      if (tokens.length > 0) {
        const inside = tokens.filter((t) => {
          const cx = t.x + t.width / 2;
          const cy = t.y + t.fontSize * 0.35;
          return cx >= minX - 4 && cx <= maxX + 4 && cy >= minY - 4 && cy <= maxY + 4;
        });
        const multiCharCount = inside.filter((t) => t.text.trim().length >= 2).length;
        if (multiCharCount < 2) continue;
      }

      compH.forEach((h) => (h.consumed = true));
      compV.forEach((v) => (v.consumed = true));
      const boxShades = shadedRects.filter(
        (sr) =>
          sr.x + sr.w / 2 >= minX - 4 &&
          sr.x + sr.w / 2 <= maxX + 4 &&
          sr.y + sr.h / 2 >= minY - 4 &&
          sr.y + sr.h / 2 <= maxY + 4
      );
      grids.push({ minX, maxX, minY, maxY, colXs, rowYs, hLines: compH, vLines: compV, shadedRects: boxShades });
    }
  }

  return grids.sort((a, b) => b.maxY - a.maxY);
}

interface DiagramBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function detectDiagramBoxes(
  strokeBoxes: StrokeClusterBox[],
  grids: VectorTableGrid[],
  pageWidth: number,
  pageHeight: number
): DiagramBox[] {
  // Ignore strokes inside accepted tables, horizontal section rules, corner badge chrome, or off-page clips
  const freeStrokes = strokeBoxes.filter((sb) => {
    const mx = (sb.x1 + sb.x2) / 2;
    const my = (sb.y1 + sb.y2) / 2;
    const bw = sb.x2 - sb.x1;
    const bh = sb.y2 - sb.y1;
    if (bh <= 3.5 && bw >= 110 && !sb.hasDiag && !sb.hasCurve) return false;
    if (sb.x1 >= pageWidth * 0.72 && sb.y1 >= pageHeight * 0.86) return false;
    if (sb.x2 > pageWidth + 15 || sb.x1 < -15) return false;
    return !grids.some(
      (g) => mx >= g.minX - 6 && mx <= g.maxX + 6 && my >= g.minY - 6 && my <= g.maxY + 6
    );
  });
  if (freeStrokes.length === 0) return [];

  const n = freeStrokes.length;
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[ra] = rb;
  };

  // Tight 8pt clustering so distinct adjacent diagrams & section dividers never fuse
  const pad = 8;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = freeStrokes[i];
      const b = freeStrokes[j];
      if (a.x1 - pad <= b.x2 && a.x2 + pad >= b.x1 && a.y1 - pad <= b.y2 && a.y2 + pad >= b.y1) {
        union(i, j);
      }
    }
  }

  const comps = new Map<number, { x1: number; y1: number; x2: number; y2: number; hasDiagOrCurve: boolean; count: number }>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const s = freeStrokes[i];
    const prev = comps.get(r);
    if (!prev) {
      comps.set(r, { x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, hasDiagOrCurve: s.hasDiag || s.hasCurve, count: 1 });
    } else {
      prev.x1 = Math.min(prev.x1, s.x1);
      prev.y1 = Math.min(prev.y1, s.y1);
      prev.x2 = Math.max(prev.x2, s.x2);
      prev.y2 = Math.max(prev.y2, s.y2);
      prev.hasDiagOrCurve = prev.hasDiagOrCurve || s.hasDiag || s.hasCurve;
      prev.count++;
    }
  }

  const out: DiagramBox[] = [];
  for (const c of comps.values()) {
    const w = c.x2 - c.x1;
    const h = c.y2 - c.y1;
    // Must be a real geometry diagram (never a single underline, corner badge, or huge page-spanning merge)
    if (
      w >= 20 &&
      h >= 16 &&
      w < pageWidth * 0.72 &&
      h < Math.min(280, pageHeight * 0.5) &&
      c.y1 < pageHeight * 0.94 &&
      (c.hasDiagOrCurve || c.count >= 3)
    ) {
      out.push({
        x1: Math.max(0, c.x1 - 5),
        y1: Math.max(0, c.y1 - 5),
        x2: Math.min(pageWidth, c.x2 + 5),
        y2: Math.min(pageHeight, c.y2 + 5),
      });
    }
  }
  return out.sort((a, b) => b.y2 - a.y2);
}

interface EquationBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function isVertexLabelToken(t: PdfToken): boolean {
  const txt = t.text.trim();
  if (!txt || txt.length > 3) return false;
  if (/[=+−*/°÷×·<>≤≥]/.test(txt)) return false;
  // Avoid pulling standalone equation numbers like "360", "180", "0", "3" into polygons
  if (/^\d{2,}$/.test(txt)) return false;
  if (/^\d$/.test(txt)) return false;
  return /^[A-Za-z\u0400-\u04FFαβγφθωπ\d_]+$/.test(txt);
}

function detectEquationBoxes(
  tokens: PdfToken[],
  fractionBars: VectorSegment[],
  grids: VectorTableGrid[],
  diagramBoxes: DiagramBox[],
  pageWidth: number,
  pageHeight: number
): EquationBox[] {
  const inBox = (x: number, y: number, b: { x1: number; y1: number; x2: number; y2: number }, p = 4) =>
    x >= b.x1 - p && x <= b.x2 + p && y >= b.y1 - p && y <= b.y2 + p;

  const isMathTok = (t: PdfToken) => {
    const s = t.text.trim();
    if (!s) return false;
    if (/^(sin|cos|tan|cot|tg|ctg|log|ln|lim|mod|sqrt)$/i.test(s)) return true;
    if (/^[\d.+\-−*/=<>≤≥≠≈·×÷√°^()[\]{},′″ππαβγφθωλμρσ∠∩∪⊂∈∅]+$/.test(s)) return true;
    // Short single/double-letter math variables (R, r, d, a, b, c, l, S, A, p, h, n, m, AC, d1)
    if (s.length <= 3 && !/[.,?!:]$/.test(s)) return true;
    return false;
  };

  // Seed equation boxes from every fraction bar outside tables & diagrams that has math text above or below it
  const rawBoxes: EquationBox[] = [];
  for (const fb of fractionBars) {
    const mx = (fb.x1 + fb.x2) / 2;
    const my = fb.y1;
    if (grids.some((g) => mx >= g.minX - 4 && mx <= g.maxX + 4 && my >= g.minY - 4 && my <= g.maxY + 4)) continue;
    if (diagramBoxes.some((db) => inBox(mx, my, db, 6))) continue;

    const nearAbove = tokens.filter((t) => {
      const cx = t.x + t.width / 2;
      return cx >= fb.x1 - 5 && cx <= fb.x2 + 5 && t.y >= my - 2 && t.y <= my + 16 && isMathTok(t);
    });
    const nearBelow = tokens.filter((t) => {
      const cx = t.x + t.width / 2;
      return cx >= fb.x1 - 5 && cx <= fb.x2 + 5 && t.y < my - 1 && t.y >= my - 18 && isMathTok(t);
    });
    if (nearAbove.length === 0 && nearBelow.length === 0) continue;
    // Require genuine fraction structure (both sides OR above has numerator & operator nearby)
    if (nearAbove.length === 0 || nearBelow.length === 0) {
      // Allow single-side fraction bars only if immediately paired with an equation image/symbol on same Y
      const hasEqNearby = tokens.some(
        (t) => Math.abs(t.y - my) <= 8 && t.x + t.width >= fb.x1 - 24 && t.x <= fb.x2 + 12 && /[=√]/.test(t.text)
      );
      if (!hasEqNearby) continue;
    }

    const seedToks = [...nearAbove, ...nearBelow];
    let x1 = Math.min(fb.x1, ...seedToks.map((t) => t.x));
    let x2 = Math.max(fb.x2, ...seedToks.map((t) => t.x + t.width));
    let y1 = Math.min(my - 3, ...seedToks.map((t) => t.y - t.fontSize * 0.25));
    let y2 = Math.max(my + 3, ...seedToks.map((t) => t.y + t.fontSize * 0.85));

    // Expand horizontally on the same formula line (stop at column gap, prose words, or diagram boxes)
    const centerY = (y1 + y2) / 2;
    const midX = pageWidth / 2;
    const isLeftHalf = (x1 + x2) / 2 < midX;
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const t of tokens) {
        if (!isMathTok(t)) continue;
        const tcx = t.x + t.width / 2;
        const tcy = t.y + t.fontSize * 0.3;
        if (isLeftHalf && tcx > midX + 6) continue;
        if (!isLeftHalf && tcx < midX - 6) continue;
        if (diagramBoxes.some((db) => inBox(tcx, tcy, db, 4))) continue;
        if (t.x >= x1 && t.x + t.width <= x2 && t.y >= y1 && t.y + t.fontSize * 0.8 <= y2) continue;
        const horizGap = Math.max(x1 - (t.x + t.width), t.x - x2);
        const vertDist = Math.abs(tcy - centerY);
        if (horizGap <= 18 && vertDist <= 17) {
          x1 = Math.min(x1, t.x);
          x2 = Math.max(x2, t.x + t.width);
          y1 = Math.min(y1, t.y - t.fontSize * 0.25);
          y2 = Math.max(y2, t.y + t.fontSize * 0.85);
          expanded = true;
        }
      }
    }

    // Clamp so equation boxes never touch neighboring prose headers (> 45pt tall means runaway)
    if (y2 - y1 <= 44 && x2 - x1 >= 18 && x2 - x1 < pageWidth * 0.48) {
      rawBoxes.push({
        x1: Math.max(0, x1 - 4),
        y1: Math.max(0, y1 - 3),
        x2: Math.min(pageWidth, x2 + 4),
        y2: Math.min(pageHeight, y2 + 3),
      });
    }
  }

  // Merge overlapping/adjacent equation boxes on the same line
  const merged: EquationBox[] = [];
  for (const b of rawBoxes.sort((a, b2) => b2.y2 - a.y2 || a.x1 - b2.x1)) {
    const hit = merged.find(
      (m) => m.x1 - 8 <= b.x2 && m.x2 + 8 >= b.x1 && m.y1 - 4 <= b.y2 && m.y2 + 4 >= b.y1
    );
    if (hit) {
      hit.x1 = Math.min(hit.x1, b.x1);
      hit.y1 = Math.min(hit.y1, b.y1);
      hit.x2 = Math.max(hit.x2, b.x2);
      hit.y2 = Math.max(hit.y2, b.y2);
    } else {
      merged.push({ ...b });
    }
  }
  return merged.sort((a, b) => b.y2 - a.y2 || a.x1 - b.x1);
}

function hasEdgeCoverageH(hLines: VectorSegment[], y: number, xStart: number, xEnd: number): boolean {
  const targetLen = Math.max(1, xEnd - xStart);
  let covered = 0;
  for (const h of hLines) {
    if (Math.abs(h.y1 - y) <= 3.0) {
      const ov = Math.min(xEnd, h.x2) - Math.max(xStart, h.x1);
      if (ov > 0) covered += ov;
    }
  }
  return covered / targetLen >= 0.45;
}

function hasEdgeCoverageV(vLines: VectorSegment[], x: number, yBottom: number, yTop: number): boolean {
  const targetLen = Math.max(1, yTop - yBottom);
  let covered = 0;
  for (const v of vLines) {
    if (Math.abs(v.x1 - x) <= 3.0) {
      const ov = Math.min(yTop, v.y2) - Math.max(yBottom, v.y1);
      if (ov > 0) covered += ov;
    }
  }
  return covered / targetLen >= 0.45;
}

function mergeTokensToRuns(tokens: PdfToken[], naturalWordGapRatio: number): {
  text: string;
  bold: boolean;
  italic: boolean;
  fontSize: number;
  colorHex: string;
  bgHex?: string;
  subScript?: boolean;
  superScript?: boolean;
}[] {
  const runs: {
    text: string;
    bold: boolean;
    italic: boolean;
    fontSize: number;
    colorHex: string;
    bgHex?: string;
    subScript?: boolean;
    superScript?: boolean;
  }[] = [];

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    const prev = i > 0 ? tokens[i - 1] : null;
    let isSub = Boolean(t.subScript);
    let isSup = Boolean(t.superScript);

    if (prev && !prev.isCheckbox && !prev.subScript && !prev.superScript) {
      const dy = prev.y - t.y;
      if (t.fontSize <= prev.fontSize * 0.84 && dy >= 1.0 && dy <= 5.0) {
        isSub = true;
      } else if (t.fontSize <= prev.fontSize * 0.84 && dy <= -1.5 && dy >= -7.0) {
        isSup = true;
      }
    }

    let prefix = '';
    if (prev && !isSub && !isSup) {
      const gap = t.x - (prev.x + prev.width);
      const refSize = Math.max(prev.fontSize, t.fontSize, 8);
      const prevEndsSpace = /\s$/.test(prev.text);
      const curStartsSpace = /^\s/.test(t.text);
      if (!prevEndsSpace && !curStartsSpace) {
        if (prev.isCheckbox || gap > refSize * naturalWordGapRatio) {
          prefix = ' ';
        }
      }
    }
    const piece = prefix + t.text;
    const last = runs[runs.length - 1];
    if (
      last &&
      last.bold === t.bold &&
      last.italic === t.italic &&
      last.colorHex === t.colorHex &&
      last.bgHex === t.bgHex &&
      Boolean(last.subScript) === isSub &&
      Boolean(last.superScript) === isSup &&
      Math.abs(last.fontSize - t.fontSize) < 1
    ) {
      last.text += piece;
    } else {
      runs.push({
        text: piece,
        bold: t.bold,
        italic: t.italic,
        fontSize: t.fontSize,
        colorHex: t.colorHex,
        bgHex: t.bgHex,
        subScript: isSub || undefined,
        superScript: isSup || undefined,
      });
    }
  }
  return runs;
}

function buildDocxTableFromGrid(
  grid: VectorTableGrid,
  tokens: PdfToken[],
  naturalWordGapRatio: number,
  usableWidthTwips: number
): Table {
  const numRows = grid.rowYs.length - 1;
  const numCols = grid.colXs.length - 1;
  const gridWidth = Math.max(1, grid.maxX - grid.minX);
  const colWidthsTwips = Array.from({ length: numCols }, (_, c) =>
    Math.max(400, Math.round(((grid.colXs[c + 1] - grid.colXs[c]) / gridWidth) * usableWidthTwips))
  );

  // Map tokens strictly by bounding-box center (cx, cy)
  const cellTokens: PdfToken[][][] = Array.from({ length: numRows }, () =>
    Array.from({ length: numCols }, () => [])
  );

  for (const tok of tokens) {
    const cx = tok.x + tok.width / 2;
    const cy = tok.y + tok.fontSize * 0.35;
    let rFound = -1;
    let cFound = -1;
    for (let r = 0; r < numRows; r++) {
      if (cy <= grid.rowYs[r] + 3 && cy >= grid.rowYs[r + 1] - 3) {
        rFound = r;
        break;
      }
    }
    for (let c = 0; c < numCols; c++) {
      if (cx >= grid.colXs[c] - 3 && cx <= grid.colXs[c + 1] + 3) {
        cFound = c;
        break;
      }
    }
    if (rFound >= 0 && cFound >= 0) {
      cellTokens[rFound][cFound].push(tok);
    }
  }

  // Track horizontal & vertical merges
  const skipCell: boolean[][] = Array.from({ length: numRows }, () => new Array(numCols).fill(false));
  const vMergeState: (typeof VerticalMergeType[keyof typeof VerticalMergeType] | undefined)[][] = Array.from(
    { length: numRows },
    () => new Array(numCols).fill(undefined)
  );
  const colSpanMap: number[][] = Array.from({ length: numRows }, () => new Array(numCols).fill(1));

  // Detect vertical merges first
  for (let c = 0; c < numCols; c++) {
    for (let r = 0; r < numRows - 1; r++) {
      const sharedY = grid.rowYs[r + 1];
      const hasDivider = hasEdgeCoverageH(grid.hLines, sharedY, grid.colXs[c], grid.colXs[c + 1]);
      if (!hasDivider) {
        if (!vMergeState[r][c]) vMergeState[r][c] = VerticalMergeType.RESTART;
        vMergeState[r + 1][c] = VerticalMergeType.CONTINUE;
      }
    }
  }

  // Detect horizontal merges
  for (let r = 0; r < numRows; r++) {
    for (let c = 0; c < numCols; c++) {
      if (skipCell[r][c]) continue;
      let span = 1;
      while (c + span < numCols) {
        const sharedX = grid.colXs[c + span];
        const hasDivider = hasEdgeCoverageV(grid.vLines, sharedX, grid.rowYs[r + 1], grid.rowYs[r]);
        if (!hasDivider && !vMergeState[r][c + span]) {
          skipCell[r][c + span] = true;
          cellTokens[r][c].push(...cellTokens[r][c + span]);
          span++;
        } else {
          break;
        }
      }
      colSpanMap[r][c] = span;
    }
  }

  const rawBorderPt = grid.hLines[0]?.lineWidth || 0.75;
  const clampedBorderPt = Math.min(3, Math.max(0.25, rawBorderPt));
  const borderColor = grid.hLines[0]?.colorHex || '94A3B8';
  // Word border size is in EIGHTHS of a point (1pt = 8, 0.5pt = 4), clamped to [2, 24]
  const borderSize = Math.min(24, Math.max(2, Math.round(clampedBorderPt * 8)));
  const stdBorder = { style: BorderStyle.SINGLE, size: borderSize, color: borderColor };

  const tableRows = Array.from({ length: numRows }, (_, r) => {
    const rowCells: TableCell[] = [];
    for (let c = 0; c < numCols; c++) {
      if (skipCell[r][c]) continue;
      const span = colSpanMap[r][c];
      const widthSum = colWidthsTwips.slice(c, c + span).reduce((s, w) => s + w, 0);

      // Group cell tokens into lines by Y
      const toks = cellTokens[r][c];
      toks.sort((a, b) => b.y - a.y || a.x - b.x);
      const lines: PdfToken[][] = [];
      for (const tk of toks) {
        const ln = lines.find((l) => Math.abs(l[0].y - tk.y) <= Math.max(3, tk.fontSize * 0.35));
        if (ln) ln.push(tk);
        else lines.push([tk]);
      }

      // Check shading
      const cellMidX = (grid.colXs[c] + grid.colXs[c + span]) / 2;
      const cellMidY = (grid.rowYs[r] + grid.rowYs[r + 1]) / 2;
      const shade = grid.shadedRects.find(
        (sr) => cellMidX >= sr.x && cellMidX <= sr.x + sr.w && cellMidY >= sr.y && cellMidY <= sr.y + sr.h
      );

      const cellParagraphs =
        lines.length > 0
          ? lines.map((ln) => {
              ln.sort((a, b) => a.x - b.x);
              const runs = mergeTokensToRuns(ln, naturalWordGapRatio);
              return new Paragraph({
                spacing: { before: 15, after: 15 },
                children: runs.map(
                  (rn) =>
                    new TextRun({
                      text: rn.text,
                      bold: rn.bold,
                      italics: rn.italic,
                      color: rn.colorHex,
                      size: Math.max(14, Math.round(rn.fontSize * 2)),
                    })
                ),
              });
            })
          : [new Paragraph({ spacing: { before: 0, after: 0 }, children: [new TextRun('')] })];

      rowCells.push(
        new TableCell({
          width: { size: widthSum, type: WidthType.DXA },
          columnSpan: span > 1 ? span : undefined,
          verticalMerge: vMergeState[r][c],
          verticalAlign: VerticalAlign.CENTER,
          shading: shade ? { type: ShadingType.CLEAR, fill: shade.fillHex, color: 'auto' } : undefined,
          borders: { top: stdBorder, bottom: stdBorder, left: stdBorder, right: stdBorder },
          margins: { top: 55, bottom: 55, left: 85, right: 85 },
          children: cellParagraphs,
        })
      );
    }

    return new TableRow({ children: rowCells });
  });

  return new Table({
    width: { size: usableWidthTwips, type: WidthType.DXA },
    columnWidths: colWidthsTwips,
    layout: TableLayoutType.FIXED,
    rows: tableRows,
  });
}

function detectLanguageTag(text: string, preferred: DocxLanguage): string {
  if (preferred === 'az') return 'az-Latn-AZ';
  if (preferred === 'tr') return 'tr-TR';
  if (preferred === 'ru') return 'ru-RU';
  if (preferred === 'fr') return 'fr-FR';
  if (preferred === 'en') return 'en-US';

  const letters = text.match(/[A-Za-z\u00C0-\u024F\u0400-\u04FF\u0259\u018F]/g) || [];
  const total = Math.max(1, letters.length);
  const azCount = (text.match(/[əƏ]/g) || []).length;
  const trCount = (text.match(/[ğĞşŞıİ]/g) || []).length;
  const ruCount = (text.match(/[а-яА-ЯёЁ]/g) || []).length;
  const frCount = (text.match(/[éèêëàâùûîïôçÉÈÊÀÂ]/g) || []).length;

  if (azCount >= 5 && azCount / total >= 0.005) return 'az-Latn-AZ';
  if (trCount >= 4 && azCount === 0 && trCount / total >= 0.006) return 'tr-TR';
  if (ruCount >= 8 && ruCount / total >= 0.05) return 'ru-RU';
  if (frCount >= 6 && frCount / total >= 0.008) return 'fr-FR';
  return 'en-US';
}

function detectTwoColumnSplitX(
  tokens: PdfToken[],
  columnDividers: VectorSegment[],
  pageWidth: number,
  pageHeight: number
): { splitX: number; hasDividerLine: boolean; dividerColor: string } | null {
  // 1. Explicit vertical divider line near center (35%..65% of page width)
  const centerDivider = columnDividers.find(
    (d) => d.x1 >= pageWidth * 0.35 && d.x1 <= pageWidth * 0.65 && d.y2 - d.y1 > pageHeight * 0.4
  );
  if (centerDivider) {
    const leftCount = tokens.filter((t) => t.x + t.width / 2 < centerDivider.x1 - 4).length;
    const rightCount = tokens.filter((t) => t.x + t.width / 2 > centerDivider.x1 + 4).length;
    if (leftCount >= 5 && rightCount >= 5) {
      return { splitX: centerDivider.x1, hasDividerLine: true, dividerColor: centerDivider.colorHex || 'CBD5E1' };
    }
  }

  // 2. Otherwise detect a clear vertical gutter valley >= 14pt wide in 35%..65% with substantial text on both sides
  const bodyToks = tokens.filter((t) => t.y > pageHeight * 0.06 && t.y < pageHeight * 0.94);
  if (bodyToks.length < 20) return null;
  const xMin = Math.floor(pageWidth * 0.38);
  const xMax = Math.ceil(pageWidth * 0.62);
  const step = 2;
  const bins = Math.ceil((xMax - xMin) / step);
  const coverage = new Array<number>(bins).fill(0);
  for (const t of bodyToks) {
    if (t.width > pageWidth * 0.55) continue;
    const s = Math.max(0, Math.floor((t.x - xMin) / step));
    const e = Math.min(bins - 1, Math.ceil((t.x + t.width - xMin) / step));
    for (let i = s; i <= e; i++) coverage[i]++;
  }
  let bestStart = -1;
  let bestLen = 0;
  let curStart = -1;
  for (let i = 0; i < bins; i++) {
    if (coverage[i] <= 1) {
      if (curStart < 0) curStart = i;
    } else {
      if (curStart >= 0 && i - curStart > bestLen) {
        bestStart = curStart;
        bestLen = i - curStart;
      }
      curStart = -1;
    }
  }
  if (curStart >= 0 && bins - curStart > bestLen) {
    bestStart = curStart;
    bestLen = bins - curStart;
  }
  if (bestStart >= 0 && bestLen * step >= 14) {
    const splitX = xMin + (bestStart + bestLen / 2) * step;
    const leftCount = bodyToks.filter((t) => t.x + t.width / 2 < splitX - 4).length;
    const rightCount = bodyToks.filter((t) => t.x + t.width / 2 > splitX + 4).length;
    if (leftCount >= 10 && rightCount >= 10) {
      return { splitX, hasDividerLine: false, dividerColor: 'FFFFFF' };
    }
  }
  return null;
}

interface RenderableCropImage {
  box: { x: number; y: number; w: number; h: number };
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
  isDiagram?: boolean;
}

function buildColumnFlowChildren(
  colTokens: PdfToken[],
  colGrids: { grid: VectorTableGrid; tokens: PdfToken[] }[],
  colImages: RenderableCropImage[],
  naturalWordGapRatio: number,
  colWidthTwips: number,
  pageWidth: number,
  colLeftBound: number,
  colRightBound: number,
  isNarrowColumn: boolean
): (Paragraph | Table)[] {
  colTokens.sort((a, b) => b.y - a.y || a.x - b.x);
  const rawLines: PdfToken[][] = [];
  for (const tok of colTokens) {
    const target = rawLines.find(
      (ln) => Math.abs(ln[0].y - tok.y) <= Math.max(3, Math.max(ln[0].fontSize, tok.fontSize) * 0.38)
    );
    if (target) target.push(tok);
    else rawLines.push([tok]);
  }

  interface FreeRow {
    kind: 'free';
    y: number;
    fontSize: number;
    cells: { xStart: number; xEnd: number; runs: ReturnType<typeof mergeTokensToRuns> }[];
  }
  interface GridItem {
    kind: 'grid';
    y: number;
    grid: VectorTableGrid;
    tokens: PdfToken[];
  }
  interface ImageRowItem {
    kind: 'images';
    y: number;
    imgs: RenderableCropImage[];
  }

  const freeRows: FreeRow[] = rawLines.map((ln) => {
    ln.sort((a, b) => a.x - b.x);
    const avgFont = ln.reduce((s, t) => s + t.fontSize, 0) / ln.length;
    const cells: FreeRow['cells'] = [];
    let bucket: PdfToken[] = [ln[0]];
    for (let i = 1; i < ln.length; i++) {
      const prev = ln[i - 1];
      const cur = ln[i];
      const gap = cur.x - (prev.x + prev.width);
      const refSize = Math.max(prev.fontSize, cur.fontSize, 8);
      if (!isNarrowColumn && gap > refSize * 1.8) {
        cells.push({
          xStart: bucket[0].x,
          xEnd: bucket[bucket.length - 1].x + bucket[bucket.length - 1].width,
          runs: mergeTokensToRuns(bucket, naturalWordGapRatio),
        });
        bucket = [cur];
      } else {
        bucket.push(cur);
      }
    }
    cells.push({
      xStart: bucket[0].x,
      xEnd: bucket[bucket.length - 1].x + bucket[bucket.length - 1].width,
      runs: mergeTokensToRuns(bucket, naturalWordGapRatio),
    });
    return { kind: 'free', y: ln[0].y, fontSize: avgFont, cells };
  });

  const allStarts = freeRows.flatMap((r) => r.cells.map((c) => c.xStart)).sort((a, b) => a - b);
  const allEnds = freeRows.flatMap((r) => r.cells.map((c) => c.xEnd)).sort((a, b) => a - b);
  const bodyLeftX = allStarts.length > 0 ? allStarts[Math.floor(allStarts.length * 0.1)] : colLeftBound;
  const bodyRightX = allEnds.length > 0 ? allEnds[Math.floor(allEnds.length * 0.9)] : colRightBound;

  const imageRows: ImageRowItem[] = [];
  for (const ci of colImages) {
    const midY = ci.box.y + ci.box.h / 2;
    const existing = imageRows.find(
      (ir) =>
        !isNarrowColumn &&
        (Math.abs(ir.y - (ci.box.y + ci.box.h)) < 25 ||
          Math.abs(ir.imgs[0].box.y + ir.imgs[0].box.h / 2 - midY) < 35)
    );
    if (existing) {
      existing.imgs.push(ci);
      existing.y = Math.max(existing.y, ci.box.y + ci.box.h);
    } else {
      imageRows.push({ kind: 'images', y: ci.box.y + ci.box.h, imgs: [ci] });
    }
  }

    const isHardBoundaryStart = (txt: string) =>
      /^(Theorem|Conclusion|Conversely|Axiom|Definition|Proof|Note|Example|Corollary|Property|A\s*[-–]\s*\d|§\s*\d|\d+[.)]\s|[A-E][.)]\s|variant\s+[AB]|[AB]\s+variant)/i.test(
        txt.trim()
      );

    // Build flowing Word paragraphs by merging consecutive lines with same indent, normal leading, and no hard stop
    const makeParagraphsFromFreeRows = (rows: FreeRow[], targetWidthTwips: number): Paragraph[] => {
      const sorted = [...rows].sort((a, b) => b.y - a.y);
      const localStarts = sorted.map((r) => r.cells[0]?.xStart ?? colLeftBound).sort((a, b) => a - b);
      const localLeft = localStarts.length > 0 ? localStarts[0] : bodyLeftX;
      const colSpanPt = Math.max(80, targetWidthTwips / 20);
      const merged: FreeRow[] = [];

      for (const row of sorted) {
        const curCell = row.cells[0];
        if (!curCell) continue;
        const curText = curCell.runs.map((r) => r.text).join('').trim();
        if (!curText) continue;

        const prev = merged[merged.length - 1];
        if (prev) {
          const prevCell = prev.cells[0];
          const prevText = prevCell.runs.map((r) => r.text).join('').trim();
          const dy = Math.max(0, prev.y - row.y);
          const sameIndent = Math.abs(prevCell.xStart - curCell.xStart) <= 8;
          const sameFont = Math.abs(prev.fontSize - row.fontSize) <= 1.6 && row.fontSize < 13 && prev.fontSize < 13;
          const normalLeading = dy > 0 && dy <= prev.fontSize * 1.5;
          const prevFill = (prevCell.xEnd - prevCell.xStart) / colSpanPt;
          const prevEndsHard = /[:]$/.test(prevText);
          const prevBg = prevCell.runs[0]?.bgHex;
          const curBg = curCell.runs[0]?.bgHex;
          const sameBg = prevBg === curBg;
          const prevAllBold = prevCell.runs.every((r) => r.bold);
          const curAllBold = curCell.runs.every((r) => r.bold);
          const canFlow =
            sameIndent &&
            sameFont &&
            normalLeading &&
            sameBg &&
            !prevEndsHard &&
            !isHardBoundaryStart(curText) &&
            !(prevAllBold && !curAllBold) &&
            (prevFill >= 0.62 || (!/[.?!]$/.test(prevText) && prevFill >= 0.45));

          if (canFlow) {
            const joinNeedsSpace = !/\s$/.test(prevText) && !/^\s/.test(curText) && !prevText.endsWith('-');
            if (prevText.endsWith('-') && /^[a-z]/.test(curText)) {
              const lastRun = prevCell.runs[prevCell.runs.length - 1];
              lastRun.text = lastRun.text.replace(/-$/, '');
            } else if (joinNeedsSpace) {
              const firstRun = curCell.runs[0];
              if (firstRun) firstRun.text = ' ' + firstRun.text;
            }
            prevCell.runs.push(...curCell.runs);
            prevCell.xEnd = Math.max(prevCell.xEnd, curCell.xEnd);
            prev.y = row.y;
            continue;
          }
        }
        merged.push({
          kind: 'free',
          y: row.y,
          fontSize: row.fontSize,
          cells: [{ xStart: curCell.xStart, xEnd: curCell.xEnd, runs: curCell.runs.map((r) => ({ ...r })) }],
        });
      }

      return merged.map((m, mi) => {
        const cell = m.cells[0];
        const nextM = merged[mi + 1];
        const dy = nextM ? Math.max(0, m.y - nextM.y) : m.fontSize * 1.2;
        const afterTwips = Math.min(isNarrowColumn ? 45 : 75, Math.max(0, Math.round((dy - m.fontSize * 1.1) * 8)));

        const leftInset = Math.max(0, cell.xStart - localLeft);
        const rightInset = Math.max(0, bodyRightX - cell.xEnd);
        const centerX = (cell.xStart + cell.xEnd) / 2;
        const regionCenter = (colLeftBound + colRightBound) / 2;
        const bodySpan = Math.max(80, bodyRightX - bodyLeftX);
        const lineSpan = Math.max(0, cell.xEnd - cell.xStart);
        const uniqueBg = cell.runs.every((r) => r.bgHex && r.bgHex === cell.runs[0].bgHex)
          ? cell.runs[0].bgHex
          : undefined;
        const isShadedOrHeading = Boolean(uniqueBg) || m.fontSize >= 13 || cell.runs.every((r) => r.bold);
        const isCentered = isNarrowColumn
          ? isShadedOrHeading && Math.abs(centerX - regionCenter) <= 22 && leftInset >= 14 && rightInset >= 14
          : isShadedOrHeading
            ? Math.abs(centerX - pageWidth / 2) <= 24 && leftInset >= 25 && rightInset >= 25
            : Math.abs(centerX - pageWidth / 2) <= 16 &&
              leftInset >= 60 &&
              rightInset >= 60 &&
              lineSpan < bodySpan * 0.62 &&
              Math.abs(leftInset - rightInset) <= 18;
        const isRight = !isNarrowColumn && !isCentered && leftInset > pageWidth * 0.45 && rightInset <= 20;
        const alignment = isCentered
          ? AlignmentType.CENTER
          : isRight
            ? AlignmentType.RIGHT
            : AlignmentType.LEFT;
        const indentLeftTwips =
          !isNarrowColumn && alignment === AlignmentType.LEFT && leftInset >= 8
            ? Math.round(leftInset * 20)
            : undefined;
        const heading =
          !isNarrowColumn && m.fontSize >= 17
            ? HeadingLevel.HEADING_1
            : !isNarrowColumn && m.fontSize >= 13.5 && cell.runs.every((r) => r.bold)
              ? HeadingLevel.HEADING_2
              : undefined;

        const fontSizeScale = isNarrowColumn ? 1.85 : 2;
        return new Paragraph({
          heading,
          alignment,
          indent: indentLeftTwips ? { left: indentLeftTwips } : undefined,
          shading: uniqueBg ? { type: ShadingType.CLEAR, fill: uniqueBg, color: 'auto' } : undefined,
          spacing: {
            before: heading ? 24 : 0,
            after: afterTwips,
            line: Math.round(m.fontSize * (isNarrowColumn ? 19.5 : 21.5)),
          },
          children: cell.runs.map(
            (r) =>
              new TextRun({
                text: r.text,
                bold: r.bold,
                italics: r.italic,
                color: r.colorHex,
                subScript: r.subScript,
                superScript: r.superScript,
                shading:
                  !uniqueBg && r.bgHex
                    ? { type: ShadingType.CLEAR, fill: r.bgHex, color: 'auto' }
                    : undefined,
                size: Math.max(13, Math.round(r.fontSize * fontSizeScale)),
              })
          ),
        });
      });
    };

    // Consume and group prose lines sitting BESIDE a small right-aligned diagram into clean [prose | diagram] inline rows!
    const consumedRowIndices = new Set<number>();
    const sideBySideRows = new Map<number, FreeRow[]>();
    if (isNarrowColumn) {
      for (let ii = 0; ii < imageRows.length; ii++) {
        const ir = imageRows[ii];
        if (ir.imgs.length !== 1 || !ir.imgs[0].isDiagram) continue;
        const im = ir.imgs[0];
        const imTop = im.box.y + im.box.h;
        const imBot = im.box.y;
        const imCenterX = im.box.x + im.box.w / 2;
        const beside: FreeRow[] = [];
        freeRows.forEach((fr, fi) => {
          if (consumedRowIndices.has(fi) || fr.cells.length !== 1) return;
          const cell = fr.cells[0];
          const rowText = cell.runs.map((r) => r.text).join('').trim();
          const verticalOverlap = fr.y <= imTop - 1 && fr.y >= imBot - 8;
          const isHeadingAbove = fr.y >= imTop - 14 && (/:$/.test(rowText) || isHardBoundaryStart(rowText));
          const strictlyLeftOfDiagram =
            cell.xStart < im.box.x - 16 &&
            cell.xEnd <= Math.max(im.box.x + 22, imCenterX - 6);
          if (verticalOverlap && strictlyLeftOfDiagram && !isHeadingAbove) {
            beside.push(fr);
            consumedRowIndices.add(fi);
          }
        });
        if (beside.length > 0) {
          sideBySideRows.set(ii, beside);
          // Anchor the inline [prose | diagram] row at the FIRST wrapped prose line so any full-width line above stays strictly ABOVE!
          ir.y = Math.max(...beside.map((b) => b.y));
        }
      }
    }

    const remainingFreeRows = freeRows.filter((_, fi) => !consumedRowIndices.has(fi));
    const timeline: (FreeRow | GridItem | ImageRowItem)[] = [
      ...remainingFreeRows,
      ...gridsOrCols(),
      ...imageRows,
    ].sort((a, b) => b.y - a.y);

    function gridsOrCols() {
      return colGrids.map((g) => ({ kind: 'grid' as const, y: g.grid.maxY, grid: g.grid, tokens: g.tokens }));
    }

    const out: (Paragraph | Table)[] = [];
    const maxImgWpx = Math.max(80, Math.round((colWidthTwips / 20) * (96 / 72) * (isNarrowColumn ? 0.9 : 0.96)));
    let idx = 0;

    while (idx < timeline.length) {
      const item = timeline[idx];
      if (item.kind === 'images') {
        const irIdx = imageRows.indexOf(item);
        const beside = sideBySideRows.get(irIdx);
        if (beside && item.imgs.length === 1) {
          const im = item.imgs[0];
          const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
          const imgWTwips = Math.min(Math.round(colWidthTwips * 0.48), Math.max(1200, Math.round(im.box.w * 20)));
          const proseWTwips = Math.max(1400, colWidthTwips - imgWTwips);
          const maxRightPx = Math.round((imgWTwips / 20) * (96 / 72) * 0.94);
          const scale = im.widthPx > maxRightPx ? maxRightPx / im.widthPx : 1;
          out.push(
            new Table({
              width: { size: colWidthTwips, type: WidthType.DXA },
              columnWidths: [proseWTwips, imgWTwips],
              layout: TableLayoutType.FIXED,
              rows: [
                new TableRow({
                  children: [
                    new TableCell({
                      width: { size: proseWTwips, type: WidthType.DXA },
                      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                      margins: { top: 0, bottom: 10, left: 0, right: 60 },
                      verticalAlign: VerticalAlign.CENTER,
                      children: makeParagraphsFromFreeRows(beside, proseWTwips),
                    }),
                    new TableCell({
                      width: { size: imgWTwips, type: WidthType.DXA },
                      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                      margins: { top: 0, bottom: 10, left: 40, right: 0 },
                      verticalAlign: VerticalAlign.CENTER,
                      children: [
                        new Paragraph({
                          alignment: AlignmentType.RIGHT,
                          spacing: { before: 0, after: 0 },
                          children: [
                            new ImageRun({
                              data: im.bytes,
                              transformation: {
                                width: Math.max(24, Math.round(im.widthPx * scale)),
                                height: Math.max(24, Math.round(im.heightPx * scale)),
                              },
                              type: 'png',
                            }),
                          ],
                        }),
                      ],
                    }),
                  ],
                }),
              ],
            })
          );
          idx++;
          continue;
        }

        const sortedImgs = [...item.imgs].sort((a, b) => a.box.x - b.box.x);
        const rawSumW = sortedImgs.reduce((s, im) => s + im.widthPx, 0) + (sortedImgs.length - 1) * 12;
        const scaleDown = rawSumW > maxImgWpx ? maxImgWpx / rawSumW : 1;

        if (sortedImgs.length === 1) {
          const im = sortedImgs[0];
          out.push(
            new Paragraph({
              alignment: AlignmentType.CENTER,
              spacing: { before: 15, after: 25 },
              children: [
                new ImageRun({
                  data: im.bytes,
                  transformation: {
                    width: Math.max(24, Math.round(im.widthPx * scaleDown)),
                    height: Math.max(24, Math.round(im.heightPx * scaleDown)),
                  },
                  type: 'png',
                }),
              ],
            })
          );
        } else {
          const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
          const colWidths = sortedImgs.map((im) =>
            Math.max(400, Math.round((im.box.w / Math.max(1, sortedImgs.reduce((s, x) => s + x.box.w, 0))) * colWidthTwips))
          );
          out.push(
            new Table({
              width: { size: colWidthTwips, type: WidthType.DXA },
              columnWidths: colWidths,
              layout: TableLayoutType.FIXED,
              rows: [
                new TableRow({
                  children: sortedImgs.map((im, cIdx) =>
                    new TableCell({
                      width: { size: colWidths[cIdx], type: WidthType.DXA },
                      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                      margins: { top: 10, bottom: 15, left: 30, right: 30 },
                      verticalAlign: VerticalAlign.CENTER,
                      children: [
                        new Paragraph({
                          alignment: AlignmentType.CENTER,
                          spacing: { before: 0, after: 0 },
                          children: [
                            new ImageRun({
                              data: im.bytes,
                              transformation: {
                                width: Math.max(24, Math.round(im.widthPx * scaleDown)),
                                height: Math.max(24, Math.round(im.heightPx * scaleDown)),
                              },
                              type: 'png',
                            }),
                          ],
                        }),
                      ],
                    })
                  ),
                }),
              ],
            })
          );
        }
        idx++;
        continue;
      }

      if (item.kind === 'grid') {
        out.push(buildDocxTableFromGrid(item.grid, item.tokens, naturalWordGapRatio, colWidthTwips));
        idx++;
        continue;
      }

      if (item.cells.length >= 2) {
        const group: FreeRow[] = [item];
        let nextIdx = idx + 1;
        while (
          nextIdx < timeline.length &&
          timeline[nextIdx].kind === 'free' &&
          (timeline[nextIdx] as FreeRow).cells.length >= 2 &&
          Math.abs(group[group.length - 1].y - timeline[nextIdx].y) < 38
        ) {
          group.push(timeline[nextIdx] as FreeRow);
          nextIdx++;
        }

        const maxCols = Math.max(...group.map((g) => g.cells.length));
        const colW = Math.floor(colWidthTwips / maxCols);
        const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };

        out.push(
          new Table({
            width: { size: colWidthTwips, type: WidthType.DXA },
            columnWidths: new Array(maxCols).fill(colW),
            layout: TableLayoutType.FIXED,
            rows: group.map(
              (gr) =>
                new TableRow({
                  children: Array.from({ length: maxCols }, (_, c) => {
                    const cell = gr.cells[c];
                    return new TableCell({
                      width: { size: colW, type: WidthType.DXA },
                      borders: { top: noBorder, bottom: noBorder, left: noBorder, right: noBorder },
                      margins: { top: 20, bottom: 20, left: 40, right: 40 },
                      children: [
                        new Paragraph({
                          spacing: { before: 0, after: 10 },
                          children: cell
                            ? cell.runs.map(
                                (r) =>
                                  new TextRun({
                                    text: r.text,
                                    bold: r.bold,
                                    italics: r.italic,
                                    color: r.colorHex,
                                    subScript: r.subScript,
                                    superScript: r.superScript,
                                    shading: r.bgHex
                                      ? { type: ShadingType.CLEAR, fill: r.bgHex, color: 'auto' }
                                      : undefined,
                                    size: Math.max(14, Math.round(r.fontSize * 2)),
                                  })
                              )
                            : [new TextRun('')],
                        }),
                      ],
                    });
                  }),
                })
            ),
          })
        );
        idx = nextIdx;
      } else {
        // Collect consecutive single-cell prose rows until the next table/image/multi-cell block and reflow into real paragraphs!
        const runGroup: FreeRow[] = [];
        while (
          idx < timeline.length &&
          timeline[idx].kind === 'free' &&
          (timeline[idx] as FreeRow).cells.length === 1
        ) {
          runGroup.push(timeline[idx] as FreeRow);
          idx++;
        }
        out.push(...makeParagraphsFromFreeRows(runGroup, colWidthTwips));
      }
    }

    return out;
}

export async function pdfToDocx(
  blob: Blob,
  onProgress?: ProgressCb,
  language: DocxLanguage = 'auto',
  options: PdfToDocxOptions = {}
): Promise<Blob> {
  const mode: PdfToDocxMode = options.mode ?? 'editable';
  const keepWatermarks = Boolean(options.keepWatermarks);
  const autoEquationImages = options.autoEquationImages !== false;

  onProgress?.(5, 'Reading PDF layout...');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data: bytes }).promise;

  let pageWidthTwips = 11906;
  let pageHeightTwips = 16838;
  const docChildren: (Paragraph | Table)[] = [];
  let allExtractedText = '';
  let marginLeftPt = 36;
  let marginRightPt = 36;

  // --- EXACT VISUAL LAYOUT MODE: pixel-identical full-page images ---
  if (mode === 'exact') {
    for (let p = 1; p <= pdf.numPages; p++) {
      onProgress?.(5 + Math.round((p / pdf.numPages) * 85), `Rendering page ${p}/${pdf.numPages}...`);
      const page = await pdf.getPage(p);
      const vp1 = page.getViewport({ scale: 1 });
      if (p === 1) {
        pageWidthTwips = Math.round(vp1.width * 20);
        pageHeightTwips = Math.round(vp1.height * 20);
      }
      const rvp = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = rvp.width;
      canvas.height = rvp.height;
      await page.render({ canvasContext: canvas.getContext('2d')!, viewport: rvp, canvas }).promise;
      const pngBlob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      const pxW = Math.round(vp1.width * (96 / 72)) - 2;
      const pxH = Math.round(vp1.height * (96 / 72)) - 2;
      docChildren.push(
        new Paragraph({
          spacing: { before: 0, after: 0 },
          children: [new ImageRun({ data: pngBytes, transformation: { width: pxW, height: pxH }, type: 'png' })],
        })
      );
      if (p < pdf.numPages) {
        docChildren.push(new Paragraph({ children: [new PageBreak()] }));
      }
    }
    const doc = new Document({
      sections: [
        {
          properties: {
            page: {
              size: { width: pageWidthTwips, height: pageHeightTwips },
              margin: { top: 0, bottom: 0, left: 0, right: 0 },
            },
          },
          children: docChildren,
        },
      ],
    });
    const out = await Packer.toBlob(doc);
    onProgress?.(100, 'Done');
    return out;
  }

  // Pre-scan image geometry across pages to detect repeating background watermark images (e.g. "mathney" 408x515 on every page)
  const pageGraphicsList: Awaited<ReturnType<typeof extractPageGraphics>>[] = [];
  const imgRepeatMap = new Map<string, number>();
  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const gfx = await extractPageGraphics(page, keepWatermarks);
    pageGraphicsList.push(gfx);
    const seenOnPage = new Set<string>();
    for (const im of gfx.imageBoxes) {
      const key = `${Math.round(im.x / 5)}:${Math.round(im.y / 5)}:${Math.round(im.w / 5)}:${Math.round(im.h / 5)}`;
      if (!seenOnPage.has(key)) {
        seenOnPage.add(key);
        imgRepeatMap.set(key, (imgRepeatMap.get(key) || 0) + 1);
      }
    }
  }

  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress?.(8 + Math.round((p / pdf.numPages) * 80), `Reconstructing page ${p}/${pdf.numPages}...`);
    const page = await pdf.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    if (p === 1) {
      pageWidthTwips = Math.round(viewport.width * 20);
      pageHeightTwips = Math.round(viewport.height * 20);
    }

    const content = await page.getTextContent();
    const styles = (content.styles || {}) as Record<string, { fontFamily?: string }>;
    const {
      checkboxCandidates,
      hLines,
      vLines,
      shadedRects,
      textColors,
      imageBoxes,
      strokeBoxes,
      diagSegments,
      curvePoints,
      columnDividers,
      fractionBars,
    } = pageGraphicsList[p - 1];

    // Detect broken-CMap math fonts per page (0 ASCII/Cyrillic letters, dominated by !"#$%&'*+√)
    const fontTextSamples = new Map<string, string>();
    for (const item of content.items as Array<{ str?: string; fontName?: string }>) {
      if (!item.str || !item.fontName) continue;
      fontTextSamples.set(item.fontName, (fontTextSamples.get(item.fontName) || '') + item.str.trim());
    }
    const brokenMathFonts = new Set<string>();
    for (const [fn, sample] of fontTextSamples.entries()) {
      if (sample.length === 0) continue;
      const hasNormalLetters = /[A-Za-z\u0400-\u04FF]/.test(sample);
      const mathGlyphCount = (sample.match(/[!"$&'*√]/g) || []).length;
      if (!hasNormalLetters && mathGlyphCount >= 1 && mathGlyphCount / sample.length >= 0.45) {
        brokenMathFonts.add(fn);
      }
    }

    // Build normalized, watermark-filtered tokens with stable IDs
    const tokens: PdfToken[] = [];
    let nextTokId = 0;
    for (const item of content.items as Array<{
      str?: string;
      transform?: number[];
      width?: number;
      height?: number;
      fontName?: string;
      hasEOL?: boolean;
    }>) {
      if (!item.str || item.str.trim().length === 0) continue;
      const tr = item.transform || [1, 0, 0, 1, 0, 0];

      // Skip diagonal / rotated watermark text runs unless user asked to keep watermarks
      if (!keepWatermarks && (Math.abs(tr[1]) > 0.2 || Math.abs(tr[2]) > 0.2)) {
        continue;
      }

      const fontSize = Math.max(6, Math.hypot(tr[0], tr[1]) || item.height || 11);

      let fontObj: { bold?: boolean; italic?: boolean; black?: boolean; name?: string } | null = null;
      if (item.fontName) {
        try {
          fontObj = page.commonObjs.get(item.fontName) as { bold?: boolean; italic?: boolean; black?: boolean; name?: string };
        } catch {
          fontObj = null;
        }
      }
      const fname = `${item.fontName || ''} ${fontObj?.name || ''} ${styles[item.fontName || '']?.fontFamily || ''}`;
      const isFauxItalic = Math.abs(tr[2]) > 0.06 * Math.hypot(tr[0], tr[1]);

      // Normalize Mathematical Alphanumeric Unicode (U+1D400..U+1D7FF) AND broken math font digits
      const isBrokenMath = Boolean(item.fontName && brokenMathFonts.has(item.fontName));
      const rawStr = isBrokenMath ? decodeBrokenMathFontText(item.str) : item.str;
      const norm = normalizeMathUnicode(rawStr);

      const bold = Boolean(norm.impliedBold || fontObj?.bold || fontObj?.black || /bold|heavy|black|demi|semibold/i.test(fname));
      const italic = Boolean(norm.impliedItalic || fontObj?.italic || isFauxItalic || /italic|oblique/i.test(fname));

      // Detect if token sits inside a filled colored rectangle badge/banner
      const tokMidX = tr[4] + (item.width ?? fontSize) / 2;
      const tokMidY = tr[5] + fontSize * 0.32;
      const enclosingShade = shadedRects.find(
        (sr) =>
          sr.fillHex !== 'FFFFFF' &&
          sr.w < viewport.width * 0.96 &&
          sr.h < viewport.height * 0.4 &&
          tokMidX >= sr.x - 2 &&
          tokMidX <= sr.x + sr.w + 2 &&
          tokMidY >= sr.y - 2 &&
          tokMidY <= sr.y + sr.h + 2
      );
      const bgHex = enclosingShade?.fillHex;

      let colorHex = '111827';
      let bestColorDist = Infinity;
      for (const tc of textColors) {
        if (Math.abs(tc.y - tr[5]) <= 5) {
          const d = Math.abs(tc.x - tr[4]);
          if (d < bestColorDist && d <= 20) {
            bestColorDist = d;
            colorHex = tc.colorHex;
          }
        }
      }

      if (bgHex && hexLuminance(bgHex) < 0.52) {
        if (hexLuminance(colorHex) < 0.55) colorHex = 'FFFFFF';
      } else if (!bgHex && hexLuminance(colorHex) > 0.85) {
        colorHex = '111827';
      }

      tokens.push({
        id: nextTokId++,
        x: tr[4],
        y: tr[5],
        width: Math.max(0, item.width ?? norm.text.length * fontSize * 0.45),
        fontSize,
        text: norm.text,
        bold,
        italic,
        colorHex,
        bgHex,
        hasEOL: item.hasEOL,
      });
      if (!isBrokenMath) {
        allExtractedText += norm.text;
      }
    }

    // Scanned PDF fallback via OCR if page has near-zero non-whitespace text
    if (tokens.length < 3) {
      const scanVp = page.getViewport({ scale: 2 });
      const canvas = document.createElement('canvas');
      canvas.width = scanVp.width;
      canvas.height = scanVp.height;
      await page.render({ canvasContext: canvas.getContext('2d')!, viewport: scanVp, canvas }).promise;
      const pngBlob = await new Promise<Blob>((res) => canvas.toBlob((b) => res(b!), 'image/png'));
      const ocrText = await runOCR(pngBlob).catch(() => '');
      allExtractedText += ocrText;
      for (const line of ocrText.split(/\r?\n/).filter((l) => l.trim())) {
        docChildren.push(new Paragraph({ children: [new TextRun({ text: line.trim(), size: 22 })] }));
      }
      if (p < pdf.numPages) docChildren.push(new Paragraph({ children: [new PageBreak()] }));
      continue;
    }

    // Compute adaptive natural word-space ratio
    const smallGaps: number[] = [];
    const sortedForGap = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x);
    for (let i = 1; i < sortedForGap.length; i++) {
      const a = sortedForGap[i - 1];
      const b = sortedForGap[i];
      if (Math.abs(a.y - b.y) <= 3) {
        const ratio = (b.x - (a.x + a.width)) / Math.max(8, a.fontSize);
        if (ratio >= 0.07 && ratio <= 0.35) smallGaps.push(ratio);
      }
    }
    const naturalWordGapRatio =
      smallGaps.length >= 4
        ? Math.max(0.07, Math.min(0.11, smallGaps.sort((x, y) => x - y)[Math.floor(smallGaps.length * 0.25)] * 0.85))
        : 0.09;

    // Stage 2: Strict Vector Data Tables (rejects diagrams containing diagonals/curves or vertex-only labels!)
    const grids = detectVectorTables(hLines, vLines, shadedRects, diagSegments, curvePoints, tokens);

    // Stage 3: Cluster Vector Geometry Diagrams (and expand slightly to include short outer vertex labels like A, B, C, D!)
    const diagramBoxes = detectDiagramBoxes(strokeBoxes, grids, viewport.width, viewport.height);
    for (const db of diagramBoxes) {
      const baseBox = { ...db };
      for (const tok of tokens) {
        if (!isVertexLabelToken(tok)) continue;
        const tcx = tok.x + tok.width / 2;
        const tcy = tok.y + tok.fontSize * 0.35;
        if (tcx >= baseBox.x1 - 11 && tcx <= baseBox.x2 + 11 && tcy >= baseBox.y1 - 11 && tcy <= baseBox.y2 + 11) {
          db.x1 = Math.max(0, Math.min(db.x1, tok.x - 2));
          db.x2 = Math.min(viewport.width, Math.max(db.x2, tok.x + tok.width + 2));
          db.y1 = Math.max(0, Math.min(db.y1, tok.y - 2));
          db.y2 = Math.min(viewport.height, Math.max(db.y2, tok.y + tok.fontSize + 2));
        }
      }
    }

    // Stage 4: Detect stacked fraction/math equation clusters (crisp 3x PNG fallback when autoEquationImages is ON)
    const equationBoxes = autoEquationImages
      ? detectEquationBoxes(tokens, fractionBars, grids, diagramBoxes, viewport.width, viewport.height)
      : [];

    // Filter out full-page background masks, repeating watermark/corner chrome images, and tiny overlays inside diagram/equation boxes
    const realImages = imageBoxes.filter((img) => {
      if (img.w * img.h >= viewport.width * viewport.height * 0.85) return false;
      const key = `${Math.round(img.x / 5)}:${Math.round(img.y / 5)}:${Math.round(img.w / 5)}:${Math.round(img.h / 5)}`;
      const isRepeated = pdf.numPages >= 2 && (imgRepeatMap.get(key) || 0) >= 2;
      const isRepeatingLargeBg =
        !keepWatermarks && isRepeated && img.w > viewport.width * 0.38 && img.h > viewport.height * 0.38;
      // Skip repeating top-right corner badge chrome (e.g. blue corner triangles 1/2/3)
      const isCornerChrome = isRepeated && img.x >= viewport.width * 0.68 && img.y >= viewport.height * 0.82 && img.w < 160 && img.h < 120;
      if (isRepeatingLargeBg || isCornerChrome) return false;

      const midX = img.x + img.w / 2;
      const midY = img.y + img.h / 2;
      const insideDiagram = diagramBoxes.some(
        (db) => midX >= db.x1 - 4 && midX <= db.x2 + 4 && midY >= db.y1 - 4 && midY <= db.y2 + 4
      );
      if (insideDiagram && img.w < 48 && img.h < 48) return false;
      const insideEquation = equationBoxes.some(
        (eb) => midX >= eb.x1 - 4 && midX <= eb.x2 + 4 && midY >= eb.y1 - 4 && midY <= eb.y2 + 4
      );
      if (insideEquation) return false;
      return true;
    });

    // Strict Zero-Duplicate Tracking (run BEFORE cropping diagrams/equations so we can mask overlapping prose out!):
    // - Consume ALL tokens inside accepted data tables and equation boxes.
    // - For diagram boxes, ONLY consume tiny vertex labels (len <= 4) positioned inside/within 6pt of the geometry hull — NEVER swallow multi-word prose sentences!
    const consumedTokenIds = new Set<number>();
    const tableTokenSets: PdfToken[][] = grids.map(() => []);

    for (const tok of tokens) {
      const cx = tok.x + tok.width / 2;
      const cy = tok.y + tok.fontSize * 0.35;
      const gIdx = grids.findIndex(
        (g) => cx >= g.minX - 4 && cx <= g.maxX + 4 && cy >= g.minY - 4 && cy <= g.maxY + 4
      );
      if (gIdx >= 0) {
        tableTokenSets[gIdx].push(tok);
        consumedTokenIds.add(tok.id);
        continue;
      }
      const inEquation = equationBoxes.some(
        (eb) => cx >= eb.x1 - 2 && cx <= eb.x2 + 2 && cy >= eb.y1 - 2 && cy <= eb.y2 + 2
      );
      if (inEquation) {
        consumedTokenIds.add(tok.id);
        continue;
      }
      const trimmedLen = tok.text.trim().length;
      if (trimmedLen <= 4) {
        const inDiagramVertex = diagramBoxes.some(
          (db) => cx >= db.x1 - 4 && cx <= db.x2 + 4 && cy >= db.y1 - 4 && cy <= db.y2 + 4
        );
        if (inDiagramVertex) {
          consumedTokenIds.add(tok.id);
        }
      }
    }

    const freeTokens = tokens.filter((t) => !consumedTokenIds.has(t.id));

    // Render page canvas ONCE if there are any diagrams, equations, or raster images to crop
    const croppedImages: RenderableCropImage[] = [];
    if ((realImages.length > 0 || diagramBoxes.length > 0 || equationBoxes.length > 0) && typeof document !== 'undefined') {
      try {
        const renderScale = equationBoxes.length > 0 ? 3 : 2.5;
        const rvp = page.getViewport({ scale: renderScale });
        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = rvp.width;
        pageCanvas.height = rvp.height;
        await page.render({ canvasContext: pageCanvas.getContext('2d')!, viewport: rvp, canvas: pageCanvas }).promise;

        const cropRectToPng = async (
          box: { x: number; y: number; w: number; h: number },
          isDiagram: boolean,
          cleanGrayBg = false
        ) => {
          const cx = Math.max(0, Math.round(box.x * renderScale));
          const cy = Math.max(0, Math.round((viewport.height - (box.y + box.h)) * renderScale));
          const cw = Math.min(pageCanvas.width - cx, Math.max(8, Math.round(box.w * renderScale)));
          const ch = Math.min(pageCanvas.height - cy, Math.max(8, Math.round(box.h * renderScale)));
          if (cw < 16 || ch < 16) return;
          const sub = document.createElement('canvas');
          sub.width = cw;
          sub.height = ch;
          const sctx = sub.getContext('2d')!;
          sctx.fillStyle = '#FFFFFF';
          sctx.fillRect(0, 0, cw, ch);
          sctx.drawImage(pageCanvas, cx, cy, cw, ch, 0, 0, cw, ch);

          // Mask out overlapping non-consumed body prose tokens inside cropped diagram PNGs so zero sliced half-words leak in!
          if (isDiagram) {
            sctx.fillStyle = '#FFFFFF';
            for (const tok of freeTokens) {
              const tText = tok.text.trim();
              if (tText.length < 3 && !/[a-z]{2}/i.test(tText)) continue;
              const tx1 = tok.x - 1;
              const tx2 = tok.x + tok.width + 1.5;
              const ty1 = tok.y - tok.fontSize * 0.22;
              const ty2 = tok.y + tok.fontSize * 0.86;
              if (tx2 <= box.x || tx1 >= box.x + box.w || ty2 <= box.y || ty1 >= box.y + box.h) continue;
              const rx = (tx1 - box.x) * renderScale;
              const ry = (box.y + box.h - ty2) * renderScale;
              const rw = (tx2 - tx1) * renderScale;
              const rh = (ty2 - ty1) * renderScale;
              sctx.fillRect(rx, ry, rw, rh);
            }
          }

          // Gently knock out light neutral-gray watermark/matte wash inside diagrams and small equation PNGs
          if (cleanGrayBg && !keepWatermarks) {
            const imgData = sctx.getImageData(0, 0, cw, ch);
            const d = imgData.data;
            for (let i = 0; i < d.length; i += 4) {
              const r = d[i];
              const g = d[i + 1];
              const b = d[i + 2];
              const maxC = Math.max(r, g, b);
              const minC = Math.min(r, g, b);
              if (maxC - minC <= 18 && minC >= 162 && maxC <= 242) {
                d[i] = 255;
                d[i + 1] = 255;
                d[i + 2] = 255;
              }
            }
            sctx.putImageData(imgData, 0, 0);
          }

          const pngBlob = await new Promise<Blob | null>((res) => sub.toBlob((b) => res(b), 'image/png'));
          if (pngBlob) {
            croppedImages.push({
              box,
              bytes: new Uint8Array(await pngBlob.arrayBuffer()),
              widthPx: Math.round(box.w * (96 / 72)),
              heightPx: Math.round(box.h * (96 / 72)),
              isDiagram,
            });
          }
        };

        for (const db of diagramBoxes) {
          await cropRectToPng({ x: db.x1, y: db.y1, w: db.x2 - db.x1, h: db.y2 - db.y1 }, true, true);
        }
        for (const eb of equationBoxes) {
          await cropRectToPng({ x: eb.x1, y: eb.y1, w: eb.x2 - eb.x1, h: eb.y2 - eb.y1 }, false, true);
        }
        for (const img of realImages) {
          const isSmallEqImg = img.w < 220 && img.h < 60;
          await cropRectToPng(img, false, isSmallEqImg);
        }
      } catch {
        // ignore crop error gracefully
      }
    }

    // Strict Checkbox Injection (outside tables/diagrams, no overlapping text, not margin page #)
    for (const cb of checkboxCandidates) {
      const cx = cb.x + cb.w / 2;
      const cy = cb.y + cb.h / 2;
      const inTable = grids.some((g) => cx >= g.minX - 4 && cx <= g.maxX + 4 && cy >= g.minY - 4 && cy <= g.maxY + 4);
      const inDiag = diagramBoxes.some((db) => cx >= db.x1 - 4 && cx <= db.x2 + 4 && cy >= db.y1 - 4 && cy <= db.y2 + 4);
      if (inTable || inDiag) continue;

      const overlapsText = tokens.some(
        (t) =>
          t.text.trim().length > 0 &&
          t.x < cb.x + cb.w + 2 &&
          t.x + t.width > cb.x - 2 &&
          t.y < cb.y + cb.h + 2 &&
          t.y + t.fontSize > cb.y - 2
      );
      if (overlapsText) continue;

      const inTopOrBottomMargin = cb.y > viewport.height * 0.94 || cb.y < viewport.height * 0.06;
      const nearDigitOnly = tokens.some(
        (t) => Math.abs(t.y - cb.y) < 10 && Math.abs(t.x - cb.x) < 25 && /^\s*\d+\s*$/.test(t.text)
      );
      if (inTopOrBottomMargin && nearDigitOnly) continue;

      freeTokens.push({
        id: nextTokId++,
        x: cb.x,
        y: cb.y + cb.h * 0.15,
        width: cb.w,
        fontSize: Math.max(10, cb.h),
        text: '☐',
        bold: false,
        italic: false,
        colorHex: cb.strokeHex,
        isCheckbox: true,
      });
    }

    // Determine page margins on page 1
    if (p === 1) {
      const starts = freeTokens.map((t) => t.x).sort((a, b) => a - b);
      const ends = freeTokens.map((t) => t.x + t.width).sort((a, b) => a - b);
      const bLeft = starts.length > 0 ? starts[Math.floor(starts.length * 0.08)] : 36;
      const bRight = ends.length > 0 ? ends[Math.floor(ends.length * 0.92)] : viewport.width - 36;
      marginLeftPt = Math.max(25.2, Math.min(48, bLeft * 0.65));
      marginRightPt = Math.max(25.2, Math.min(48, (viewport.width - bRight) * 0.65));
    }

    const usableWidthTwips = Math.max(4800, pageWidthTwips - Math.round((marginLeftPt + marginRightPt) * 20));
    const twoCol = detectTwoColumnSplitX(freeTokens, columnDividers, viewport.width, viewport.height);

    if (twoCol) {
      // Partition strictly into Left Column (top -> bottom) and Right Column (top -> bottom)
      const leftToks = freeTokens.filter((t) => t.x + t.width / 2 < twoCol.splitX);
      const rightToks = freeTokens.filter((t) => t.x + t.width / 2 >= twoCol.splitX);
      const leftGrids = grids
        .map((g, gi) => ({ grid: g, tokens: tableTokenSets[gi] }))
        .filter((x) => (x.grid.minX + x.grid.maxX) / 2 < twoCol.splitX);
      const rightGrids = grids
        .map((g, gi) => ({ grid: g, tokens: tableTokenSets[gi] }))
        .filter((x) => (x.grid.minX + x.grid.maxX) / 2 >= twoCol.splitX);
      const leftImgs = croppedImages.filter((im) => im.box.x + im.box.w / 2 < twoCol.splitX);
      const rightImgs = croppedImages.filter((im) => im.box.x + im.box.w / 2 >= twoCol.splitX);

      const leftRatio = Math.max(0.35, Math.min(0.65, (twoCol.splitX - marginLeftPt) / Math.max(100, viewport.width - marginLeftPt - marginRightPt)));
      const leftColTwips = Math.round(usableWidthTwips * leftRatio);
      const rightColTwips = usableWidthTwips - leftColTwips;

      const leftChildren = buildColumnFlowChildren(
        leftToks,
        leftGrids,
        leftImgs,
        naturalWordGapRatio,
        leftColTwips - 180,
        viewport.width,
        marginLeftPt,
        twoCol.splitX,
        true
      );
      const rightChildren = buildColumnFlowChildren(
        rightToks,
        rightGrids,
        rightImgs,
        naturalWordGapRatio,
        rightColTwips - 180,
        viewport.width,
        twoCol.splitX,
        viewport.width - marginRightPt,
        true
      );

      const noBorder = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
      const centerBorder = twoCol.hasDividerLine
        ? { style: BorderStyle.SINGLE, size: 4, color: twoCol.dividerColor }
        : noBorder;

      docChildren.push(
        new Table({
          width: { size: usableWidthTwips, type: WidthType.DXA },
          columnWidths: [leftColTwips, rightColTwips],
          layout: TableLayoutType.FIXED,
          rows: [
            new TableRow({
              children: [
                new TableCell({
                  width: { size: leftColTwips, type: WidthType.DXA },
                  borders: { top: noBorder, bottom: noBorder, left: noBorder, right: centerBorder },
                  margins: { top: 0, bottom: 0, left: 0, right: 75 },
                  children: leftChildren.length ? leftChildren : [new Paragraph('')],
                }),
                new TableCell({
                  width: { size: rightColTwips, type: WidthType.DXA },
                  borders: { top: noBorder, bottom: noBorder, left: centerBorder, right: noBorder },
                  margins: { top: 0, bottom: 0, left: 75, right: 0 },
                  children: rightChildren.length ? rightChildren : [new Paragraph('')],
                }),
              ],
            }),
          ],
        })
      );
    } else {
      const children = buildColumnFlowChildren(
        freeTokens,
        grids.map((g, gi) => ({ grid: g, tokens: tableTokenSets[gi] })),
        croppedImages,
        naturalWordGapRatio,
        usableWidthTwips,
        viewport.width,
        marginLeftPt,
        viewport.width - marginRightPt,
        false
      );
      docChildren.push(...children);
    }

    if (p < pdf.numPages) {
      docChildren.push(new Paragraph({ children: [new PageBreak()] }));
    }
  }

  const langTag = detectLanguageTag(allExtractedText, language);

  onProgress?.(92, 'Packing Word (.docx)...');
  const doc = new Document({
    styles: {
      default: {
        document: {
          run: {
            font: 'Noto Sans',
            language: { value: langTag },
          },
        },
      },
    },
    sections: [
      {
        properties: {
          page: {
            size: { width: pageWidthTwips, height: pageHeightTwips },
            margin: {
              top: 480,
              bottom: 480,
              left: Math.round(marginLeftPt * 20),
              right: Math.round(marginRightPt * 20),
            },
          },
        },
        children: docChildren.length ? docChildren : [new Paragraph('')],
      },
    ],
  });
  const out = await Packer.toBlob(doc);
  onProgress?.(100, 'Done');
  return out;
}

export async function htmlToDocx(html: string): Promise<Blob> {
  const dp = new DOMParser();
  const docHtml = dp.parseFromString(html, 'text/html');
  const children: (Paragraph | Table)[] = [];

  for (const el of Array.from(docHtml.body.children)) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      children.push(
        new Paragraph({
          text: el.textContent?.trim() || '',
          heading: tag === 'h1' ? HeadingLevel.HEADING_1 : tag === 'h2' ? HeadingLevel.HEADING_2 : HeadingLevel.HEADING_3,
        })
      );
    } else if (tag === 'table') {
      const trs = Array.from(el.querySelectorAll('tr'));
      if (trs.length > 0) {
        children.push(
          new Table({
            width: { size: 9500, type: WidthType.DXA },
            rows: trs.map(
              (tr) =>
                new TableRow({
                  children: Array.from(tr.querySelectorAll('th,td')).map(
                    (td) =>
                      new TableCell({
                        children: [new Paragraph(td.textContent?.trim() || '')],
                      })
                  ),
                })
            ),
          })
        );
      }
    } else if (tag === 'ul' || tag === 'ol') {
      Array.from(el.querySelectorAll('li')).forEach((li, i) => {
        children.push(new Paragraph(`${tag === 'ol' ? `${i + 1}. ` : '• '}${li.textContent?.trim() || ''}`));
      });
    } else {
      const txt = el.textContent?.trim();
      if (txt) children.push(new Paragraph(txt));
    }
  }
  if (children.length === 0 && docHtml.body.textContent?.trim()) {
    children.push(new Paragraph(docHtml.body.textContent.trim()));
  }
  const doc = new Document({ sections: [{ children: children.length ? children : [new Paragraph('')] }] });
  return Packer.toBlob(doc);
}

export async function htmlToPdf(html: string, title = 'Document'): Promise<Blob> {
  const dp = new DOMParser();
  const htmlDoc = dp.parseFromString(html, 'text/html');
  const blocks: StructuredPdfBlock[] = [];

  for (const el of Array.from(htmlDoc.body.children)) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'h1' || tag === 'h2' || tag === 'h3') {
      blocks.push({
        kind: 'heading',
        level: tag === 'h1' ? 1 : tag === 'h2' ? 2 : 3,
        text: el.textContent?.trim() || '',
      });
    } else if (tag === 'table') {
      const rows = Array.from(el.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.querySelectorAll('th,td')).map((td) => td.textContent?.trim() || '')
      );
      if (rows.length > 0) blocks.push({ kind: 'table', rows, hasHeader: Boolean(el.querySelector('th')) });
    } else if (tag === 'ul' || tag === 'ol') {
      Array.from(el.querySelectorAll('li')).forEach((li, idx) => {
        blocks.push({ kind: 'paragraph', text: `${tag === 'ol' ? `${idx + 1}. ` : '• '}${li.textContent?.trim() || ''}` });
      });
    } else {
      const txt = el.textContent?.trim();
      if (txt) blocks.push({ kind: 'paragraph', text: txt });
    }
  }
  if (blocks.length === 0 && htmlDoc.body.textContent?.trim()) {
    blocks.push({ kind: 'paragraph', text: htmlDoc.body.textContent.trim() });
  }
  return renderStructuredPdf(blocks.length ? blocks : [{ kind: 'paragraph', text: 'Empty Document' }], title);
}

export async function docxToHtml(blob: Blob, onProgress?: ProgressCb): Promise<string> {
  onProgress?.(40, 'Converting Word to HTML...');
  const buf = await blob.arrayBuffer();
  const res = await mammoth.convertToHtml({ arrayBuffer: buf });
  onProgress?.(100, 'Done');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="UTF-8"/><title>PopDrop Document</title>
<style>body{font-family:system-ui,sans-serif;max-width:760px;margin:40px auto;padding:0 24px;line-height:1.65;color:#111827}table{border-collapse:collapse;width:100%}td,th{border:1px solid #cbd5e1;padding:6px 10px}</style>
</head><body>${res.value}</body></html>`;
}

export async function docxToMarkdown(blob: Blob, onProgress?: ProgressCb): Promise<string> {
  onProgress?.(40, 'Extracting Markdown from Word...');
  const buf = await blob.arrayBuffer();
  const res = await mammoth.extractRawText({ arrayBuffer: buf });
  onProgress?.(100, 'Done');
  return res.value.trim();
}

export async function docxToPdf(blob: Blob, title = 'Word Document', onProgress?: ProgressCb): Promise<Blob> {
  onProgress?.(30, 'Parsing Word structure...');
  const buf = await blob.arrayBuffer();
  const htmlRes = await mammoth.convertToHtml({ arrayBuffer: buf });
  onProgress?.(75, 'Rendering Unicode PDF...');
  const out = await htmlToPdf(htmlRes.value, title);
  onProgress?.(100, 'Done');
  return out;
}

export interface SpreadsheetResult {
  blob: Blob;
  sheetNames: string[];
  activeSheet: string;
  textPreview?: string;
}

export async function spreadsheetConvert(
  blob: Blob,
  target: 'csv' | 'json' | 'pdf' | 'html',
  sheetName?: string,
  onProgress?: ProgressCb
): Promise<SpreadsheetResult> {
  onProgress?.(25, 'Parsing workbook...');
  const wb = XLSX.read(await blob.arrayBuffer(), { type: 'array' });
  const sheetNames = wb.SheetNames;
  const activeSheet = sheetName && sheetNames.includes(sheetName) ? sheetName : sheetNames[0];
  const ws = wb.Sheets[activeSheet];

  onProgress?.(70, `Exporting ${target.toUpperCase()}...`);
  if (target === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(ws);
    onProgress?.(100, 'Done');
    return { blob: new Blob([csv], { type: 'text/csv;charset=utf-8' }), sheetNames, activeSheet, textPreview: csv };
  }
  if (target === 'json') {
    const rows = XLSX.utils.sheet_to_json(ws);
    const json = JSON.stringify(rows, null, 2);
    onProgress?.(100, 'Done');
    return { blob: new Blob([json], { type: 'application/json;charset=utf-8' }), sheetNames, activeSheet, textPreview: json };
  }
  if (target === 'html') {
    const html = XLSX.utils.sheet_to_html(ws);
    onProgress?.(100, 'Done');
    return { blob: new Blob([html], { type: 'text/html;charset=utf-8' }), sheetNames, activeSheet, textPreview: html };
  }

  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1 });
  const strRows = rawRows
    .filter((r) => Array.isArray(r) && r.some((c) => c !== null && c !== undefined && String(c).trim() !== ''))
    .map((r) => r.map((c) => String(c ?? '')));
  const pdfBlob = await renderStructuredPdf(
    [{ kind: 'table', rows: strRows.length ? strRows : [['(Empty Sheet)']], hasHeader: true }],
    activeSheet
  );
  onProgress?.(100, 'Done');
  return { blob: pdfBlob, sheetNames, activeSheet };
}

export async function tabularToXlsx(blob: Blob, fileName: string, onProgress?: ProgressCb): Promise<Blob> {
  onProgress?.(30, 'Parsing tabular data...');
  const text = await blob.text();
  const isJson = fileName.toLowerCase().endsWith('.json') || text.trim().startsWith('[') || text.trim().startsWith('{');

  let rows: Record<string, unknown>[] = [];
  if (isJson) {
    const parsed = JSON.parse(text);
    rows = Array.isArray(parsed) ? parsed : [parsed];
  } else {
    const parsed = Papa.parse<Record<string, unknown>>(text.trim(), {
      header: true,
      skipEmptyLines: true,
      dynamicTyping: true,
    });
    rows = parsed.data;
  }

  onProgress?.(70, 'Building Excel (.xlsx)...');
  const ws = XLSX.utils.json_to_sheet(rows);
  const keys = rows.length ? Object.keys(rows[0]) : [];
  ws['!cols'] = keys.map((k) => ({
    wch: Math.min(42, Math.max(k.length + 4, ...rows.slice(0, 50).map((r) => String(r[k] ?? '').length + 2))),
  }));
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
  const arr = XLSX.write(wb, { bookType: 'xlsx', type: 'array' }) as ArrayBuffer;
  onProgress?.(100, 'Done');
  return new Blob([arr], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function pptxToMarkdown(blob: Blob, onProgress?: ProgressCb): Promise<string> {
  onProgress?.(25, 'Unpacking PowerPoint slides...');
  const zip = await JSZip.loadAsync(blob);
  const slideFiles = Object.keys(zip.files)
    .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
    .sort((a, b) => {
      const na = parseInt(a.match(/\d+/)?.[0] || '0', 10);
      const nb = parseInt(b.match(/\d+/)?.[0] || '0', 10);
      return na - nb;
    });

  const mdParts: string[] = [];
  const docParser = new DOMParser();

  for (let i = 0; i < slideFiles.length; i++) {
    const xmlStr = await zip.files[slideFiles[i]].async('string');
    const xml = docParser.parseFromString(xmlStr, 'application/xml');
    const texts = Array.from(xml.getElementsByTagName('a:t'))
      .map((n) => n.textContent?.trim() || '')
      .filter(Boolean);
    if (texts.length > 0) {
      const [title, ...bullets] = texts;
      mdParts.push(`## Slide ${i + 1}: ${title}\n` + bullets.map((b) => `- ${b}`).join('\n'));
    } else {
      mdParts.push(`## Slide ${i + 1}\n(No text)`);
    }
  }
  onProgress?.(100, 'Done');
  return mdParts.join('\n\n');
}

export async function pptxToPdf(blob: Blob, title = 'Presentation Handout', onProgress?: ProgressCb): Promise<Blob> {
  const md = await pptxToMarkdown(blob, onProgress);
  return textOrMarkdownToPdf(md || 'Empty Presentation', title);
}

export function stripRtf(rtf: string): string {
  return rtf
    .replace(/\\par[d]?/g, '\n')
    .replace(/\\'([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\{\*?\\[^{}]+}|\\[a-z]+-?\d* ?|[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export async function ebookOrRtfConvert(
  blob: Blob,
  fileName: string,
  target: 'pdf' | 'docx' | 'md',
  onProgress?: ProgressCb
): Promise<Blob> {
  onProgress?.(25, 'Extracting book / document text...');
  let plainText = '';
  const lower = fileName.toLowerCase();

  if (lower.endsWith('.rtf')) {
    plainText = stripRtf(await blob.text());
  } else {
    const zip = await JSZip.loadAsync(blob);
    const htmlEntries = Object.keys(zip.files)
      .filter((k) => /\.(xhtml|html|htm)$/i.test(k) && !zip.files[k].dir)
      .sort();
    const parts: string[] = [];
    const dp = new DOMParser();
    for (const path of htmlEntries) {
      const raw = await zip.files[path].async('string');
      const doc = dp.parseFromString(raw, 'text/html');
      const txt = doc.body?.textContent?.replace(/\s+\n/g, '\n').trim();
      if (txt) parts.push(txt);
    }
    plainText = parts.join('\n\n');
  }

  onProgress?.(75, `Converting to ${target.toUpperCase()}...`);
  if (target === 'md') {
    onProgress?.(100, 'Done');
    return new Blob([plainText], { type: 'text/markdown;charset=utf-8' });
  }
  if (target === 'docx') {
    const paragraphs = plainText
      .split(/\n{2,}/)
      .filter(Boolean)
      .map((p) => new Paragraph({ children: [new TextRun(p.trim())] }));
    const doc = new Document({
      sections: [{ children: paragraphs.length ? paragraphs : [new Paragraph('')] }],
    });
    const out = await Packer.toBlob(doc);
    onProgress?.(100, 'Done');
    return out;
  }
  const pdf = await textOrMarkdownToPdf(plainText || 'Empty Book', fileName);
  onProgress?.(100, 'Done');
  return pdf;
}
