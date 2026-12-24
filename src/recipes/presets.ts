import type { Recipe } from '../types/popdrop';

export const BUILTIN_RECIPES: Recipe[] = [
  {
    id: 'social-ready',
    name: 'Social Ready',
    description: 'Remove BG + WebP',
    accent: 'coral',
    targetCategories: ['image'],
    builtIn: true,
    steps: [
      { id: 's1', action: 'remove-bg', label: 'AI Remove BG' },
      { id: 's2', action: 'convert-webp', label: 'Convert to WebP (86%)' },
    ],
  },
  {
    id: 'podcast-clean',
    name: 'Podcast Clean',
    description: 'Trim + MP3',
    accent: 'mint',
    targetCategories: ['audio', 'video'],
    builtIn: true,
    steps: [
      { id: 's1', action: 'trim-silence', label: 'Auto-Trim Silence & Normalize' },
      { id: 's2', action: 'convert-mp3', label: 'Export MP3' },
    ],
  },
  {
    id: 'privacy-strip',
    name: 'Privacy Strip',
    description: 'Wipe GPS + JPG',
    accent: 'amber',
    targetCategories: ['image'],
    builtIn: true,
    steps: [
      { id: 's1', action: 'strip-exif', label: 'Strip EXIF & GPS' },
      { id: 's2', action: 'convert-jpg', label: 'Export Clean JPG' },
    ],
  },
];

const STORAGE_KEY = 'popdrop-custom-recipes';

export function loadCustomRecipes(): Recipe[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomRecipes(recipes: Recipe[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(recipes));
  } catch {
    // ignore
  }
}
