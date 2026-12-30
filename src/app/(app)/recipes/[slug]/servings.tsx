"use client";

import { createContext, use, useState, type ReactNode } from "react";

type Servings = { servings: number; setServings: (servings: number) => void };

const RecipeServingsContext = createContext<Servings | null>(null);

/** The servings the recipe page is set to, shared by its ingredients and Add to plan (cook once design A). */
export function RecipeServings({ initial, children }: { initial: number; children: ReactNode }) {
  const [servings, setServings] = useState(initial);
  return <RecipeServingsContext value={{ servings, setServings }}>{children}</RecipeServingsContext>;
}

export function useRecipeServings(): Servings {
  const value = use(RecipeServingsContext);
  if (!value) throw new Error("useRecipeServings needs RecipeServings around it");
  return value;
}
