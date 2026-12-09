import assert from "node:assert/strict";
import { test } from "node:test";
import { completedMessage, filterMessagesRequest, filterMessagesResponse, messageStream } from "../lib/messages.mjs";
import { PrivacySession } from "../lib/session.mjs";
import { tokenPattern } from "./runtime-fixture.mjs";
import { address, seed, testAddress } from "./vectors.mjs";

const session = () => new PrivacySession({ mode: "filter" });
const text = text => ({ type: "text", text });
const tool = { name: "Bash", input_schema: { type: "object", properties: { command: { type: "string" } } } };
const request = (...messages) => ({ model: "fixture", max_tokens: 100, messages, tools: [tool] });
const message = (role, content) => ({ role, content });
const toolUse = (name, input) => ({ type: "tool_use", name, id: "toolu_fixture", input });
const assistant = (content, stop_reason = "end_turn") => ({
  type: "message", role: "assistant", content, stop_reason, stop_sequence: null,
});

test("Messages request masks system, tool arguments and text results while keeping structural fields", () => {
  const filter = session();
  const args = { command: "printf '" + address + "'" };
  const result = { type: "tool_result", tool_use_id: "toolu_fixture",
    content: [text("Error " + testAddress)], is_error: true };
  const body = {
    ...request(message("user", address), message("assistant", [toolUse("Bash", args)]), message("user", [result])),
    system: [text("x-anthropic-billing-header: cc_version=synth; cch=00000;"), text("Inspect " + testAddress)],
  };
  const masked = filterMessagesRequest(body, filter, new Set());
  assert.deepEqual(masked.tools, [tool]);
  const first = masked.messages[0].content;
  assert.match(first, tokenPattern);
  assert.equal(masked.messages[1].content[0].input.command, "printf '" + first + "'");
  const output = masked.messages[2].content[0];
  assert.equal(output.is_error, true);
  assert.equal(output.tool_use_id, "toolu_fixture");
  assert.match(output.content[0].text, /^Error CPRV_/);
  assert.ok(masked.system[0].text.includes(output.content[0].text.slice(6)));
  assert.equal(masked.system.length, 2);
  assert.ok(!JSON.stringify(masked).includes(address));
  assert.ok(!JSON.stringify(masked).includes(testAddress));
});

test("Messages masks tool descriptions and schema annotations with the same token as user content", () => {
  const body = request(message("user", address));
  const input_schema = { type: "object", properties: { command: { type: "string", description: address } } };
  const tools = [{ ...tool, description: "Destination " + address, input_schema }];
  const masked = filterMessagesRequest({ ...body, tools }, session(), new Set());
  const token = masked.messages[0].content;
  assert.match(token, tokenPattern);
  assert.deepEqual(masked.tools, [{ ...tool, description: "Destination " + token,
    input_schema: { ...input_schema, properties: { command: { type: "string", description: token } } } }]);
});

test("Messages rejects unsupported content and sensitive schema values", () => {
  const filter = session();
  const opaque = new Set();
  const body = request(message("user", "Inspect this"));
  for (const candidate of [
    { ...body, mcp_servers: [{ name: "remote", url: "https://example.test/" }] },
    { ...body, container: "synthetic" },
    { ...body, tools: [{ ...tool, type: "web_search_20250305" }] },
    { ...body, tools: [{ ...tool, input_schema: { const: { description: address } } }] },
    request(message("user", [{ type: "image", source: { type: "base64", data: "test" } }])),
    request(message("user", [{ type: "tool_result", tool_use_id: "toolu_fixture", content: [{ type: "image" }] }])),
  ]) {
    assert.throws(() => filterMessagesRequest(candidate, filter, opaque));
  }
});

test("Messages response restores permitted tools, checks shell syntax and masks assistant text", () => {
  const filter = session();
  const token = filter.redact(address);
  const opaque = new Set();
  const reply = assistant([text("Address " + testAddress), toolUse("Bash", { command: "printf '" + token + "'" })], "tool_use");
  const output = filterMessagesResponse(reply, request(), filter, undefined, opaque);
  assert.match(output.content[0].text, /^Address CPRV_/);
  assert.equal(output.content[1].input.command, "printf '" + address + "'");
  assert.throws(() => filterMessagesResponse(reply, request(), filter, new Set([":Read"]), opaque), /cannot be restored/);
  const mnemonic = filter.redact(seed);
  const unsafe = assistant([toolUse("Bash", { command: "printf '" + mnemonic + "'" })], "tool_use");
  assert.throws(() => filterMessagesResponse(unsafe, request(), filter, undefined, opaque), /cannot be restored/);
  assert.throws(() => filterMessagesResponse({ ...reply, stop_reason: "max_tokens" }, request(), filter, undefined, opaque),
    /Incomplete upstream Anthropic tool call/);
});

test("Messages preserves same-session signed thinking and rejects forged or sensitive thinking", () => {
  const filter = session();
  const opaque = new Set();
  const signed = { type: "thinking", thinking: "ordinary thinking", signature: "synthetic_sign" };
  const sealed = { type: "redacted_thinking", data: "synthetic_ciphertext" };
  const reply = assistant([signed, sealed, text("result")]);
  assert.deepEqual(filterMessagesResponse(reply, request(), filter, undefined, opaque).content, reply.content);
  const replay = request(message("assistant", [signed, sealed]));
  assert.deepEqual(filterMessagesRequest(replay, filter, opaque).messages[0].content, [signed, sealed]);
  const foreign = new Set();
  assert.throws(() => filterMessagesRequest(replay, filter, foreign), /Unsupported Anthropic message content/);
  const leak = assistant([{ ...signed, thinking: "Wallet address " + address }]);
  assert.throws(() => filterMessagesResponse(leak, request(), filter, undefined, opaque), /Sensitive value/);
});

test("Messages SSE collects multiple final deltas and rejects truncation", () => {
  const frames = [
    { type: "message_start", message: { ...assistant([]), stop_reason: null, usage: { input_tokens: 3 } } },
    { type: "content_block_start", index: 0, content_block: toolUse("Bash", {}) },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: '{"command":"' } },
    { type: "content_block_delta", index: 0, delta: { type: "input_json_delta", partial_json: 'printf test"}' } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: {}, usage: { output_tokens: 2 } },
    { type: "message_delta", delta: { stop_reason: "tool_use", stop_sequence: null }, usage: { output_tokens: 7 } },
    { type: "message_stop" },
  ];
  const sse = events => events.map(event => "data: " + JSON.stringify(event) + "\r\n\r\n").join("");
  const completed = completedMessage(sse(frames));
  assert.equal(completed.message.content[0].input.command, "printf test");
  assert.equal(completed.final.usage.output_tokens, 7);
  assert.deepEqual(completedMessage(messageStream(completed.message, completed)), completed);
  assert.throws(() => completedMessage(sse(frames.slice(0, -1))), /Incomplete upstream Anthropic stream/);
  assert.throws(() => completedMessage(sse([...frames, { type: "error" }])), /Trailing upstream Anthropic event/);
  assert.throws(() => completedMessage(sse(frames.filter((_, i) => i !== 3))), /JSON/);
});
