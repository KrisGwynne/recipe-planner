import { z } from "zod";
import { SECTIONS, mainWord, plainName, type Aisle } from "./shopping";

// The weekly shop (PP-381, designs/shopping.html H to O): what a household
// buys every week, on every plan's shopping list. Pure.

export type WeeklyItem = {
  id: string;
  name: string;
  /** In the household's own words ("4 pints"), or "". */
  amount: string;
  aisle: Aisle;
};

export const MAX_NAME = 80;
export const MAX_AMOUNT = 30;
/** More than any real weekly shop has. */
export const MAX_ITEMS = 200;
/** The longest list that can be pasted, in characters. */
export const MAX_PASTE = 20_000;

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export const weeklyItemInput = z.object({
  name: z.string().transform(oneLine).pipe(z.string().min(1, "Give it a name").max(MAX_NAME, `Keep the name under ${MAX_NAME + 1} characters`)),
  amount: z.string().transform(oneLine).pipe(z.string().max(MAX_AMOUNT, `Keep the amount under ${MAX_AMOUNT + 1} characters`)),
  aisle: z.enum(SECTIONS.map(([aisle]) => aisle)),
});
export type WeeklyItemInput = z.input<typeof weeklyItemInput>;

/** What makes two items the same thing, whatever their sections: "Bananas" and "banana". */
export function weeklyPlainName(name: string): string {
  return plainName(name, "other");
}

/** The items in a pasted list, one on each line, without bullets, tick boxes or numbering, and each only once. */
export function parseItems(text: string): string[] {
  const items = new Map<string, string>();
  for (const line of text.split(/\r\n|\r|\n/)) {
    const name = oneLine(line.replace(/^\s*(?:[-*•‣◦·–—]+(?=\s|\p{L})|\d+[.)](?=\s))?\s*(?:\[[ xX]?\]|[☐☑✓✔])?/u, ""));
    if (!/[\p{L}\p{N}]/u.test(name)) continue;
    const plain = weeklyPlainName(name);
    if (!items.has(plain)) items.set(plain, name.charAt(0).toUpperCase() + name.slice(1));
  }
  return [...items.values()];
}

// Words that say which section something is in. The one nearest the end of
// the name decides ("orange juice" is a drink), then the longest ("peanut
// butter" isn't butter). Plurals don't count, so "pepper" is the vegetable and
// the spice has to say which it is.
const WORDS: Partial<Record<Aisle, string>> = {
  "fruit-veg":
    "fruit, vegetables, veg, salad, apples, bananas, oranges, satsumas, clementines, easy peelers, lemons, limes, grapes, berries, strawberries, raspberries, blueberries, blackberries, pears, peaches, plums, nectarines, melon, mango, pineapple, kiwi, avocado, potatoes, sweet potatoes, carrots, onions, spring onions, shallots, garlic, ginger, tomatoes, cucumber, lettuce, spinach, rocket, kale, cabbage, broccoli, cauliflower, courgettes, aubergine, peppers, chillies, mushrooms, celery, leeks, parsnips, swede, beetroot, radishes, sweetcorn, green beans, asparagus, butternut squash, coriander, parsley, basil, mint",
  bakery:
    "bread, loaf, rolls, bread rolls, baps, buns, bagels, wraps, tortillas, pitta, pittas, naan, naans, crumpets, muffins, croissants, pain au chocolat, brioche, baguette, sourdough, teacakes, cake, cakes, pastries, doughnuts",
  meat: "chicken, beef, pork, lamb, turkey, duck, mince, steak, sausages, bacon, gammon, burgers",
  fish: "fish, salmon, cod, haddock, prawns, mackerel, trout, sea bass",
  "dairy-eggs":
    "milk, oat milk, almond milk, soya milk, butter, spread, margarine, cheese, cheddar, mozzarella, parmesan, feta, halloumi, yoghurt, cream, creme fraiche, eggs, custard",
  chilled: "ham, hummus, houmous, tofu, coleslaw, sliced meat, salami, chorizo, pate, fresh pasta, pizza, quiche, dip, guacamole, falafel",
  "tins-jars":
    "tins, baked beans, beans, chickpeas, lentils, soup, tuna, sardines, chopped tomatoes, plum tomatoes, coconut milk, jam, marmalade, honey, peanut butter, marmite, chocolate spread, olives, pickles, gherkins, pesto, passata",
  "dried-goods":
    "pasta, spaghetti, rice, noodles, couscous, cereal, porridge, oats, porridge oats, muesli, granola, weetabix, flour, sugar, crackers, biscuits, crisps, chocolate, sweets, nuts, raisins, oatcakes, rice cakes, cereal bars, stock cubes, popcorn",
  "oils-sauces": "oil, vinegar, ketchup, mayonnaise, mayo, mustard, soy sauce, brown sauce, sauce, gravy, salad cream",
  "herbs-spices": "salt, black pepper, white pepper, ground pepper, cracked pepper, salt and pepper, spices, cumin, paprika, cinnamon, dried herbs",
  drinks: "juice, squash, cordial, water, sparkling water, coffee, tea, tea bags, teabags, hot chocolate, cola, coke, diet coke, pepsi, lemonade, tonic, tonic water, beer, lager, cider, wine, gin, smoothies, pop",
  frozen: "ice cream, ice lollies, fish fingers, peas, oven chips, chips, hash browns, ice",
  other:
    "toilet roll, toilet rolls, loo roll, loo rolls, kitchen roll, kitchen rolls, bin bags, liquid, washing powder, tablets, detergent, softener, conditioner, soap, cleaner, spray, sponges, foil, cling film, baking paper, tissues, wipes, nappies, food, cat food, dog food, cat litter, litter, shampoo, shower gel, toothpaste, deodorant, batteries, candles, flowers, cream cleaner, face cream, hand cream, sun cream, cotton wool",
};

const PHRASES = new Map<string, Aisle>(
  (Object.entries(WORDS) as [Aisle, string][]).flatMap(([aisle, words]) => words.split(", ").map((word) => [weeklyPlainName(word), aisle] as const)),
);
const LONGEST = Math.max(...[...PHRASES.keys()].map((phrase) => phrase.split(" ").length));

/** The section something is most likely in, or Other. The household can correct it. */
export function guessAisle(name: string): Aisle {
  // "Tuna in olive oil" is about the tuna, and "loaf of bread" is still bread.
  const words = weeklyPlainName(name).split(/ (?:in|with|for|from) /)[0].split(" ");
  if (words.includes("frozen")) return "frozen";
  if (words.includes("tinned") || words.includes("canned")) return "tins-jars";
  for (let end = words.length; end > 0; end--) {
    for (let start = Math.max(0, end - LONGEST); start < end; start++) {
      const aisle = PHRASES.get(words.slice(start, end).join(" "));
      if (aisle) return aisle;
    }
  }
  return "other";
}

/** The weekly shop in the shopping list's sections and order, leaving out empty ones. */
export function weeklySections(items: WeeklyItem[]): { id: Aisle; title: string; items: WeeklyItem[] }[] {
  const sortKey = (item: WeeklyItem) => {
    const plain = plainName(item.name, item.aisle);
    return `${mainWord(plain)} ${plain}`;
  };
  const sorted = [...items].sort((a, b) => sortKey(a).localeCompare(sortKey(b), "en"));
  return SECTIONS.flatMap(([id, title]) => {
    const inSection = sorted.filter((item) => item.aisle === id);
    return inSection.length > 0 ? [{ id, title, items: inSection }] : [];
  });
}
