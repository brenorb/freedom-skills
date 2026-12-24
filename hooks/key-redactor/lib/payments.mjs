import { BECH_ALPHABET, bytesFromGroups, publicKey, readTlv, sha256, utf8 } from "./encoding.mjs";

const BOLT12_START = /(?<![A-Za-z0-9_])ln[oirp]1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+(?:\+\s*[qpzry9x8gf2tvdw0s3jn54khce6mua7l]+)*(?![A-Za-z0-9_+])/gi;
const ALIAS = /(?<![\p{L}\p{M}\p{N}._%+@-])₿?[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}._+-]{0,62}[\p{L}\p{M}\p{N}_+-])?@(?:[\p{L}\p{N}](?:[\p{L}\p{M}\p{N}-]{0,61}[\p{L}\p{M}\p{N}])?\.)+\p{L}(?:[\p{L}\p{M}\p{N}-]{0,61}[\p{L}\p{M}\p{N}])?(?![\p{L}\p{M}\p{N}_@-])/gu;
const LNURL_SCHEME = /^(?:lnurlp|lnurlw|lnurlc|keyauth):\/\//i;
const RAW_LNURL = /(?<![A-Za-z0-9_])(?:lnurlp|lnurlw|lnurlc|keyauth):\/\/[^\s"'<>]+/gi;
const ENCODED_WORD = /(?<![A-Za-z0-9_%.@+-])[A-Za-z0-9_%.@+-]*%[0-9a-f]{2}[A-Za-z0-9_%.@+-]*(?![A-Za-z0-9_%.@+-])/gi;
const PAYMENT_URI = /(?<![A-Za-z0-9_])(?:bitcoin|liquidnetwork|liquidtestnet|liquidregtest):[^\s"'<>]+/gi;
const PAYMENT_SCHEME = /^(?:bitcoin|liquidnetwork|liquidtestnet|liquidregtest):/i;
const URI_PAYMENT_FIELD = /^(?:sp|pay|payt|lno|lightning|lnurl|ark|tark|spark|sparkt|bc|tb|bcrt|ex|tex|ert|lq|tlq|el)$/i;

function validLink(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) && url.hostname.length > 0 && !/\s/.test(value);
  } catch {
    return false;
  }
}

export function isLnurl(bytes) {
  try {
    return validLink(utf8.decode(bytes));
  } catch {
    return false;
  }
}

function rawLnurl(value) {
  return LNURL_SCHEME.test(value) && validLink(value.replace(LNURL_SCHEME, "https://"));
}

function bolt12(value) {
  if (value.length > 65536 || (value !== value.toLowerCase() && value !== value.toUpperCase())) return false;
  const encoded = value.toLowerCase().slice(4).replace(/\+\s*/g, "");
  const groups = Array.from(encoded, character => BECH_ALPHABET.indexOf(character));
  if (!groups.length || groups.includes(-1)) return false;
  const bytes = bytesFromGroups(groups);
  if (!bytes) return false;
  try {
    const fields = readTlv(bytes);
    const kind = value.slice(0, 3).toLowerCase();
    const point = type => fields.has(type) && publicKey(fields.get(type)) && fields.get(type).length === 33;
    const sized = (type, size) => fields.get(type)?.length === size;
    switch (kind) {
      case "lno":
        return (point(22n) || (fields.get(16n)?.length ?? 0) >= 78)
          && [...fields.keys()].every(type => (type >= 1n && type <= 79n)
            || (type >= 1000000000n && type <= 1999999999n));
      case "lnr":
        return fields.has(0n) && point(88n) && (!fields.has(240n) || sized(240n, 64));
      case "lni":
        return point(176n) && sized(168n, 32) && fields.has(164n) && fields.has(170n) && sized(240n, 64);
      case "lnp": {
        const preimage = fields.get(1001n);
        return point(88n) && point(176n) && sized(168n, 32) && sized(240n, 64) && sized(241n, 64)
          && preimage?.length === 32 && sha256(preimage).equals(fields.get(168n));
      }
      default:
        return false;
    }
  } catch {
    return false;
  }
}

function isolatedToken(text, match) {
  const next = text[match.index + match[0].length];
  if ((match.index === 0 && next === undefined) || next === "'" || next === '"') return match[0];
  return match[0].replace(/[),.;\]}]+$/, "");
}

function isPaymentAlias(value) {
  const aliases = [...value.matchAll(ALIAS)];
  return aliases.length === 1 && aliases[0][0] === value;
}

function* uriDestinations(value) {
  const colon = value.indexOf(":");
  const marker = value.indexOf("?");
  yield { value: value.slice(colon + 1, marker < 0 ? undefined : marker), offset: colon + 1 };
  if (marker < 0) return;
  for (const pair of value.slice(marker + 1).matchAll(/(?:^|&)([^&=]+)=([^&]*)/g)) {
    if (URI_PAYMENT_FIELD.test(pair[1].replace(/^req-/i, ""))) {
      yield { value: pair[2], offset: marker + 1 + pair.index + pair[0].length - pair[2].length };
    }
  }
}

export function findPayments(text, add, isChecksummedPayment) {
  const knownDestination = value => isChecksummedPayment(value) || isPaymentAlias(value) || rawLnurl(value)
    || (/^ln[oirp]1/i.test(value) && bolt12(value));
  for (const match of text.matchAll(ALIAS)) {
    // In "CPRV_…_END@db.example.com" the name is already masked.
    if (!/CPRV_[a-f0-9]{32}_END/.test(match[0])) add(match.index, match.index + match[0].length, "public");
  }
  for (const match of text.matchAll(BOLT12_START)) {
    if (bolt12(match[0])) add(match.index, match.index + match[0].length, /^lno1/i.test(match[0]) ? "public" : "hidden");
  }
  for (const match of text.matchAll(RAW_LNURL)) {
    const value = isolatedToken(text, match);
    if (rawLnurl(value)) add(match.index, match.index + value.length);
  }

  function maskEncoded(value, start) {
    if (!value.includes("%") || value.length > 65536) return;
    let decoded;
    try {
      decoded = decodeURIComponent(value);
    } catch {
      return;
    }
    const kind = isChecksummedPayment(decoded);
    if (kind || isPaymentAlias(decoded)) {
      add(start, start + value.length, kind || "public");
    } else if (knownDestination(decoded)
      || (PAYMENT_SCHEME.test(decoded) && Array.from(uriDestinations(decoded)).some(candidate => knownDestination(candidate.value)))) {
      // An opaque URI can carry credentials alongside a public destination.
      add(start, start + value.length);
    }
  }

  for (const match of text.matchAll(ENCODED_WORD)) maskEncoded(isolatedToken(text, match), match.index);
  for (const match of text.matchAll(PAYMENT_URI)) {
    for (const candidate of uriDestinations(isolatedToken(text, match))) {
      maskEncoded(candidate.value, match.index + candidate.offset);
    }
  }
}
