import { readFileSync } from "node:fs";
import { sha256 } from "./encoding.mjs";

const LANGUAGES = [
  "chinese_simplified", "chinese_traditional", "czech", "english", "french",
  "italian", "japanese", "korean", "portuguese", "spanish",
  // Also cover the two word lists published by the Trezor implementation.
  "russian", "turkish",
];
const LENGTHS = new Set([12, 15, 18, 21, 24]);
const WORDS = /(?<![\p{L}\p{M}\p{N}_])\p{L}[\p{L}\p{M}]*(?![\p{L}\p{M}\p{N}_])/gu;
const GAP = "[\\p{White_Space}\\p{Dash_Punctuation},،、，;；|/−\"'`*•·+>]";
// Backups are often numbered, and tools add line numbers: "1. legal", "2\twinner",
// "3:thank", or both at once.
const NUMBER = "[(\\[#]?\\d{1,6}[.):\\]=→]{0,2}" + GAP + "*";
const SEPARATORS = new RegExp("^" + GAP + "*(?:" + GAP + "|(?:" + NUMBER + "){1,2})$", "u");
const ORDINAL = new RegExp("(\\d{1,6})[.):\\]=→]{0,2}" + GAP + "*$", "u");
const wordIndex = new Map();
const allLists = (1 << LANGUAGES.length) - 1;
const normalize = word => word.normalize("NFKD").toLowerCase();

for (const [language, name] of LANGUAGES.entries()) {
  const words = readFileSync(new URL("./bip39/" + name + ".txt", import.meta.url), "utf8").trim().split(/\r?\n/);
  if (words.length !== 2048 || new Set(words.map(normalize)).size !== 2048) {
    throw new Error("Invalid bundled BIP39 word list");
  }
  for (const [index, raw] of words.entries()) {
    const word = normalize(raw);
    if (!wordIndex.has(word)) wordIndex.set(word, { lists: 0, positions: [] });
    const entry = wordIndex.get(word);
    entry.lists |= 1 << language;
    entry.positions[language] = index;
  }
}

function checksum(words, count, language) {
  const checksumBits = count / 3;
  const entropy = Buffer.alloc(count * 4 / 3);
  let offset = 0;
  let bits = 0;
  let packed = 0;
  for (let index = 0; index < count; index++) {
    packed = (packed << 11) | words[index].positions[language];
    bits += 11;
    while (bits >= 8 && offset < entropy.length) {
      bits -= 8;
      entropy[offset++] = (packed >>> bits) & 255;
    }
  }
  return (packed & ((1 << checksumBits) - 1)) === (sha256(entropy)[0] >>> (8 - checksumBits));
}

// Printed grids can run down columns: "1. legal  7. useful" on the first line.
function byNumber(words, count) {
  const sorted = words.slice(0, count).sort((first, second) => first.ordinal - second.ordinal);
  return sorted.every((word, index) => word.ordinal === sorted[0].ordinal + index) ? sorted : undefined;
}

function validates(words, count, lists) {
  const sorted = byNumber(words, count);
  while (lists) {
    const bit = lists & -lists;
    const language = 31 - Math.clz32(bit);
    if (checksum(words, count, language) || (sorted && checksum(sorted, count, language))) return true;
    lists ^= bit;
  }
  return false;
}

export function isMnemonicWords(values) {
  if (!LENGTHS.has(values.length)) return false;
  const words = [];
  let lists = allLists;
  for (const value of values) {
    if (typeof value !== "string") return false;
    const word = wordIndex.get(normalize(value.trim()));
    if (!word || !(lists &= word.lists)) return false;
    words.push(word);
  }
  return validates(words, words.length, lists);
}

export function findMnemonics(text, add) {
  // Logs can contain literal escape sequences instead of line breaks. Keep
  // offsets in the source string so masking and restoration stay byte-exact.
  text = text.replace(/\\{1,4}[nrt]/g, escape => " ".repeat(escape.length));
  const window = [];
  function scanStart() {
    let lists = allLists;
    const candidates = [];
    for (const [index, word] of window.entries()) {
      lists &= word.lists;
      if (!lists) break;
      const length = index + 1;
      if (LENGTHS.has(length)) candidates.push({ length, lists });
    }
    // Try the longest matching phrase at each start. The caller merges
    // overlapping spans, so a checksum match cannot expose an overlapping tail.
    for (const { length, lists } of candidates.reverse()) {
      if (validates(window, length, lists)) {
        add(window[0].start, window[length - 1].end);
        break;
      }
    }
    window.shift();
  }
  function flush() {
    while (window.length >= 12) scanStart();
    window.length = 0;
  }

  for (const match of text.matchAll(WORDS)) {
    const word = wordIndex.get(normalize(match[0]));
    if (!word) {
      flush();
      continue;
    }
    const start = match.index;
    if (window.length && !SEPARATORS.test(text.slice(window.at(-1).end, start))) flush();
    const ordinal = Number(ORDINAL.exec(text.slice(Math.max(0, start - 16), start))?.[1]);
    window.push({ ...word, ordinal, start, end: start + match[0].length });
    if (window.length === 24) scanStart();
  }
  flush();
}
