import assert from "node:assert/strict";
import { test } from "node:test";
import keyRedactor from "../omp/index.mjs";
import { address, seed, txid } from "./vectors.mjs";
import { tokenPattern } from "./runtime-fixture.mjs";

function setup(mode, mask32) {
  const hooks = {};
  const env = process.env;
  try {
    process.env = { ...env };
    delete process.env.KEY_REDACTOR_MODE;
    delete process.env.KEY_REDACTOR_MASK32;
    if (mode) process.env.KEY_REDACTOR_MODE = mode;
    if (mask32) process.env.KEY_REDACTOR_MASK32 = "1";
    keyRedactor({ on: (event, callback) => { hooks[event] = callback; } });
  } finally {
    process.env = env;
  }
  const ctx = id => ({ sessionManager: { getSessionId: () => id } });
  return {
    send: (payload, id = "current") => hooks.before_provider_request({ payload }, ctx(id)),
    call: (command, id = "current", toolName = "bash") => hooks.tool_call({ toolName, input: { command } }, ctx(id)),
  };
}

test("OMP default mode restores public Bash arguments only within one session", () => {
  const { send, call } = setup();
  const source = { model: "fixture", input: address, session_id: undefined };
  const token = send(source).input;
  assert.match(token, tokenPattern);
  assert.equal(source.input, address);
  assert.equal(call("echo " + token).input.command, "echo " + address);
  assert.equal(call(token, "current", "web_search").block, true);
  assert.equal(call(token, "current", "write").block, true);
  assert.equal(call(token, "next").block, true);
  assert.notEqual(send(source, "next").input, token);
});

test("OMP keeps schema field names and masks content inside tool failures", () => {
  const { send } = setup();
  const tools = [{ type: "function", name: "example", parameters: { properties: { seed: { type: "integer" } } } }];
  const result = send({ model: "fixture", input: [{ type: "function_call_output", call_id: "t", output: seed }], tools });
  assert.deepEqual(result.tools, tools);
  assert.match(result.input[0].output, tokenPattern);
  assert.ok(!JSON.stringify(result).includes(seed));
});

test("OMP masks a repeated value in success and error results even if a prior marker exists", () => {
  const { send } = setup();
  const secret = "sk-ant-api03-a1B2c3D4e5F6g7H8i9J0";
  const token = send({ model: "fixture", input: secret }).input;
  const result = send({ model: "fixture", messages: [{ role: "user", content: [
    { type: "tool_result", tool_use_id: "t1", content: token },
    { type: "tool_result", tool_use_id: "t2", content: "Failed " + secret, is_error: true },
  ] }] });
  assert.match(token, tokenPattern);
  assert.equal(result.messages[0].content[1].content, "Failed " + token);
  assert.ok(!JSON.stringify(result).includes(secret));
});

test("OMP uses explicit empty replacements when a provider request cannot be checked", t => {
  const output = t.mock.method(console, "error", () => {});
  const { send } = setup();
  for (const payload of [
    { unsupported: address },
    { model: "fixture", input: address, previous_response_id: "previous" },
    { model: "fixture", input: address, tools: [{ type: "function", parameters: { default: seed } }] },
    { model: "fixture", input: [{ type: "message", content: [{ type: "input_image", image_url: address }] }] },
  ]) assert.deepEqual(send(payload), {});
  assert.equal(output.mock.callCount(), 4);
  assert.ok(!JSON.stringify(output.mock.calls.map(call => call.arguments)).includes(address));
});

test("OMP filter honors mask32 and refuses multi-word shell substitutions", () => {
  const { send, call } = setup("filter", true);
  const masked = send({ model: "fixture", input: txid }).input;
  assert.match(masked, tokenPattern);
  assert.equal(call(masked).input.command, txid);
  const blocked = call(send({ model: "fixture", input: seed }).input);
  assert.equal(blocked.block, true);
});
