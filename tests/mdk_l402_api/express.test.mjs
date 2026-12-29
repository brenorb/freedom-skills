// Run with Node 22+, Express 4 and TypeScript installed in a test workspace.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import express from "express";
import ts from "typescript";

const reference = new URL("../../skills/mdk-l402-api/references/l402-api.md", import.meta.url);
const markdown = readFileSync(reference, "utf8");
const source = markdown.split("## Express GET route")[1].split("```ts")[1].split("```")[0];
const bridge = source.slice(source.indexOf("function paidGet"), source.indexOf("const paidHandler"));
const { outputText } = ts.transpileModule(bridge, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
const { paidGet } = await import("data:text/javascript," + encodeURIComponent(outputText + "\nexport { paidGet };"));

test("GET preserves the challenge, paid bytes and Express error handling", async (t) => {
  const app = express();
  app.get("/api/premium", paidGet(async (request) => {
    assert.equal(request.method, "GET");
    assert.equal(new URL(request.url).search, "?tier=one");
    assert.equal(request.headers.get("x-test"), "local");
    const token = request.headers.get("authorization");
    if (token === "fail") throw new Error("fixture");
    if (!token) {
      return new Response("invoice", { status: 402, headers: { "WWW-Authenticate": "L402 fake" } });
    }
    assert.equal(token, "L402 test:proof");
    return new Response(new Uint8Array([0, 255]), {
      status: 201, headers: [["x-result", "ok"], ["set-cookie", "a=1"], ["set-cookie", "b=2"]],
    });
  }));
  app.use((error, req, res, next) => res.status(500).send(error.message));
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  const url = `http://127.0.0.1:${server.address().port}/api/premium?tier=one`;
  const run = (headers) => fetch(url, { headers: { "x-test": "local", ...headers } });
  const challenge = await run();
  assert.equal(challenge.status, 402);
  assert.equal(challenge.headers.get("www-authenticate"), "L402 fake");
  assert.equal(await challenge.text(), "invoice");
  const paid = await run({ authorization: "L402 test:proof" });
  assert.equal(paid.status, 201);
  assert.equal(paid.headers.get("x-result"), "ok");
  assert.deepEqual(paid.headers.getSetCookie(), ["a=1", "b=2"]);
  assert.deepEqual([...new Uint8Array(await paid.arrayBuffer())], [0, 255]);
  const failed = await run({ authorization: "fail" });
  assert.equal(failed.status, 500);
  assert.equal(await failed.text(), "fixture");
});
