import { createHmac, randomBytes } from "node:crypto";
import { isMnemonicWords } from "./bip39.mjs";
import { cashuProof } from "./ecash.mjs";
import { addressProfile, credentialField, discover, PLAIN_WORD } from "./detect.mjs";

const MARKER = /CPRV_[a-f0-9]{32}_END/g;
const WHOLE_MARKER = /^CPRV_[a-f0-9]{32}_END$/;
const WORD_CHARACTER = /[A-Za-z0-9_]/;
// In a shell program allow only values that cannot add shell grammar, expand,
// start an option, or supply a new word. Other values need an argument API.
const SHELL_ATOM = /^[A-Za-z0-9][A-Za-z0-9._:@%+=/,-]*$/;
const SCHEMA_LITERALS = new Set(["default", "const", "enum", "example", "examples"]);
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

function changedStrings(before, after, changes) {
  if (typeof before === "string") {
    if (before !== after) changes.set(before, after);
  } else if (Array.isArray(before)) {
    before.forEach((member, index) => changedStrings(member, after[index], changes));
  } else if (isRecord(before)) {
    const next = Object.entries(after);
    Object.entries(before).forEach(([key, member], index) => {
      changedStrings(key, next[index][0], changes);
      changedStrings(member, next[index][1], changes);
    });
  }
}

// Keep line breaks and indentation, so file excerpts still match the file.
// The result must parse to exactly the transformed value, or it is not used.
function renderInPlace(raw, before, after, next) {
  const changes = new Map();
  changedStrings(before, after, changes);
  const output = raw.replace(/"(?:[^"\\]|\\[\s\S])*"/g, literal => {
    const change = changes.get(JSON.parse(literal));
    return change === undefined ? literal : JSON.stringify(change);
  });
  return JSON.stringify(parseJson(output)) === next ? output : undefined;
}

function renderJson(raw, before, after) {
  const previous = JSON.stringify(before);
  const next = JSON.stringify(after);
  // Duplicate keys can hide a value from the parsed view. In valid JSON every
  // colon outside a string is an object member delimiter.
  const memberCount = text => {
    let count = 0;
    for (const token of text.matchAll(/"(?:[^"\\]|\\[\s\S])*"|:/g)) {
      if (token[0] === ":") count++;
    }
    return count;
  };
  if (memberCount(raw) !== memberCount(previous)) return next;
  return previous === next ? raw : renderInPlace(raw, before, after, next) ?? next;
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
    if (last && span.start < last.end) {
      // Never restore a container on the strength of a public substring.
      if (last.start !== span.start || last.end !== span.end || span.policy === "hidden") last.policy = "hidden";
      else if (last.policy === "unspecified") last.policy = span.policy;
      last.weak = last.start === span.start && last.end === span.end && last.weak && span.weak;
      last.end = Math.max(last.end, span.end);
    } else merged.push({ ...span });
  }
  const output = [];
  let cursor = 0;
  for (const span of merged) {
    output.push(text.slice(cursor, span.start), replacement(text.slice(span.start, span.end), span.policy, span.weak));
    cursor = span.end;
  }
  output.push(text.slice(cursor));
  return output.join("");
}

export class PrivacySession {
  #key;
  #tokens = new Map();
  #bytes = 0;
  #mode;
  #mask32;
  #addresses;
  #maxEntries;
  #maxMapBytes;

  constructor({ mode, mask32 = false, elementsNetworks, maxEntries = 8192, maxMapBytes = 16 * 1024 * 1024,
    snapshot } = {}) {
    if (!["filter", "trusted", "watch-only", "redact"].includes(mode) || typeof mask32 !== "boolean"
      || !Number.isSafeInteger(maxEntries) || maxEntries < 1
      || !Number.isSafeInteger(maxMapBytes) || maxMapBytes < 1) {
      throw new PrivacyError("An explicit valid privacy mode and limits are required");
    }
    this.#mode = mode;
    this.#mask32 = mask32 || mode === "watch-only" || mode === "redact";
    this.#addresses = addressProfile(elementsNetworks);
    this.#maxEntries = maxEntries;
    this.#maxMapBytes = maxMapBytes;
    this.#key = mode === "trusted" ? null : randomBytes(32);
    if (snapshot !== undefined) this.#load(snapshot);
  }

  // A host can resume a conversation in a new process from a snapshot. It
  // holds the marker key, recoverable originals and keyed fingerprints of
  // hidden values. Filter mode is excluded, since it would store secrets.
  snapshot() {
    if (this.#mode !== "watch-only" && this.#mode !== "redact") throw new PrivacyError("Mode cannot be stored");
    return { version: 1, key: this.#key.toString("hex"), bytes: this.#bytes, tokens: [...this.#tokens] };
  }

  #load({ version, key, bytes, tokens }) {
    if ((this.#mode !== "watch-only" && this.#mode !== "redact") || version !== 1 || !/^[a-f0-9]{64}$/.test(key)
      || !Number.isSafeInteger(bytes) || bytes < 0 || !Array.isArray(tokens)) {
      throw new PrivacyError("Invalid privacy snapshot");
    }
    this.#key = Buffer.from(key, "hex");
    this.#bytes = bytes;
    for (const [token, entry] of tokens) {
      if (!WHOLE_MARKER.test(token) || !["public", "hidden", "unspecified"].includes(entry.policy) || typeof entry.weak !== "boolean") {
        throw new PrivacyError("Invalid privacy snapshot");
      }
      this.#tokens.set(token, this.#mode === "redact" ? { ...entry, policy: "hidden", original: undefined } : entry);
    }
  }

  // Redact one complete text/JSON value. The learn pass resolves contextual
  // identifiers everywhere in the same payload regardless of field order.
  // Text that the model wrote is not checked for credentials, since the rules
  // for them are contextual and the model already knows the value.
  // "protocol" is the index of a member that holds tool schemas and settings.
  // Names there describe values, so only literals are checked: recognized
  // formats anywhere, and any phrase that a wallet secret has as its default,
  // constant, enum member or example.
  redact(value, { mapKeys = true, validate, credentials = true, protocol } = {}) {
    if (this.#mode === "trusted") return value;
    // Stage changes until validation succeeds. Hidden entries carry keyed
    // fingerprints and lengths only, including for matching later tool echoes.
    const entries = new Map(this.#tokens);
    const byPrefix = new Map();
    let bytes = this.#bytes;
    let knownChecks = 0;
    let checkedUnits = 0;
    const digestOf = (text, domain = "value") => createHmac("sha256", this.#key)
      .update(domain).update(text, "utf16le").digest("hex");
    const markerFor = digest => "CPRV_" + digest.slice(0, 32) + "_END";
    const known = text => entries.size > 0 && entries.get(markerFor(digestOf(text)))?.weak === false;
    const tokenFor = (original, policy, weak = false) => {
      if (WHOLE_MARKER.test(original)) return original;
      const digest = digestOf(original);
      const token = markerFor(digest);
      const previous = entries.get(token);
      if (previous && previous.digest !== digest) throw new PrivacyError("Placeholder collision");
      if (!previous) {
        bytes += Buffer.byteLength(original);
        if (bytes > this.#maxMapBytes || entries.size >= this.#maxEntries) {
          throw new PrivacyError("Privacy session capacity reached");
        }
      }
      // An explicit secret always wins, even if the same bytes were once
      // labelled as a transaction ID. A committed hidden token stays hidden.
      let next = policy;
      if (this.#mode === "filter") next = "public";
      else if (this.#mode === "redact" || previous?.policy === "hidden"
        || this.#tokens.get(token)?.policy === "unspecified") next = "hidden";
      else if (policy === "unspecified" && previous) next = previous.policy;
      if (previous && !previous.weak) weak = false;
      if (!previous || next !== previous.policy || weak !== previous.weak) {
        const length = original.length;
        const prefix = !weak && length >= KNOWN_PREFIX ? digestOf(original.slice(0, KNOWN_PREFIX), "prefix") : null;
        // Detach a retained public substring from the surrounding source text.
        const copy = next === "public" ? Buffer.from(original, "utf16le").toString("utf16le") : undefined;
        entries.set(token, { digest, prefix, length, policy: next, weak, original: copy });
      }
      return token;
    };

    function addKnownMatches(text, spans) {
      if (byPrefix.size === 0) return;
      for (let at = 0; at <= text.length - KNOWN_PREFIX; at++) {
        if (at && WORD_CHARACTER.test(text[at - 1])) continue;
        if (++knownChecks > MAX_KNOWN_CHECKS) throw new PrivacyError("Privacy matching limit reached");
        const candidates = byPrefix.get(digestOf(text.slice(at, at + KNOWN_PREFIX), "prefix"));
        if (!candidates) continue;
        let matchedUntil = at;
        for (const { length, digest } of candidates) {
          const end = at + length;
          if (end > text.length || end <= matchedUntil || WORD_CHARACTER.test(text[end] ?? "")) continue;
          checkedUnits += length;
          if (checkedUnits > MAX_VALUE_BYTES * 8) {
            throw new PrivacyError("Privacy matching limit reached");
          }
          if (digestOf(text.slice(at, end)) === digest) matchedUntil = end;
        }
        if (matchedUntil > at) {
          spans.push({ start: at, end: matchedUntil, policy: "unspecified" });
          at = matchedUntil - 1;
        }
      }
    }

    const transform = (input, { field = "", force = false, tag = false, depth = 0, learn = false, plain = false, secret = false, literal = false } = {}) => {
      if (depth >= MAX_DEPTH) throw new PrivacyError("Privacy value depth exceeded");
      if (this.#mode !== "filter" && credentialField(field)) force = true;
      if (plain && secret && literal && typeof input === "string" && input && !PLAIN_WORD.test(input)) force = true;
      const child = (next, { field: name, ...context }) => {
        if (!plain) return transform(next, { ...context, field: name, learn });
        // Array members keep the state of their array, and keys have no state.
        const value = name !== undefined;
        // A default or example object is data, so its own names count again.
        return transform(next, { ...context, field: literal ? name : "", tag: false, plain, learn,
          secret: value && (secret || (this.#mode !== "filter" && credentialField(name))),
          literal: value && (literal || SCHEMA_LITERALS.has(name)) });
      };
      if (typeof input === "string") {
        if (WHOLE_MARKER.test(input)) return input;
        if (Buffer.byteLength(input) > MAX_VALUE_BYTES) throw new PrivacyError("Privacy string too large");
        const encoded = !force && embeddedJson(input);
        if (encoded && !known(input)) {
          if (learn) {
            child(encoded, { field, depth: depth + 1 });
            return input;
          }
          const redacted = child(encoded, { field, depth: depth + 1 });
          return renderJson(input, encoded, redacted);
        }
        const redactText = text => {
          const spans = discover(text, { field, force, mask32: this.#mask32, addresses: this.#addresses, known, credentials: credentials && plain ? "literal" : credentials });
          if (!learn && !force && !spans.some(s => s.start === 0 && s.end === text.length)) addKnownMatches(text, spans);
          return replaceSpans(text, spans, tokenFor);
        };
        if (force || known(input)) return redactText(input);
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
        return input.map((member, index) => {
          if (tag && Array.isArray(member) && ["p", "e", "q", "P", "E"].includes(member[0])) {
            return member.map((part, at) => child(part, { field: at === 1 ? "eventId" : "", depth: depth + 2 }));
          }
          return child(member, { field, force: protectWords, depth: depth + 1, plain: depth === 0 && index === protocol });
        });
      }
      if (isRecord(input)) return objectFields(input, child, field, depth + 1, mapKeys, force);
      return input;
    };
    transform(value, { learn: true });
    for (const entry of entries.values()) {
      if (!entry.prefix) continue;
      if (!byPrefix.has(entry.prefix)) byPrefix.set(entry.prefix, []);
      byPrefix.get(entry.prefix).push(entry);
    }
    const output = transform(value);
    validate?.(output);
    this.#tokens = entries;
    this.#bytes = bytes;
    return output;
  }

  // Call only on the execution copy of tool arguments or on an explicitly
  // requested local reveal. Keep the model's ordinary reply on the redacted side.
  // With guard disabled, only existing markers are considered.
  restore(value, { syntax = "structured", guard = true } = {}) {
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
          const escape = index >= 2 && /^\\[nrt]$/.test(text.slice(index - 2, index));
          if ((!hexPrefix && !escape && WORD_CHARACTER.test(before)) || WORD_CHARACTER.test(after)) {
            throw new PrivacyError("Placeholder is part of a larger identifier");
          }
          const entry = this.#tokens.get(marker);
          if (!entry) throw new PrivacyError("Unknown privacy placeholder");
          const { original } = entry;
          if (original === undefined) return marker;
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

    // Also protect literal credentials generated directly in tool arguments.
    const guarded = guard && (this.#mode === "watch-only" || this.#mode === "redact");
    return transform(guarded ? this.redact(value, { credentials: false }) : value, 0);
  }
}
