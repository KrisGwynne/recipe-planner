import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import type { Recipe } from "@/types/recipe";

// The recipe page's photo (photos design C to H, P to R), with everything outside the
// page pretended: the actions, the browser's drawing and the store.

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  redraw: vi.fn(),
  send: vi.fn(),
}));
vi.mock("../photo-actions", () => ({ startPhotoAction: mocks.start, savePhotoAction: mocks.save, removePhotoAction: mocks.remove }));
vi.mock("../actions", () => ({}));
vi.mock("@/data", () => ({}));
vi.mock("@/photos/redraw", () => ({ redrawPhoto: mocks.redraw }));
vi.mock("@/photos/send", () => ({ sendPhoto: mocks.send }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ back: vi.fn(), push: vi.fn() }) }));

const { RecipePhoto, RecipeWithPhoto } = await import("./photo");
const { RecipeHeader } = await import("./recipe-header");
const { RecipeHousehold } = await import("./household");
const { RecipeServings } = await import("./servings");

const recipe: Recipe = JSON.parse(readFileSync("examples/lemony-tuna-tomato-caper-pasta.json", "utf8"));
const jpeg = new File(["x"], "dish.jpg", { type: "image/jpeg" });

function Page({ version = null, highlightAdd = false }: { version?: string | null; highlightAdd?: boolean }) {
  return (
    <ToastProvider>
      <RecipeHousehold recipeId="r1" initial={{ favourite: false, rating: null, notes: null, cooked: [] }} today="2026-12-28" me="Kris">
        <RecipePhoto recipeId="r1" name={recipe.name} version={version}>
          <RecipeServings initial={recipe.serves}>
            <RecipeWithPhoto
              recipe={recipe}
              highlightAdd={highlightAdd}
              header={
                <RecipeHeader
                  recipe={recipe}
                  recipeId="r1"
                  plans={[]}
                  frozen={0}
                  freezer={{ id: "r1", name: recipe.name, serves: 4, category: "fish" }}
                  today="2026-12-28"
                />
              }
            />
          </RecipeServings>
        </RecipePhoto>
      </RecipeHousehold>
    </ToastProvider>
  );
}

const addButton = () => screen.queryByRole("button", { name: "Add a photo" });
const hero = () => screen.queryByRole("img", { name: `Photo of ${recipe.name}` });
const pick = (file = jpeg) => fireEvent.change(screen.getByTestId("photo-input"), { target: { files: [file] } });
const openMenu = () => {
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  return within(screen.getByRole("dialog"));
};
const failed = "Couldn't add the photo. Check your connection and try again.";

beforeEach(() => {
  URL.createObjectURL = vi.fn(() => "blob:preview");
  URL.revokeObjectURL = vi.fn();
  mocks.redraw.mockReset().mockResolvedValue({ format: "webp", files: { full: new Blob(["f"]), small: new Blob(["s"]) } });
  mocks.start.mockReset().mockResolvedValue({ version: "v2", format: "webp", files: "where to" });
  mocks.send.mockReset().mockResolvedValue(undefined);
  mocks.save.mockReset().mockResolvedValue(true);
  mocks.remove.mockReset().mockResolvedValue(true);
});

describe("with no photo (D)", () => {
  it("offers one under the source and in the menu", () => {
    render(<Page />);
    expect(hero()).toBeNull();
    expect(addButton()).toBeInTheDocument();
    const click = vi.spyOn(screen.getByTestId<HTMLInputElement>("photo-input"), "click");
    fireEvent.click(addButton()!);
    const menu = openMenu();
    expect(menu.queryByRole("button", { name: "Remove photo…" })).toBeNull();
    fireEvent.click(menu.getByRole("button", { name: "Add a photo…" }));
    expect(click).toHaveBeenCalledTimes(2);
  });

  it("goes straight to the button from an AI app's link (L)", () => {
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => {});
    render(<Page highlightAdd />);
    expect(scroll.mock.instances).toEqual([addButton()]);
    scroll.mockRestore();
  });
});

describe("adding one (E, F)", () => {
  it("shows how it's going, then saves it", async () => {
    let finish = () => {};
    mocks.send.mockImplementation(async (_format, _files, _to, { onProgress }) => {
      onProgress(60);
      await new Promise<void>((resolve) => (finish = resolve));
    });
    render(<Page />);
    pick();
    expect(await screen.findByText("60%")).toBeInTheDocument();
    expect(screen.getByText("Adding photo…")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "60");
    expect(addButton()).toBeNull();
    expect(mocks.save).not.toHaveBeenCalled();
    await act(async () => finish());
    await waitFor(() => expect(mocks.save).toHaveBeenCalledWith("r1", { version: "v2", format: "webp" }));
    await waitFor(() => expect(screen.queryByText("Adding photo…")).toBeNull());
    expect(screen.queryByRole("alert")).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:preview");
  });

  it("leaving the page stops it and saves nothing", async () => {
    let signal: AbortSignal | undefined;
    let finish = () => {};
    mocks.send.mockImplementation(async (_format, _files, _to, options) => {
      signal = options.signal;
      await new Promise<void>((resolve) => (finish = resolve));
    });
    const { unmount } = render(<Page />);
    pick();
    await waitFor(() => expect(signal).toBeDefined());
    unmount();
    expect(signal!.aborted).toBe(true);
    await act(async () => finish());
    expect(mocks.save).not.toHaveBeenCalled();
  });

  it.each([
    ["the wrong kind of file", () => pick(new File(["x"], "a.heic", { type: "image/heic" })), "Choose a JPEG, PNG or WebP photo."],
    ["a photo the browser can't read", () => (mocks.redraw.mockResolvedValue(null), pick()), "Choose a JPEG, PNG or WebP photo."],
    ["too many", () => (mocks.start.mockResolvedValue("limit"), pick()), "You've added a lot of photos recently. Try again in a little while."],
    ["a lost connection", () => (mocks.send.mockRejectedValue(new Error("offline")), pick()), failed],
    ["a server that can't be reached", () => (mocks.start.mockRejectedValue(new Error("offline")), pick()), failed],
    ["a photo that wasn't saved", () => (mocks.save.mockResolvedValue(false), pick()), failed],
  ])("says what's wrong with %s, and lets them try again", async (_what, go, message) => {
    render(<Page />);
    go();
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(addButton()).toBeInTheDocument();
  });

  it("never sends the original when the browser can't redraw it", async () => {
    mocks.redraw.mockResolvedValue(null);
    render(<Page />);
    pick();
    await screen.findByRole("alert");
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.send).not.toHaveBeenCalled();
  });
});

describe("with a photo (C, G, H)", () => {
  it("shows it across the top, with change and remove in the menu", () => {
    render(<Page version="v1" />);
    expect(hero()).toHaveAttribute("src", expect.stringContaining("/api/recipes/r1/photo?v=v1&size=full"));
    expect(addButton()).toBeNull();
    const menu = openMenu();
    expect(menu.getAllByRole("listitem").map((item) => item.textContent).slice(0, 3)).toEqual(["Compare with…", "Change photo…", "Remove photo…"]);
  });

  it("keeps the old one when changing it fails", async () => {
    mocks.send.mockRejectedValue(new Error("offline"));
    render(<Page version="v1" />);
    pick();
    expect(await screen.findByRole("alert")).toHaveTextContent(failed);
    expect(hero()).toBeInTheDocument();
  });

  it("is the page without one if it can't load, and tries again with a new one", () => {
    const { rerender } = render(<Page version="v1" />);
    fireEvent.error(hero()!);
    expect(hero()).toBeNull();
    expect(addButton()).toBeNull();
    rerender(<Page version="v2" />);
    expect(hero()).toBeInTheDocument();
  });

  it("asks before removing it", async () => {
    render(<Page version="v1" />);
    fireEvent.click(openMenu().getByRole("button", { name: "Remove photo…" }));
    const sheet = within(screen.getByRole("dialog", { name: "Remove this photo?" }));
    expect(sheet.getByText("It's deleted for everyone in your household. The recipe stays as it is.")).toBeInTheDocument();
    mocks.remove.mockResolvedValueOnce(false);
    fireEvent.click(sheet.getByRole("button", { name: "Remove photo" }));
    expect(await sheet.findByRole("alert")).toHaveTextContent("Couldn't remove the photo. Try again.");
    fireEvent.click(sheet.getByRole("button", { name: "Remove photo" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(mocks.remove).toHaveBeenLastCalledWith("r1");
  });

  it("deleting the recipe says the photo goes too", () => {
    render(<Page version="v1" />);
    fireEvent.click(openMenu().getByRole("button", { name: "Delete recipe…" }));
    expect(screen.getByText(/Its photo, your notes, rating and cooking history are deleted too\./)).toBeInTheDocument();
  });
});

describe("opening the photo (P to R)", () => {
  const button = () => screen.getByRole("button", { name: `Open the photo of ${recipe.name}` });
  const viewer = () => screen.queryByRole("dialog", { name: `Photo of ${recipe.name}` });
  const back = vi.spyOn(window.history, "back");
  const open = () => {
    render(<Page version="v1" />);
    button().focus();
    fireEvent.click(button());
    return within(viewer()!);
  };
  const closed = () => waitFor(() => expect(viewer()).toBeNull());

  beforeEach(() => void back.mockClear());

  it("shows the whole photo, from the same file, and moves to the cross", async () => {
    const opened = open();
    expect(opened.getByRole("img")).toHaveAttribute("src", expect.stringContaining("/api/recipes/r1/photo?v=v1&size=full"));
    expect(opened.getByRole("img")).toHaveClass("object-contain");
    expect(opened.getByRole("button", { name: "Close" })).toHaveFocus();
    expect(document.body.style.overflow).toBe("hidden");
    fireEvent.click(opened.getByRole("button", { name: "Close" }));
    await closed();
    expect(button()).toHaveFocus();
    expect(document.body.style.overflow).toBe("");
  });

  it("closes with a tap anywhere or Escape", async () => {
    fireEvent.click(open().getByRole("img"));
    await closed();
    fireEvent.click(button());
    fireEvent.keyDown(window, { key: "Escape" });
    await closed();
  });

  it("closes with the phone's Back, once, staying on the recipe", async () => {
    const push = vi.spyOn(window.history, "pushState");
    open();
    expect(push).toHaveBeenCalledTimes(1);
    push.mockRestore();
    window.history.back();
    await closed();
    expect(back).toHaveBeenCalledTimes(1);
  });

  it("goes back only once when tapped twice quickly", async () => {
    const image = open().getByRole("img");
    fireEvent.click(image);
    fireEvent.click(image);
    fireEvent.keyDown(window, { key: "Escape" });
    await closed();
    expect(back).toHaveBeenCalledTimes(1);
    // And it can be opened and closed again.
    fireEvent.click(button());
    fireEvent.keyDown(window, { key: "Escape" });
    await closed();
    expect(back).toHaveBeenCalledTimes(2);
  });

  it("keeps Tab off the page behind", () => {
    open();
    expect(fireEvent.keyDown(window, { key: "Tab" })).toBe(false);
  });

  it("isn't offered when there's no photo, or it can't load", () => {
    const { rerender } = render(<Page />);
    expect(screen.queryByRole("button", { name: /Open the photo/ })).toBeNull();
    rerender(<Page version="v1" />);
    fireEvent.error(hero()!);
    expect(screen.queryByRole("button", { name: /Open the photo/ })).toBeNull();
  });
});
