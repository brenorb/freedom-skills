import assert from "node:assert/strict";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { handleClaudeEvent } from "../lib/claude-code.mjs";
import { childResult } from "./runtime-fixture.mjs";
import { address, hexSecret, seed, txid, xprv } from "./vectors.mjs";

const entry = fileURLToPath(new URL("../claude-code.mjs", import.meta.url));
const pattern = /CPRV_[a-f0-9]{32}_END/g;

async function host(t, mode = "watch-only", restoreTools = []) {
  const directory = await mkdtemp(join(tmpdir(), "key-redactor-hooks-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const send = (hook_event_name, fields, session_id = "session-one") =>
    handleClaudeEvent({ hook_event_name, session_id, ...fields }, { mode, directory, restoreTools });
  return { directory, send,
    prompt: prompt => send("UserPromptSubmit", { prompt }),
    pre: (tool_name, tool_input, extra) => send("PreToolUse", { tool_name, tool_input, ...extra }).then(r => r?.hookSpecificOutput),
    post: (tool_name, tool_response, session) => send("PostToolUse", { tool_name, tool_response }, session)
      .then(r => r?.hookSpecificOutput.updatedToolOutput),
    batch: (tool_response, extra) => send("PostToolBatch", { tool_calls: [{ tool_name: "Bash", tool_response }], ...extra }) };
}

const shell = stdout => ({ stdout, stderr: "", interrupted: false, isImage: false });

test("tool output is masked in its own shape and markers survive across hook processes", async t => {
  const { post, pre } = await host(t);
  const output = await post("Bash", shell("pay " + address + "\nseed " + seed + "\n"));
  assert.deepEqual(Object.keys(output), ["stdout", "stderr", "interrupted", "isImage"]);
  const [payee, phrase] = output.stdout.match(pattern);
  assert.equal(output.stdout, "pay " + payee + "\nseed " + phrase + "\n");
  assert.equal((await post("Bash", shell(address))).stdout, payee);
  assert.deepEqual(await pre("Bash", { command: "check " + payee + " " + phrase, timeout: 5 }),
    { hookEventName: "PreToolUse", updatedInput: { command: "check " + address + " " + phrase, timeout: 5 } });
  assert.equal(await post("Bash", shell("nothing private")), undefined);
});

test("JSON files keep their layout when values are masked and restored", async t => {
  const { post, pre } = await host(t);
  const content = '{\n  "payee": "' + address + '",\n  "n": 1.0,\n  "list": [ 1, 2 ]\n}\n';
  const output = await post("Read", { type: "text", file: { filePath: "/w.json", content, numLines: 5, startLine: 1, totalLines: 5 } });
  const [token] = output.file.content.match(pattern);
  assert.equal(output.file.content, content.replace(address, token));
  const written = await pre("Write", { file_path: "/w.json", content: output.file.content });
  assert.equal(written.updatedInput.content, content);
});

test("edits cannot write a permanent placeholder over a real secret", async t => {
  const { post, pre } = await host(t);
  const { stdout } = await post("Bash", shell("key " + xprv + " to " + address));
  const [secret, payee] = stdout.match(pattern);
  for (const [tool, input] of [["Write", { file_path: "/a", content: secret }],
    ["Edit", { file_path: "/a", old_string: "x", new_string: payee + secret }]]) {
    assert.equal((await pre(tool, input)).permissionDecision, "deny");
  }
  assert.equal((await pre("Edit", { file_path: "/a", old_string: payee, new_string: "x" })).updatedInput.old_string, address);
});

test("unrelated literals in tool input are left alone", async t => {
  const { post, pre } = await host(t);
  assert.equal(await pre("Bash", { command: "docker pull app@sha256:" + hexSecret }), undefined);
  const [payee] = (await post("Bash", shell(address))).stdout.match(pattern);
  assert.equal((await pre("Bash", { command: "check " + payee + " " + hexSecret })).updatedInput.command,
    "check " + address + " " + hexSecret);
});

test("only local or enabled tools receive originals, and auto mode asks the user", async t => {
  const { post, pre, send } = await host(t, "watch-only", ["mcp__wallet__balance"]);
  const [payee] = (await post("Bash", shell(address))).stdout.match(pattern);
  assert.equal((await pre("WebFetch", { url: "https://x.test/" + payee })).permissionDecision, "deny");
  assert.equal((await pre("mcp__chat__send", { text: payee })).permissionDecision, "deny");
  assert.equal((await pre("mcp__wallet__balance", { address: payee })).updatedInput.address, address);
  assert.equal(await pre("Agent", { prompt: "look at " + payee }), undefined);
  assert.equal((await pre("Bash", { command: "x " + payee }, { permission_mode: "auto" })).permissionDecision, "ask");
  const forged = "CPRV_" + "0".repeat(32) + "_END";
  assert.equal((await pre("Bash", { command: "x " + forged })).permissionDecision, "deny");
  const other = await send("PreToolUse", { tool_name: "Bash", tool_input: { command: payee } }, "session-two");
  assert.equal(other.hookSpecificOutput.permissionDecision, "deny");
});

test("prompts with secrets are blocked with a masked copy that can be sent", async t => {
  const { prompt } = await host(t);
  const blocked = await prompt("restore " + seed + " please");
  assert.equal(blocked.decision, "block");
  assert.equal(blocked.hookSpecificOutput.suppressOriginalPrompt, true);
  assert.ok(!JSON.stringify(blocked).includes(seed));
  const copy = blocked.reason.split("\n\n")[1];
  assert.match(copy, /^restore CPRV_[a-f0-9]{32}_END please$/);
  assert.equal(await prompt(copy), undefined);
  assert.equal((await prompt("restore " + seed + " please")).decision, "block");
  const visible = await prompt("is " + address + " valid?");
  assert.equal(visible.decision, undefined);
  assert.match(visible.systemMessage, /can see/);
  assert.equal(await prompt("ordinary question"), undefined);
});

test("files mentioned with @ are checked before they are attached", async t => {
  const { directory: cwd, send } = await host(t);
  await writeFile(join(cwd, "my wallet.txt"), "seed " + seed);
  await writeFile(join(cwd, "wallet.txt"), "seed " + seed);
  await writeFile(join(cwd, "notes.txt"), "checksum " + txid);
  const ask = prompt => send("UserPromptSubmit", { prompt, cwd });
  for (const mention of ["@wallet.txt", "(see @wallet.txt)", "@./wallet.txt#L1-3", "@" + join(cwd, "wallet.txt") + ".", '@"my wallet.txt"']) {
    const blocked = await ask("look at " + mention);
    assert.equal(blocked?.decision, "block", mention);
    assert.ok(!blocked.reason.includes("abandon"));
  }
  for (const allowed of ["@notes.txt", "@missing.txt", "wallet.txt", "me@wallet.txt.example"]) {
    assert.notEqual((await ask("look at " + allowed))?.decision, "block", allowed);
  }
});

test("ambiguous hex needs one confirmation", async t => {
  const { prompt } = await host(t);
  const text = "why did checksum " + txid + " change?";
  assert.equal((await prompt(text)).decision, "block");
  assert.equal(await prompt(text), undefined);
  assert.equal((await prompt(text + " again")).decision, "block");
});

test("an unmasked secret in final tool results stops the next model request and warns once", async t => {
  const { batch, prompt, post } = await host(t);
  assert.equal(await batch("Exit code 1\nchecksum " + txid + " for " + address), undefined);
  const { stdout } = await post("Bash", shell(seed));
  assert.equal(await batch(stdout), undefined);
  const stopped = await batch("Exit code 1\n" + seed);
  assert.equal(stopped.decision, "block");
  assert.ok(!JSON.stringify(stopped).includes(seed));
  assert.equal((await prompt("continue")).decision, "block");
  assert.equal(await prompt("continue"), undefined);
  assert.equal((await batch("Exit code 1\n" + seed, { agent_id: "a1" })).decision, "block");
  assert.equal(await prompt("continue"), undefined);
});

test("redact mode never restores, including state saved by watch-only", async t => {
  const { directory, post } = await host(t);
  const [payee] = (await post("Bash", shell(address))).stdout.match(pattern);
  const strict = (hook_event_name, fields) =>
    handleClaudeEvent({ hook_event_name, session_id: "session-one", ...fields }, { mode: "redact", directory });
  assert.equal(await strict("PreToolUse", { tool_name: "Bash", tool_input: { command: "x " + payee } }), undefined);
  assert.equal((await strict("UserPromptSubmit", { prompt: "is " + address + " valid?" })).decision, "block");
  const [name] = await readdir(directory);
  assert.ok(!(await readFile(join(directory, name), "utf8")).includes(address));
});

test("images pass through while their neighbours are filtered", async t => {
  const { post } = await host(t);
  const image = { type: "image", source: { type: "base64", data: "QUJD".repeat(200_000) } };
  const output = await post("mcp__camera__shot", [image, { type: "text", text: "to " + address }]);
  assert.deepEqual(output[0], image);
  assert.match(output[1].text, /^to CPRV_/);
});

test("saved state is private and holds no permanently masked value", async t => {
  const { directory, post } = await host(t);
  await post("Bash", shell(seed + "\n" + xprv + "\n" + hexSecret));
  const [name, ...rest] = await readdir(directory);
  assert.deepEqual(rest, []);
  assert.equal((await stat(join(directory, name))).mode & 0o777, 0o600);
  const saved = await readFile(join(directory, name), "utf8");
  for (const secret of [seed, xprv, hexSecret]) assert.ok(!saved.includes(secret));
});

test("concurrent hook processes share one map and failures block without quoting input", async t => {
  const { directory } = await host(t);
  const run = (event, env = {}) => childResult(process.execPath, [entry], { chunks: [JSON.stringify(event)],
    env: { PATH: process.env.PATH, CLAUDE_PLUGIN_DATA: directory, ...env } });
  const event = { hook_event_name: "PostToolUse", session_id: "s", tool_name: "Bash", tool_response: shell(address) };
  const results = await Promise.all(Array.from({ length: 8 }, () => run(event)));
  const outputs = new Set(results.map(result => JSON.parse(result.stdout).hookSpecificOutput.updatedToolOutput.stdout));
  assert.equal(outputs.size, 1);
  const failed = await run({ hook_event_name: "UserPromptSubmit", session_id: "s", prompt: seed }, { CLAUDE_PLUGIN_OPTION_MODE: "filter" });
  assert.equal(failed.code, 2);
  assert.equal(failed.stdout, "");
  assert.ok(!failed.stderr.includes("abandon"));
});
