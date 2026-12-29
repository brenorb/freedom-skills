import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdir, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { probe, prompt as probePrompt } from "./mode-fixture.mjs";
import { fileURLToPath } from "node:url";
import { childResult, localToken, messageOutput, responseFor, stubProvider, tokenPattern } from "./runtime-fixture.mjs";
import { address, testAddress } from "./vectors.mjs";

const extension = fileURLToPath(new URL("../omp/index.mjs", import.meta.url));

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), "key-redactor-omp-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "workspace");
  await mkdir(directory);
  return { root, directory };
}

async function runOmp({ root, directory }, stub, prompt, mode) {
  const agent = await mkdtemp(join(root, "agent-"));
  const provider = {
    baseUrl: stub.url,
    api: stub.api ?? "openai-responses",
    apiKey: "CRYPTO_PRIVACY_CLIENT_TOKEN",
    authHeader: true,
    models: [{ id: "fixture", name: "Privacy fixture", contextWindow: 16000, maxTokens: 1000 }],
  };
  await writeFile(join(agent, "models.yml"), JSON.stringify({ providers: { "privacy-fixture": provider } }));
  // Only the fixture's shell tool is enabled. Its commands read synthetic data.
  await writeFile(join(agent, "config.yml"), JSON.stringify({
    tools: { approval: { bash: "allow" } },
    retry: { enabled: false, modelFallback: false },
  }));
  const inherited = ["PATH", "TMPDIR", "LANG", "LC_CTYPE"]
    .flatMap(key => process.env[key] === undefined ? [] : [[key, process.env[key]]]);
  return childResult("omp", [
    "--model", "privacy-fixture/fixture", "--offline", "--no-extensions", "-e", extension, "--no-context-files", "--no-rules",
    "--no-title", "--no-skills", "--no-session", "--no-lsp", "--no-pty", "--thinking", "off",
    "--tools", "bash", "--approval-mode", "write", "--mode", "json", "-p", prompt,
  ], { cwd: directory, env: {
    ...Object.fromEntries(inherited),
    HOME: root, PI_CODING_AGENT_DIR: agent, KEY_REDACTOR_MODE: mode,
    CRYPTO_PRIVACY_CLIENT_TOKEN: localToken,
    OLLAMA_BASE_URL: "http://127.0.0.1:9",
    LLAMA_CPP_BASE_URL: "http://127.0.0.1:9",
    LM_STUDIO_BASE_URL: "http://127.0.0.1:9",
  }, timeout: 25_000 });
}

function userText(body) {
  return body.input.findLast(item => item.role === "user")?.content.map(part => part.text).join("\n") ?? "";
}

function jsonEvents(run) {
  return run.stdout.trim().split("\n").filter(line => line.startsWith("{")).map(line => JSON.parse(line));
}

function finalText(run) {
  return jsonEvents(run).findLast(event => event.type === "agent_end")?.messages.at(-1)
    ?.content.filter(part => part.type === "text").map(part => part.text).join("\n");
}

function shellCall(body, command, step) {
  return responseFor(body.model, [{
    type: "function_call", name: "bash", status: "completed", id: "fc_omp_" + step,
    call_id: "call_omp_" + step, arguments: JSON.stringify({ command }),
  }]);
}

for (const mode of ["watch-only", "redact"]) {
  test("OMP native mixed public/secret call in " + mode, async t => {
    const fixture = probe(mode);
    const stub = await stubProvider((body, step) => step === 1
      ? shellCall(body, fixture.command(userText(body)), step)
      : responseFor(body.model, [messageOutput("Done")]));
    t.after(() => stub.close());
    const run = await runOmp(await workspace(t), stub, probePrompt, mode);
    assert.deepEqual(stub.faults, []);
    assert.equal(run.code, 0, run.stderr);
    fixture.check(stub.requests, jsonEvents(run).find(event =>
      event.type === "tool_execution_end").result.content[0].text);
  });
}

test("OMP native filter restores shell values and masks file output, stderr and replay", async t => {
  t.diagnostic((await childResult("omp", ["--version"])).stdout.trim());
  const project = await workspace(t);
  const password = "hunter2-synthetic";
  await writeFile(join(project.directory, "values.txt"), "address " + testAddress + "\nDB_PASSWORD=" + password + "\n");
  let first, second;
  const stub = await stubProvider((body, step) => {
    if (step === 1) {
      first = userText(body).match(tokenPattern)?.[0];
      return shellCall(body, "printf 'First %s\\n' '" + first + "'; cat values.txt", step);
    }
    if (step === 2) {
      second = body.input.findLast(item => item.type === "function_call_output").output.match(/DB_PASSWORD=(CPRV_[a-f0-9]{32}_END)/)?.[1];
      return shellCall(body, "printf 'Failed %s\\n' '" + second + "' >&2; exit 7", step);
    }
    return responseFor(body.model, [messageOutput("Done")]);
  });
  t.after(() => stub.close());
  const run = await runOmp(project, stub, "Compare " + address, "filter");
  assert.deepEqual(stub.faults, []);
  assert.equal(run.code, 0, run.stderr);
  assert.equal(stub.requests.length, 3);
  for (const { raw } of stub.requests) {
    for (const value of [address, testAddress, password]) assert.ok(!raw.includes(value));
  }
  assert.ok(first && second && first !== second);
  assert.ok(stub.requests[1].raw.includes("First " + first));
  assert.ok(stub.requests[2].raw.includes("Failed " + second));
  const [success, failure] = jsonEvents(run).filter(event => event.type === "tool_execution_end");
  assert.equal(success.isError, false);
  assert.ok(success.result.content[0].text.includes("First " + address));
  assert.equal(failure.isError, true);
  assert.ok(failure.result.content[0].text.includes("Failed " + password));
  assert.equal(finalText(run), "Done");
});

test("OMP native hook blocks unknown placeholders before a shell can run", async t => {
  const project = await workspace(t);
  const stub = await stubProvider((body, step) => step === 1
    ? shellCall(body, "printf '%s' 'CPRV_" + "0".repeat(32) + "_END' > ran.txt", step)
    : responseFor(body.model, [messageOutput("Done")]));
  t.after(() => stub.close());
  const run = await runOmp(project, stub, "Inspect " + address, "watch-only");
  assert.equal(run.code, 0, run.stderr);
  assert.equal(stub.requests.length, 2);
  assert.ok(stub.requests.every(req => !req.raw.includes(address)));
  assert.match(stub.requests[1].raw, /Key Redactor could not safely restore/);
  assert.ok(!(await readdir(project.directory)).includes("ran.txt"));
});

test("OMP native trusted mode leaves the configured provider request untouched", async t => {
  const stub = await stubProvider(body => responseFor(body.model, [messageOutput("Done")]));
  t.after(() => stub.close());
  const run = await runOmp(await workspace(t), stub, "Inspect " + address, "trusted");
  assert.equal(run.code, 0, run.stderr);
  assert.equal(stub.requests.length, 1);
  assert.ok(userText(stub.requests[0].body).includes(address));
});

test("OMP native withholds the entire provider payload on an invalid mode", async t => {
  const stub = await stubProvider(() => responseFor("fixture", [messageOutput("Done")]));
  t.after(() => stub.close());
  const run = await runOmp(await workspace(t), stub, "Inspect " + address, "invalid-mode");
  assert.match(run.stderr, /Key Redactor withheld/);
  // The provider adapter can retry a request without stream options.
  assert.ok(stub.requests.length > 0);
  for (const req of stub.requests) assert.deepEqual(req.body, {});
});

test("OMP native masks text for the configured Anthropic Messages provider", async t => {
  const requests = [];
  const server = createServer(async (req, res) => {
    const parts = [];
    for await (const chunk of req) parts.push(chunk);
    requests.push(JSON.parse(Buffer.concat(parts)));
    const events = [
      { type: "message_start", message: { id: "msg_fixture", model: "fixture", type: "message", role: "assistant",
        content: [], usage: { input_tokens: 5, output_tokens: 0 } } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Done" } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
      { type: "message_stop" },
    ];
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(events.map(event => "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n").join(""));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const stub = { url: "http://127.0.0.1:" + server.address().port, api: "anthropic-messages" };
  const run = await runOmp(await workspace(t), stub, "Inspect " + address, "watch-only");
  assert.equal(run.code, 0, run.stderr);
  assert.equal(requests.length, 1);
  assert.ok(!JSON.stringify(requests).includes(address));
  assert.match(JSON.stringify(requests[0].messages), tokenPattern);
  assert.equal(finalText(run), "Done");
});
