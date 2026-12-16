import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { probe, prompt as probePrompt } from "./mode-fixture.mjs";
import { startGateway } from "../lib/gateway.mjs";
import { childResult, localToken, messageOutput, responseFor, stubProvider, tokenPattern } from "./runtime-fixture.mjs";
import { address, barkAddress, testAddress, txid } from "./vectors.mjs";

async function workspace(t) {
  const root = await mkdtemp(join(tmpdir(), "crypto-privacy-omp-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, "workspace");
  await mkdir(directory);
  return { root, directory };
}

async function runOmp({ root, directory }, gateway, prompt) {
  const agent = await mkdtemp(join(root, "agent-"));
  const provider = {
    baseUrl: gateway.url,
    api: "openai-responses",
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
    "--model", "privacy-fixture/fixture", "--offline", "--no-extensions", "--no-context-files", "--no-rules",
    "--no-title", "--no-skills", "--no-session", "--no-lsp", "--no-pty", "--thinking", "off",
    "--tools", "bash", "--approval-mode", "write", "--mode", "json", "-p", prompt,
  ], { cwd: directory, env: {
    ...Object.fromEntries(inherited),
    PI_CODING_AGENT_DIR: agent,
    CRYPTO_PRIVACY_CLIENT_TOKEN: localToken,
    OLLAMA_BASE_URL: "http://127.0.0.1:9",
    LLAMA_CPP_BASE_URL: "http://127.0.0.1:9",
    LM_STUDIO_BASE_URL: "http://127.0.0.1:9",
  }, timeout: 25_000 });
}

async function withLogger(t, mode, reply) {
  const logger = await stubProvider(reply);
  t.after(() => logger.close());
  const gateway = await startGateway({ mode, upstream: logger.url, clientToken: localToken });
  t.after(() => gateway.close());
  return { gateway, logger };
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

test("OMP routes user input and tool history through the filter and runs locally restored shell arguments", async t => {
  t.diagnostic((await childResult("omp", ["--version"])).stdout.trim());
  const project = await workspace(t);
  const wallet = join(project.directory, "synthetic-wallet.txt");
  const fileBody = "Secondary address " + testAddress + "\ntxid: " + txid + "\nArk address " + barkAddress + "\n";
  await writeFile(wallet, fileBody, { mode: 0o600 });
  const vectors = JSON.parse(await readFile(new URL("./bip39-vectors.json", import.meta.url), "utf8"));
  const mnemonic = vectors.portuguese[12].split(" ").join(", ");
  const prompt = "Compare this synthetic payee " + address + " with the wallet file. Sample words: " + mnemonic;

  const baseline = await withLogger(t, "trusted", body => responseFor(body.model, [messageOutput(userText(body))]));
  const trusted = await runOmp(project, baseline.gateway, prompt);
  assert.equal(trusted.code, 0, trusted.stderr);
  assert.equal(baseline.logger.requests.length, 1);
  assert.ok(userText(baseline.logger.requests[0].body).includes(address));
  assert.ok(userText(baseline.logger.requests[0].body).includes(mnemonic));
  assert.ok(finalText(trusted).includes(address));

  let primaryToken;
  let secondaryToken;
  const filtered = await withLogger(t, "filter", (body, step) => {
    const sent = JSON.stringify(body);
    for (const original of [address, testAddress, txid, barkAddress, mnemonic]) assert.ok(!sent.includes(original));
    assert.equal(body.store, false);
    assert.deepEqual(body.tools, baseline.logger.requests[0].body.tools);
    if (step === 1) {
      primaryToken = userText(body).match(tokenPattern)?.[0];
      assert.ok(primaryToken);
      return shellCall(body, "printf 'Restored %s\\n' '" + primaryToken + "'; cat synthetic-wallet.txt", step);
    }
    const toolOutput = body.input.findLast(item => item.type === "function_call_output")?.output;
    const replayed = body.input.findLast(item => item.type === "function_call")?.arguments;
    if (step === 2) {
      assert.ok(toolOutput.includes("Restored " + primaryToken));
      secondaryToken = /Secondary address (CPRV_[a-f0-9]{32}_END)/.exec(toolOutput)?.[1];
      assert.ok(secondaryToken && secondaryToken !== primaryToken);
      assert.match(toolOutput, /txid: CPRV_[a-f0-9]{32}_END/);
      assert.match(toolOutput, /Ark address CPRV_[a-f0-9]{32}_END/);
      assert.ok(replayed.includes(primaryToken));
      return shellCall(body, "printf 'Error for %s\\n' '" + secondaryToken + "' >&2; exit 7", step);
    }
    assert.ok(toolOutput.includes("Error for " + secondaryToken));
    assert.ok(replayed.includes(secondaryToken));
    return responseFor(body.model, [messageOutput("Compared " + primaryToken + " with " + secondaryToken)]);
  });

  const run = await runOmp(project, filtered.gateway, prompt);
  assert.deepEqual(filtered.logger.faults.map(error => error.message.slice(0, 160)), []);
  assert.equal(run.code, 0, run.stderr);
  assert.equal(filtered.logger.requests.length, 3);
  const events = jsonEvents(run);
  const starts = events.filter(event => event.type === "tool_execution_start");
  const results = events.filter(event => event.type === "tool_execution_end");
  assert.equal(starts.length, 2);
  assert.ok(starts[0].args.command.includes(address));
  assert.ok(starts[1].args.command.includes(testAddress));
  assert.equal(results[0].isError, false);
  assert.ok(results[0].result.content[0].text.includes("Restored " + address + "\n" + fileBody.trimEnd()));
  assert.equal(results[1].isError, true);
  assert.ok(results[1].result.content[0].text.includes("Error for " + testAddress));
  assert.equal(finalText(run), "Compared " + primaryToken + " with " + secondaryToken);
  assert.equal(await readFile(wallet, "utf8"), fileBody);
});

test("OMP receives a gateway rejection before tool execution for an unknown placeholder", async t => {
  const project = await workspace(t);
  const { gateway, logger } = await withLogger(t, "filter", body =>
    shellCall(body, "printf '%s' 'CPRV_" + "0".repeat(32) + "_END'", 1));
  const run = await runOmp(project, gateway, "Inspect " + address);
  assert.equal(run.signal, null);
  assert.ok(logger.requests.length > 0);
  assert.deepEqual(logger.faults, []);
  assert.ok(!jsonEvents(run).some(event => event.type === "tool_execution_start"));
  assert.match(run.stdout + run.stderr, /Local crypto privacy gateway rejected the upstream response/);
  assert.ok(!logger.requests.some(request => request.raw.includes(address)));
});

for (const mode of ["watch-only", "redact"]) {
  test("OMP executes a mixed public/secret call in " + mode, async t => {
    const fixture = probe(mode);
    const { gateway, logger } = await withLogger(t, mode, (body, step) => step === 1
      ? shellCall(body, fixture.command(userText(body)), step)
      : responseFor(body.model, [messageOutput("Done")]));
    const run = await runOmp(await workspace(t), gateway, probePrompt);
    assert.deepEqual(logger.faults, []);
    assert.equal(run.code, 0, run.stderr);
    fixture.check(logger.requests, jsonEvents(run).find(event =>
      event.type === "tool_execution_end").result.content[0].text);
  });
}
