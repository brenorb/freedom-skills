import { base64, BinaryReader, publicKey, scalar, utf8 } from "./encoding.mjs";

const HEX_KEYSET = /^(?:00[0-9a-f]{14}|0[12][0-9a-f]{64})$/i;
const BASE32HEX = "0123456789abcdefghijklmnopqrstuv";

function webUrl(value, protocols) {
  if (typeof value !== "string") return false;
  try {
    return protocols.includes(new URL(value).protocol);
  } catch {
    return false;
  }
}

export function cashuProof(value) {
  return value && Number.isSafeInteger(value.amount) && value.amount > 0
    && typeof value.secret === "string" && value.secret.length > 0
    && typeof value.id === "string" && HEX_KEYSET.test(value.id)
    && typeof value.C === "string" && /^(?:[0-9a-f]{66}|[0-9a-f]{96})$/i.test(value.C)
    && cashuSignature(Number.parseInt(value.id.slice(0, 2), 16), Buffer.from(value.C, "hex"));
}

function cashuSignature(version, bytes) {
  if (version === 2) return bytes.length === 48 && signatureShape(bytes);
  return bytes.length === 33 && publicKey(bytes);
}

// NUT-00 TokenV4 uses definite-length CBOR maps, arrays, bytes and text.
function readCbor(reader, depth = 0) {
  if (depth > 24) throw new Error("CBOR depth limit");
  const initial = reader.take(1)[0];
  const type = initial >> 5;
  const additional = initial & 31;
  if (initial === 0xf4 || initial === 0xf5 || initial === 0xf6) {
    return [false, true, null][initial - 0xf4];
  }
  if (additional > 27) throw new Error("Unsupported CBOR encoding");
  const length = additional < 24 ? BigInt(additional) : reader.unsigned(2 ** (additional - 24));
  if (type === 0) return length;
  if (type === 1) return -1n - length;
  const size = reader.size(length);
  if (type === 2) return reader.take(size);
  if (type === 3) return utf8.decode(reader.take(size));
  if (type === 4) return Array.from({ length: size }, () => readCbor(reader, depth + 1));
  if (type !== 5) throw new Error("Unsupported CBOR type");
  const result = Object.create(null);
  for (let index = 0; index < size; index++) {
    const key = readCbor(reader, depth + 1);
    if (typeof key !== "string" || Object.hasOwn(result, key)) throw new Error("Invalid CBOR map");
    result[key] = readCbor(reader, depth + 1);
  }
  return result;
}

function nonemptyArray(value, predicate) {
  return Array.isArray(value) && value.length > 0 && value.every(predicate);
}

export function cashuToken(value) {
  const version = value.slice(0, 6);
  const bytes = base64(value.slice(6), "url");
  if (!bytes) return false;
  try {
    if (version === "cashuA") {
      const token = JSON.parse(utf8.decode(bytes)).token;
      return nonemptyArray(token, entry => webUrl(entry?.mint, ["https:", "http:"])
        && nonemptyArray(entry.proofs, cashuProof));
    }
    if (version !== "cashuB") return false;
    const reader = new BinaryReader(bytes);
    const token = readCbor(reader);
    return reader.done && webUrl(token?.m, ["https:", "http:"]) && typeof token.u === "string"
      && nonemptyArray(token.t, entry => Buffer.isBuffer(entry?.i)
        && ((entry.i.length === 8 && [0, 1, 2].includes(entry.i[0]))
          || (entry.i.length === 33 && [1, 2].includes(entry.i[0])))
        && nonemptyArray(entry.p, proof => typeof proof?.a === "bigint" && proof.a > 0n
          && typeof proof.s === "string" && proof.s.length > 0
          && Buffer.isBuffer(proof.c) && cashuSignature(entry.i[0], proof.c)));
  } catch {
    return false;
  }
}

export function fedimintBase32(value) {
  let acc = 0;
  let bits = 0;
  const output = [];
  for (const character of value.toLowerCase().slice("fedimint".length)) {
    const digit = BASE32HEX.indexOf(character);
    if (digit < 0) return;
    acc |= digit << bits;
    bits += 5;
    if (bits >= 8) {
      output.push(acc & 255);
      acc >>= 8;
      bits -= 8;
    }
  }
  if (bits < 5 && acc === 0) return Buffer.from(output);
}

function fedimintParts(bytes) {
  const reader = new BinaryReader(bytes);
  const parts = [];
  const count = reader.size();
  for (let index = 0; index < count; index++) {
    const variant = reader.bigSize();
    parts.push([variant, reader.field()]);
  }
  if (!reader.done) throw new Error("Trailing Fedimint data");
  return parts;
}

function fedimintUrl(reader) {
  return webUrl(utf8.decode(reader.field()), ["wss:", "ws:", "https:", "http:"]);
}

export function fedimintInvite(bytes) {
  try {
    const parts = fedimintParts(bytes);
    let api = false;
    let id = false;
    for (const [variant, bytes] of parts) {
      const reader = new BinaryReader(bytes);
      if (variant === 0n) {
        if (!fedimintUrl(reader) || reader.bigSize() > 65535n || !reader.done) return false;
        api = true;
      } else if (variant === 1n) {
        if (bytes.length !== 32) return false;
        id = true;
      } else if (variant === 2n) {
        utf8.decode(reader.field());
        if (!reader.done) return false;
      } else {
        return false;
      }
    }
    return api && id;
  } catch {
    return false;
  }
}

function fedimintV1Notes(bytes) {
  const reader = new BinaryReader(bytes);
  const count = reader.size();
  if (count === 0) return false;
  let previous = 0n;
  // TieredMulti wraps a sorted map from amount to a vector of SpendableNote.
  for (let index = 0; index < count; index++) {
    const amount = reader.bigSize();
    const notes = reader.size();
    if (amount <= previous || notes === 0) return false;
    previous = amount;
    for (let note = 0; note < notes; note++) {
      if (!signatureShape(reader.take(48)) || !scalar(reader.take(32))) return false;
    }
  }
  return reader.done;
}

function signatureShape(signature) {
  return (signature[0] & 0xc0) === 0x80;
}

function embeddedFederation(data) {
  const reader = new BinaryReader(data);
  const count = reader.size();
  if (count === 0) return;
  for (let index = 0; index < count; index++) {
    if (reader.bigSize() > 65535n || !fedimintUrl(reader)) return;
  }
  const id = reader.take(32);
  if (reader.done) return id;
}

function fedimintV2Notes(parts) {
  let mint;
  let invite;
  let note = false;
  const variants = new Set();
  for (const [variant, data] of parts) {
    if (variant !== 1n && variants.has(variant)) return false;
    variants.add(variant);
    const reader = new BinaryReader(data);
    if (variant === 0n && data.length === 32) {
      mint = data;
    } else if (variant === 1n) {
      if (data.length !== 81 || data[0] > 63 || !scalar(data.subarray(1, 33))
        || !signatureShape(data.subarray(33))) return false;
      note = true;
    } else if (variant === 2n) {
      invite = embeddedFederation(data);
      if (!invite) return false;
    } else if (variant === 3n) {
      utf8.decode(reader.field());
      if (!reader.done) return false;
    } else if (variant === 4n) {
      reader.bigSize();
      if (!reader.done) return false;
    } else {
      return false;
    }
  }
  return !!(note && mint && (!invite || invite.equals(mint)));
}

export function fedimintNotes(bytes) {
  try {
    const parts = fedimintParts(bytes);
    if (parts.some(([variant, data]) => variant === 0n && data.length === 32)) {
      return fedimintV2Notes(parts);
    }
    let note = false;
    let prefix;
    let federation;
    const variants = new Set();
    for (const [variant, data] of parts) {
      if (variants.has(variant)) return false;
      variants.add(variant);
      if (variant === 0n) {
        if (!fedimintV1Notes(data)) return false;
        note = true;
      } else if (variant === 1n) {
        if (data.length !== 4) return false;
        prefix = data;
      } else if (variant === 2n) {
        federation = embeddedFederation(data);
        if (!federation) return false;
      } else if (variant === 3n) {
        const reader = new BinaryReader(data);
        utf8.decode(reader.field());
        if (!reader.done) return false;
      } else {
        return false;
      }
    }
    return !!(note && (prefix || federation)
      && (!prefix || !federation || federation.subarray(0, 4).equals(prefix)));
  } catch {
    return false;
  }
}
