import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { PrivacySession } from "../lib/session.mjs";

// Selected public vectors from github.com/trezor/python-mnemonic/blob/master/vectors.json.
const vectors = JSON.parse(readFileSync(new URL("./bip39-vectors.json", import.meta.url), "utf8"));
const marker = /^CPRV_[a-f0-9]{32}_END$/;
const filter = () => new PrivacySession({ mode: "filter" });

for (const [language, cases] of Object.entries(vectors)) {
  test("BIP39 round trips 12 and 24 words in " + language, () => {
    const session = filter();
    const watch = new PrivacySession({ mode: "watch-only" });
    for (const [count, vector] of Object.entries(cases)) {
      const words = vector.split(/\s+/u);
      assert.equal(words.length, Number(count));
      const composed = words.map(word => word.normalize("NFC"));
      const renderings = [
        vector,
        composed.join(" "),
        composed.join(", "),
        composed.join("-"),
        composed.join("、"),
        composed.join("\u00a0"),
        composed.map((word, index) => (index ? ["–", "，", "\n", "; ", " | ", " / ", "　"][index % 7] : "") + word).join(""),
      ];
      for (const rendering of new Set(renderings)) {
        const token = session.redact(rendering);
        assert.match(token, marker);
        assert.equal(session.restore(token), rendering);
        const permanent = watch.redact(rendering);
        assert.match(permanent, marker);
        assert.equal(watch.restore(permanent), permanent);
        assert.equal(session.redact("wallet recovery: " + rendering + "."), "wallet recovery: " + token + ".");
      }
    }
  });
}

test("BIP39 rejects a bad checksum, mixed dictionaries, missing words and sentence punctuation", () => {
  const english = "abandon ".repeat(11) + "about";
  const words = english.split(" ");
  const invalidChecksum = "abandon-".repeat(11) + "abandon";
  const brokenWord = [...words.slice(0, 6), "syntheticallyunlisted", ...words.slice(7)].join(", ");
  const mixed = [
    ...vectors.portuguese[12].split(/\s+/u).slice(0, 6),
    ...vectors.japanese[12].split(/\s+/u).slice(6),
  ].join("-");
  const cases = [invalidChecksum, brokenWord, mixed, words.slice(1).join(" "), words.join(". "),
    vectors.chinese_simplified[12].replace(/\s+/gu, "")];
  assert.deepEqual(filter().redact(cases), cases);
});

test("BIP39 word arrays preserve the original JSON array type and spelling", () => {
  const words = vectors.korean[24].split(/\s+/u).map(word => word.normalize("NFC"));
  const session = filter();
  const output = "File contents:\n" + JSON.stringify({ backup: words, complete: true });
  const redacted = session.redact(output);
  const parsed = JSON.parse(redacted.split("\n")[1]);
  assert.equal(parsed.backup.length, 24);
  assert.ok(parsed.backup.every(value => marker.test(value)));
  assert.equal(parsed.complete, true);
  assert.equal(session.restore(redacted), output);
});
