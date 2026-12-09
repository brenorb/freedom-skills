import { createHmac, randomBytes } from "node:crypto";
import { isMnemonicWords } from "./bip39.mjs";
import { cashuProof } from "./ecash.mjs";
import { addressProfile, discover } from "./detect.mjs";

const MARKER = /CPRV_[a-f0-9]{32}_END/g;
const WHOLE_MARKER = /^CPRV_[a-f0-9]{32}_END$/;
const WORD_CHARACTER = /[A-Za-z0-9_]/;
// In a shell program allow only values that cannot add shell grammar, expand,
// start an option, or supply a new word. Other values need an argument API.
const SHELL_ATOM = /^[A-Za-z0-9][A-Za-z0-9._:@%+=/,-]*$/;
const MAX_DEPTH = 64;
const MAX_VALUE_BYTES = 8 * 1024 * 1024;
const KNOWN_PREFIX = 8;
const MAX_KNOWN_CHECKS = 1_000_000;

export class PrivacyError extends Error {}

export function parseJson(text) {
  return JSON.parse(text, (_key, value, context) => {
    if (typeof value === "number" && JSON.stringify(value) !== context.source) {
      return JSON.rawJSON(context.source);
    }
    return value;
  });
}

function embeddedJson(text) {
  if (!/^\s*[[{]/.test(text)) return;
  let parsed;
  try {
    parsed = parseJson(text);
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
  }
  return parsed;
}

function renderJson(raw, before, after) {
  const previous = JSON.stringify(before);
  const next = JSON.stringify(after);
  if (previous !== next) return next;
  // Duplicate keys can hide a value from the parsed view. In valid JSON every
  // colon outside a string is an object member delimiter.
  const memberCount = text => {
    let count = 0;
    for (const token of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"|:/g)) {
      if (token[0] === ":") count++;
    }
    return count;
  };
  return memberCount(raw) === memberCount(previous) ? raw : next;
}

function* jsonBlocks(text) {
  // Tool output often prefixes JSON with a status line. Fence and inline
  // boundaries are also common. Walk a candidate once, honoring quoted braces.
  const openings = /(?<![\p{L}\p{N}_])(?:\{(?=\s*["}])|\[(?=\s*[{\["\]]))/gu;
  for (let opening; (opening = openings.exec(text));) {
    const start = opening.index;
    const stack = [opening[0] === "{" ? "}" : "]"];
    let quote = false;
    let end = start + 1;
    for (; end < text.length && stack.length; end++) {
      const character = text[end];
      if (quote && character === "\\") end++;
      else if (character === '"') quote = !quote;
      else if (!quote && character === "{") stack.push("}");
      else if (!quote && character === "[") stack.push("]");
      else if (!quote && (character === "}" || character === "]")) {
        if (stack.pop() !== character) break;
      }
      if (stack.length > MAX_DEPTH) throw new PrivacyError("Privacy value depth exceeded");
    }
    const parsed = stack.length ? undefined : embeddedJson(text.slice(start, end));
    if (parsed) yield { start, end, parsed };
    openings.lastIndex = Math.max(start + 1, end);
  }
}

function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !JSON.isRawJSON(value);
}

function objectFields(value, change, field, depth, mapKeys = true, forceStrings = false) {
  const entries = [];
  const keys = new Set();
  const proof = cashuProof(value);
  const event = typeof value.pubkey === "string" && Array.isArray(value.tags) && Object.hasOwn(value, "kind");
  const federation = typeof value.federation_id === "string" || typeof value.federationId === "string";
  for (const [key, member] of Object.entries(value)) {
    const nextKey = mapKeys ? change(key, { depth }) : key;
    if (keys.has(nextKey)) throw new PrivacyError("Conflicting object keys");
    keys.add(nextKey);
    const force = forceStrings || (proof && ["secret", "C", "id", "spend_info", "dleq", "witness"].includes(key))
      || (federation && ["api_secret", "apiSecret"].includes(key));
    const tag = event && key === "tags";
    const memberField = event && key === "id" ? "eventId" : key === "hex" ? field : key;
    entries.push([nextKey, change(member, { field: memberField, force, tag, depth })]);
  }
  return Object.fromEntries(entries);
}

function replaceSpans(text, spans, replacement) {
  // Encapsulated credentials cover any shorter matches inside them.
  spans.sort((first, second) => first.start - second.start || second.end - first.end);
  const merged = [];
  for (const span of spans) {
    const last = merged.at(-1);
    if (last && span.start < last.end) last.end = Math.max(last.end, span.end);
    else merged.push({ ...span });
  }
  const output = [];
  let cursor = 0;
  for (const span of merged) {
    output.push(text.slice(cursor, span.start), replacement(text.slice(span.start, span.end)));
    cursor = span.end;
  }
  output.push(text.slice(cursor));
  return output.join("");
}

export class PrivacySession {
  #key;
  #originals = new Map();
  #tokens = new Map();
  #bytes = 0;
  #mode;
  #mask32;
  #addresses;
  #maxEntries;
  #maxMapBytes;

  constructor({ mode, mask32 = false, elementsNetworks, maxEntries = 8192, maxMapBytes = 16 * 1024 * 1024 } = {}) {
    if (!["filter", "trusted"].includes(mode) || typeof mask32 !== "boolean"
      || !Number.isSafeInteger(maxEntries) || maxEntries < 1
      || !Number.isSafeInteger(maxMapBytes) || maxMapBytes < 1) {
      throw new PrivacyError("An explicit valid privacy mode and limits are required");
    }
    this.#mode = mode;
    this.#mask32 = mask32;
    this.#addresses = addressProfile(elementsNetworks);
    this.#maxEntries = maxEntries;
    this.#maxMapBytes = maxMapBytes;
    this.#key = mode === "filter" ? randomBytes(32) : null;
  }

  get mode() {
    return this.#mode;
  }

  // Redact one complete text/JSON value. The learn pass resolves contextual
  // identifiers everywhere in the same payload regardless of field order.
  redact(value, { mapKeys = true, validate } = {}) {
    if (this.#mode === "trusted") return value;
    const pending = new Map();
    const pendingTokens = new Set();
    const byPrefix = new Map();
    let bytes = this.#bytes;
    let knownChecks = 0;
    const tokenFor = original => {
      if (WHOLE_MARKER.test(original)) return original;
      const existing = pending.get(original) ?? this.#originals.get(original);
      if (existing) return existing;
      bytes += Buffer.byteLength(original);
      if (bytes > this.#maxMapBytes || pending.size + this.#originals.size >= this.#maxEntries) {
        throw new PrivacyError("Privacy session capacity reached");
      }
      const digest = createHmac("sha256", this.#key).update(original, "utf16le").digest("hex").slice(0, 32);
      const token = "CPRV_" + digest + "_END";
      if (this.#tokens.has(token) || pendingTokens.has(token)) throw new PrivacyError("Placeholder collision");
      pending.set(original, token);
      pendingTokens.add(token);
      return token;
    };

    function addKnownMatches(text, spans) {
      if (byPrefix.size === 0) return;
      let matchedUntil = 0;
      for (let at = 0; at <= text.length - KNOWN_PREFIX; at++) {
        if (at < matchedUntil || WORD_CHARACTER.test(text[at - 1] ?? "")) continue;
        const candidates = byPrefix.get(text.slice(at, at + KNOWN_PREFIX));
        if (!candidates) continue;
        for (const value of candidates) {
          if (++knownChecks > MAX_KNOWN_CHECKS) throw new PrivacyError("Privacy matching limit reached");
          const end = at + value.length;
          if (end <= matchedUntil || WORD_CHARACTER.test(text[end] ?? "") || !text.startsWith(value, at)) continue;
          matchedUntil = end;
        }
        if (matchedUntil > at) spans.push({ start: at, end: matchedUntil });
      }
    }

    const transform = (input, { field = "", force = false, tag = false, depth = 0, learn = false } = {}) => {
      if (depth >= MAX_DEPTH) throw new PrivacyError("Privacy value depth exceeded");
      const child = (next, context) => transform(next, { ...context, learn });
      if (typeof input === "string") {
        if (WHOLE_MARKER.test(input)) return input;
        if (Buffer.byteLength(input) > MAX_VALUE_BYTES) throw new PrivacyError("Privacy string too large");
        const encoded = !force && embeddedJson(input);
        if (encoded && !pending.has(input) && !this.#originals.has(input)) {
          if (learn) {
            child(encoded, { field, depth: depth + 1 });
            return input;
          }
          const redacted = child(encoded, { field, depth: depth + 1 });
          return renderJson(input, encoded, redacted);
        }
        const redactText = text => {
          const spans = discover(text, { field, force, mask32: this.#mask32, addresses: this.#addresses,
            known: original => pending.has(original) || this.#originals.has(original) });
          if (!learn && !force) addKnownMatches(text, spans);
          return replaceSpans(text, spans, tokenFor);
        };
        if (force || pending.has(input) || this.#originals.has(input)) return redactText(input);
        const output = [];
        let cursor = 0;
        for (const { start, end, parsed } of jsonBlocks(input)) {
          output.push(redactText(input.slice(cursor, start)));
          const transformed = child(parsed, { field, depth: depth + 1 });
          output.push(renderJson(input.slice(start, end), parsed, transformed));
          cursor = end;
        }
        output.push(redactText(input.slice(cursor)));
        return output.join("");
      }
      if (Array.isArray(input)) {
        const protectWords = force || isMnemonicWords(input);
        return input.map(member => {
          if (tag && Array.isArray(member) && ["p", "e", "q", "P", "E"].includes(member[0])) {
            return member.map((part, at) => child(part, { field: at === 1 ? "eventId" : "", depth: depth + 2 }));
          }
          return child(member, { field, force: protectWords, depth: depth + 1 });
        });
      }
      if (isRecord(input)) return objectFields(input, child, field, depth + 1, mapKeys, force);
      return input;
    };
    transform(value, { learn: true });
    for (const value of [...this.#originals.keys(), ...pending.keys()]) {
      if (value.length < KNOWN_PREFIX) continue;
      const prefix = value.slice(0, KNOWN_PREFIX);
      if (!byPrefix.has(prefix)) byPrefix.set(prefix, []);
      byPrefix.get(prefix).push(value);
    }
    const output = transform(value);
    validate?.(output);
    for (const [original, token] of pending) {
      this.#originals.set(original, token);
      this.#tokens.set(token, original);
    }
    this.#bytes = bytes;
    return output;
  }

  // Call only on the execution copy of tool arguments or on an explicitly
  // requested local reveal. Keep the model's ordinary reply on the redacted side.
  restore(value, { syntax = "structured" } = {}) {
    if (this.#mode === "trusted") return value;
    if (!["structured", "shell", "opaque"].includes(syntax)) throw new PrivacyError("Invalid restoration syntax");

    const transform = (input, depth) => {
      if (depth >= MAX_DEPTH) throw new PrivacyError("Privacy value depth exceeded");
      if (typeof input === "string") {
        if (!input.includes("CPRV_")) return input;
        if (syntax === "structured" && !WHOLE_MARKER.test(input)) {
          const encoded = embeddedJson(input);
          if (encoded) return renderJson(input, encoded, transform(encoded, depth + 1));
        }
        const restoreText = text => text.replace(MARKER, (marker, index) => {
          const before = text[index - 1] ?? "";
          const after = text[index + marker.length] ?? "";
          const hexPrefix = index >= 2 && /^0x$/i.test(text.slice(index - 2, index))
            && !WORD_CHARACTER.test(text[index - 3] ?? "");
          if ((!hexPrefix && WORD_CHARACTER.test(before)) || WORD_CHARACTER.test(after)) {
            throw new PrivacyError("Placeholder is part of a larger identifier");
          }
          const original = this.#tokens.get(marker);
          if (original === undefined) throw new PrivacyError("Unknown privacy placeholder");
          if (syntax === "opaque" || (syntax === "shell" && !SHELL_ATOM.test(original))) {
            throw new PrivacyError("Placeholder cannot be restored in this tool input");
          }
          return original;
        });
        if (syntax !== "structured") return restoreText(input);
        const fragments = [];
        let cursor = 0;
        for (const { start, end, parsed } of jsonBlocks(input)) {
          fragments.push(restoreText(input.slice(cursor, start)));
          const transformed = transform(parsed, depth + 1);
          fragments.push(renderJson(input.slice(start, end), parsed, transformed));
          cursor = end;
        }
        fragments.push(restoreText(input.slice(cursor)));
        return fragments.join("");
      }
      if (Array.isArray(input)) return input.map(member => transform(member, depth + 1));
      if (isRecord(input)) return objectFields(input, member => transform(member, depth + 1), "", depth + 1);
      return input;
    };

    return transform(value, 0);
  }
}
