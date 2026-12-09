import { base58, BinaryReader, bytesFromGroups, publicKey, readTlv, xOnly } from "./encoding.mjs";

export const EXTENSION_HRPS = [
  "ark", "tark", "spark", "sparkt", "sparks", "sparkrt", "sparkl", "sp", "spt", "sps", "sprt", "spl",
  "tapbc", "taptb", "taprt", "tapsb",
];
const extensionHrps = new Set(EXTENSION_HRPS);
const NOTE = /(?<![A-Za-z0-9_])arknote[1-9A-HJ-NP-Za-km-z]{36,50}(?![A-Za-z0-9_])/g;

function compactSize(reader) {
  const marker = reader.take(1)[0];
  if (marker < 253) return marker;
  const size = 2 ** (marker - 252);
  const bytes = reader.take(size);
  const length = size === 8 ? bytes.readBigUInt64LE() : BigInt(bytes.readUIntLE(0, size));
  if (length < [253n, 65536n, 4294967296n][marker - 253]) throw new Error("Noncanonical CompactSize");
  return reader.size(length);
}

function isArk(groups) {
  if (groups[0] === 0) {
    const bytes = bytesFromGroups(groups);
    return bytes?.length === 65 && bytes[0] === 0 && xOnly(bytes.subarray(1, 33)) && xOnly(bytes.subarray(33));
  }
  if (groups[0] !== 1) return false;
  const bytes = bytesFromGroups(groups.slice(1));
  if (!bytes) return false;
  const reader = new BinaryReader(bytes);
  reader.take(4); // Ark server ID
  const policy = reader.take(compactSize(reader));
  if (!policy.length || (policy[0] === 1 && (policy.length !== 34 || !publicKey(policy.subarray(1))))) return false;
  while (!reader.done) {
    const delivery = reader.take(compactSize(reader));
    if (!delivery.length || (delivery[0] === 0 && delivery.length !== 1)) return false;
  }
  return true;
}

function protobufVarint(reader) {
  let value = 0n;
  for (let shift = 0n; shift <= 63n; shift += 7n) {
    const byte = reader.take(1)[0];
    if (shift === 63n && byte > 1) break;
    value |= BigInt(byte & 127) << shift;
    if (byte < 128) {
      if (shift > 0n && byte === 0) break;
      return value;
    }
  }
  throw new Error("Invalid protobuf varint");
}

function isSpark(bytes) {
  const reader = new BinaryReader(bytes);
  const seen = new Set();
  while (!reader.done) {
    const tag = protobufVarint(reader);
    const field = tag >> 3n;
    const wireType = Number(tag & 7n);
    if (field === 0n || field > 536870911n) return false;
    if (field <= 3n) {
      if (seen.has(field) || wireType !== 2) return false;
      const data = reader.take(reader.size(protobufVarint(reader)));
      if (field === 1n && (data.length !== 33 || !publicKey(data))) return false;
      if (field === 2n && data.length === 0) return false;
      if (field === 3n && data.length !== 64) return false;
      seen.add(field);
    } else if (wireType === 2) {
      reader.take(reader.size(protobufVarint(reader)));
    } else if (wireType === 0) {
      protobufVarint(reader);
    } else if (wireType === 1 || wireType === 5) {
      reader.take(wireType === 1 ? 8 : 4);
    } else {
      return false;
    }
  }
  return seen.has(1n);
}

function isTapAddress(bytes) {
  const fields = readTlv(bytes);
  const scriptKey = fields.get(6n);
  const internalKey = fields.get(8n);
  return fields.get(0n)?.length === 1 && fields.get(2n)?.length === 1 && fields.get(4n)?.length === 32
    && scriptKey?.length === 33 && publicKey(scriptKey) && internalKey?.length === 33 && publicKey(internalKey)
    && !!fields.get(10n)?.length;
}

export function isExtensionAddress(value, { hrp, groups, modern }) {
  if (!modern || !extensionHrps.has(hrp)) return false;
  try {
    if (hrp === "ark" || hrp === "tark") return isArk(groups);
    const bytes = bytesFromGroups(groups);
    if (!bytes) return false;
    if (hrp.startsWith("tap")) return isTapAddress(bytes);
    return value.length <= 1024 && isSpark(bytes);
  } catch {
    return false;
  }
}

export function isArkNote(value) {
  return /^arknote[1-9A-HJ-NP-Za-km-z]{36,50}$/.test(value) && base58(value.slice(7))?.length === 36;
}

export function findArkNotes(text, add) {
  for (const match of text.matchAll(NOTE)) {
    if (isArkNote(match[0])) add(match.index, match.index + match[0].length);
  }
}
