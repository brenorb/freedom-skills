import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";
import { probe, prompt as probePrompt } from "./mode-fixture.mjs";
import { startGateway } from "../lib/gateway.mjs";
import { childResult, localToken, tokenPattern, upstreamKey } from "./runtime-fixture.mjs";
import { address, seed, testAddress, txid } from "./vectors.mjs";

const jsonLines = output => output.trim().split("\n").filter(line => line.startsWith("{")).map(line => JSON.parse(line));

function claudeCall(gateway, prompt, cwd) {
  return childResult("claude", [
    "--bare", "--print", "--no-session-persistence", "--strict-mcp-config", "--output-format", "stream-json",
    "--verbose", "--allowedTools", "Bash", "--tools", "Bash", "--permission-mode", "dontAsk",
    "--permission-prompts", "none", "--model", "claude-sonnet-4-6",
  ], {
    cwd, chunks: [prompt], timeout: 25_000,
    env: {
      PATH: process.env.PATH, CLAUDE_CONFIG_DIR: join(cwd, "claude-fixture"),
      CLAUDE_CODE_MAX_RETRIES: "0",
      DISABLE_NONESSENTIAL_TRAFFIC: "1", CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
      ANTHROPIC_BASE_URL: gateway.url,
      ANTHROPIC_API_KEY: localToken, NO_PROXY: "127.0.0.1",
    },
  });
}

function anthropicSse(model, content) {
  const stop_reason = content.some(block => block.type === "tool_use") ? "tool_use" : "end_turn";
  const events = [{
    type: "message_start",
    message: { id: "msg_fixture", model, type: "message", role: "assistant", content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 15, output_tokens: 0 } },
  }];
  content.forEach((block, index) => {
    const source = block.type === "tool_use" ? JSON.stringify(block.input) : block.text;
    const content_block = block.type === "tool_use" ? { ...block, input: {} } : { ...block, text: "" };
    events.push({ type: "content_block_start", index, content_block });
    for (let at = 0; at < source.length; at += 5) {
      const fragment = source.slice(at, at + 5);
      const delta = block.type === "tool_use" ? { type: "input_json_delta", partial_json: fragment }
        : { type: "text_delta", text: fragment };
      events.push({ type: "content_block_delta", index, delta });
    }
    events.push({ type: "content_block_stop", index });
  });
  events.push({ type: "message_delta", delta: { stop_reason, stop_sequence: null }, usage: { output_tokens: 10 } },
    { type: "message_stop" });
  return events.map(event => "event: " + event.type + "\r\ndata: " + JSON.stringify(event) + "\r\n\r\n").join("");
}

async function requestLogger(t, respond) {
  const requests = [];
  const failures = [];
  const server = createServer(async (req, res) => {
    try {
      assert.match(req.url, /^\/v1\/messages(?:\?beta=true)?$/);
      assert.equal(req.headers["x-api-key"], upstreamKey);
      assert.equal(req.headers["anthropic-version"], "2023-06-01");
      assert.match(req.headers["anthropic-beta"], /claude-code-/);
      assert.equal(req.headers.authorization, undefined);
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks).toString();
      const body = JSON.parse(raw);
      requests.push({ raw, body });
      const content = await respond(body, requests.length);
      const bytes = Buffer.from(anthropicSse(body.model, content));
      res.writeHead(200, { "content-type": "text/event-stream" });
      for (let i = 0; i < bytes.length; i += 71) {
        if (res.destroyed) break;
        res.write(bytes.subarray(i, i + 71));
        await setImmediate();
      }
      res.end();
    } catch (error) {
      failures.push(error.message);
      if (!res.headersSent) res.writeHead(400, { "content-type": "application/json" });
      res.end("{}");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  return { requests, failures, url: "http://127.0.0.1:" + server.address().port + "/v1/messages" };
}

async function setup(t, mode, respond) {
  const stub = await requestLogger(t, respond);
  const gateway = await startGateway({ wireApi: "anthropic-messages", mode, clientToken: localToken,
    upstreamKey, upstream: stub.url });
  t.after(() => gateway.close());
  return { gateway, stub };
}

async function isolatedCwd(t) {
  const cwd = await mkdtemp(join(tmpdir(), "crypto-privacy-claude-"));
  await mkdir(join(cwd, "claude-fixture"), { mode: 0o700 });
  t.after(() => rm(cwd, { recursive: true, force: true }));
  return cwd;
}

const textBlock = text => ({ type: "text", text });
const bash = (step, command) => ({ type: "tool_use", name: "Bash", id: "toolu_fixture_" + step,
  input: { command, description: "Read synthetic wallet data" } });
function blocks(messages) {
  return messages.flatMap(message => typeof message.content === "string"
    ? [{ type: "text", text: message.content }] : message.content ?? []);
}

test("Claude Code loopback captures trusted and filtered prompts, local Bash calls, and redacted replay", async t => {
  const version = (await childResult("claude", ["--version"])).stdout.trim();
  t.diagnostic(version);
  const cwd = await isolatedCwd(t);
  const fileBody = "Secondary address " + testAddress + "\ntxid: " + txid + "\n";
  const file = join(cwd, "synthetic-wallet.txt");
  await writeFile(file, fileBody, { mode: 0o600 });
  const prompt = "Inspect payee " + address + " and read synthetic-wallet.txt.";

  const trusted = await setup(t, "trusted", body => {
    return [textBlock("Baseline " + blocks(body.messages).find(block => block.text?.includes(address))?.text)];
  });
  const direct = await claudeCall(trusted.gateway, prompt, cwd);
  assert.equal(direct.code, 0, direct.stdout + direct.stderr);
  assert.deepEqual(trusted.stub.failures, []);
  assert.equal(trusted.stub.requests.length, 1);
  assert.ok(trusted.stub.requests[0].raw.includes(address));
  assert.equal(jsonLines(direct.stdout).find(event => event.type === "result").result, "Baseline " + prompt);
  const schema = trusted.stub.requests[0].body.tools.find(tool => tool.name === "Bash");
  assert.ok(schema);

  let first;
  let second;
  const filtered = await setup(t, "filter", (body, step) => {
    const raw = JSON.stringify(body);
    for (const value of [address, testAddress, txid, localToken]) assert.ok(!raw.includes(value), "Original reached provider");
    assert.ok(!raw.includes("x-anthropic-billing-header:"));
    assert.deepEqual(body.tools.find(tool => tool.name === "Bash"), schema);
    if (step === 1) {
      first = blocks(body.messages).find(block => block.text?.includes("Inspect payee")).text.match(tokenPattern)?.[0];
      assert.ok(first);
      return [bash(1, "printf 'Original argument %s\\n' '" + first + "'; cat synthetic-wallet.txt")];
    }
    const toolUses = blocks(body.messages).filter(block => block.type === "tool_use");
    const toolResults = blocks(body.messages).filter(block => block.type === "tool_result");
    assert.ok(toolUses[0].input.command.includes(first), "First replayed tool argument was redacted");
    if (step === 2) {
      const output = JSON.stringify(toolResults.at(-1));
      assert.ok(output.includes(first));
      second = /Secondary address (CPRV_[a-f0-9]{32}_END)/.exec(output)?.[1];
      assert.ok(second && second !== first);
      assert.match(output, /txid: CPRV_[a-f0-9]{32}_END/);
      return [bash(2, "printf 'Error for %s\\n' '" + second + "' >&2; exit 7")];
    }
    assert.equal(step, 3);
    assert.ok(toolUses[1].input.command.includes(second), "Second replayed tool argument was redacted");
    assert.equal(toolResults.at(-1).is_error, true);
    assert.ok(JSON.stringify(toolResults.at(-1)).includes("Error for " + second));
    // Check that response filtering also catches a raw literal emitted by the upstream.
    return [textBlock("Compared " + first + " with " + testAddress)];
  });
  const run = await claudeCall(filtered.gateway, prompt, cwd);
  assert.deepEqual(filtered.stub.failures, []);
  assert.equal(run.code, 0, run.stdout + run.stderr);
  assert.equal(filtered.stub.requests.length, 3);
  const events = jsonLines(run.stdout);
  assert.equal(events.find(event => event.subtype === "init").analytics_disabled, true);
  const timeline = blocks(events.flatMap(event => event.message ? [event.message] : []));
  const commands = timeline.filter(block => block.type === "tool_use").map(block => block.input.command);
  const results = timeline.filter(block => block.type === "tool_result");
  assert.equal(commands.length, 2);
  assert.ok(commands[0].includes(address));
  assert.ok(commands[1].includes(testAddress));
  assert.ok(JSON.stringify(results[0]).includes("Original argument " + address));
  assert.ok(JSON.stringify(results[0]).includes(testAddress));
  assert.ok(JSON.stringify(results[1]).includes("Error for " + testAddress));
  assert.equal(results[1].is_error, true);
  assert.equal(events.find(event => event.type === "result").result, "Compared " + first + " with " + second);
  assert.equal(await readFile(file, "utf8"), fileBody);

  const next = await claudeCall(filtered.gateway, "Reuse " + first, cwd);
  assert.notEqual(next.code, 0);
  assert.match(next.stdout + next.stderr, /bound to a different conversation/);
  assert.equal(filtered.stub.requests.length, 3);
});

test("Claude Code refuses a forged placeholder before Bash execution", async t => {
  const cwd = await isolatedCwd(t);
  const { gateway, stub } = await setup(t, "filter", () => [
    bash(1, "printf '%s' 'CPRV_" + "0".repeat(32) + "_END'"),
  ]);
  const result = await claudeCall(gateway, "Inspect " + address + " and recovery phrase " + seed, cwd);
  assert.notEqual(result.code, 0);
  assert.deepEqual(stub.failures, []);
  assert.ok(stub.requests.length > 0);
  assert.ok(stub.requests.every(request => !request.raw.includes(address) && !request.raw.includes(seed)));
  const timeline = blocks(jsonLines(result.stdout).flatMap(event => event.message ? [event.message] : []));
  assert.ok(timeline.every(block => block.type !== "tool_use" && block.type !== "tool_result"));
  assert.match(result.stdout + result.stderr, /Local crypto privacy gateway rejected the upstream response/);
});

for (const mode of ["watch-only", "redact"]) {
  test("Claude Code executes a mixed public/secret call in " + mode, async t => {
    const fixture = probe(mode);
    const { gateway, stub } = await setup(t, mode, (body, step) => {
      if (step > 1) return [textBlock("Done")];
      const message = blocks(body.messages).find(block => block.text?.includes("Privacy probe"));
      return [bash(step, fixture.command(message.text))];
    });
    const run = await claudeCall(gateway, probePrompt, await isolatedCwd(t));
    assert.deepEqual(stub.failures, []);
    assert.equal(run.code, 0, run.stderr);
    const results = jsonLines(run.stdout).flatMap(event => event.message?.content ?? []).filter(block => block.type === "tool_result");
    fixture.check(stub.requests, JSON.stringify(results));
  });
}
