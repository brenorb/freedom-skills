import { findMnemonics } from "./bip39.mjs";
import { base58check, base64, bech, bytesFromGroups, publicKey, scalar, xOnly } from "./encoding.mjs";
import { EXTENSION_HRPS, findArkNotes, isArkNote, isExtensionAddress } from "./bitcoin-extensions.mjs";
import { findCredentials } from "./credentials.mjs";
import { cashuToken, fedimintBase32, fedimintInvite, fedimintNotes } from "./ecash.mjs";
import { findPayments, isLnurl } from "./payments.mjs";
import { NAMED, PROVEN, WEAK } from "./strength.mjs";

const PUBLIC_HD = new Set(["0488b21e", "043587cf", "049d7cb2", "04b24746", "0295b43f",
  "02aa7ed3", "044a5262", "045f1cf6", "024289ef", "02575483"]);
const PRIVATE_HD = new Set(["0488ade4", "04358394", "049d7878", "04b2430c", "0295b005",
  "02aa7a99", "044a4e28", "045f18bc", "024285b5", "02575048"]);
const ADDRESS_PREFIXES = new Set([0, 5, 111, 196, 57, 39, 36, 19, 235, 75]);
const CONFIDENTIAL_PREFIXES = new Map([[12, [57, 39]], [23, [36, 19]], [4, [235, 75]]]);
const WIF_PREFIXES = new Set([128, 239]);
const WITNESS_HRPS = new Set(["bc", "tb", "bcrt", "ex", "tex", "ert"]);
const CONFIDENTIAL_HRPS = new Set(["lq", "tlq", "el"]);
const KEY_FIELD = /^(?:txids?|wtxids?|transactionids?|prevtxids?|outpoint|blockhash|assetids?|assetblinder|valueblinder|commitmentnonce|paymenthash|paymentpreimage|preimage|pubkeys?|publickeys?|privkeys?|privatekeys?|secretkeys?|spendkeys?|blindingkeys?|masterblindingkey|blindingprivatekey|blindingpubkey|spendprivatekey|scanprivatekey|nostrpubkey|nostrsecret|rootsecret|eventids?|keysetid|federationid|operationid)$/i;
// Only affirmative public evidence allows recovery in watch-only mode.
const PUBLIC_HEX_FIELD = /^(?:txids?|wtxids?|transactionids?|prevtxids?|outpoint|blockhash|assetids?|paymenthash|pubkeys?|publickeys?|blindingpubkey|nostrpubkey|eventids?|keysetid|federationid|operationid)$/i;
const PUBLIC_HEX_LABEL = /^(?:txid|wtxid|(?:previous[ _-]?)?transaction|prev|public|pubkey|blinding[ _-]?public|block|asset[ _-]?id|event|federation|operation|payment[ _-]?hash|\/)/i;
const FINGERPRINT_FIELD = /^(?:masterfingerprint|fingerprint)$/i;
const SECRET_FIELD = /^(?:mnemonic(?:words|phrase|passphrase)?|seedphrase|recoveryphrase|walletseed|rootsecret|blindingprivatekey|masterblindingkey|spendprivatekey|scanprivatekey|fedimintsecret|fedimintapisecret)$/i;
const LABELED_HEX = /(?:\b(?:txids?|wtxids?|(?:previous[ _-]?)?transaction[ _-]?id|prev[ _-]?txid|public[ _-]?key|pubkey|private[ _-]?key|privkey|secret[ _-]?key|spend[ _-]?key|(?:master[ _-]?)?blinding[ _-]?(?:(?:private|public)[ _-]?)?key|(?:asset|value)[ _-]?blinder|block[ _-]?hash|asset[ _-]?id|event[ _-]?id|federation[ _-]?id|operation[ _-]?id|payment[ _-]?(?:hash|preimage)|preimage)["']?(?:\s*[:=]\s*|\s+)|\/(?:tx|transaction|block|asset)\/)["']?(?:0x)?([a-f0-9]{64})(?![\da-z_])/gi;
const OUTPOINT = /(?<![A-Za-z0-9_])[a-f0-9]{64}(?=:\d{1,10}(?![A-Za-z0-9_]))/gi;
const HEX_32 = /(?<![A-Za-z0-9_])(?:0x)?([a-f0-9]{64})(?![A-Za-z0-9_])/gi;
const BASE_HRPS = ["bcrt", "bc", "tb", "ex", "tex", "ert", "lq", "tlq", "el", "tsp",
  "npub", "nsec", "nprofile", "nevent", "naddr", "nrelay", "ncryptsec", "note", "fed1", "lnurl", "pay", "payt",
  ...EXTENSION_HRPS];
const checkedPattern = hrps => new RegExp("(?<![A-Za-z0-9_])(?:(?:" + hrps.join("|")
  + "|ln(?:bcrt|tbsb|tbs|bc|tb|sb)[0-9]*[munp]?)1[a-z0-9]+|[a-z0-9]{26,120})(?![A-Za-z0-9_])", "gi");
const CHECKSUMMED = checkedPattern(BASE_HRPS);
const DEFAULT_ADDRESSES = {
  addresses: ADDRESS_PREFIXES, confidentialVersions: CONFIDENTIAL_PREFIXES, wif: WIF_PREFIXES,
  witnessHrps: WITNESS_HRPS, confidentialHrps: CONFIDENTIAL_HRPS, pattern: CHECKSUMMED,
};
const BLOB = /(?<![A-Za-z0-9_])(?:cashu[AB][A-Za-z0-9_-]+={0,2}|[fF][eE][dD][iI][mM][iI][nN][tT][0-9a-vA-V]{8,}|(?:cHNidP|cHNldP)[A-Za-z0-9_+/-]+={0,2}|[A-Za-z0-9_+/-]{115,}={0,2})(?![A-Za-z0-9_=])/g;
const DESCRIPTOR = /(?<![A-Za-z0-9_])(?:pk|pkh|wpkh|sh|wsh|combo|multi|sortedmulti|multi_a|sortedmulti_a|addr|raw|tr|rawtr|sp|ct|elpk|elpkh|elwpkh|elsh|elwsh|eltr|elraw|eladdr|elcombo|elrawtr)\(/g;
const DESCRIPTOR_HASH = /\b(?:sha256|hash256|ripemd160|hash160|raw|elraw|slip77)\(([a-f0-9]+)\)/gi;

// In a schema, a word or small number under a name such as "seed" is an option.
export const PLAIN_WORD = /^(?:[a-z_-]{1,12}|\d{1,6})$/i;
const TYPE_WORD = /^(?:string|integer|number|boolean|object|array|null|bytes|uint\d*|int\d*)$/i;

// Treat a structured credential field as sensitive before parsing any JSON
// nested in it, even if its value also looks like a public identifier.
export function credentialField(field) {
  const name = field.replace(/[_ -]/g, "");
  return SECRET_FIELD.test(name)
    || /^(?:seed|privatekeys?|privkeys?|secretkeys?|nostrsecret|preimage|paymentpreimage|assetblinder|valueblinder|commitmentnonce)$/i.test(name);
}

export function addressProfile(networks = []) {
  if (!Array.isArray(networks)) throw new Error("Expected a list of custom Elements networks");
  if (!networks.length) return DEFAULT_ADDRESSES;
  const addresses = new Set(ADDRESS_PREFIXES);
  const wif = new Set(WIF_PREFIXES);
  const confidentialVersions = new Map(CONFIDENTIAL_PREFIXES);
  const witnessHrps = new Set(WITNESS_HRPS);
  const confidentialHrps = new Set(CONFIDENTIAL_HRPS);
  for (const network of networks) {
    if (!network || typeof network !== "object" || Array.isArray(network)
      || !Object.keys(network).length
      || Object.keys(network).some(key => !["witnessHrp", "confidentialHrp", "pubkeyVersion",
        "scriptVersion", "confidentialVersion", "secretVersion"].includes(key))) {
      throw new Error("Invalid custom Elements network");
    }
    const { witnessHrp, confidentialHrp, pubkeyVersion, scriptVersion, confidentialVersion, secretVersion } = network;
    for (const [hrp, hrps] of [[witnessHrp, witnessHrps], [confidentialHrp, confidentialHrps]]) {
      if (hrp === undefined) continue;
      if (typeof hrp !== "string" || !/^[a-z][a-z0-9-]{0,30}$/.test(hrp)) throw new Error("Invalid custom Elements HRP");
      hrps.add(hrp);
    }
    for (const version of [pubkeyVersion, scriptVersion, confidentialVersion, secretVersion]) {
      if (version !== undefined && (!Number.isInteger(version) || version < 0 || version > 255)) {
        throw new Error("Invalid custom Elements Base58 version");
      }
    }
    const clearVersions = [pubkeyVersion, scriptVersion].filter(version => version !== undefined);
    for (const version of clearVersions) addresses.add(version);
    if (secretVersion !== undefined) wif.add(secretVersion);
    if (confidentialVersion !== undefined) {
      if (!clearVersions.length) throw new Error("Expected an inner version for confidential Elements addresses");
      confidentialVersions.set(confidentialVersion,
        [...(confidentialVersions.get(confidentialVersion) ?? []), ...clearVersions]);
    }
  }
  const pattern = checkedPattern([...new Set([...BASE_HRPS, ...witnessHrps, ...confidentialHrps])]);
  return { addresses, confidentialVersions, wif, witnessHrps, confidentialHrps, pattern };
}

function base58Kind(token, profile) {
  const data = base58check(token);
  if (!data) return false;
  const version = data[0];
  if (version === 0x47 && data.length === 81) {
    return [1, 2].includes(data[1]) && publicKey(data.subarray(3, 36)) && "public";
  }
  if (data.length === 21) return profile.addresses.has(version) && "public";
  if (data.length === 55) return profile.confidentialVersions.get(version)?.includes(data[1])
    && publicKey(data.subarray(2, 35)) && "public";
  if ([33, 34].includes(data.length) && profile.wif.has(version)) {
    return scalar(data.subarray(1, 33)) && (data.length === 33 || data[33] === 1) && "hidden";
  }
  if (data.length !== 78 || (data[4] === 0 && data.subarray(5, 13).some(byte => byte !== 0))) return false;
  const prefix = data.subarray(0, 4).toString("hex");
  if (PUBLIC_HD.has(prefix)) return publicKey(data.subarray(45)) && "public";
  return PRIVATE_HD.has(prefix) && data[45] === 0 && scalar(data.subarray(46)) && "hidden";
}

function witness(token, groups, modern, confidential) {
  if (!confidential && token.length > 90) return false;
  const version = groups[0];
  if (version > 16 || modern !== (version !== 0)) return false;
  let program = bytesFromGroups(groups.slice(1));
  if (!program) return false;
  if (confidential) {
    if (!publicKey(program.subarray(0, 33))) return false;
    program = program.subarray(33);
  }
  return version === 0 ? [20, 32].includes(program.length)
    : program.length >= 2 && program.length <= 40;
}

function nip19(hrp, bytes) {
  if (hrp === "npub") return xOnly(bytes);
  if (hrp === "nsec") return scalar(bytes);
  if (hrp === "note") return bytes.length === 32;
  if (hrp === "ncryptsec") return bytes.length === 91 && bytes[0] === 2 && bytes[42] <= 2;
  if (!["nprofile", "nevent", "naddr", "nrelay"].includes(hrp)) return false;
  const required = new Map();
  let index = 0;
  while (index < bytes.length) {
    const type = bytes[index++];
    const length = bytes[index++];
    if (length === undefined || index + length > bytes.length || (type !== 1 && required.has(type))) return false;
    if (type !== 1) required.set(type, bytes.subarray(index, index + length));
    index += length;
  }
  const special = required.get(0);
  if (!special) return false;
  if (hrp === "naddr") return !!required.get(2) && xOnly(required.get(2)) && required.get(3)?.length === 4;
  if (hrp === "nprofile") return xOnly(special);
  if (hrp === "nevent") return special.length === 32;
  return /^[!-~]+$/.test(special.toString("latin1"));
}

function invoice(groups) {
  // Seven timestamp groups, tagged fields, then a 65-byte compact signature.
  const end = groups.length - 104;
  let offset = 7;
  let paymentHash = false;
  while (offset + 3 <= end) {
    const tag = groups[offset];
    const length = (groups[offset + 1] << 5) | groups[offset + 2];
    if (tag === 1 && length === 52) paymentHash = bytesFromGroups(groups.slice(offset + 3, offset + 55))?.length === 32;
    offset += 3 + length;
  }
  return paymentHash && offset === end && groups.at(-1) <= 3;
}

function checksummed(token, profile) {
  const lower = token.toLowerCase();
  const hrp = lower.slice(0, lower.lastIndexOf("1"));
  if (profile.confidentialHrps.has(hrp)) {
    const confidential = bech(token, true);
    if (confidential && witness(token, confidential.groups, confidential.modern, true)) return "public";
  }
  const decoded = bech(token);
  if (decoded) {
    const { groups, modern } = decoded;
    if (profile.witnessHrps.has(hrp) && witness(token, groups, modern, false)) return "public";
    if (isExtensionAddress(token, decoded)) return "public";
    if (["sp", "tsp"].includes(hrp)) {
      const version = groups[0];
      if (!modern || token.length > 1023 || version >= 31) return false;
      const keys = bytesFromGroups(groups.slice(1));
      if (!keys || keys.length < 66 || (version === 0 && keys.length !== 66)) return false;
      return publicKey(keys.subarray(0, 33)) && publicKey(keys.subarray(33, 66)) && "public";
    }
    if (/^ln(?:bcrt|tbsb|tbs|bc|tb|sb)(?:[1-9]\d*[munp]?)?$/.test(hrp)) return !modern && invoice(groups) && "public";
    const bytes = bytesFromGroups(groups);
    if (bytes) {
      if (hrp === "fed1") return modern && fedimintInvite(bytes) && "hidden";
      if (hrp === "lnurl") return !modern && isLnurl(bytes) && "hidden";
      if (hrp === "pay" || hrp === "payt") {
        return modern && bytes.length === 35 && bytes.readUInt16BE() !== 0 && publicKey(bytes.subarray(2)) && "public";
      }
      if (!modern && nip19(hrp, bytes)) {
        return ["npub", "note"].includes(hrp) ? "public" : "hidden";
      }
    }
  }
  return base58Kind(token, profile);
}

function blob(token) {
  if (/^cashu[AB]/.test(token) && cashuToken(token)) return true;
  let bytes;
  if (/^fedimint/i.test(token)) {
    bytes = fedimintBase32(token);
    if (bytes && (fedimintInvite(bytes) || fedimintNotes(bytes))) return true;
  }
  bytes = base64(token);
  if (!bytes) return false;
  if (bytes.length >= 6 && bytes[4] === 255 && /^(psbt|pset)$/.test(bytes.toString("ascii", 0, 4))) return true;
  return fedimintNotes(bytes);
}

function descriptorSpans(text, add) {
  let scannedTo = 0;
  for (const match of text.matchAll(DESCRIPTOR)) {
    if (match.index < scannedTo) continue;
    const start = match.index;
    const open = start + match[0].length;
    let depth = 1;
    let end = open;
    // Keep terms and path topology visible. Scan recognized leaf forms inside it.
    for (; end < text.length && end < start + 16384; end++) {
      const char = text[end];
      if (char === "(") depth++;
      if (char === ")" && --depth === 0) break;
      if (/\s/.test(char)) break;
    }
    scannedTo = Math.max(end, open);
    const body = text.slice(open, end);
    for (const leaf of body.matchAll(/\[([a-f0-9]{8})(?=\/|\])/gi)) {
      const from = open + leaf.index + 1;
      add(from, from + 8, "public");
    }
    for (const leaf of body.matchAll(HEX_32)) {
      const from = open + leaf.index + leaf[0].length - 64;
      add(from, from + 64);
    }
    for (const leaf of text.slice(start, end + 1).matchAll(DESCRIPTOR_HASH)) {
      const value = leaf[1];
      const from = start + leaf.index + leaf[0].length - value.length - 1;
      if (value.length % 2 === 0) add(from, from + value.length);
    }
    const checksum = depth === 0 && /^#([a-z0-9]{8})(?![a-z0-9])/i.exec(text.slice(end + 1, end + 12));
    if (checksum) add(end + 2, end + 10, "public");
  }
}

export function discover(text, { field = "", force = false, mask32 = false, known = () => false,
  addresses = DEFAULT_ADDRESSES, credentials = true } = {}) {
  const spans = [];
  const add = (start, end, policy = "hidden", strength = PROVEN) => spans.push({ start, end, policy, strength });
  const normalized = field.replace(/[_ -]/g, "");
  if (text && (force || SECRET_FIELD.test(normalized))) {
    // A type such as "integer" can sit under a "seed" key of a schema.
    add(0, text.length, "hidden", TYPE_WORD.test(text) || text.length < 8 && PLAIN_WORD.test(text) ? WEAK : PLAIN_WORD.test(text) ? NAMED : PROVEN);
    return spans;
  }
  // Seeing a value again is no new evidence about it.
  if (known(text)) add(0, text.length, "unspecified", WEAK);
  if (FINGERPRINT_FIELD.test(normalized) && /^[a-f0-9]{8}$/i.test(text)) add(0, text.length, "public");
  for (const match of text.matchAll(HEX_32)) {
    if (mask32 || KEY_FIELD.test(normalized) || known(match[1])) {
      const from = match.index + match[0].length - 64;
      const policy = PUBLIC_HEX_FIELD.test(normalized) ? "public" : KEY_FIELD.test(normalized) ? "hidden" : "unspecified";
      add(from, from + 64, policy);
    }
  }
  for (const match of text.matchAll(OUTPOINT)) add(match.index, match.index + match[0].length, "public");
  for (const match of text.matchAll(LABELED_HEX)) {
    const from = match.index + match[0].length - 64;
    add(from, from + 64, PUBLIC_HEX_LABEL.test(match[0]) ? "public" : "hidden");
  }
  for (const match of text.matchAll(addresses.pattern)) {
    const token = match[0];
    const bytes = /^(?:0[23][0-9a-f]{64}|04[0-9a-f]{128})$/i.test(token) && Buffer.from(token, "hex");
    const kind = bytes && publicKey(bytes) ? "public" : checksummed(token, addresses);
    if (kind) add(match.index, match.index + token.length, kind);
  }
  // Uncompressed SEC keys are longer than the generic Base58 candidate.
  for (const match of text.matchAll(/(?<![A-Za-z0-9_])04[a-f0-9]{128}(?![A-Za-z0-9_])/gi)) {
    if (publicKey(Buffer.from(match[0], "hex"))) add(match.index, match.index + match[0].length, "public");
  }
  for (const match of text.matchAll(BLOB)) {
    if (blob(match[0])) add(match.index, match.index + match[0].length);
  }
  for (const match of text.matchAll(/nostr\+walletconnect:\/\/[a-f0-9]{64}\?[^\s"'<>]+/gi)) {
    // Keep the original URI intact for tools, including relay and optional metadata.
    const token = match[0].replace(/[),.;\]}]+$/, "");
    try {
      const uri = new URL(token);
      if (xOnly(Buffer.from(uri.hostname, "hex")) && uri.searchParams.has("relay")
        && /^(?:[a-f0-9]{64})$/i.test(uri.searchParams.get("secret") ?? "")
        && scalar(Buffer.from(uri.searchParams.get("secret"), "hex"))) add(match.index, match.index + token.length);
    } catch {
      // An incomplete URI does not establish a wallet connection value.
    }
  }
  descriptorSpans(text, add);
  findPayments(text, add, token => checksummed(token, addresses) || (isArkNote(token) && "hidden"));
  findArkNotes(text, add);
  findMnemonics(text, add);
  if (credentials) findCredentials(text, field, spans, add, { literal: credentials === "literal" });
  return spans;
}
