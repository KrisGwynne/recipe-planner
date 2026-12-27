// Invisible characters can carry instructions a person never sees but an AI
// app reads. A recipe can come from anywhere, so they're taken out of
// everything sent to one (PP-364). Ordinary text in any script, and emoji,
// come through unchanged.

const INVISIBLE = new RegExp(
  [
    // Control characters, except tab and new lines.
    "[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F]",
    // Direction marks and overrides, zero-width spaces, invisible operators and vowels, blank fillers, hidden music marks.
    "[\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200B\\u200E\\u200F\\u202A-\\u202E\\u2060-\\u206F\\u3164\\uFEFF\\uFFA0\\uFFF9-\\uFFFB\\u{1D173}-\\u{1D17A}]",
    // Tag characters and the extra variation selectors: a whole alphabet nobody can see.
    "[\\u{E0000}-\\u{E0FFF}]",
    // The first variation selectors, but for the one that makes an emoji colourful after an emoji.
    "[\\uFE00-\\uFE0E]",
    "(?<!\\p{Emoji})\\uFE0F",
    // Joiners, except inside an emoji or a word in a script that uses them.
    "(?<![\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\uFE0F\\p{M}]|(?!\\p{Script=Latin})\\p{L})[\\u200C\\u200D]",
    "[\\u200C\\u200D](?![\\p{Extended_Pictographic}\\p{M}]|(?!\\p{Script=Latin})\\p{L})",
  ].join("|"),
  "gu",
);

/** Repeated until nothing changes: taking one character out can leave a joiner with nothing to join. */
export function cleanText(text: string): string {
  const cleaned = text.replace(INVISIBLE, "");
  return cleaned === text ? text : cleanText(cleaned);
}

/** The same data with every piece of text in it cleaned. */
export function cleanDeep<T>(value: T): T {
  if (typeof value === "string") return cleanText(value) as T;
  if (Array.isArray(value)) return value.map(cleanDeep) as T;
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, entry]) => [cleanText(key), cleanDeep(entry)])) as T;
  }
  return value;
}
