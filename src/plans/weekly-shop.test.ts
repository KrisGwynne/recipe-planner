import { describe, expect, it } from "vitest";
import type { Ingredient } from "@/types/recipe";
import { shoppingList, type Aisle, type Cook } from "./shopping";
import { guessAisle, parseItems, weeklySections, type WeeklyItem } from "./weekly-shop";

const weekly = (name: string, aisle: Aisle, amount = ""): WeeklyItem => ({ id: name, name, aisle, amount });
const milk = weekly("Milk", "dairy-eggs", "4 pints");
const cook = (item: string, qty: number | null, unit: Ingredient["unit"], aisle: Aisle, optional = false): Cook => ({
  entryId: item,
  date: "2026-10-12",
  slot: "dinner",
  makes: 2,
  planned: 2,
  recipe: { slug: "pie", name: "Fish pie", serves: 2, ingredients: [{ item, qty, unit, aisle, optional }] },
});
const only = (sections: ReturnType<typeof shoppingList>) => {
  const items = sections.flatMap((s) => s.items.map((i) => ({ ...i, section: s.id, amount: i.amount.replaceAll("\u00a0", " ") })));
  expect(items).toHaveLength(1);
  return items[0];
};

describe("a pasted list", () => {
  it("is one item on each line, without bullets, tick boxes or numbers", () => {
    expect(parseItems("- Bread\n* milk\r\n•  Juice\n\n – Eggs\n1. Bananas\n2) Tea\n- [ ] Rice\n☐ Soap\n-Jam\n---")).toEqual([
      "Bread", "Milk", "Juice", "Eggs", "Bananas", "Tea", "Rice", "Soap", "Jam",
    ]);
  });

  it("keeps numbers that are part of the item, and has each thing once", () => {
    expect(parseItems("6 eggs\n7up\nWashing-up liquid\n2.5kg potatoes")).toEqual(["6 eggs", "7up", "Washing-up liquid", "2.5kg potatoes"]);
    expect(parseItems("Banana\nbananas\nBANANAS")).toEqual(["Banana"]);
    expect(parseItems(" \n - \n")).toEqual([]);
  });
});

describe("guessing the section", () => {
  it.each<[string, Aisle]>([
    ["Bread", "bakery"],
    ["Loaf of bread", "bakery"],
    ["Milk", "dairy-eggs"],
    ["6 eggs", "dairy-eggs"],
    ["Juice", "drinks"],
    ["Orange juice", "drinks"],
    ["Bananas", "fruit-veg"],
    ["Butternut squash", "fruit-veg"],
    ["Peppers", "fruit-veg"],
    ["Red peppers", "fruit-veg"],
    ["3 peppers", "fruit-veg"],
    ["Black pepper", "herbs-spices"],
    ["Ground white pepper", "herbs-spices"],
    ["Salt and pepper", "herbs-spices"],
    ["Peanut butter", "tins-jars"],
    ["Coconut milk", "tins-jars"],
    ["Tuna in olive oil", "tins-jars"],
    ["Fish fingers", "frozen"],
    ["Frozen berries", "frozen"],
    ["Toilet roll", "other"],
    ["Washing-up liquid", "other"],
    ["Lemon washing-up liquid", "other"],
    ["Cat food", "other"],
    ["Something unheard of", "other"],
  ])("%s", (name, aisle) => expect(guessAisle(name)).toBe(aisle));
});

describe("on a shopping list", () => {
  it("shares a recipe's line for peppers with the section it guessed", () => {
    const peppers = weekly("Red peppers", guessAisle("Red peppers"), "3");
    expect(only(shoppingList([cook("red pepper", 2, null, "fruit-veg")], new Map(), [peppers]))).toMatchObject({ section: "fruit-veg", amount: "3 + 2" });
  });

  it("is there with nothing cooked, in its own section, and never under Check the cupboard", () => {
    const sections = shoppingList([cook("olive oil", 1, "tbsp", "oils-sauces")], new Map(), [weekly("Olive oil", "oils-sauces"), milk]);
    expect(sections.map((s) => s.id)).toEqual(["dairy-eggs", "oils-sauces"]);
    expect(only(shoppingList([], new Map(), [milk]))).toMatchObject({ name: "Milk", amount: "4 pints", amounts: {}, uses: [], weekly: [milk] });
  });

  it("shares a line with recipes that need it, showing both amounts", () => {
    expect(only(shoppingList([cook("whole milk", 300, "ml", "dairy-eggs")], new Map(), [weekly("Whole milk", "dairy-eggs", "4 pints")])).amount).toBe("4 pints + 300 ml");
    const list = (item: WeeklyItem, qty: number | null) => only(shoppingList([cook("milk", qty, qty === null ? null : "ml", "dairy-eggs", true)], new Map(), [item]));
    expect(list(milk, 300)).toMatchObject({ amount: "4 pints + 300 ml", optional: false });
    expect(list(milk, null).amount).toBe("4 pints");
    expect(list(weekly("Milk", "dairy-eggs"), 300).amount).toBe("300 ml");
  });

  it("keeps two weekly items that count as the same thing in their section on one line", () => {
    const line = only(shoppingList([], new Map(), [weekly("Basil", "fruit-veg", "1 pot"), weekly("Fresh basil", "fruit-veg", "1 bag")]));
    expect(line).toMatchObject({ name: "Basil", amount: "1 pot + 1 bag" });
  });

  it("isn't covered by a tick from before it was on the line", () => {
    const key = "dairy-eggs:milk";
    const cooks = [cook("milk", 300, "ml", "dairy-eggs")];
    const ticks = new Map([[key, { ml: 300 }]]);
    expect(only(shoppingList(cooks, ticks, [])).ticked).toBe(true);
    expect(only(shoppingList(cooks, ticks, [milk]))).toMatchObject({ ticked: false, moreThan: "" });
    // The recipes need more too, so what was ticked says something.
    expect(only(shoppingList([cook("milk", 500, "ml", "dairy-eggs")], ticks, [milk]))).toMatchObject({ ticked: false, moreThan: "300\u00a0ml" });
    expect(only(shoppingList(cooks, ticks, [milk], new Set([key]))).ticked).toBe(true);
    // Left out again: what was ticked is still enough.
    expect(only(shoppingList(cooks, ticks, [], new Set([key]))).ticked).toBe(true);
  });
});

it("groups the weekly shop in the shopping list's order", () => {
  const items = [weekly("Soap", "other"), milk, weekly("Eggs", "dairy-eggs"), weekly("Apples", "fruit-veg")];
  expect(weeklySections(items).map((s) => [s.title, ...s.items.map((i) => i.name)])).toEqual([
    ["Fruit & veg", "Apples"],
    ["Dairy & eggs", "Eggs", "Milk"],
    ["Other", "Soap"],
  ]);
});
