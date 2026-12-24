import React from 'react';
import type { Recipe } from '../types/popdrop';

interface QuickRecipesBarProps {
  recipes: Recipe[];
  onRunRecipe: (recipe: Recipe) => void;
}

const ACCENT_DOT: Record<Recipe['accent'], string> = {
  coral: 'bg-coral-tangerine',
  mint: 'bg-mint-green',
  amber: 'bg-sunny-amber',
  violet: 'bg-electric-violet',
  cobalt: 'bg-sky-cobalt',
};

const ACCENT_HOVER: Record<Recipe['accent'], string> = {
  coral: 'hover:border-coral-tangerine focus-visible:ring-primary',
  mint: 'hover:border-mint-green focus-visible:ring-mint-green',
  amber: 'hover:border-sunny-amber focus-visible:ring-sunny-amber',
  violet: 'hover:border-electric-violet focus-visible:ring-electric-violet',
  cobalt: 'hover:border-sky-cobalt focus-visible:ring-sky-cobalt',
};

export const QuickRecipesBar: React.FC<QuickRecipesBarProps> = ({ recipes, onRunRecipe }) => {
  return (
    <footer className="relative z-10 w-full max-w-6xl mx-auto px-4 md:px-gutter-xl pb-gutter-xl pt-gutter-sm">
      <div className="flex flex-col md:flex-row items-center justify-between gap-gutter-md bg-surface-card/80 backdrop-blur-md border border-outline-subtle rounded-xl px-gutter-lg py-gutter-md shadow-sm">
        <div className="flex items-center gap-2 shrink-0">
          <span className="material-symbols-outlined text-title-lg text-primary" aria-hidden="true">
            bolt
          </span>
          <span className="font-title text-title-md text-on-surface">Quick Recipes</span>
        </div>

        <div className="flex flex-wrap items-center justify-center md:justify-end gap-2.5">
          {recipes.slice(0, 3).map((recipe) => (
            <button
              key={recipe.id}
              type="button"
              onClick={() => onRunRecipe(recipe)}
              className={`bg-surface-card border border-outline-subtle rounded-full px-4 py-2 shadow-sm transition-colors duration-state-change cursor-pointer flex items-center gap-2.5 focus-visible:outline-none focus-visible:ring-2 ${ACCENT_HOVER[recipe.accent]}`}
            >
              <span className={`w-2.5 h-2.5 rounded-full ${ACCENT_DOT[recipe.accent]}`} aria-hidden="true" />
              <span className="font-label text-label-md text-on-surface">{recipe.name}:</span>
              <span className="font-mono text-mono-sm text-on-surface-variant">
                {recipe.description}
              </span>
            </button>
          ))}
        </div>
      </div>
    </footer>
  );
};
