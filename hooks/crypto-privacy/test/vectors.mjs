import { createECDH, createHash } from "node:crypto";

export const address = "1BoatSLRHtKNngkdXEeobR76b53LETtpyT";
export const testAddress = "mipcBbFg9gMiCh81Kj8tqqdgoZub1ZJRfn";
export const txid = "94d3ca90fe9a58765ab4ed63203bb83ba940bd78b70861c034150a87467033bd";
export const hexSecret = "00".repeat(31) + "01";
const key = createECDH("secp256k1");
key.setPrivateKey(Buffer.from(hexSecret, "hex"));
export const pubkey = key.getPublicKey("hex", "compressed");
export const uncompressed = key.getPublicKey("hex", "uncompressed");
export const xonly = pubkey.slice(2);
export const seed = "abandon ".repeat(11) + "about";
export const xpub = "xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8";
export const xprv = "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi";
export const npub = "npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64th6gkwsyjh6w6";
export const ncryptsec = "ncryptsec1qgg9947rlpvqu76pj5ecreduf9jxhselq2nae2kghhvd5g7dgjtcxfqtd67p9m0w57lspw8gsq6yphnm8623nsl8xn9j4jdzz84zm3frztj3z7s35vpzmqf6ksu8r89qk5z2zxfmu5gv8th8wclt0h4p";
export const cashuV4 = "cashuBo2FtcWh0dHBzOi8vbWludC50ZXN0YXVjc2F0YXSBomFpSAIlRqsKLe6fYXCBpGFhCGFzeEIwMjQwYzE4NmYzZTE5ZjZmOGNkMDBkYjgxYzUyNjZkNWM3NGRkY2E0OGZmODQ4ZWZkMGUzZTEyNWIyODQ2ZjMwZDlhY1gwoz3U3ibqlQBgrlxFvcQI1yqvUbqfTM3u5KBA3wZ8qHx5mkBv7IjCoyi3WykOJ_e2YnNpoWFrWCCTDIitnchTHBR4YtTvnAmBIA_x9RDAqeHAJNtyWh1Wxg";
export const invoice = "lnbc1pvjluezsp5zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zyg3zygspp5qqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqqqsyqcyq5rqwzqfqypqdpl2pkx2ctnv5sxxmmwwd5kgetjypeh2ursdae8g6twvus8g6rfwvs8qun0dfjkxaq9qrsgq357wnc5r2ueh7ck6q93dj32dlqnls087fxdwk8qakdyafkq3yap9us6v52vjjsrvywa6rt52cm9r9zqt8r2t7mlcwspyetp5h2tztugp9lfyql";
export const fedInvite = "fed11qgqpu8rhwden5te0vejkg6tdd9h8gepwd4cxcumxv4jzuen0duhsqqfqh6nl7sgk72caxfx8khtfnn8y436q3nhyrkev3qp8ugdhdllnh86qmp42pm";
export const barkAddress = "ark1pwh9vsmezqqpjy9akejayl2vvcse6he97rn40g84xrlvrlnhayuuyefrp9nse2yspqqjl5wpy";
// The regular and first labeled receiving address from the BIP352 vectors.
export const silentAddresses = [
  "sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjuexzk6murw56suy3e0rd2cgqvycxttddwsvgxe2usfpxumr70xc9pkqwv",
  "sp1qqgste7k9hx0qftg6qmwlkqtwuy6cycyavzmzj85c6qdfhjdpdjtdgqjex54dmqmmv6rw353tsuqhs99ydvadxzrsy9nuvk74epvee55drs734pqq",
];
export const liquidAddresses = [
  "2dxmEBXc2qMYcLSKiDBxdEePY3Ytixmnh4E",
  "CTEo6VKG8xbe7HnfVW9mQoWTgtgeRSPktwTLbELzGw5tV8Ngzu53EBiasFMQKVbWmKWWTAdN5AUf4M6Y",
  "ert1qwhh2n5qypypm0eufahm2pvj8raj9zq5c27cysu",
  "el1qq0umk3pez693jrrlxz9ndlkuwne93gdu9g83mhhzuyf46e3mdzfpva0w48gqgzgrklncnm0k5zeyw8my2ypfsmxh4xcjh2rse",
  "GqiQRsPEyJLAsEBFB5R34KHuqxDNkG3zur",
  "VJLDwMVWXg8RKq4mRe3YFNTAEykVN6V8x5MRUKKoC3nfRnbpnZeiG3jygMC6A4Gw967GY5EotJ4Rau2F",
  "ex1q7gkeyjut0mrxc3j0kjlt7rmcnvsh0gt45d3fud",
  "lq1qqf8er278e6nyvuwtgf39e6ewvdcnjupn9a86rzpx655y5lhkt0walu3djf9cklkxd3ryld97hu8h3xepw7sh2rlu7q45dcew5",
  "lq1pqgft7r4ytdenml0gaj67393sd3qkt3nxex0ut5dt3plhzwf6jaww5wpq7p3x4f75f5gch3gktgxxwu2rxm394tsw8dchxedsc6r53w75375l4kfvf08y",
  "tex1qew0l0emv7449u7hqgc8utzdzryhse79yh5jp9a",
  "tlq1qqgft7r4ytdenml0gaj67393sd3qkt3nxex0ut5dt3plhzwf6jaww4jul7lnkeat2teawq3s0cky6yxf0pnu2gq8g2kuxfj8ft",
];

export function base58check(payload) {
  const hash = bytes => createHash("sha256").update(bytes).digest();
  const bytes = Buffer.concat([payload, hash(hash(payload)).subarray(0, 4)]);
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = BigInt("0x" + bytes.toString("hex"));
  let result = "";
  while (n) {
    result = alphabet[Number(n % 58n)] + result;
    n /= 58n;
  }
  for (const byte of bytes) {
    if (byte) break;
    result = "1" + result;
  }
  return result;
}

export function bech32(hrp, bytes, { version, modern = false } = {}) {
  const alphabet = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const binary = Array.from(bytes, byte => byte.toString(2).padStart(8, "0")).join("");
  const words = binary.match(/.{1,5}/g).map(group => Number.parseInt(group.padEnd(5, "0"), 2));
  if (version !== undefined) words.unshift(version);
  return checksummedWords(hrp, words.map(word => alphabet[word]).join(""), modern);
}

export function checksummedWords(hrp, encoded, modern = false) {
  const alphabet = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";
  const generators = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
  const words = Array.from(encoded, char => alphabet.indexOf(char));
  const ascii = Array.from(hrp, char => char.charCodeAt(0));
  let check = 1;
  for (const word of [...ascii.map(c => c >> 5), 0, ...ascii.map(c => c & 31), ...words, 0, 0, 0, 0, 0, 0]) {
    const top = check >> 25;
    check = ((check & 0x1ffffff) << 5) ^ word;
    for (const [index, generator] of generators.entries()) if ((top >> index) & 1) check ^= generator;
  }
  check ^= modern ? 0x2bc830a3 : 1;
  const checksum = Array.from({ length: 6 }, (_, index) => (check >> (25 - 5 * index)) & 31);
  return hrp + "1" + [...words, ...checksum].map(word => alphabet[word]).join("");
}

export function fedBase32(bytes) {
  const alphabet = "0123456789abcdefghijklmnopqrstuv";
  const bitstream = Array.from(bytes, byte => byte.toString(2).padStart(8, "0").split("").reverse().join("")).join("");
  return "fedimint" + bitstream.match(/.{1,5}/g).map(bits => alphabet[Number.parseInt([...bits].reverse().join(""), 2)]).join("");
}

const ecashSignature = Buffer.from("a5dd3ebacad1bc48bd8718eed5a8da1d68f91323bef2848ac4fa2e6f8eed710f3178fd4aef047cc234e6b1127086f33c", "hex");
const field = (variant, bytes) => Buffer.concat([Buffer.of(variant, bytes.length), bytes]);
export const fedV1 = Buffer.concat([Buffer.of(2), field(1, Buffer.alloc(4, 0x21)),
  field(0, Buffer.concat([Buffer.of(1, 0xfd, 3, 0xe8, 1), ecashSignature, Buffer.from(hexSecret, "hex")]))]);
export const fedV2 = Buffer.concat([Buffer.of(2), field(0, Buffer.alloc(32, 0x21)),
  field(1, Buffer.concat([Buffer.of(10), Buffer.from(hexSecret, "hex"), ecashSignature]))]);
