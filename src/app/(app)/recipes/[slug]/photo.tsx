"use client";

import Image from "next/image";
import { createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Icon } from "@/components/icon";
import { PhotoInput, PhotoProgress } from "@/components/recipe/photo-parts";
import { PhotoViewer, usePhotoViewer } from "@/components/recipe/photo-viewer";
import { RecipeView } from "@/components/recipe/recipe-view";
import { useAddPhoto, type AddingPhoto } from "@/components/recipe/use-add-photo";
import { buttonClasses } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { useToast } from "@/components/ui/toast";
import { cx } from "@/lib/cx";
import { photoSrc } from "@/photos/photo";
import { removePhotoAction } from "../photo-actions";
import { useRecipeServings } from "./servings";

// The recipe page's photo (photos design C to H, P to R): the photo across the top,
// or "Add a photo" under the source, with change and remove in the ⋯ menu.

type Photo = {
  recipeId: string;
  name: string;
  /** The current photo's version, or null for none. */
  version: string | null;
  adding: AddingPhoto | null;
  error: string | null;
  /** Opens the phone's choice of camera or photo library. */
  choose: () => void;
  askToRemove: () => void;
};

const PhotoContext = createContext<Photo | null>(null);

/** Null when the app has nowhere to keep photos: then nothing about them is shown. */
export const useRecipePhoto = () => useContext(PhotoContext);

export function RecipePhoto({
  recipeId,
  name,
  version,
  children,
}: {
  recipeId: string;
  name: string;
  version: string | null;
  children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { adding, error, addPhoto } = useAddPhoto(recipeId);
  const [removing, setRemoving] = useState(false);
  return (
    <PhotoContext
      value={{
        recipeId,
        name,
        version,
        adding,
        error,
        choose: () => input.current?.click(),
        askToRemove: () => setRemoving(true),
      }}
    >
      {children}
      <PhotoInput ref={input} onPick={addPhoto} />
      {removing && <RemovePhotoSheet recipeId={recipeId} onClose={() => setRemoving(false)} />}
    </PhotoContext>
  );
}

/**
 * The recipe page with its photo. If the photo can't load, the page is as it
 * would be without one, but doesn't offer to add one.
 */
export function RecipeWithPhoto({ highlightAdd, ...view }: ComponentProps<typeof RecipeView> & { highlightAdd: boolean }) {
  const photo = useRecipePhoto();
  const scaledTo = useRecipeServings();
  const [failed, setFailed] = useState<string | null>(null);
  const version = photo?.version ?? null;
  return (
    <RecipeView
      {...view}
      scaledTo={scaledTo}
      photo={
        photo && version && version !== failed ? (
          <Hero src={photoSrc(photo.recipeId, version, "full")} name={photo.name} onError={() => setFailed(version)} />
        ) : undefined
      }
      addPhoto={photo ? <AddPhoto photo={photo} highlight={highlightAdd} /> : undefined}
    />
  );
}

/** Design C and O: the middle of the photo. Tapping it opens the whole photo (P to R). */
function Hero({ src, name, onError }: { src: string; name: string; onError: () => void }) {
  const viewer = usePhotoViewer();
  return (
    <>
      <button
        type="button"
        onClick={viewer.open}
        aria-label={`Open the photo of ${name}`}
        aria-haspopup="dialog"
        className="block relative w-full aspect-[7/5] max-h-[300px] bg-surface-2 overflow-hidden cursor-zoom-in md:rounded-card focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-primary"
      >
        <Image
          src={src}
          alt={`Photo of ${name}`}
          fill
          unoptimized
          loading="eager"
          className="object-cover"
          onError={onError}
        />
      </button>
      {viewer.isOpen && <PhotoViewer src={src} name={name} onClose={viewer.close} />}
    </>
  );
}

/** Under the source: "Add a photo" when there's none (D), and how adding or changing one is going (E, F). */
function AddPhoto({ photo, highlight }: { photo: Photo; highlight: boolean }) {
  const button = useRef<HTMLButtonElement>(null);

  // From an AI app's link (L): straight to the button.
  useEffect(() => {
    if (highlight) button.current?.scrollIntoView?.({ block: "center" });
  }, [highlight]);

  if (photo.adding) return <PhotoProgress adding={photo.adding} />;
  return (
    <>
      {!photo.version && (
        <button
          ref={button}
          type="button"
          onClick={photo.choose}
          className={cx(
            "mt-4 w-full h-14 rounded-control border-2 border-dashed font-semibold inline-flex items-center justify-center gap-2 text-primary",
            "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
            highlight ? "border-primary bg-primary-soft" : "border-line hover:bg-surface-2",
          )}
        >
          <Icon name="camera" className="size-5" />
          Add a photo
        </button>
      )}
      {photo.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {photo.error}
        </p>
      )}
    </>
  );
}

/** Design H. */
function RemovePhotoSheet({ recipeId, onClose }: { recipeId: string; onClose: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  async function remove() {
    setBusy(true);
    setFailed(false);
    if (await removePhotoAction(recipeId).catch(() => false)) {
      toast("Photo removed");
      onClose();
    } else {
      setBusy(false);
      setFailed(true);
    }
  }

  return (
    <Sheet title="Remove this photo?" onClose={onClose}>
      <p className="text-ink-muted">It&apos;s deleted for everyone in your household. The recipe stays as it is.</p>
      {failed && (
        <p role="alert" className="mt-3 text-sm text-danger">
          Couldn&apos;t remove the photo. Try again.
        </p>
      )}
      <button type="button" disabled={busy} onClick={remove} className={buttonClasses("danger", "mt-5 w-full")}>
        Remove photo
      </button>
      <button type="button" onClick={onClose} className="mt-2 w-full h-12 rounded-control font-semibold hover:bg-surface-2">
        Cancel
      </button>
    </Sheet>
  );
}
