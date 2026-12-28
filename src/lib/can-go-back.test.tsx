import { afterEach, describe, expect, it, vi } from "vitest";
import { canGoBackInApp } from "./can-go-back";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("canGoBackInApp", () => {
  it("asks the browser, which only counts the app's own pages", () => {
    vi.spyOn(window.history, "length", "get").mockReturnValue(5);
    vi.stubGlobal("navigation", { canGoBack: false });
    expect(canGoBackInApp()).toBe(false);
    vi.stubGlobal("navigation", { canGoBack: true });
    expect(canGoBackInApp()).toBe(true);
  });

  it("goes by the length of the history in browsers without the Navigation API", () => {
    vi.stubGlobal("navigation", undefined);
    const length = vi.spyOn(window.history, "length", "get").mockReturnValue(1);
    expect(canGoBackInApp()).toBe(false);
    length.mockReturnValue(2);
    expect(canGoBackInApp()).toBe(true);
  });
});
