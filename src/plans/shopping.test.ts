import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { Ingredient, Recipe } from "@/types/recipe";
import { plainName, servingsToBuy, shoppingList, type Amounts, type Cook } from "./shopping";

const tunaPasta: Recipe = JSON.parse(readFileSync("examples/lemony-tuna-tomato-caper-pasta.json", "utf8"));
const tofoo: Recipe = JSON.parse(readFileSync("examples/char-siu-tofoo-noodles.json", "utf8"));

let nextId = 0;
function cook(ingredients: Ingredient[], { planned = 2, serves = 2, makes, name = "A recipe" }: { planned?: number; serves?: number; makes?: number; name?: string } = {}): Cook {
  nextId++;
  return {
    entryId: `entry-${nextId}`,
    date: "2026-10-12",
    slot: "dinner",
    makes: makes ?? serves,
    planned,
    recipe: { slug: "a-recipe", name, serves, ingredients },
  };
}
const ing = (item: string, qty: number | null, unit: Ingredient["unit"], more: Partial<Ingredient> = {}): Ingredient => ({
  item,
  qty,
  unit,
  aisle: "fruit-veg",
  ...more,
});
/** Each item as "name: amount", with ordinary spaces. */
const amounts = (cooks: Cook[], ticks?: Map<string, Amounts>) =>
  shoppingList(cooks, ticks).flatMap((s) => s.items.map((i) => `${i.name}: ${i.amount.replaceAll("\u00a0", " ")}`));
/** One ingredient, split across a recipe each. */
const total = (...ingredients: Ingredient[]) => amounts(ingredients.map((i) => cook([i])));

describe("adding up", () => {
  it("adds the same ingredient across recipes (the ticket's chicken)", () => {
    const chicken = { aisle: "meat" } as const;
    expect(total(ing("chicken thighs", 200, "g", chicken), ing("chicken thighs", 500, "g", chicken))).toEqual(["Chicken thighs: 700 g"]);
  });

  it("adds units that convert, and lists ones that don't", () => {
    expect(total(ing("potato", 800, "g"), ing("potato", 1, "kg"))).toEqual(["Potato: 1.8 kg"]);
    expect(total(ing("milk", 300, "ml", { aisle: "dairy-eggs" }), ing("milk", 0.5, "l", { aisle: "dairy-eggs" }))).toEqual(["Milk: 800 ml"]);
    expect(total(ing("coriander", 15, "g"), ing("coriander", 1, "bunch"))).toEqual(["Coriander: 1 bunch + 15 g"]);
    const oil = { aisle: "oils-sauces" } as const;
    expect(total(ing("olive oil", 1, "tbsp", oil), ing("olive oil", 1.5, "tsp", oil))).toEqual(["Olive oil: 1½ tbsp"]);
    expect(total(ing("cumin", 1, "tsp", oil), ing("cumin", 3, "tsp", oil))).toEqual(["Cumin: 4 tsp"]);
    expect(total(ing("olive oil", 2, "tbsp", oil), ing("olive oil", 100, "ml", oil))).toEqual(["Olive oil: 130 ml"]);
  });

  it("gives the weight of cans when every recipe does", () => {
    const tin = { aisle: "tins-jars" } as const;
    const chopped = (qty: number, grams?: number) => ing("chopped tomatoes", qty, "can", { ...tin, ...(grams ? { grams } : {}) });
    expect(total(chopped(1, 400), chopped(2, 800))).toEqual(["Chopped tomatoes: 3 cans (1.2 kg)"]);
    expect(total(chopped(1, 400), chopped(2))).toEqual(["Chopped tomatoes: 3 cans"]);
    expect(total(chopped(2), chopped(1, 400))).toEqual(["Chopped tomatoes: 3 cans"]);
    expect(total(chopped(1, 400), ing("chopped tomatoes", 400, "g", tin))).toEqual(["Chopped tomatoes: 1 can (400 g) + 400 g"]);
    expect(total(ing("flour", 1, "cup", { aisle: "dried-goods", grams: 125 }), ing("flour", 200, "g", { aisle: "dried-goods" }))).toEqual([
      "Flour: 325 g",
    ]);
  });

  it("rounds things bought whole up, once they're added", () => {
    expect(total(ing("lemon", 0.5, null))).toEqual(["Lemon: 1"]);
    expect(total(ing("lemon", 0.5, null), ing("lemon", 0.5, null))).toEqual(["Lemon: 1"]);
    // 112 g is half a ring, so it isn't what a whole one weighs.
    expect(total(ing("chorizo ring", 0.5, null, { aisle: "meat", grams: 112 }))).toEqual(["Chorizo ring: 1"]);
  });

  it("keeps ingredients with no amount, and says when some is extra", () => {
    expect(total(ing("coriander", null, null))).toEqual(["Coriander: "]);
    expect(total(ing("coriander", 15, "g"), ing("coriander", null, null))).toEqual(["Coriander: 15 g + extra"]);
  });

  it("counts the same ingredient twice in one recipe, as one meal", () => {
    const [section] = shoppingList([cook([ing("lime", 1, null, { group: "dressing" }), ing("lime", 2, null)])]);
    expect(section.items).toHaveLength(1);
    expect(section.items[0].amount).toBe("3");
    expect(new Set(section.items[0].uses.map((u) => u.entryId)).size).toBe(1);
  });

  it("is optional only when every recipe says so", () => {
    const chilli = (optional?: boolean) => ing("red chilli", 1, null, optional === undefined ? {} : { optional });
    expect(shoppingList([cook([chilli(true)])])[0].items[0].optional).toBe(true);
    expect(shoppingList([cook([chilli(true)]), cook([chilli()])])[0].items[0].optional).toBe(false);
  });
});

describe("how much to buy", () => {
  it("buys the whole recipe, or more when more is planned from it", () => {
    expect(servingsToBuy({ planned: 2, makes: 4 })).toBe(4);
    expect(servingsToBuy({ planned: 4, makes: 4 })).toBe(4);
    // Whole servings, as the recipe page opens at.
    expect(servingsToBuy({ planned: 4.5, makes: 4 })).toBe(5);
    expect(amounts([cook([ing("potato", 400, "g")], { planned: 6, serves: 4 })])).toEqual(["Potato: 600 g"]);
    // The servings chosen for the cook, not the recipe's own (PP-379).
    expect(amounts([cook([ing("potato", 400, "g")], { serves: 2, makes: 4 })])).toEqual(["Potato: 800 g"]);
  });

  it("says which servings a note with amounts is for once scaled", () => {
    const noted = [ing("tomato", 500, "g", { notes: "350g in step 2" })];
    expect(shoppingList([cook(noted)])[0].items[0].uses[0].notes).toBe("350g in step 2");
    expect(shoppingList([cook(noted, { planned: 3 })])[0].items[0].uses[0].notes).toBe("350g in step 2 (for 2)");
  });
});

describe("what counts as the same", () => {
  it.each([
    ["Red Onions", "red onion", "fruit-veg"],
    ["cherry tomatoes", "cherry tomato", "fruit-veg"],
    ["fresh coriander", "coriander", "fruit-veg"],
    ["red bell pepper", "red peppers", "fruit-veg"],
    ["bay leaves", "bay leaf", "herbs-spices"],
    ["ground cumin", "cumin", "herbs-spices"],
    ["dried oregano", "oregano", "herbs-spices"],
    ["freshly ground black pepper", "black pepper", "herbs-spices"],
    ["tinned chopped tomatoes", "chopped tomatoes", "tins-jars"],
    ["tomato purée", "tomato puree", "tins-jars"],
    ["veg stock", "hot vegetable stock", "dried-goods"],
    ["Greek yogurt", "greek yoghurt", "dairy-eggs"],
    ["flat-leaf parsley", "flat leaf parsley", "fruit-veg"],
    ["red chillies", "red chili", "fruit-veg"],
  ] as const)("%s and %s", (a, b, aisle) => {
    expect(plainName(a, aisle)).toBe(plainName(b, aisle));
  });

  it.each([
    ["onion", "red onion", "fruit-veg"],
    ["chopped tomatoes", "plum tomatoes", "tins-jars"],
    ["jarred chickpeas", "chickpeas", "tins-jars"],
    ["dried chilli", "ground chilli", "herbs-spices"],
    ["ground coriander", "dried coriander", "herbs-spices"],
    ["cumin", "cumin seeds", "herbs-spices"],
    ["fresh pasta", "pasta", "chilled"],
    ["olive oil", "extra virgin olive oil", "oils-sauces"],
    ["hot chilli sauce", "chilli sauce", "oils-sauces"],
  ] as const)("but not %s and %s", (a, b, aisle) => {
    expect(plainName(a, aisle)).not.toBe(plainName(b, aisle));
  });

  it("doesn't mix up singulars", () => {
    for (const name of ["asparagus", "hummus", "couscous", "watercress", "swiss chard"]) expect(plainName(name, "other")).toBe(name);
    expect(plainName("potatoes", "fruit-veg")).toBe("potato");
    expect(plainName("radishes", "fruit-veg")).toBe("radish");
  });

  it("keeps the same name in two sections apart", () => {
    const list = shoppingList([cook([ing("coriander", 1, "bunch"), ing("coriander", 1, "tsp", { aisle: "herbs-spices" })])]);
    expect(list.map((s) => s.title)).toEqual(["Fruit & veg", "Check the cupboard"]);
  });

  it("handles names with nothing but symbols, or in another alphabet", () => {
    expect(plainName("???", "other")).toBe("???");
    expect(plainName("豆腐", "chilled")).toBe("豆腐");
    expect(plainName("constructor", "other")).toBe("constructor");
  });

  it("uses the name most recipes do, and says what others call it", () => {
    const list = shoppingList([cook([ing("fresh coriander", 1, "bunch")]), cook([ing("coriander", 1, "bunch")]), cook([ing("coriander", 1, "bunch")])]);
    expect(list[0].items[0].name).toBe("Coriander");
    expect(list[0].items[0].uses.map((u) => u.calledAs)).toEqual(["fresh coriander", undefined, undefined]);
  });

  it("doesn't call stock hot", () => {
    const [item] = shoppingList([cook([ing("hot vegetable stock", 1, "l", { aisle: "dried-goods" })])])[0].items;
    expect(item).toMatchObject({ name: "Vegetable stock", uses: [{ calledAs: "hot vegetable stock" }] });
    expect(total(ing("hot sauce", 200, "ml"))).toEqual(["Hot sauce: 200 ml"]);
  });

  it("leaves out water, but not things made of it", () => {
    const other = { aisle: "other" } as const;
    expect(total(ing("boiling water", 800, "ml", other), ing("water", 1, "l", other), ing("coconut water", 1, "l", other))).toEqual([
      "Coconut water: 1 l",
    ]);
  });
});

describe("the sections", () => {
  it("goes round the supermarket, similar things together, the cupboard last", () => {
    const list = shoppingList([
      cook([
        ing("frozen peas", 200, "g", { aisle: "frozen" }),
        ing("spring onion", 2, null),
        ing("aubergine", 1, null),
        ing("red onion", 1, null),
        ing("leek", 1, null),
        ing("beef mince", 400, "g", { aisle: "meat" }),
        ing("soy sauce", 2, "tbsp", { aisle: "oils-sauces" }),
        ing("vegetable oil", 1, "l", { aisle: "oils-sauces" }),
        ing("salt", null, null, { aisle: "herbs-spices" }),
        ing("bay leaf", 3, null, { aisle: "herbs-spices" }),
        // By the spoonful, but not from the cupboard.
        ing("mascarpone", 3, "tbsp", { aisle: "dairy-eggs" }),
      ]),
    ]);
    expect(list.map((s) => [s.title, s.items.map((i) => i.name)])).toEqual([
      ["Fruit & veg", ["Aubergine", "Leek", "Red onion", "Spring onion"]],
      ["Meat", ["Beef mince"]],
      ["Dairy & eggs", ["Mascarpone"]],
      ["Oils & sauces", ["Vegetable oil"]],
      ["Frozen", ["Frozen peas"]],
      ["Check the cupboard", ["Bay leaf", "Salt", "Soy sauce"]],
    ]);
  });

  it("puts a lot of something back in its own section", () => {
    const hoisin = (qty: number) => ing("hoisin sauce", qty, "tbsp", { aisle: "oils-sauces" });
    expect(shoppingList([cook([hoisin(6)])])[0].title).toBe("Check the cupboard");
    expect(shoppingList([cook([hoisin(4)]), cook([hoisin(4)])])[0].title).toBe("Oils & sauces");
  });

  it("is empty with nothing to cook", () => {
    expect(shoppingList([])).toEqual([]);
  });

  it("lists the example recipes whole", () => {
    const cooks = [tunaPasta, tofoo].map((r) => cook(r.ingredients, { serves: r.serves, name: r.name }));
    const list = amounts(cooks);
    expect(list).toContain("Tuna in olive oil: 2 cans (220 g)");
    expect(list).toContain("Lemon: 1");
    expect(list).toHaveLength(tunaPasta.ingredients.length + tofoo.ingredients.length);
  });
});

describe("ticks", () => {
  const mince = (qty: number) => cook([ing("beef mince", qty, "g", { aisle: "meat" })]);
  const item = (cooks: Cook[], had: Amounts) => {
    const key = shoppingList(cooks)[0].items[0].key;
    return shoppingList(cooks, new Map([[key, had]]))[0].items[0];
  };

  it("holds while what was ticked covers what's needed", () => {
    expect(item([mince(700)], { g: 700 })).toMatchObject({ ticked: true });
    expect(item([mince(400)], { g: 700 })).toMatchObject({ ticked: true });
    expect(item([mince(400)], { g: 700 })).not.toHaveProperty("moreThan");
  });

  it("comes off when more is needed, saying what was ticked", () => {
    expect(item([mince(700), mince(400)], { g: 700 })).toMatchObject({ ticked: false, moreThan: "700\u00a0g", amount: "1.1\u00a0kg" });
    // A new unit isn't covered either.
    expect(item([mince(700)], { pack: 1 })).toMatchObject({ ticked: false, moreThan: "1\u00a0pack" });
    // Nor an amount where there was none.
    expect(item([mince(700)], {})).toMatchObject({ ticked: false, moreThan: "" });
  });

  it("lets ml cover the spoonfuls that were part of it", () => {
    const oil = [cook([ing("olive oil", 2, "tbsp", { aisle: "oils-sauces" })])];
    expect(item(oil, { ml: 130 }).ticked).toBe(true);
    expect(item(oil, { ml: 20 }).ticked).toBe(false);
  });

  it("lets spoonfuls cover ml", () => {
    const oil = (ml: number) => [cook([ing("olive oil", ml, "ml", { aisle: "oils-sauces" })])];
    const twoTbsp = shoppingList([cook([ing("olive oil", 2, "tbsp", { aisle: "oils-sauces" })])])[0].items[0].amounts;
    expect(item(oil(20), twoTbsp).ticked).toBe(true);
    expect(item(oil(30), twoTbsp).ticked).toBe(true);
    expect(item(oil(40), twoTbsp)).toMatchObject({ ticked: false, moreThan: "2\u00a0tbsp" });
    // Spoonfuls still don't cover a weight.
    expect(item([cook([ing("olive oil", 20, "g", { aisle: "oils-sauces" })])], twoTbsp).ticked).toBe(false);
  });

  it("ticks something with no amount", () => {
    expect(item([cook([ing("salt", null, null, { aisle: "herbs-spices" })])], {}).ticked).toBe(true);
  });
});
