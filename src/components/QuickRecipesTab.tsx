import React, { useState } from 'react';
import type { FileCategory, Recipe, RecipeStep } from '../types/popdrop';
import { MONETIZATION_CONFIG } from '../config/monetization';

interface QuickRecipesTabProps {
  recipes: Recipe[];
  isPro: boolean;
  onRequirePro: (reason: string) => void;
  onRunRecipe: (recipe: Recipe) => void;
  onAddRecipe: (recipe: Recipe) => void;
  onDeleteRecipe: (id: string) => void;
}

const AVAILABLE_STEPS: { action: RecipeStep['action']; label: string; category: FileCategory }[] = [
  { action: 'remove-bg', label: 'AI Remove BG', category: 'image' },
  { action: 'strip-exif', label: 'Strip EXIF & GPS', category: 'image' },
  { action: 'compress', label: 'Smart Compress', category: 'image' },
  { action: 'drop-shadow', label: 'Drop-Shadow Frame', category: 'image' },
  { action: 'vignette', label: 'Subtle Vignette', category: 'image' },
  { action: 'convert-webp', label: 'Convert → WebP', category: 'image' },
  { action: 'convert-jpg', label: 'Convert → JPG', category: 'image' },
  { action: 'convert-png', label: 'Convert → PNG', category: 'image' },
  { action: 'trim-silence', label: 'Voice Clean (Norm + Trim)', category: 'audio' },
  { action: 'convert-mp3', label: 'Convert → MP3', category: 'audio' },
  { action: 'convert-wav', label: 'Convert → WAV', category: 'audio' },
];

export const QuickRecipesTab: React.FC<QuickRecipesTabProps> = ({
  recipes,
  isPro,
  onRequirePro,
  onRunRecipe,
  onAddRecipe,
  onDeleteRecipe,
}) => {
  const [name, setName] = useState('');
  const [accent, setAccent] = useState<Recipe['accent']>('coral');
  const [selectedSteps, setSelectedSteps] = useState<RecipeStep['action'][]>([
    'strip-exif',
    'convert-webp',
  ]);
  const customCount = recipes.filter((r) => !r.builtIn).length;

  const toggleStep = (action: RecipeStep['action']) => {
    setSelectedSteps((prev) => {
      if (prev.includes(action)) return prev.filter((a) => a !== action);
      if (prev.length >= 3) return [...prev.slice(1), action];
      return [...prev, action];
    });
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedSteps.length < 2) return;
    if (
      MONETIZATION_CONFIG.enableProGate &&
      !isPro &&
      customCount >= MONETIZATION_CONFIG.freeLimits.maxCustomRecipes
    ) {
      onRequirePro(
        `Creating more than ${MONETIZATION_CONFIG.freeLimits.maxCustomRecipes} custom Quick Recipes requires PopDrop Pro (${MONETIZATION_CONFIG.proPriceLabel}).`
      );
      return;
    }
    const steps: RecipeStep[] = selectedSteps.map((act, idx) => {
      const def = AVAILABLE_STEPS.find((s) => s.action === act)!;
      return { id: `step-${idx}`, action: act, label: def.label };
    });
    const targetCats = Array.from(
      new Set(
        selectedSteps.map((act) => AVAILABLE_STEPS.find((s) => s.action === act)!.category)
      )
    );
    onAddRecipe({
      id: `custom-${Date.now()}`,
      name: name.trim(),
      description: steps.map((s) => s.label.replace('Convert → ', '')).join(' + '),
      accent,
      targetCategories: targetCats,
      steps,
    });
    setName('');
  };

  return (
    <div className="w-full max-w-5xl mx-auto flex flex-col gap-gutter-lg">
      {/* Existing Recipes Grid */}
      <section className="grid grid-cols-1 md:grid-cols-3 gap-gutter-md">
        {recipes.map((recipe) => (
          <article
            key={recipe.id}
            className="bg-surface-card/90 backdrop-blur-md border border-outline-subtle rounded-xl p-gutter-lg shadow-sm flex flex-col justify-between gap-4"
          >
            <div>
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="font-headline text-title-lg text-on-surface">
                  {recipe.name}
                </span>
                {!recipe.builtIn && (
                  <button
                    type="button"
                    onClick={() => onDeleteRecipe(recipe.id)}
                    aria-label={`Delete ${recipe.name}`}
                    className="text-on-surface-variant hover:text-error"
                  >
                    <span className="material-symbols-outlined text-title-md">delete</span>
                  </button>
                )}
              </div>
              <p className="font-mono text-mono-sm text-on-surface-variant mb-3">
                {recipe.description}
              </p>
              <ol className="flex flex-col gap-1.5">
                {recipe.steps.map((s, i) => (
                  <li
                    key={s.id}
                    className="flex items-center gap-2 text-body-md text-on-surface"
                  >
                    <span className="w-5 h-5 rounded-full bg-surface-muted font-mono text-[11px] flex items-center justify-center">
                      {i + 1}
                    </span>
                    <span>{s.label}</span>
                  </li>
                ))}
              </ol>
            </div>

            <button
              type="button"
              onClick={() => onRunRecipe(recipe)}
              className="w-full py-2.5 rounded-full bg-primary text-on-primary font-label text-label-md hover:opacity-90 transition-opacity"
            >
              Run Recipe on File
            </button>
          </article>
        ))}
      </section>

      {/* Custom 2-to-3 Step Recipe Builder */}
      <section className="bg-surface-card/90 backdrop-blur-md border border-outline-subtle rounded-xl p-gutter-lg shadow-sm">
        <h2 className="font-headline text-headline-md text-on-surface mb-1">
          Create Custom Chained Recipe
        </h2>
        <p className="font-body text-body-md text-on-surface-variant mb-4">
          Pick 2 to 3 steps to chain automatically in one click.
        </p>

        <form onSubmit={handleCreate} className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Recipe name (e.g. Blog Hero)"
              required
              className="flex-1 min-w-[200px] rounded-full bg-surface border border-outline-subtle px-4 py-2 text-body-md text-on-surface"
            />
            <select
              value={accent}
              onChange={(e) => setAccent(e.target.value as Recipe['accent'])}
              aria-label="Recipe accent color"
              className="rounded-full bg-surface border border-outline-subtle px-4 py-2 font-label text-label-md text-on-surface"
            >
              <option value="coral">Coral Tangerine</option>
              <option value="violet">Electric Violet</option>
              <option value="mint">Mint Green</option>
              <option value="amber">Sunny Amber</option>
              <option value="cobalt">Sky Cobalt</option>
            </select>
          </div>

          <div className="flex flex-wrap gap-2">
            {AVAILABLE_STEPS.map((st) => {
              const idx = selectedSteps.indexOf(st.action);
              const active = idx !== -1;
              return (
                <button
                  key={st.action}
                  type="button"
                  onClick={() => toggleStep(st.action)}
                  className={`px-3.5 py-1.5 rounded-full border font-label text-label-sm transition-colors flex items-center gap-1.5 ${
                    active
                      ? 'bg-coral-tint border-coral-tangerine text-on-coral-tint'
                      : 'bg-surface border-outline-subtle text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {active && (
                    <span className="w-4 h-4 rounded-full bg-primary text-white font-mono text-[10px] flex items-center justify-center">
                      {idx + 1}
                    </span>
                  )}
                  {st.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between pt-2">
            <span className="font-mono text-mono-sm text-on-surface-variant">
              Selected: {selectedSteps.length}/3 steps (min 2)
            </span>
            <button
              type="submit"
              disabled={!name.trim() || selectedSteps.length < 2}
              className="px-6 py-2.5 rounded-full bg-primary text-on-primary font-label text-label-lg disabled:opacity-45"
            >
              Save Custom Recipe
            </button>
          </div>
        </form>
      </section>
    </div>
  );
};
