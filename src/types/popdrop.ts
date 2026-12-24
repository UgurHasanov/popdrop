export type FileCategory =
  | 'image'
  | 'video'
  | 'audio'
  | 'pdf'
  | 'office'
  | 'font'
  | 'model3d'
  | 'database'
  | 'email'
  | 'archive'
  | 'data'
  | 'url'
  | 'text'
  | 'multi'
  | 'unknown';

export type WorkspaceTab = 'drop-zone' | 'quick-recipes' | 'history-shelf';
export type DropStage = 'home' | 'wheel' | 'editor';

export interface PopFile {
  id: string;
  name: string;
  size: number;
  type: string;
  category: FileCategory;
  blob: Blob;
  url: string;
  width?: number;
  height?: number;
  duration?: number;
  textContent?: string;
  sourceUrl?: string;
  createdAt: number;
}

export interface ProcessedResult {
  id: string;
  originalName: string;
  originalSize: number;
  originalUrl: string;
  outputName: string;
  outputFormat: string;
  outputSize: number;
  outputBlob: Blob;
  outputUrl: string;
  category: FileCategory;
  summary: string;
  width?: number;
  height?: number;
  extractedText?: string;
  metadata?: Record<string, unknown>;
  hashes?: { sha256: string; sha1: string; md5: string };
  palette?: string[];
  extraDownloads?: { label: string; name: string; blob: Blob }[];
  createdAt: number;
}

export interface WheelSlice {
  id: string;
  label: string;
  sublabel?: string;
  icon: string;
  accent: 'coral' | 'violet' | 'mint' | 'amber' | 'cobalt' | 'teal' | 'rose' | 'indigo' | 'cyan' | 'neutral';
  action: string;
  liveEstimate?: string;
  liveReduction?: string;
}

export interface RecipeStep {
  id: string;
  action:
    | 'remove-bg'
    | 'strip-exif'
    | 'compress'
    | 'convert-webp'
    | 'convert-jpg'
    | 'convert-png'
    | 'trim-silence'
    | 'normalize-audio'
    | 'convert-mp3'
    | 'convert-wav'
    | 'drop-shadow'
    | 'vignette';
  label: string;
  params?: Record<string, string | number | boolean>;
}

export interface Recipe {
  id: string;
  name: string;
  description: string;
  accent: 'coral' | 'mint' | 'amber' | 'violet' | 'cobalt';
  targetCategories: FileCategory[];
  steps: RecipeStep[];
  builtIn?: boolean;
}

export interface HistoryEntry {
  id: string;
  outputName: string;
  originalName: string;
  outputFormat: string;
  category: FileCategory;
  originalSize: number;
  outputSize: number;
  summary: string;
  blob: Blob;
  createdAt: number;
}

export const CATEGORY_THEME: Record<
  FileCategory,
  {
    label: string;
    dotClass: string;
    tintBg: string;
    tintText: string;
    borderClass: string;
    hex: string;
  }
> = {
  image: {
    label: 'IMAGE',
    dotClass: 'bg-coral-tangerine',
    tintBg: 'bg-coral-tint',
    tintText: 'text-on-coral-tint',
    borderClass: 'border-coral-tangerine/40',
    hex: '#FF6B4A',
  },
  video: {
    label: 'VIDEO',
    dotClass: 'bg-electric-violet',
    tintBg: 'bg-violet-tint',
    tintText: 'text-on-violet-tint',
    borderClass: 'border-electric-violet/40',
    hex: '#8B5CF6',
  },
  audio: {
    label: 'AUDIO',
    dotClass: 'bg-mint-green',
    tintBg: 'bg-mint-tint',
    tintText: 'text-on-mint-tint',
    borderClass: 'border-mint-green/40',
    hex: '#10B981',
  },
  pdf: {
    label: 'DOCS • PDF',
    dotClass: 'bg-sunny-amber',
    tintBg: 'bg-amber-tint',
    tintText: 'text-on-amber-tint',
    borderClass: 'border-sunny-amber/40',
    hex: '#F59E0B',
  },
  office: {
    label: 'OFFICE • BOOK',
    dotClass: 'bg-sunny-amber',
    tintBg: 'bg-amber-tint',
    tintText: 'text-on-amber-tint',
    borderClass: 'border-sunny-amber/40',
    hex: '#F59E0B',
  },
  font: {
    label: 'FONT STUDIO',
    dotClass: 'bg-rose-font',
    tintBg: 'bg-rose-tint',
    tintText: 'text-on-rose-tint',
    borderClass: 'border-rose-font/40',
    hex: '#F43F5E',
  },
  model3d: {
    label: '3D MESH',
    dotClass: 'bg-indigo-3d',
    tintBg: 'bg-indigo-tint',
    tintText: 'text-on-indigo-tint',
    borderClass: 'border-indigo-3d/40',
    hex: '#6366F1',
  },
  database: {
    label: 'SQLITE • DB',
    dotClass: 'bg-cyan-db',
    tintBg: 'bg-cyan-tint',
    tintText: 'text-on-cyan-tint',
    borderClass: 'border-cyan-db/40',
    hex: '#06B6D4',
  },
  email: {
    label: 'EMAIL • EML',
    dotClass: 'bg-sky-cobalt',
    tintBg: 'bg-cobalt-tint',
    tintText: 'text-on-cobalt-tint',
    borderClass: 'border-sky-cobalt/40',
    hex: '#0EA5E9',
  },
  archive: {
    label: 'ARCHIVE',
    dotClass: 'bg-sunny-amber',
    tintBg: 'bg-amber-tint',
    tintText: 'text-on-amber-tint',
    borderClass: 'border-sunny-amber/40',
    hex: '#F59E0B',
  },
  data: {
    label: 'DATA • DEV',
    dotClass: 'bg-teal-data',
    tintBg: 'bg-teal-tint',
    tintText: 'text-on-teal-tint',
    borderClass: 'border-teal-data/40',
    hex: '#14B8A6',
  },
  url: {
    label: 'LINK • QR',
    dotClass: 'bg-sky-cobalt',
    tintBg: 'bg-cobalt-tint',
    tintText: 'text-on-cobalt-tint',
    borderClass: 'border-sky-cobalt/40',
    hex: '#0EA5E9',
  },
  text: {
    label: 'TEXT • MD',
    dotClass: 'bg-sunny-amber',
    tintBg: 'bg-amber-tint',
    tintText: 'text-on-amber-tint',
    borderClass: 'border-sunny-amber/40',
    hex: '#F59E0B',
  },
  multi: {
    label: 'BATCH',
    dotClass: 'bg-electric-violet',
    tintBg: 'bg-violet-tint',
    tintText: 'text-on-violet-tint',
    borderClass: 'border-electric-violet/40',
    hex: '#8B5CF6',
  },
  unknown: {
    label: 'FILE • HASH',
    dotClass: 'bg-sunny-amber',
    tintBg: 'bg-amber-tint',
    tintText: 'text-on-amber-tint',
    borderClass: 'border-sunny-amber/40',
    hex: '#F59E0B',
  },
};
