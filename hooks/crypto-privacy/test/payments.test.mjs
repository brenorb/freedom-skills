import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PrivacySession } from "../lib/session.mjs";
import { childResult } from "./runtime-fixture.mjs";
import { address, barkAddress, base58check, bech32, pubkey, silentAddresses, xonly } from "./vectors.mjs";

const marker = /^CPRV_[a-f0-9]{32}_END$/;
const filter = options => new PrivacySession({ mode: "filter", ...options });
const bytes = text => Buffer.from(text, "hex");
const bolt12 = JSON.parse(readFileSync(new URL("./bolt12-vectors.json", import.meta.url), "utf-8"));

function roundTrip(values, session = filter()) {
  for (const value of values) {
    const masked = session.redact(value);
    assert.match(masked, marker);
    assert.equal(session.restore(masked), value);
  }
}

function corrupt(value) {
  return value.slice(0, -1) + (value.endsWith("q") ? "z" : "q");
}

test("BOLT12 published offers, requests, invoices and payer proofs round trip", () => {
  const wrapped = bolt12.invoice.slice(0, 32) + "+\n " + bolt12.invoice.slice(32);
  roundTrip([...Object.values(bolt12), bolt12.offer.toUpperCase(), wrapped]);
  const invalid = ["lno1qqqqqqqqqq", "lno1" + bolt12.offer.slice(4).toUpperCase(),
    bolt12.offer.slice(0, -2), bolt12.offer.replace("lno1", "lni1")];
  assert.deepEqual(filter().redact(invalid), invalid);
});

test("LNURL envelopes and explicitly named pay, withdrawal, channel and auth URLs", () => {
  const withdrawal = "LNURL1DP68GURN8GHJ7UM9WFMXJCM99E5K7TELWY7NXENRXVMRGDTZXSENJCM98PJNWXQ96S9";
  const synthesized = bech32("lnurl", Buffer.from("https://example.test/withdraw?token=synthetic"));
  roundTrip([withdrawal, synthesized, "lnurlp://example.com/pay", "lnurlw://example.com/withdraw?token=synthetic",
    "lnurlc://example.com/channel", "keyauth://example.com/login?k1=synthetic", "lnurlp://example.com/pay?ref=test."]);
  assert.equal(filter().redact("https://example.com/news"), "https://example.com/news");
  const invalid = [corrupt(synthesized), bech32("lnurl", Buffer.from("plain syntactic text"))];
  assert.deepEqual(filter().redact(invalid), invalid);
});

test("human payment names including email-style aliases are protected without resolving domains", () => {
  const email = "alice+invoice@example.test";
  const payee = "₿pessoa@domínio.example";
  const session = filter();
  roundTrip([email, payee, "wallet_1@sub.example.org"], session);
  const prose = "Pay " + email + ", or send to " + payee + ".";
  const redacted = session.redact(prose);
  assert.equal(redacted, "Pay " + session.redact(email) + ", or send to " + session.redact(payee) + ".");
  assert.equal(session.restore(redacted), prose);
  assert.equal(session.redact("@handle abc@ https://example.test"), "@handle abc@ https://example.test");
});

test("BIP47 v1/v2 and BIP351 reusable payment codes use the expected checksums and key shapes", () => {
  const reusable = version => base58check(bytes("47" + version + "00" + pubkey + "11".repeat(32) + "00".repeat(13)));
  const mainnet = "pay1qqpsxq4730l4yre4lt3588eyt3f2lwggtfalvtgfns04a8smzkn7yys6xv2gs8";
  const testnet = bech32("payt", bytes("0001" + pubkey), { modern: true });
  roundTrip([reusable("01"), reusable("02"), mainnet, testnet]);
  const invalid = [corrupt(reusable("01")), reusable("03"), corrupt(mainnet),
    bech32("pay", bytes("0000" + pubkey), { modern: true }), bech32("payt", bytes("0001" + pubkey))];
  assert.deepEqual(filter().redact(invalid), invalid);
});

test("one percent-decoding pass recognizes payment destinations and restores the original URI spelling", () => {
  const encodedSilent = "sp%31" + silentAddresses[0].slice(3);
  const encodedOffer = bolt12.offer.slice(0, 25) + "%2B%20" + bolt12.offer.slice(25);
  const encodedAlias = "%E2%82%BFalice%40example.test";
  const encodedLnurl = "lnurlw%3a%2f%2fexample.com%2fclaim%3ftoken%3Dsynthetic";
  const encodedUri = encodeURIComponent("bitcoin:?sp=" + silentAddresses[0] + "&label=synthetic");
  const session = filter();
  roundTrip([encodedSilent, encodedOffer, encodedAlias, encodedLnurl, encodedUri], session);
  const uri = "bitcoin:" + address + "?sp=" + encodedSilent + "&lno=" + encodedOffer + "&label=public%20label";
  const masked = session.redact(uri);
  assert.equal(masked, "bitcoin:" + session.redact(address) + "?sp=" + session.redact(encodedSilent)
    + "&lno=" + session.redact(encodedOffer) + "&label=public%20label");
  assert.equal(session.restore(masked), uri);
  const invalid = ["sp%2531" + silentAddresses[0].slice(3), "%zz", "example%20text"];
  assert.deepEqual(session.redact(invalid), invalid);
});

test("Arkade and Bark Ark addresses and ArkNote bearer data are recognized offline", () => {
  const arkade = bech32("tark", bytes("00" + xonly.repeat(2)), { modern: true });
  const note = "arknote" + "1".repeat(35) + "2"; // 36 decoded bytes, synthetic preimage.
  roundTrip([arkade, barkAddress, note]);
  const invalid = [corrupt(arkade), corrupt(barkAddress), "arknote1234",
    bech32("ark", bytes("01" + xonly.repeat(2)), { modern: true }),
    bech32("ark", bytes("deadbeef2201" + pubkey.slice(0, -2)), { version: 1, modern: true })];
  assert.deepEqual(filter().redact(invalid), invalid);
});

test("Spark addresses, invoices, legacy prefixes and Silent Payments share the scanner safely", () => {
  const key = "0a21" + pubkey;
  const invoice = key + "12020801" + "1a40" + "77".repeat(64);
  const spark = (network, data) => bech32(network, bytes(data), { modern: true });
  roundTrip(["spark", "sparkt", "sparks", "sparkrt", "sparkl", "sp", "spt", "sps", "sprt", "spl"]
    .map(network => spark(network, key)).concat(spark("spark", invoice), silentAddresses));
  const invalid = [corrupt(spark("spark", invoice)), spark("spark", "0a21" + "00".repeat(33)),
    spark("spark", "0a22" + pubkey), spark("sp", "0a00")];
  assert.deepEqual(filter().redact(invalid), invalid);
});

test("Taproot Assets receive addresses use checksummed TLV framing and compressed keys", () => {
  const example = "taptb1qqqszqspqqzzpwdwsm6jmj77ul4836rtyceqsxwyfsh5lz53h8q9tjs27nzdrv3tq5ssy535xeq397p75lhgud0sv8tzthuzacr7gsur2yregl3mk5lgaxluqcss9z9grekhnm97ymknzptz6zptw22cn54u3tdwqphnl5kwthqafzyapqss8zlu9rqjndpjjxa7xue6csqg7l6u7r8vw2hpw8v23mmdckktqhlzpgq32rpkw4hxjan9wfek2unsvvaz7tm5v4ehgmn9wsh82mnfwejhyum99ekxjemgw3hxjmn89enxjmnpde3k2w33xqcrywgs04lws";
  roundTrip([example]);
  assert.equal(filter().redact(corrupt(example)), corrupt(example));
});

test("an explicit custom Elements profile is isolated to its session and works in the CLI", async () => {
  const profile = { witnessHrp: "local-elements", confidentialHrp: "local-elements", pubkeyVersion: 42, scriptVersion: 43,
    confidentialVersion: 44, secretVersion: 45 };
  const witness = bech32(profile.witnessHrp, Buffer.alloc(20, 21), { version: 0 });
  // Independently encoded using Elements' test_framework/liquid_addr.py.
  const blech = "local-elements1qqfumuen7l8wthtz45p3ftn58pvrs9xlumvkuu2xet8egzkcklqtes9g4z52329g4z52329g4z52329g4z5232u9834fsf5692";
  const bare = base58check(Buffer.concat([Buffer.of(42), Buffer.alloc(20, 21)]));
  const confidential = base58check(Buffer.concat([Buffer.of(44, 42), bytes(pubkey), Buffer.alloc(20, 21)]));
  const wif = base58check(bytes("2d" + "00".repeat(31) + "0101"));
  const values = [witness, bare, blech, confidential, wif];
  assert.deepEqual(filter().redact(values), values);
  roundTrip(values, filter({ elementsNetworks: [profile] }));
  assert.throws(() => filter({ elementsNetworks: [{ witnessHrp: "a|b" }] }), /Invalid custom Elements HRP/);
  const cli = new URL("../crypto-privacy.mjs", import.meta.url);
  const run = await childResult(process.execPath, [cli.pathname, "stdio", "--mode", "filter",
    "--elements-network", JSON.stringify(profile)], { chunks: [JSON.stringify({ op: "redact", value: witness }) + "\n"] });
  assert.equal(run.code, 0, run.stderr);
  assert.match(JSON.parse(run.stdout).value, marker);
});
