import { createHash, ECDH } from "node:crypto";

const BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export const BECH_ALPHABET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
const BECH_GENERATORS = [0x3b6a57b2n, 0x26508e6dn, 0x1ea119fan, 0x3d4233ddn, 0x2a1462b3n];
const BLECH_GENERATORS = [0x7d52fba40bd886n, 0x5e8dbf1a03950cn, 0x1c3a3c74072a18n,
  0x385d72fa0e5139n, 0x7093e5a608865bn];
const CURVE_ORDER = Buffer.from("fffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141", "hex");

export const sha256 = bytes => createHash("sha256").update(bytes).digest();
export const utf8 = new TextDecoder("utf-8", { fatal: true });

export function scalar(bytes) {
  return bytes.length === 32 && bytes.some(byte => byte !== 0) && bytes.compare(CURVE_ORDER) < 0;
}

export function publicKey(bytes) {
  const compressed = bytes.length === 33 && [2, 3].includes(bytes[0]);
  const uncompressed = bytes.length === 65 && bytes[0] === 4;
  if (!compressed && !uncompressed) return false;
  try {
    ECDH.convertKey(bytes, "secp256k1");
    return true;
  } catch {
    return false;
  }
}

export function xOnly(bytes) {
  return bytes.length === 32 && publicKey(Buffer.concat([Buffer.of(2), bytes]));
}

export function base58(text) {
  if (!text.length || text.length > 256) return;
  let n = 0n;
  for (const character of text) {
    const index = BASE58.indexOf(character);
    if (index < 0) return;
    n = n * 58n + BigInt(index);
  }
  const hex = n.toString(16);
  const leading = text.match(/^1*/)[0].length;
  return Buffer.concat([Buffer.alloc(leading),
    n ? Buffer.from(hex.length % 2 ? "0" + hex : hex, "hex") : Buffer.alloc(0)]);
}

export function base58check(text) {
  if (text.length < 26 || text.length > 120) return;
  const bytes = base58(text);
  if (!bytes) return;
  if (bytes.length < 5) return;
  const data = bytes.subarray(0, -4);
  if (sha256(sha256(data)).subarray(0, 4).equals(bytes.subarray(-4))) return data;
}

export function bech(text, blech = false) {
  if (text.length < 8 || text.length > (blech ? 1000 : 8192)) return;
  if (text !== text.toLowerCase() && text !== text.toUpperCase()) return;
  const lower = text.toLowerCase();
  const split = lower.lastIndexOf("1");
  const hrp = lower.slice(0, split);
  const size = blech ? 12 : 6;
  if (split < 1 || lower.length <= split + size || !/^[!-~]+$/.test(hrp)) return;
  const groups = Array.from(lower.slice(split + 1), char => BECH_ALPHABET.indexOf(char));
  if (groups.includes(-1)) return;
  const high = Array.from(hrp, char => char.charCodeAt(0) >> 5);
  const low = Array.from(hrp, char => char.charCodeAt(0) & 31);
  const generators = blech ? BLECH_GENERATORS : BECH_GENERATORS;
  const shift = blech ? 55n : 25n;
  const mask = (1n << shift) - 1n;
  let checksum = 1n;
  for (const group of [...high, 0, ...low, ...groups]) {
    const top = Number(checksum >> shift);
    checksum = ((checksum & mask) << 5n) ^ BigInt(group);
    for (let bit = 0; bit < 5; bit++) {
      if (top & (1 << bit)) checksum ^= generators[bit];
    }
  }
  const modern = blech ? 0x455972a3350f7a1n : 0x2bc830a3n;
  if (checksum === 1n || checksum === modern) {
    return { hrp, groups: groups.slice(0, -size), modern: checksum === modern };
  }
}

export function bytesFromGroups(groups) {
  let accumulator = 0;
  let bits = 0;
  const bytes = [];
  for (const group of groups) {
    accumulator = ((accumulator & 255) << 5) | group;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((accumulator >> bits) & 255);
    }
  }
  if (bits >= 5 || ((accumulator & ((1 << bits) - 1)) !== 0)) return;
  return Buffer.from(bytes);
}

export function base64(text, alphabet = "either") {
  if (!/^[A-Za-z0-9_+/-]+={0,2}$/.test(text)) return;
  if (alphabet === "url" && /[+/]/.test(text)) return;
  if (/[-_]/.test(text) && /[+/]/.test(text)) return;
  const normalized = text.replaceAll("-", "+").replaceAll("_", "/");
  const data = Buffer.from(normalized, "base64");
  const canonical = data.toString("base64");
  if (normalized === canonical || normalized === canonical.replace(/=+$/, "")) return data;
}

export class BinaryReader {
  constructor(bytes) {
    this.bytes = bytes;
    this.offset = 0;
  }

  get done() {
    return this.offset === this.bytes.length;
  }

  take(length) {
    if (length < 0 || length > this.bytes.length - this.offset) throw new Error("Invalid binary length");
    const result = this.bytes.subarray(this.offset, this.offset + length);
    this.offset += length;
    return result;
  }

  unsigned(length) {
    let value = 0n;
    for (const byte of this.take(length)) value = (value << 8n) | BigInt(byte);
    return value;
  }

  bigSize() {
    const first = this.take(1)[0];
    if (first < 253) return BigInt(first);
    const value = this.unsigned(2 ** (first - 252));
    const minimum = [253n, 65536n, 4294967296n][first - 253];
    if (value < minimum) throw new Error("Noncanonical integer");
    return value;
  }

  size(value = this.bigSize()) {
    if (value > BigInt(this.bytes.length)) throw new Error("Invalid binary count");
    return Number(value);
  }

  field() {
    return this.take(this.size());
  }
}

export function readTlv(bytes) {
  const reader = new BinaryReader(bytes);
  const fields = new Map();
  let previous = -1n;
  while (!reader.done) {
    const type = reader.bigSize();
    if (type <= previous) throw new Error("Unordered TLV");
    previous = type;
    fields.set(type, reader.field());
  }
  return fields;
}
