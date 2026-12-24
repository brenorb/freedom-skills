import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { PrivacySession } from "../lib/session.mjs";
import { childResult } from "./runtime-fixture.mjs";
import {
  address, testAddress, barkAddress, silentAddresses, liquidAddresses, txid, xpub, xprv, seed, pubkey,
  npub, ncryptsec, hexSecret, xonly, cashuV4, fedV1, fedV2, fedBase32, fedInvite, base58check, bech32,
} from "./vectors.mjs";

const worker = fileURLToPath(new URL("../key-redactor.mjs", import.meta.url));
const marker = /^CPRV_[a-f0-9]{32}_END$/;
const wif = base58check(Buffer.from("80" + hexSecret + "01", "hex"));
const nsec = bech32("nsec", Buffer.from(hexSecret, "hex"));
const watch = options => new PrivacySession({ mode: "watch-only", ...options });

test("watch-only restores public destinations, identifiers and descriptor keys", () => {
  const session = watch();
  const values = [address, testAddress, barkAddress, ...silentAddresses, ...liquidAddresses,
    pubkey, xpub, npub, "alice@example.org", "%31" + address.slice(1)];
  const masked = session.redact(values);
  assert.ok(masked.every(item => marker.test(item)));
  assert.deepEqual(session.restore(masked), values);
  const linked = { txid, pubkey: xonly, previous: txid + ":1", uri: "bitcoin:" + address };
  const output = session.redact(linked);
  assert.match(output.txid, marker);
  assert.equal(output.previous, output.txid + ":1");
  assert.deepEqual(session.restore(output), linked);
  const mixed = "wsh(sortedmulti(2,[abcd1234/48h]" + xpub + "/0/*," + xprv + "/0/*))";
  const result = session.restore(session.redact(mixed));
  assert.equal(result, mixed.replace(xprv, session.redact(xprv)));
  assert.ok(!result.includes(xprv));
});

test("watch-only retains markers for keys, bearer notes, credentials, opaque objects and preimages", () => {
  const session = watch();
  const vault = [wif, xprv, nsec, ncryptsec, seed, seed.replaceAll(" ", "-"), hexSecret,
    "nostr+walletconnect://" + xonly + "?relay=wss%3A%2F%2Frelay.test&secret=" + hexSecret,
    cashuV4, fedV1.toString("base64"), fedBase32(fedV2), fedInvite, "arknote" + "1".repeat(35) + "2",
    "lnurlw://example.org/withdraw?k1=" + hexSecret, "%78" + xprv.slice(1),
    Buffer.from("70736274ff0001", "hex").toString("base64")];
  for (const secret of vault) {
    const token = session.redact(secret);
    assert.match(token, marker);
    for (const syntax of ["structured", "shell", "opaque"]) {
      assert.equal(session.restore(token, { syntax }), token);
    }
    assert.equal(session.restore(secret), token);
  }
  const data = { seed: "synthetic nonstandard words", private_key: JSON.stringify({ inner: address }),
    payment_preimage: hexSecret, blinding_key: hexSecret, asset_blinder: hexSecret,
    mnemonic: seed.split(" "), fedimint_api_secret: "synthetic credential", root_secret: "unstructured secret",
    proof: { amount: 1, id: "00abcdef01234567", secret: "synthetic proof data", C: pubkey },
    desc: "ct(slip77(" + hexSecret + "),elwpkh(" + xprv + "))" };
  const masked = session.redact(data);
  assert.ok(masked.mnemonic.every(word => marker.test(word)));
  assert.match(masked.proof.secret, marker);
  assert.match(masked.seed, marker);
  assert.match(masked.private_key, marker);
  assert.match(masked.fedimint_api_secret, marker);
  assert.ok(!JSON.stringify(masked).includes(hexSecret));
  assert.deepEqual(session.restore(masked), masked);
});

test("watch-only secrets override conflicting public evidence regardless of field order or later relabelling", () => {
  for (const input of [{ private_key: txid, txid }, { txid, private_key: txid }]) {
    const session = watch();
    const masked = session.redact(input);
    assert.equal(masked.private_key, masked.txid);
    assert.deepEqual(session.restore(masked), masked);
    assert.deepEqual(session.restore(session.redact({ txid })), { txid: masked.txid });
  }
  const session = watch();
  const token = session.redact("txid: " + txid).slice(6);
  assert.equal(session.restore(token), txid);
  assert.equal(session.redact("private key: " + txid), "private key: " + token);
  assert.equal(session.restore(token), token);
  assert.equal(session.restore(session.redact("txid: " + txid)), "txid: " + token);
});

for (const mode of ["watch-only", "redact"]) {
  test(mode + " protects later echoes, raw tool literals, foreign tokens and validation failures", async () => {
    const session = new PrivacySession({ mode });
    const secret = 'synthetic Unicode ☂ "credential"';
    const masked = session.redact({ echo: "error " + secret, recovery_phrase: secret });
    assert.equal(masked.echo, "error " + masked.recovery_phrase);
    assert.equal(session.redact("stderr: " + secret), "stderr: " + masked.recovery_phrase);
    assert.equal(session.restore("stderr: " + secret), "stderr: " + masked.recovery_phrase);
    const tokens = await Promise.all(Array.from({ length: 20 }, async () => session.redact(xprv)));
    assert.equal(new Set(tokens).size, 1);
    assert.throws(() => new PrivacySession({ mode }).restore(tokens[0]), /Unknown privacy/);
    assert.throws(() => session.restore("CPRV_" + "0".repeat(32) + "_END"), /Unknown privacy/);
    const mixed = { nested: [address, seed, true, null, 1], text: JSON.stringify({ key: wif }) };
    const output = session.redact(mixed);
    const local = session.restore(output);
    assert.deepEqual(local.nested, [mode === "watch-only" ? address : output.nested[0], output.nested[1], true, null, 1]);
    assert.equal(local.text, output.text);
    assert.deepEqual(session.restore(mixed), local);
    const limited = new PrivacySession({ mode, maxEntries: 1 });
    assert.throws(() => limited.redact([seed, wif]), /capacity reached/);
    let rejected;
    assert.throws(() => limited.redact(seed, { validate(token) { rejected = token; throw Error("reject"); } }));
    assert.throws(() => limited.restore(rejected), /Unknown privacy/);
    assert.match(limited.redact(address), marker);
  });
}

test("report sanitizes one complete UTF-8 log with per-report markers and no partial output on failure", async () => {
  const run = (mode, chunks) => childResult(process.execPath, [worker, "report", "--mode", mode], { chunks });
  const log = "Olá " + address + "\n" + seed + "\n" + address + "\n";
  const outputs = [];
  for (let i = 0; i < 2; i++) {
    const result = await run("redact", [log.slice(0, 14), log.slice(14, 51), log.slice(51)]);
    assert.equal(result.code, 0);
    assert.equal(result.stderr, "");
    const [first, words, last, end] = result.stdout.split("\n");
    assert.match(words, marker);
    assert.match(last, marker);
    assert.equal(first, "Olá " + last);
    assert.equal(end, "");
    outputs.push(last);
  }
  assert.notEqual(...outputs);
  for (const result of [await run("trusted", [log]), await run("redact", [log, Buffer.of(255)])]) {
    assert.equal(result.code, 1);
    assert.equal(result.stdout, "");
    assert.ok(!result.stderr.includes(address));
  }
});

for (const mode of ["watch-only", "redact"]) {
  test(mode + " stdio restore-tool and reveal-local enforce the same policy", async t => {
    const child = spawn(process.execPath, [worker, "stdio", "--mode", mode]);
    t.after(() => child.stdin.end());
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    async function request(op, value) {
      child.stdin.write(JSON.stringify({ op, value }) + "\n");
      const reply = JSON.parse((await lines.next()).value);
      assert.equal(reply.ok, true);
      return reply.value;
    }
    const input = { address, key: xprv, mnemonic: seed };
    const masked = await request("redact", input);
    assert.ok(Object.values(masked).every(value => marker.test(value)));
    for (const op of ["restore-tool", "reveal-local"]) {
      const expected = mode === "watch-only" ? { ...masked, address } : masked;
      assert.deepEqual(await request(op, masked), expected);
      assert.deepEqual(await request("redact", expected), masked);
    }
  });
}

test("watch-only restores Liquid asset IDs but keeps blinding factors masked across turns", () => {
  for (const separator of [" ", "_", "-", ""]) {
    const session = watch();
    const label = "asset" + separator;
    const hidden = session.redact(label + "blinder: " + hexSecret);
    const token = hidden.split(": ")[1];
    assert.match(token, marker);
    assert.equal(session.restore(hidden), hidden);
    assert.equal(session.restore(token, { syntax: "shell" }), token);
    assert.equal(session.redact({ asset_blinder: hexSecret }).asset_blinder, token);
    assert.equal(session.restore(session.redact({ asset_id: hexSecret })).asset_id, token);

    const identifier = label + "id: " + txid;
    const masked = session.redact(identifier);
    assert.ok(!masked.includes(txid));
    assert.equal(session.restore(masked), identifier);
    assert.equal(session.restore(session.redact({ asset_id: txid })).asset_id, txid);
  }
});

test("JSON text keeps its layout when values are masked and restored", () => {
  const session = watch();
  const text = '{\n  "payee": "' + address + '",\n  "n": 1.0,\n  "list": [ 1, 2 ],\n  "' + npub + '": "\\u0031"\n}\n';
  const masked = session.redact(text);
  assert.equal(masked, text.replace(address, session.redact(address)).replace(npub, session.redact(npub)));
  assert.equal(session.restore(masked), text);
});

test("an unguarded restore leaves literals alone", () => {
  const session = watch();
  const command = "pull app@sha256:" + hexSecret + " " + session.redact(address);
  assert.equal(session.restore(command, { syntax: "shell", guard: false }), "pull app@sha256:" + hexSecret + " " + address);
  assert.ok(!session.restore(command, { syntax: "shell" }).includes(hexSecret));
});

test("a stdio worker resumes from private state that holds no secret", async t => {
  const directory = await mkdtemp(join(tmpdir(), "key-redactor-state-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const state = join(directory, "sessions", "one.json");
  const send = async (mode, ...requests) => {
    const result = await childResult(process.execPath, [worker, "stdio", "--mode", mode, "--state", state],
      { chunks: [requests.map(request => JSON.stringify(request) + "\n").join("")] });
    return { ...result, replies: result.stdout.trim().split("\n").filter(Boolean).map(line => JSON.parse(line).value) };
  };
  const [masked] = (await send("watch-only", { op: "redact", value: [address, xprv, hexSecret] })).replies;
  assert.equal((await stat(state)).mode & 0o777, 0o600);
  const saved = await readFile(state, "utf8");
  for (const secret of [xprv, hexSecret]) assert.ok(!saved.includes(secret));
  const { replies } = await send("watch-only", { op: "restore-tool", value: masked }, { op: "redact", value: address });
  assert.deepEqual(replies, [[address, masked[1], masked[2]], masked[0]]);
  assert.deepEqual((await send("redact", { op: "restore-tool", value: masked })).replies, [masked]);
  assert.equal((await send("filter", { op: "redact", value: address })).code, 1);
});

test("a schema property named like a secret does not turn schema words into secrets", () => {
  const schema = { type: "object", properties: { seed: { type: "integer" }, private_key: { type: "string", enum: ["a", "b"] }, limit: { type: "integer" } } };
  for (const mode of ["watch-only", "redact", "filter"]) {
    const session = new PrivacySession({ mode });
    // An API description read as ordinary text must not affect later requests.
    session.redact(JSON.stringify(schema));
    assert.equal(session.redact("an integer"), "an integer");
    const [text, protocol] = session.redact(["seed: " + seed, [{ parameters: schema }]], { protocol: 1 });
    assert.ok(!text.includes("abandon"));
    assert.deepEqual(protocol, [{ parameters: schema }]);
    assert.notDeepEqual(session.redact([{ enum: [xprv] }], { protocol: 0 }), [{ enum: [xprv] }]);
  }
});
