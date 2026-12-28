"use client";

import { useEffect, useRef, useState } from "react";
import { savePhotoAction, startPhotoAction } from "@/app/(app)/recipes/photo-actions";
import { PHOTO_PROBLEMS, photoProblem } from "@/photos/photo";
import { redrawPhoto } from "@/photos/redraw";

/** The photo being added: what it looks like and how far it's got. */
export type AddingPhoto = { preview: string; percent: number };

/**
 * Adds a photo to a recipe, or changes it (photos design E and F): checks and
 * redraws the file, sends it, then saves it. Until that last step nothing has
 * changed, so leaving the page stops it and saves nothing, and on an error
 * any photo it had stays.
 */
export function useAddPhoto(recipeId: string) {
  const [adding, setAdding] = useState<AddingPhoto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const current = useRef<AbortController | null>(null);

  useEffect(() => () => current.current?.abort(), []);

  /** The new photo's version once it's saved, or null. */
  async function addPhoto(file: File): Promise<string | null> {
    if (current.current) return null;
    const problem = photoProblem(file);
    setError(problem);
    if (problem) return null;

    const controller = new AbortController();
    const { signal } = controller;
    current.current = controller;
    const preview = URL.createObjectURL(file);
    setAdding({ preview, percent: 0 });
    let failure: string | null = PHOTO_PROBLEMS.failed;
    try {
      const drawn = await redrawPhoto(file);
      if (!drawn) {
        failure = PHOTO_PROBLEMS.type;
        return null;
      }
      const upload = signal.aborted ? null : await startPhotoAction(recipeId, drawn.format);
      if (upload === "limit") failure = PHOTO_PROBLEMS.limit;
      if (!upload || upload === "limit" || signal.aborted) return null;
      // Only loaded when someone adds a photo.
      const { sendPhoto } = await import("@/photos/send");
      await sendPhoto(drawn.format, drawn.files, upload.files, {
        signal,
        onProgress: (percent) => setAdding({ preview, percent }),
      });
      if (signal.aborted || !(await savePhotoAction(recipeId, { version: upload.version, format: upload.format }))) return null;
      failure = null;
      return upload.version;
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(preview);
      current.current = null;
      if (!signal.aborted) {
        setAdding(null);
        setError(failure);
      }
    }
  }

  return { adding, error, addPhoto };
}
