import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { probe, prompt as probePrompt } from "./mode-fixture.mjs";
import { startGateway } from "../lib/gateway.mjs";
import { address, seed, testAddress, txid } from "./vectors.mjs";
import { childResult, localToken, messageOutput, responseFor, stubProvider, tokenPattern } from "./runtime-fixture.mjs";

function codexCall(gateway, prompt, cwd) {
  const provider = [
    'name="Local privacy fixture"', 'base_url=' + JSON.stringify(gateway.url),
    'wire_api="responses"', 'env_key="CRYPTO_PRIVACY_CLIENT_TOKEN"', "requires_openai_auth=false",
    "request_max_retries=0", "stream_max_retries=0", "supports_websockets=false",
  ].join(", ");
  // Drop desktop-injected connectors and select the synthetic HTTP route.
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith("CODEX_")));
  return childResult("codex", ["exec", "--ignore-user-config", "--ignore-rules", "--ephemeral",
    "--skip-git-repo-check", "--sandbox", "read-only", "--color", "never", "--json", "-m", "gpt-5.4",
    "--disable", "plugins", "--disable", "remote_plugin",
    "-c", 'shell_environment_policy.filters.CRYPTO_PRIVACY_CLIENT_TOKEN="exclude"',
    "-c", 'model_provider="local_privacy"', "-c", "model_providers.local_privacy={" + provider + "}",
    "-c", "mcp_servers={}", "-c", "notify=[]", "-"], {
    cwd, env: { ...env, CRYPTO_PRIVACY_CLIENT_TOKEN: localToken, RUST_LOG: "off" }, chunks: [prompt],
  });
}

function exportedFunctions(tools, namespace, result = []) {
  for (const tool of tools) {
    if (tool.type === "function") result.push({ ...tool, namespace });
    if (tool.type === "namespace") exportedFunctions(tool.tools, tool.name, result);
  }
  return result;
}

function userText(body) {
  const message = body.input.findLast(item => item.role === "user");
  return message.content.map(part => part.text).join("\n");
}

function events(run) {
  return run.stdout.trim().split("\n").filter(line => line.startsWith("{")).map(line => JSON.parse(line));
}

test("installed Codex CLI filters pasted text and file output, and executes locally restored tools", async t => {
  const version = (await childResult("codex", ["--version"])).stdout.trim();
  t.diagnostic(version);
  const cwd = await mkdtemp(join(tmpdir(), "key-redactor-codex-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const fileBody = "Secondary address " + testAddress + "\ntxid: " + txid + "\n";
  const path = join(cwd, "synthetic-wallet.txt");
  await writeFile(path, fileBody, { mode: 0o600 });
  const prompt = "Inspect this synthetic payee " + address + " and read synthetic-wallet.txt.";

  const unfiltered = await stubProvider(body => responseFor(body.model, [messageOutput("Baseline " + userText(body))]));
  t.after(() => unfiltered.close());
  const trusted = await startGateway({ mode: "trusted", clientToken: localToken, upstream: unfiltered.url });
  t.after(() => trusted.close());
  const baseline = await codexCall(trusted, prompt, cwd);
  assert.equal(baseline.code, 0, baseline.stdout + baseline.stderr);
  assert.equal(unfiltered.requests.length, 1);
  assert.match(userText(unfiltered.requests[0].body), new RegExp(address));
  assert.ok(baseline.stdout.includes("Baseline") && baseline.stdout.includes(address));
  const baselineShell = exportedFunctions(unfiltered.requests[0].body.tools).find(tool => tool.name === "exec_command");

  let primaryToken;
  let secondToken;
  const filtered = await stubProvider((body, step) => {
    assert.equal(body.store, false);
    assert.ok(!JSON.stringify(body).includes(address));
    assert.ok(!JSON.stringify(body).includes(testAddress));
    assert.ok(!JSON.stringify(body).includes(txid));
    const exec = exportedFunctions(body.tools).find(tool => tool.name === "exec_command");
    assert.ok(exec, "Codex exposes a local shell tool");
    assert.ok(JSON.stringify(exec) === JSON.stringify(baselineShell), "Shell tool contract differs from baseline");
    const toolOutputs = body.input.filter(item => item.type === "function_call_output");
    if (step === 1) {
      primaryToken = userText(body).match(tokenPattern)?.[0];
      assert.ok(primaryToken);
    } else if (step === 2) {
      const output = JSON.stringify(toolOutputs.at(-1));
      assert.ok(output.includes(primaryToken));
      secondToken = /Secondary address (CPRV_[a-f0-9]{32}_END)/.exec(output)?.[1];
      assert.ok(secondToken && secondToken !== primaryToken);
      assert.match(output, /txid: CPRV_[a-f0-9]{32}_END/);
    } else {
      const output = JSON.stringify(toolOutputs.at(-1));
      assert.ok(output.includes(secondToken));
      assert.ok(output.includes("Error for"));
      return responseFor(body.model, [messageOutput("Compared " + primaryToken + " with " + secondToken)]);
    }
    const command = step === 1
      ? "test -z \"$CRYPTO_PRIVACY_CLIENT_TOKEN\" || exit 1; printf 'Original argument %s\\n' '" + primaryToken + "'; cat synthetic-wallet.txt"
      : "printf 'Error for %s\\n' '" + secondToken + "' >&2; exit 7";
    const args = { [exec.parameters.properties.cmd ? "cmd" : "command"]: command, max_output_tokens: 100 };
    return responseFor(body.model, [{ type: "function_call", name: exec.name,
      ...(exec.namespace ? { namespace: exec.namespace } : {}), id: "fc_fixture_" + step,
      call_id: "call_fixture_" + step, arguments: JSON.stringify(args), status: "completed" }]);
  });
  t.after(() => filtered.close());
  const gateway = await startGateway({ mode: "filter", clientToken: localToken, upstream: filtered.url });
  t.after(() => gateway.close());

  const run = await codexCall(gateway, prompt, cwd);
  assert.ok(filtered.faults.length === 0, filtered.faults.map(error => error.message.slice(0, 160)).join("\n"));
  const baselineBody = unfiltered.requests[0].body;
  assert.equal(run.code, 0, run.stdout + run.stderr + JSON.stringify({
    keys: Object.keys(baselineBody), itemTypes: baselineBody.input.map(item => item.type),
  }));
  assert.equal(filtered.requests.length, 3);
  const items = events(run).filter(event => event.type === "item.completed").map(event => event.item);
  const commands = items.filter(item => item.type === "command_execution");
  assert.equal(commands.length, 2);
  assert.ok(commands[0].command.includes(address));
  assert.ok(commands[0].aggregated_output.includes("Original argument " + address));
  assert.ok(commands[0].aggregated_output.includes(fileBody.trim()));
  assert.ok(commands[1].command.includes(testAddress));
  assert.equal(commands[1].exit_code, 7);
  assert.ok(commands[1].aggregated_output.includes("Error for " + testAddress));
  const reply = items.find(item => item.type === "agent_message");
  assert.equal(reply.text, "Compared " + primaryToken + " with " + secondToken);
  assert.equal(await readFile(path, "utf8"), fileBody);
  const secondConversation = await codexCall(gateway, "Reuse " + primaryToken, cwd);
  assert.notEqual(secondConversation.code, 0);
  assert.match(secondConversation.stdout + secondConversation.stderr, /bound to a different conversation/);
  assert.equal(filtered.requests.length, 3);
});

test("installed Codex CLI fails before tool execution on a forged placeholder", async t => {
  const cwd = await mkdtemp(join(tmpdir(), "key-redactor-codex-blocked-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const stub = await stubProvider(body => {
    const exec = exportedFunctions(body.tools).find(tool => tool.name === "exec_command");
    return responseFor(body.model, [{ type: "function_call", name: exec.name,
      ...(exec.namespace ? { namespace: exec.namespace } : {}), id: "fc_block", call_id: "call_block",
      arguments: JSON.stringify({ [exec.parameters.properties.cmd ? "cmd" : "command"]:
        "printf 'CPRV_" + "0".repeat(32) + "_END'" }), status: "completed" }]);
  });
  t.after(() => stub.close());
  const gateway = await startGateway({ mode: "filter", clientToken: localToken, upstream: stub.url });
  t.after(() => gateway.close());
  const run = await codexCall(gateway, "Inspect this address " + address, cwd);
  assert.notEqual(run.code, 0);
  assert.ok(stub.requests.length > 0, run.stdout + run.stderr);
  assert.deepEqual(stub.faults, []);
  assert.ok(!run.stdout.includes('"type":"command_execution"'));
  assert.ok(!run.stdout.includes(address));
  assert.match(run.stdout + run.stderr, /Local crypto privacy gateway rejected the upstream response/);
});

for (const mode of ["watch-only", "redact"]) {
  test("Codex CLI executes a mixed public/secret call in " + mode, async t => {
    const cwd = await mkdtemp(join(tmpdir(), "key-redactor-codex-"));
    t.after(() => rm(cwd, { recursive: true, force: true }));
    const fixture = probe(mode);
    const stub = await stubProvider((body, step) => {
      if (step > 1) return responseFor(body.model, [messageOutput("Done")]);
      const exec = exportedFunctions(body.tools).find(tool => tool.name === "exec_command");
      const args = { [exec.parameters.properties.cmd ? "cmd" : "command"]: fixture.command(userText(body)) };
      return responseFor(body.model, [{ type: "function_call", name: exec.name, id: "fc_probe",
        call_id: "call_probe", arguments: JSON.stringify(args), status: "completed" }]);
    });
    t.after(() => stub.close());
    const gateway = await startGateway({ mode, clientToken: localToken, upstream: stub.url });
    t.after(() => gateway.close());
    // Exercise the wire format with both real line breaks and literal backslash-n.
    const separator = mode === "watch-only" ? "\n" : "\\n";
    const phrase = seed.split(" ").join(separator);
    const multiline = probePrompt.replace(seed, () => phrase);
    const run = await codexCall(gateway, multiline, cwd);
    assert.deepEqual(stub.faults, []);
    assert.equal(run.code, 0, run.stderr);
    assert.ok(stub.requests.every(({ raw }) => !raw.includes(JSON.stringify(phrase).slice(1, -1))));
    fixture.check(stub.requests, events(run).find(event =>
      event.type === "item.completed" && event.item.type === "command_execution").item.aggregated_output);
  });
}
