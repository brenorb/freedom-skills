// Runs the installed Claude Code client with this directory loaded as a
// plugin and a loopback stub in place of the model. No account is used.
import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { childResult, localToken, tokenPattern } from "./runtime-fixture.mjs";
import { address, seed } from "./vectors.mjs";

const plugin = fileURLToPath(new URL("..", import.meta.url));

function sse(model, block) {
  const tool = block.type === "tool_use";
  const events = [
    { type: "message_start", message: { id: "msg_fixture", type: "message", role: "assistant", model, content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
    { type: "content_block_start", index: 0, content_block: tool ? { ...block, input: {} } : { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: tool
      ? { type: "input_json_delta", partial_json: JSON.stringify(block.input) } : { type: "text_delta", text: block.text } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: tool ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: "message_stop" },
  ];
  return events.map(event => "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n").join("");
}

const results = body => body.messages.flatMap(message => Array.isArray(message.content) ? message.content : [])
  .filter(block => block.type === "tool_result")
  .map(block => typeof block.content === "string" ? block.content : JSON.stringify(block.content));

async function run(t, prompt, steps) {
  const cwd = await mkdtemp(join(tmpdir(), "key-redactor-plugin-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const work = join(cwd, "work");
  await mkdir(work);
  await writeFile(join(work, "wallet.json"), '{\n  "payee": "' + address + '",\n  "mnemonic": "' + seed + '",\n  "label": "old"\n}\n');
  const requests = [];
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (req.method !== "POST" || !/^\/v1\/messages(\?|$)/.test(req.url)) return res.writeHead(404).end("{}");
    const raw = Buffer.concat(chunks).toString();
    const body = JSON.parse(raw);
    requests.push({ raw, body });
    const step = steps[requests.length - 1]?.(results(body), work);
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(sse(body.model, step ? { type: "tool_use", id: "toolu_" + requests.length, ...step } : { type: "text", text: "done" }));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const child = await childResult("claude", ["--print", "--plugin-dir", plugin, "--strict-mcp-config", "--tools", "Bash,Read,Edit",
    "--allowedTools", "Bash,Read,Edit", "--permission-mode", "dontAsk", "--model", "claude-sonnet-4-6",
    "--output-format", "stream-json", "--verbose"], {
    cwd: work, chunks: [prompt], timeout: 60_000,
    env: { PATH: process.env.PATH, HOME: cwd, CLAUDE_CONFIG_DIR: join(cwd, "config"), CLAUDE_CODE_MAX_RETRIES: "0",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", NO_PROXY: "127.0.0.1",
      ANTHROPIC_BASE_URL: "http://127.0.0.1:" + server.address().port, ANTHROPIC_API_KEY: localToken },
  });
  return { child, requests, work };
}

const read = (_seen, work) => ({ name: "Read", input: { file_path: join(work, "wallet.json") } });

test("Claude Code reads, uses and edits a wallet file without the model seeing its values", async t => {
  const { child, requests, work } = await run(t, "check the wallet", [
    read,
    seen => ({ name: "Bash", input: { description: "Use address",
      command: "printf %s " + seen[0].match(tokenPattern)[0] + " > used.txt; cat used.txt wallet.json" } }),
    (seen, dir) => ({ name: "Edit", input: { file_path: join(dir, "wallet.json"),
      old_string: '"label": "old"', new_string: '"change": "' + seen[0].match(tokenPattern)[0] + '"' } }),
  ]);
  assert.equal(child.code, 0, child.stderr);
  assert.equal(requests.length, 4);
  for (const { raw } of requests) {
    assert.ok(!raw.includes(address), "address reached the model");
    assert.ok(!raw.includes("abandon abandon"), "seed reached the model");
  }
  assert.match(requests[0].raw, /represent private cryptocurrency values/);
  assert.match(results(requests[1].body)[0], /\n2\t  "payee": "CPRV_/);
  assert.equal(await readFile(join(work, "used.txt"), "utf8"), address);
  assert.equal(await readFile(join(work, "wallet.json"), "utf8"),
    '{\n  "payee": "' + address + '",\n  "mnemonic": "' + seed + '",\n  "change": "' + address + '"\n}\n');
});

test("Claude Code stops before sending a secret printed by a failed command", async t => {
  const { requests, child } = await run(t, "check the wallet", [
    () => ({ name: "Bash", input: { command: "cat wallet.json; exit 3", description: "Fail after printing" } }),
  ]);
  assert.equal(requests.length, 1);
  assert.match(child.stdout, /Key Redactor stopped before the next model request/);
});

test("Claude Code never sends a prompt or mentioned file that contains a seed phrase", async t => {
  for (const [prompt, message] of [["restore " + seed, /Send this masked copy instead/],
    ["check @wallet.json", /Write the path without @/]]) {
    const { requests, child } = await run(t, prompt, []);
    assert.equal(requests.length, 0);
    assert.match(child.stdout, message);
  }
});
