import { createHmac, randomBytes } from "node:crypto";
import { isMnemonicWords } from "./bip39.mjs";
import { cashuProof } from "./ecash.mjs";
import { credentialName } from "./credentials.mjs";
import { addressProfile, credentialField, discover, PLAIN_WORD } from "./detect.mjs";
import { NAMED, PROVEN, WEAK } from "./strength.mjs";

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

// Every string of a JSON value, keys included, next to its replacement.
function changedStrings(before, after, changes) {
  if (typeof before === "string") {
    changes.push([before, after]);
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
  const changes = [];
  changedStrings(before, after, changes);
  const apply = change => {
    let index = 0;
    const output = raw.replace(/"(?:[^"\\]|\\[\s\S])*"/g, literal => {
      const value = JSON.parse(literal);
      const replacement = change(value, index++);
      return replacement === undefined || replacement === value ? literal : JSON.stringify(replacement);
    });
    return JSON.stringify(parseJson(output)) === next ? output : undefined;
  };
  // By position, since equal strings can differ: a password "postgres" next to
  // a user "postgres". Parsing moves keys such as "1" to the front, so an
  // object with those is matched by value.
  if (changes.length === raw.match(/"(?:[^"\\]|\\[\s\S])*"/g)?.length) {
    const output = apply((value, index) => changes[index][0] === value ? changes[index][1] : undefined);
    if (output !== undefined) return output;
  }
  const byValue = new Map(changes.filter(([from, to]) => from !== to));
  return apply(value => byValue.get(value));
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
  // {"name": "DB_PASSWORD", "value": "…"}, as in container settings.
  const label = [value.name, value.key].find(name => typeof name === "string" && credentialName(name));
  const federation = typeof value.federation_id === "string" || typeof value.federationId === "string";
  for (const [key, member] of Object.entries(value)) {
    const nextKey = mapKeys ? change(key, { depth }) : key;
    if (keys.has(nextKey)) throw new PrivacyError("Conflicting object keys");
    keys.add(nextKey);
    const force = forceStrings || (proof && ["secret", "C", "id", "spend_info", "dleq", "witness"].includes(key))
      || (federation && ["api_secret", "apiSecret"].includes(key));
    const tag = event && key === "tags";
    const memberField = event && key === "id" ? "eventId" : key === "hex" ? field : key === "value" && label ? label : key;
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
      last.strength = Math.max(last.strength, span.strength);
      last.end = Math.max(last.end, span.end);
    } else merged.push({ ...span });
  }
  const output = [];
  let cursor = 0;
  for (const span of merged) {
    output.push(text.slice(cursor, span.start), replacement(text.slice(span.start, span.end), span.policy, span.strength));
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

  get mode() {
    return this.#mode;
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
      if (!WHOLE_MARKER.test(token) || !["public", "hidden", "unspecified"].includes(entry.policy) || ![WEAK, NAMED, PROVEN].includes(entry.strength)) {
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
    let weakEntries = 0;
    for (const entry of entries.values()) if (entry.strength === WEAK) weakEntries++;
    const emitted = new Set();
    const prefixes = new Map();
    let checkedUnits = 0;
    const digestOf = (text, domain = "value") => createHmac("sha256", this.#key)
      .update(domain).update(text, "utf16le").digest("hex");
    const markerFor = digest => "CPRV_" + digest.slice(0, 32) + "_END";
    const known = text => entries.size > 0 && (entries.get(markerFor(digestOf(text)))?.strength ?? WEAK) > WEAK;
    const proven = text => entries.get(markerFor(digestOf(text)))?.strength === PROVEN;
    const tokenFor = (original, policy, strength) => {
      if (WHOLE_MARKER.test(original)) return original;
      const digest = digestOf(original);
      const token = markerFor(digest);
      emitted.add(token);
      const previous = entries.get(token);
      if (previous && previous.digest !== digest) throw new PrivacyError("Placeholder collision");
      // A log can hold thousands of short values. They need no entry to stay
      // masked, so they never use up the space of real secrets.
      if (!previous && strength === WEAK && ++weakEntries > this.#maxEntries / 2) return token;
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
      strength = Math.max(strength, previous?.strength ?? WEAK);
      if (!previous || next !== previous.policy || strength !== previous.strength) {
        const length = original.length;
        const prefix = strength > WEAK && length >= KNOWN_PREFIX ? digestOf(original.slice(0, KNOWN_PREFIX), "prefix") : null;
        // Detach a retained public substring from the surrounding source text.
        const copy = next === "public" ? Buffer.from(original, "utf16le").toString("utf16le") : undefined;
        entries.set(token, { digest, prefix, length, policy: next, strength, original: copy });
      }
      return token;
    };

    function addKnownMatches(text, spans, minimum) {
      if (byPrefix.size === 0) return;
      for (let at = 0; at <= text.length - KNOWN_PREFIX; at++) {
        if (at && WORD_CHARACTER.test(text[at - 1])) continue;
        if (/\s/.test(text[at])) continue;
        const start = text.slice(at, at + KNOWN_PREFIX);
        if (!prefixes.has(start)) {
          if (prefixes.size >= MAX_KNOWN_CHECKS) throw new PrivacyError("Privacy matching limit reached");
          prefixes.set(start, byPrefix.get(digestOf(start, "prefix")));
        }
        const candidates = prefixes.get(start);
        if (!candidates) continue;
        let matchedUntil = at;
        let matchedStrength = WEAK;
        for (const { length, digest, strength } of candidates) {
          if (strength < minimum) continue;
          const end = at + length;
          if (end > text.length || end <= matchedUntil || WORD_CHARACTER.test(text[end] ?? "")) continue;
          checkedUnits += length;
          if (checkedUnits > MAX_VALUE_BYTES * 8) {
            throw new PrivacyError("Privacy matching limit reached");
          }
          if (digestOf(text.slice(at, end)) === digest) {
            matchedUntil = end;
            matchedStrength = strength;
            // Also report a password at the start of a longer known value, as
            // in "hunter2x9@db.example.com", so that the whole becomes hidden.
            if (strength === NAMED) spans.push({ start: at, end, policy: "unspecified", strength });
          }
        }
        if (matchedUntil > at) {
          spans.push({ start: at, end: matchedUntil, policy: "unspecified", strength: matchedStrength });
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
          const seen = !plain || literal ? known : proven;
          const spans = discover(text, { field, force, mask32: this.#mask32, addresses: this.#addresses,
            known: seen, credentials: credentials && plain ? "literal" : credentials });
          if (!learn && !force) {
            // One harmless string must not make every later request fail, so a
            // value known by name counts in the protocol only as a literal.
            const matches = [];
            addKnownMatches(text, matches, plain && !literal ? PROVEN : NAMED);
            // A whole value that was recognized keeps its policy, unless it holds
            // a known password.
            const whole = spans.some(span => span.start === 0 && span.end === text.length);
            for (const match of matches) if (!whole || match.strength === NAMED) spans.push(match);
          }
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
    emitted.clear();
    for (const entry of entries.values()) {
      if (!entry.prefix) continue;
      if (!byPrefix.has(entry.prefix)) byPrefix.set(entry.prefix, []);
      byPrefix.get(entry.prefix).push(entry);
    }
    for (const candidates of byPrefix.values()) candidates.sort((first, second) => first.length - second.length);
    const output = transform(value);
    validate?.(output);
    // The first pass can take part of a password for a public address. The
    // second one knows the password, so do not keep that original.
    if (this.#mode === "watch-only") {
      for (const [token, entry] of entries) {
        if (entry.original === undefined || emitted.has(token) || this.#tokens.has(token)) continue;
        entries.delete(token);
        bytes -= Buffer.byteLength(entry.original);
      }
    }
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
          const escape = /(?:\\[nrt]|\x1b\[[\d;]{0,12}m|%[0-9A-F]{2})$/.test(text.slice(Math.max(0, index - 16), index));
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
