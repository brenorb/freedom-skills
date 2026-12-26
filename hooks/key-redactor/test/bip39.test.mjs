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

test("BIP39 phrases in numbered lists, line-numbered output, grids and code are masked whole", () => {
  for (const count of [12, 24]) {
    const words = vectors.english[count].split(" ");
    const lines = make => words.map(make).join("\n");
    const rows = count / 3;
    const columns = Array.from({ length: rows }, (_, row) => [0, 1, 2].map(column => row + column * rows)
      .map(index => (index + 1) + ". " + words[index]).join("   ")).join("\n");
    for (const text of [
      lines((word, index) => (index + 1) + ". " + word), lines((word, index) => (index + 1) + ") " + word),
      words.map((word, index) => (index + 1) + "." + word).join(" "), lines((word, index) => "#" + (index + 1) + ": " + word),
      // cat -n and Claude Code's Read, grep -n, and a numbered backup read by either.
      lines((word, index) => String(index + 1).padStart(6) + "\t" + word), lines((word, index) => String(index + 1).padStart(6) + "→" + word),
      lines((word, index) => (index + 41) + ":" + word), lines((word, index) => (index + 1) + "\t" + (index + 1) + ". " + word),
      lines(word => "- " + word), lines(word => "+" + word), lines((word, index) => "| " + (index + 1) + " | " + word + " |"),
      "const words = [" + words.map(word => "'" + word + "'").join(", ") + "];", columns,
    ]) {
      const session = filter();
      const masked = session.redact(text);
      assert.equal(masked.match(/CPRV_/g)?.length, 1, text.slice(0, 60));
      assert.ok(words.every(word => !new RegExp("\\b" + word + "\\b").test(masked)), masked);
      assert.equal(session.restore(masked), text);
      const watch = new PrivacySession({ mode: "watch-only" });
      assert.ok(!watch.restore(watch.redact(text)).includes(words[1]));
    }
  }
});

test("numbered lists of ordinary words stay readable", () => {
  const words = ("abandon ".repeat(11) + "abandon").split(" ");
  const text = words.map((word, index) => (index + 1) + ". " + word).join("\n");
  assert.equal(filter().redact(text), text);
  assert.equal(filter().redact("1. Open the garden door\n2. Water every plant\n3. Close it"), "1. Open the garden door\n2. Water every plant\n3. Close it");
});

test("real and escaped newlines stay private and cannot be restored into shell source", () => {
  for (const gap of ["\n", "\r\n", "\\n", "\\r\\n", "\\\\n"]) {
    const phrase = vectors.english[12].split(" ").join(gap);
    for (const mode of ["watch-only", "redact", "filter"]) {
      const session = new PrivacySession({ mode });
      const token = session.redact(phrase);
      assert.match(token, marker);
      assert.equal(session.redact("prefix: " + phrase + "."), "prefix: " + token + ".");
      assert.equal(session.restore({ phrase: token }).phrase, mode === "filter" ? phrase : token);
      if (mode === "filter") {
        assert.throws(() => session.restore(token, { syntax: "shell" }), /cannot be restored/);
      } else {
        assert.equal(session.restore(token, { syntax: "shell" }), token);
      }
    }
  }
});
