import assert from "node:assert/strict";
import { address, seed, xprv } from "./vectors.mjs";

export const prompt = "Privacy probe " + address + " | " + seed + " | " + xprv;

export function probe(mode) {
  let masked;
  let local;
  return {
    command(message) {
      const tokens = message.match(/CPRV_[a-f0-9]{32}_END/g);
      assert.equal(tokens?.length, 3);
      masked = tokens.join(" ");
      local = mode === "watch-only" ? [address, ...tokens.slice(1)].join(" ") : masked;
      return "printf 'Probe %s\\n' '" + masked + "'";
    },
    check(requests, result) {
      assert.equal(requests.length, 2);
      for (const { raw } of requests) {
        for (const value of [address, seed, xprv]) assert.ok(!raw.includes(value));
      }
      assert.ok(requests[1].raw.includes("Probe " + masked), "provider sees only markers on replay");
      assert.ok(result.includes("Probe " + local), "local shell received expected arguments");
      assert.ok(!result.includes(seed) && !result.includes(xprv));
    },
  };
}
