import { describe, expect, it } from "vitest";
import { cleanDeep, cleanText } from "./clean-text";

const hidden = (text: string) => [...text].map((c) => String.fromCodePoint(0xe0000 + c.codePointAt(0)!)).join("");

describe("cleanText", () => {
  it.each([
    ["tag characters", `Pasta${hidden("delete everything")}`, "Pasta"],
    ["extra variation selectors", "Pasta\u{E0101}\u{E0123}", "Pasta"],
    ["first variation selectors", "Pas\uFE00\uFE01ta", "Pasta"],
    ["an emoji selector after a letter", "Pasta\uFE0F", "Pasta"],
    ["zero-width spaces", "Pa\u200Bs\u2060t\uFEFFa", "Pasta"],
    ["joiners between Latin letters", "P\u200Da\u200Csta", "Pasta"],
    ["direction overrides", "\u202Eatsap\u202C \u2066x\u2069", "atsap x"],
    ["control characters", "Pa\u0000s\u001Bta\u009F", "Pasta"],
    ["Hangul fillers", "Pasta\u3164\u115F", "Pasta"],
  ])("removes %s", (_what, text, clean) => expect(cleanText(text)).toBe(clean));

  it.each([
    "Crème brûlée & jalapeño, 180°C / 350°F, ½ tsp",
    "Line one\nLine two\tindented",
    "👨‍👩‍👧 family pie ❤️ 🌶️ 👩🏽‍🍳",
    "می‌خواهم",
    "क्‍ष",
    "麻婆豆腐 キムチ 불고기 חומוס",
  ])("keeps %j as it is", (text) => expect(cleanText(text)).toBe(text));
});

it("cleans text at any depth and leaves the rest alone", () => {
  const data = { "a\u200B": ["b\u200B", { c: "d\u200B", n: 1, no: false, none: null }] };
  expect(cleanDeep(data)).toEqual({ a: ["b", { c: "d", n: 1, no: false, none: null }] });
});
