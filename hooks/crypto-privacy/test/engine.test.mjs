import assert from "node:assert/strict";
import { test } from "node:test";
import { PrivacySession, parseJson } from "../lib/session.mjs";
import {
  address, testAddress, txid, hexSecret, pubkey, uncompressed, xonly, seed, xpub, xprv, npub, ncryptsec,
  cashuV4, invoice, fedInvite, fedBase32, fedV1, fedV2, liquidAddresses, silentAddresses, base58check,
  bech32, checksummedWords,
} from "./vectors.mjs";

const marker = /^CPRV_[a-f0-9]{32}_END$/;
const filter = options => new PrivacySession({ mode: "filter", ...options });
const wrongChecksum = input => input.slice(0, -1) + (input.endsWith("q") ? "p" : "q");
const toBytes = hex => Buffer.from(hex, "hex");
const wif = base58check(Buffer.from("80" + hexSecret + "01", "hex"));

function wholeValues(values, session = filter()) {
  for (const value of values) {
    const token = session.redact(value);
    assert.match(token, marker);
    assert.equal(session.restore(token), value);
  }
}

test("Bitcoin addresses, WIF, SEC keys, BIP32 and SLIP-132 keys round trip", () => {
  const witness = [
    bech32("bc", Buffer.alloc(20, 10), { version: 0 }),
    bech32("tb", Buffer.alloc(32, 11), { version: 0 }),
    bech32("bcrt", Buffer.alloc(32, 12), { version: 1, modern: true }),
  ];
  const hdBody = "00".repeat(9) + "42".repeat(32);
  const versions = [["043587cf", "04358394"], ["049d7cb2", "049d7878"], ["04b24746", "04b2430c"],
    ["0295b43f", "0295b005"], ["02aa7ed3", "02aa7a99"], ["044a5262", "044a4e28"], ["045f1cf6", "045f18bc"],
    ["024289ef", "024285b5"], ["02575483", "02575048"]];
  const hdKeys = versions.flatMap(([pub, prv]) => [base58check(toBytes(pub + hdBody + pubkey)),
    base58check(toBytes(prv + hdBody + "00" + hexSecret))]);
  wholeValues([address, testAddress, "3J98t1WpEZ73CNmQviecrnyiWrnqRhWNLy", wif,
    base58check(toBytes("80" + hexSecret)), base58check(toBytes("ef" + hexSecret + "01")),
    pubkey, uncompressed, xpub, xprv, ...hdKeys, ...witness, witness[0].toUpperCase()]);
});

test("BIP352 Silent Payments covers published mainnet and labeled addresses, testnets and URI values", () => {
  const keys = toBytes(pubkey + pubkey);
  const extension = Buffer.concat([keys, Buffer.of(42, 128)]);
  const testnet = checksummedWords("tsp", silentAddresses[0].slice(3, -6), true);
  const v1 = bech32("sp", extension, { version: 1, modern: true });
  const v30 = bech32("tsp", keys, { version: 30, modern: true });
  wholeValues([...silentAddresses, silentAddresses[0].toUpperCase(), testnet, v1, v30]);
  const session = filter();
  const uri = "bitcoin:" + address + "?sp=" + silentAddresses[1] + "&amount=0.001";
  const filtered = session.redact(uri);
  assert.equal(filtered, "bitcoin:" + session.redact(address) + "?sp=" + session.redact(silentAddresses[1]) + "&amount=0.001");
  assert.equal(session.restore(filtered), uri);
  const invalid = [
    bech32("sp", extension, { version: 0, modern: true }),
    bech32("sp", keys, { version: 31, modern: true }),
    bech32("sp", keys.subarray(0, 65), { version: 1, modern: true }),
    bech32("sp", Buffer.concat([keys.subarray(0, 33), Buffer.alloc(33)]), { version: 1, modern: true }),
    bech32("sp", keys, { version: 0 }),
    wrongChecksum(silentAddresses[0]),
  ];
  assert.deepEqual(session.redact(invalid), invalid);
});

test("Lightning invoice and PSBT/PSET envelopes are treated as opaque values", () => {
  const psbt = Buffer.from("70736274ff0101ff00", "hex").toString("base64");
  const pset = Buffer.from("70736574ff0101ff00", "hex").toString("base64");
  // Change the HRP and checksum of the published test invoice. This tests
  // BOLT11 framing and Signet recognition, without a fresh signature.
  const signet = checksummedWords("lntbs", invoice.slice(5, -6));
  wholeValues([invoice, signet, psbt, pset]);
  const session = filter();
  assert.equal(session.redact(wrongChecksum(invoice)), wrongChecksum(invoice));
  assert.equal(session.redact("cHNidP4FAAA"), "cHNidP4FAAA");
});

test("descriptor keeps paths, script tree and multisig threshold, and restores exact input", () => {
  const session = filter();
  const fingerprint = "d34db33f";
  const blind = "10".repeat(32);
  const descriptor = "wsh(sortedmulti(2,[" + fingerprint + "/48'/0h/1H]" + xpub
    + "/<0;1>/*," + xprv + "/1h/*'," + wif + "))#38xegmys";
  const taproot = "tr(" + xonly + ",{multi_a(1," + xonly + "," + pubkey + "),and_v(v:pk("
    + xpub + "/0/*),sha256(" + txid + "))})";
  const liquid = "ct(slip77(" + blind + "),elwpkh(" + pubkey + "))#abcd1234";
  const liquidSingle = "ct(" + hexSecret + ",elwpkh(" + pubkey + "))";
  const publicScript = "raw(00148888888888888888888888888888888888888888)";
  const result = session.redact({ descriptor, taproot, liquid, liquidSingle, publicScript, origin: fingerprint });
  for (const original of [xpub, xprv, wif, pubkey, xonly, txid, blind, fingerprint, "38xegmys",
    hexSecret, "abcd1234", "00148888888888888888888888888888888888888888"]) {
    assert.ok(!JSON.stringify(result).includes(original));
  }
  assert.match(result.descriptor, /sortedmulti\(2,\[CPRV_.+\/48'\/0h\/1H\]CPRV_.+\/<0;1>\/\*/);
  assert.match(result.taproot, /^tr\(CPRV_.+,\{multi_a\(1,/);
  assert.equal(result.taproot.match(/CPRV_[a-f0-9]{32}_END/g)[2], session.redact(pubkey));
  assert.deepEqual(session.restore(result), { descriptor, taproot, liquid, liquidSingle, publicScript, origin: fingerprint });
});

test("Elements Base58, Bech32, Blech32 and Blech32m validate against upstream vectors", () => {
  wholeValues(liquidAddresses);
  const session = filter();
  for (const value of liquidAddresses) assert.equal(session.redact(wrongChecksum(value)), wrongChecksum(value));
  const fields = { master_blinding_key: hexSecret, asset_blinder: "11".repeat(32),
    value_blinder: "22".repeat(32), asset_id: txid, confidential_address: liquidAddresses[7] };
  assert.ok(Object.values(session.redact(fields)).every(value => marker.test(value)));
  assert.deepEqual(session.restore(session.redact(fields)), fields);
});

test("Nostr key types, event id, shareable TLV, encrypted backup and NWC", () => {
  const ownNsec = bech32("nsec", toBytes(hexSecret));
  const profile = bech32("nprofile", Buffer.concat([Buffer.of(0, 32), toBytes(xonly)]));
  const event = bech32("nevent", Buffer.concat([Buffer.of(0, 32), toBytes(txid)]));
  const coordinate = bech32("naddr", Buffer.concat([Buffer.of(0, 0, 2, 32), toBytes(xonly), Buffer.of(3, 4, 0, 0, 0, 1)]));
  const relay = bech32("nrelay", Buffer.concat([Buffer.of(0, 17), Buffer.from("wss://relay.test/")]));
  const note = bech32("note", toBytes(txid));
  const nwc = "nostr+walletconnect://" + xonly + "?relay=wss%3A%2F%2Frelay.test&secret=" + hexSecret;
  wholeValues([npub, ownNsec, profile, event, coordinate, relay, note, ncryptsec, nwc]);
  const session = filter();
  const eventData = { id: txid, pubkey: xonly, kind: 1, tags: [["p", xonly], ["e", txid]], content: "example" };
  const redacted = session.redact(eventData);
  assert.equal(redacted.pubkey, redacted.tags[0][1]);
  assert.equal(redacted.id, redacted.tags[1][1]);
  assert.equal(redacted.content, "example");
  assert.deepEqual(session.restore(redacted), eventData);
  assert.equal(session.redact(bech32("nsec", Buffer.alloc(32))), bech32("nsec", Buffer.alloc(32)));
});

test("English BIP39 valid checksum, multiline seed and typed recovery field", () => {
  wholeValues([seed, seed.replaceAll(" ", "\n"), "abandon ".repeat(14) + "address",
    "abandon ".repeat(17) + "agent", "abandon ".repeat(20) + "admit", "abandon ".repeat(23) + "art"]);
  const session = filter();
  const invalid = "abandon ".repeat(12).trim();
  assert.equal(session.redact(invalid), invalid);
  assert.match(session.redact({ recovery_phrase: "custom recovery words" }).recovery_phrase, marker);
  assert.equal(session.redact("The wallet is displaying an ordinary sentence."), "The wallet is displaying an ordinary sentence.");
});

test("Cashu bearer tokens, legacy proof JSON and modern spend_info", () => {
  const session = filter();
  const secret = 'proof with "quotes", Unicode ☂ and $(other)';
  const legacy = { amount: 1, id: "00abcdef01234567", secret, C: pubkey, dleq: { r: hexSecret } };
  const v3 = "cashuA" + Buffer.from(JSON.stringify({
    token: [{ mint: "https://mint.test", proofs: [legacy] }], unit: "sat",
  })).toString("base64url");
  wholeValues([cashuV4, v3], session);
  const asUri = session.redact("cashu:" + v3);
  assert.equal(asUri, "cashu:" + session.redact(v3));
  const v3KeysetProof = { amount: 8, id: "02" + txid, secret: pubkey,
    C: "a33dd4de26ea950060ae5c45bdc408d72aaf51ba9f4ccdeee4a040df067ca87c799a406fec88c2a328b75b290e27f7b6",
    spend_info: { k: hexSecret, tree: ["private leaf description"] },
  };
  const data = { proof: [legacy, v3KeysetProof], memo: "ordinary", success: true, value: 9, nil: null };
  const redacted = session.redact(data);
  assert.match(redacted.proof[0].secret, marker);
  assert.match(redacted.proof[1].spend_info.k, marker);
  assert.match(redacted.proof[1].spend_info.tree[0], marker);
  assert.deepEqual(session.restore(redacted), data);
  assert.throws(() => session.restore(redacted.proof[0].secret, { syntax: "shell" }), /cannot be restored/);
  assert.deepEqual(JSON.parse(session.restore(session.redact(JSON.stringify(data)))), data);
  assert.equal(session.redact("cashuBeyJmb28iOjF9"), "cashuBeyJmb28iOjF9");
  assert.equal(session.redact({ secret: "a generic application secret field" }).secret, "a generic application secret field");
});

test("Fedimint v1 and v2 OOB notes, legacy checkummed invite and base32 join codes", () => {
  const url = Buffer.from("wss://guardian.test/");
  const api = Buffer.concat([Buffer.of(url.length), url, Buffer.of(0)]);
  const inviteParts = Buffer.concat([Buffer.of(2, 0, api.length), api, Buffer.of(1, 32), Buffer.alloc(32, 0xbb)]);
  const urlSafeV1 = fedV1.toString("base64url");
  const normalV1 = fedV1.toString("base64");
  const base32FedV2 = fedBase32(fedV2);
  wholeValues([fedInvite, fedBase32(inviteParts), fedBase32(fedV1), urlSafeV1, normalV1, base32FedV2]);
  const session = filter();
  const bad = [wrongChecksum(fedInvite), fedBase32(fedV2.subarray(0, -1)), "fedimintgeneric", "Y".repeat(132)];
  assert.deepEqual(session.redact(bad), bad);
  const config = { federation_id: txid, peer: "wss://guardian.test", api_secret: "private-api-value", peers: 4 };
  const filtered = session.redact(config);
  assert.match(filtered.federation_id, marker);
  assert.match(filtered.api_secret, marker);
  assert.equal(filtered.peer, config.peer);
  assert.deepEqual(session.restore(filtered), config);
});

test("contextual identifiers preserve transaction links without claiming all hex is a key", () => {
  const session = filter();
  const raw = { overview: [txid, "https://explorer.test/tx/" + txid], later: { prev_txid: txid }, output: txid + ":2" };
  const folded = session.redact(raw);
  const token = folded.later.prev_txid;
  assert.match(token, marker);
  assert.deepEqual(folded.overview, [token, "https://explorer.test/tx/" + token]);
  assert.equal(folded.output, token + ":2");
  assert.equal(session.redact("txid: 0x" + txid + " — ação"), "txid: 0x" + token + " — ação");
  assert.equal(session.restore("txid: 0x" + token + " — ação"), "txid: 0x" + txid + " — ação");
  assert.deepEqual(session.restore(folded), raw);
  assert.equal(filter().redact(txid), txid);
  assert.match(filter({ mask32: true }).redact(txid), marker);
  assert.equal(session.redact("unrelated_" + txid + "_suffix"), "unrelated_" + txid + "_suffix");
});

test("a JSON proof in preformatted tool output is scanned with its semantic fields", () => {
  const session = filter();
  const raw = JSON.stringify({
    proofs: [{ amount: 8, id: "00abcdef01234567", secret: 'Ünicode "quoted" } credential', C: pubkey }],
    ready: true,
  });
  const input = "Chunk ID: test\nFinal output:\n" + raw + "\nEOF";
  const redacted = session.redact(input);
  assert.ok(redacted.startsWith("Chunk ID: test\nFinal output:\n"));
  assert.ok(redacted.endsWith("\nEOF"));
  assert.ok(!redacted.includes("credential") && !redacted.includes(pubkey));
  const restored = session.restore(redacted).split("\n")[2];
  assert.deepEqual(JSON.parse(restored), JSON.parse(raw));
  assert.equal(session.redact('prefix { "random": ["ordinary text"] } suffix'), 'prefix { "random": ["ordinary text"] } suffix');
});

test("learned secrets stay masked in later text and duplicate JSON fields cannot retain earlier values", () => {
  const session = filter();
  const secret = 'Ünicode "quoted" } credential';
  const input = { first: "Tool echo [" + secret + "]", second: { recovery_phrase: secret } };
  const redacted = session.redact(input);
  assert.equal(redacted.first, "Tool echo [" + redacted.second.recovery_phrase + "]");
  assert.equal(session.redact("stderr: " + secret), "stderr: " + redacted.second.recovery_phrase);
  assert.equal(session.redact("prefix_" + secret + "_suffix"), "prefix_" + secret + "_suffix");
  assert.deepEqual(session.restore(redacted), input);
  assert.equal(session.redact('before {"value":"' + address + '","value":"last"} after'), 'before {"value":"last"} after');
});

test("malformed checksums, encodings, scalars and embedded lookalikes survive", () => {
  const malformed = [
    wrongChecksum(xpub), wrongChecksum(address), wrongChecksum(wif), wrongChecksum(npub), wrongChecksum(ncryptsec),
    "embedded_" + address, pubkey + "f", "02" + "ff".repeat(32), base58check(toBytes("80" + "00".repeat(32))),
    base58check(toBytes("80" + hexSecret + "02")), base58check(toBytes("0488b21e00" + "42".repeat(40) + pubkey)),
    bech32("bc", Buffer.alloc(20, 8), { version: 1 }), bech32("bc", Buffer.alloc(10, 7), { version: 0 }),
    bech32("npub", Buffer.alloc(31, 7)), "eyJhbGciOiJIUzI1NiJ9", "z".repeat(150),
  ];
  assert.deepEqual(filter().redact(malformed), malformed);
});

test("mapping scope, concurrency, reservations, dynamic keys and nonleaking failed operations", async () => {
  const session = filter();
  const mapped = await Promise.all(Array.from({ length: 40 }, () => Promise.resolve().then(() => session.redact(address))));
  assert.equal(new Set(mapped).size, 1);
  const token = mapped[0];
  const other = filter();
  assert.notEqual(other.redact(address), token);
  assert.throws(() => other.restore(token), /Unknown privacy placeholder/);
  assert.throws(() => session.restore("id_" + token), /larger identifier/);
  assert.throws(() => session.restore({ a: token, b: "CPRV_" + "a".repeat(32) + "_END" }), /Unknown privacy placeholder/);
  const object = Object.fromEntries([[address, ["日本語", true, 17]], ["__proto__", { inert: true }]]);
  assert.deepEqual(session.restore(session.redact(object)), object);
  assert.equal({}.inert, undefined);
  assert.throws(() => session.restore(Object.fromEntries([[token, 1], [address, 2]])), /Conflicting object keys/);
  const full = filter({ maxEntries: 1 });
  assert.throws(() => full.redact([address, testAddress]), /capacity reached/);
  assert.match(full.redact(testAddress), marker);
  const trusted = new PrivacySession({ mode: "trusted" });
  assert.equal(trusted.redact(object), object);
  assert.equal(trusted.restore(token), token);
  assert.throws(() => new PrivacySession(), /explicit valid privacy mode/);
});

test("literal JSON numeric precision and ordinary reply placeholder preservation", () => {
  const session = filter();
  const raw = '{"n":900719925474099312345,"a":1.000000000000000002,"noncanonical":2e+1,"a2":"' + address + '"}';
  const filtered = session.redact(parseJson(raw));
  assert.equal(JSON.stringify(session.restore(filtered)), raw);
  const token = filtered.a2;
  assert.equal(session.redact("Use " + token), "Use " + token);
  assert.equal(session.restore("Use " + token), "Use " + address);
});
