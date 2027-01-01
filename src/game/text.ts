/** Close enough to call it the same word: width, case, kana and spacing aside. */
export const sameWord = (a: string, b: string) => plain(a) === plain(b);

const plain = (text: string) =>
  text
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s、。!?・「」〜~]/g, "");

/** A player's words, tidied: no more than `length` letters, null when nothing is left. */
export function cleanText(value: unknown, length: number): string | null {
  const text = typeof value === "string" ? [...value.trim()].slice(0, length).join("") : "";
  return text || null;
}
