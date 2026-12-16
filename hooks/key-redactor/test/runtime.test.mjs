import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { startGateway } from "../lib/gateway.mjs";
import { completedResponse } from "../lib/responses.mjs";
import { address, testAddress, seed, txid } from "./vectors.mjs";
import { childResult, localToken, messageOutput, responseFor, stubProvider, tokenPattern, upstreamKey } from "./runtime-fixture.mjs";

const executable = fileURLToPath(new URL("../key-redactor.mjs", import.meta.url));
const tool = { type: "function", name: "synthetic_tool", parameters: {
  type: "object", properties: { action: { type: "string", enum: ["a", "b"] }, nested: { type: "object" } },
  required: ["action", "nested"], additionalProperties: false,
} };
const invoke = (name, args, more = {}) => ({ type: "function_call", name, id: "fc_fixture",
  call_id: "call_fixture", status: "completed", arguments: JSON.stringify(args), ...more });
const headers = { authorization: "Bearer " + localToken, "content-type": "application/json" };
const send = (gateway, body, path = "/responses", requestHeaders = headers) => fetch(gateway.url + path, {
  method: "POST", headers: requestHeaders, body: typeof body === "string" ? body : JSON.stringify(body),
});

async function setup(t, callback, options = {}) {
  const stub = await stubProvider(callback);
  t.after(() => stub.close());
  const gateway = await startGateway({
    mode: "filter", upstream: stub.url, clientToken: localToken, upstreamKey, ...options,
  });
  t.after(() => gateway.close());
  return { stub, gateway };
}

test("stdio CLI pairs fragmented inputs, restoration, explicit reveal and errors", async () => {
  const args = [executable, "stdio", "--mode", "filter"];
  const child = spawn(process.execPath, args, { stdio: ["pipe", "pipe", "pipe"] });
  const closed = once(child, "close");
  const out = child.stdout[Symbol.asyncIterator]();
  let line = "";
  const reply = async () => {
    while (!line.includes("\n")) {
      const chunk = await out.next();
      assert.ok(!chunk.done);
      line += chunk.value.toString();
    }
    const [current, ...rest] = line.split("\n");
    line = rest.join("\n");
    return JSON.parse(current);
  };
  const original = JSON.stringify({ op: "redact", value: "日本語 " + address }) + "\n";
  const bytes = Buffer.from(original);
  child.stdin.write(bytes.subarray(0, 26));
  child.stdin.write(bytes.subarray(26, 28));
  child.stdin.write(bytes.subarray(28));
  const redacted = await reply();
  child.stdin.write(JSON.stringify({ op: "restore-tool", value: { nested: [redacted.value, 1, false] } }) + "\n");
  assert.deepEqual(await reply(), { ok: true, value: { nested: ["日本語 " + address, 1, false] } });
  child.stdin.write(JSON.stringify({ op: "reveal-local", value: redacted.value }) + "\n");
  assert.deepEqual(await reply(), { ok: true, value: "日本語 " + address });
  child.stdin.write('{"value":"' + address + '"BROKEN}\n');
  assert.deepEqual(await reply(), { ok: false, error: "Local crypto privacy operation rejected" });
  child.stdin.end();
  assert.deepEqual(await closed, [0, null]);

  const incomplete = await childResult(process.execPath, args, { chunks: [original.trimEnd()] });
  assert.equal(incomplete.code, 1);
  assert.ok(!JSON.stringify(incomplete).includes(address));
  assert.equal((await childResult(process.execPath, [executable, "stdio"], { chunks: [original] })).code, 1);
  const trusted = await childResult(process.execPath, [executable, "stdio", "--mode", "trusted"], { chunks: [original] });
  assert.deepEqual(JSON.parse(trusted.stdout), { ok: true, value: "日本語 " + address });
});

test("gateway preserves structured arguments, requests, replies, history and tool contract over fragmented SSE", async t => {
  let token;
  const { gateway, stub } = await setup(t, (body, count) => {
    assert.deepEqual(body.tools, [tool]);
    assert.equal(body.store, false);
    const requestText = JSON.stringify(body);
    assert.ok(!requestText.includes(address) && !requestText.includes(testAddress) && !requestText.includes(txid));
    if (count === 1) {
      token = body.input[0].content[0].text.match(tokenPattern)[0];
      return responseFor(body.model, [
        invoke(tool.name, { action: "a", nested: { quoted: JSON.stringify({ addr: token, flag: false }), arr: [token, 15, null] } }),
        messageOutput("Confira " + token + " and " + testAddress + " ☕"),
      ]);
    }
    assert.ok(requestText.includes(token));
    return responseFor(body.model, [messageOutput("Still " + token)]);
  }, { restoreTools: [tool.name] });

  const input = { role: "user", content: [{ type: "input_text", text: "Payee " + address + ", txid: " + txid }] };
  const first = await send(gateway, { model: "fixture", input: [input], stream: true, tools: [tool], store: true });
  assert.equal(first.status, 200);
  const sse = await first.text();
  assert.match(sse, /"type":"response.function_call_arguments.done"/);
  assert.ok(!sse.includes(testAddress));
  const parsed = completedResponse(sse);
  const args = JSON.parse(parsed.output[0].arguments);
  assert.deepEqual(args, { action: "a", nested: { quoted: JSON.stringify({ addr: address, flag: false }), arr: [address, 15, null] } });
  assert.match(parsed.output[1].content[0].text, /^Confira CPRV_.+ and CPRV_.+ ☕$/);
  const next = await send(gateway, { model: "fixture", tools: [tool], input: [input, parsed.output[0],
    { type: "function_call_output", call_id: "call_fixture", output: "Error near " + address + " and " + testAddress }],
  });
  const nextJson = await next.json();
  assert.match(nextJson.output[0].content[0].text, /^Still CPRV_/);
  assert.equal(stub.requests.length, 2);
  assert.equal(stub.requests[0].auth, "Bearer " + upstreamKey);
  assert.ok(!stub.requests.some(request => request.raw.includes(localToken)));
  assert.deepEqual(stub.faults, []);
});

test("unknown and cross-session placeholders, schema literals and unsupported surfaces fail closed", async t => {
  let token;
  const good = await setup(t, body => {
    token = body.input.match(tokenPattern)[0];
    return responseFor(body.model, [messageOutput(token)]);
  });
  assert.equal((await send(good.gateway, { model: "fixture", input: address })).status, 200);
  const { gateway, stub } = await setup(t, body => responseFor(body.model, [invoke(tool.name, { addr: token })]));
  const unknown = await send(gateway, { model: "fixture", input: testAddress, tools: [tool] });
  assert.equal(unknown.status, 502);
  assert.ok(!(await unknown.text()).includes(token));
  const invalid = [
    { model: "fixture", input: address, previous_response_id: "opaque" },
    { model: "fixture", input: address, background: true },
    { model: "fixture", input: address, unrecognized: address },
    { model: "fixture", input: [{ role: "user", content: [{ type: "input_image", image_url: address }] }] },
    { model: "fixture", input: address, tools: [{ ...tool, parameters: { enum: [address] } }] },
    { model: "fixture", input: address, tools: [{ ...tool, parameters: { const: { description: address } } }] },
    { model: "fixture", input: address, tools: [{ ...tool, parameters: { properties: { [address]: { type: "string" } } } }] },
  ];
  for (const body of invalid) {
    const res = await send(gateway, body);
    assert.equal(res.status, 400);
    assert.ok(!(await res.text()).includes(address));
  }
  for (const [pathname, requestHeaders, status] of [
    ["/responses/compact", headers, 404], ["/responses", { "content-type": "application/json" }, 401],
  ]) {
    assert.equal((await send(gateway, { model: "fixture", input: address }, pathname, requestHeaders)).status, status);
  }
  assert.equal((await send(gateway, '{"model":"fixture","input":"' + address + '"BROKEN}')).status, 400);
  assert.equal(stub.requests.length, 1);
  assert.deepEqual(stub.faults, []);
});

test("gateway masks tool and JSON Schema prose without changing the contract", async t => {
  const contact = "account@example.test";
  const parameters = { type: "object", properties: { description: { type: "string", title: contact,
    description: "Payment destination " + address, enum: ["one", "two"] } }, required: ["description"] };
  const tools = [{ type: "namespace", name: "wallet", description: contact,
    tools: [{ ...tool, description: address, parameters }] }];
  const { gateway, stub } = await setup(t, body => {
    const [wallet] = body.tools;
    const [definition] = wallet.tools;
    const [mailToken, addressToken] = body.input.split(" ");
    assert.match(mailToken, tokenPattern);
    assert.match(addressToken, tokenPattern);
    assert.equal(wallet.description, mailToken);
    assert.equal(definition.description, addressToken);
    assert.deepEqual(definition.parameters, { ...parameters, properties: { description: {
      ...parameters.properties.description, title: mailToken, description: "Payment destination " + addressToken,
    } } });
    return responseFor(body.model, [messageOutput("ok")]);
  });
  assert.equal((await send(gateway, { model: "fixture", input: contact + " " + address, tools })).status, 200);
  assert.ok(!stub.requests[0].raw.includes(contact));
  assert.ok(!stub.requests[0].raw.includes(address));
  assert.deepEqual(stub.faults, []);
});

test("filter failure, upstream error, truncated stream and shell interpolation do not leak", async t => {
  const blocked = await setup(t, () => { throw new Error("Should never call upstream"); }, { maxEntries: 1 });
  assert.equal((await send(blocked.gateway, { model: "fixture", input: address + " " + testAddress })).status, 400);
  assert.equal(blocked.stub.requests.length, 0);
  const { gateway } = await setup(t, (body, count) => {
    if (count === 1) return { httpStatus: 400, debug: seed };
    if (count === 2) return { ...responseFor(body.model, [messageOutput(seed)]), status: "incomplete" };
    return responseFor(body.model, [invoke("exec_command", { cmd: "echo " + body.input.match(tokenPattern)[0] })]);
  });
  for (const stream of [false, true, false]) {
    const result = await send(gateway, { model: "fixture", input: seed, stream,
      tools: [{ type: "function", name: "exec_command" }] });
    assert.equal(result.status, 502);
    assert.ok(!(await result.text()).includes("abandon"));
  }
});

test("restoration allowlist is exact and trusted gateway sends raw JSON", async t => {
  const restricted = await setup(t, body => responseFor(body.model, [
    invoke(tool.name, { addr: body.input.match(tokenPattern)[0] }),
  ]), { restoreTools: ["different_tool"] });
  assert.equal((await send(restricted.gateway, { model: "fixture", input: address, tools: [tool] })).status, 502);

  const trusted = await setup(t, body => responseFor(body.model, [messageOutput(body.input)]), { mode: "trusted" });
  const raw = '{ "model":"fixture", "input":"' + address + '", "background":false }';
  const result = await send(trusted.gateway, raw);
  assert.equal(result.status, 200);
  assert.equal((await result.json()).output[0].content[0].text, address);
  assert.equal(trusted.stub.requests[0].raw, raw);
});

test("filter gateway binds a known thread and accepts only provider-issued opaque reasoning", async t => {
  const reasoning = { id: "rs_fixture", type: "reasoning", summary: [], encrypted_content: "synthetic_provider_opaque" };
  const { gateway, stub } = await setup(t, body => responseFor(body.model, [reasoning, messageOutput("ok")]));
  const makeBody = (...input) => ({ model: "fixture", input });
  const input = { type: "message", role: "user", content: [{ type: "input_text", text: address }] };
  const firstThread = { ...headers, "thread-id": "synthetic-a", "session-id": "shared-session" };
  const forkThread = { ...headers, "thread-id": "synthetic-b", "session-id": "shared-session" };
  const forged = { ...reasoning, encrypted_content: address };
  assert.equal((await send(gateway, makeBody(input, forged), "/responses", firstThread)).status, 400);
  assert.equal(stub.requests.length, 0);
  assert.equal((await send(gateway, makeBody(input), "/responses", firstThread)).status, 200);
  assert.equal((await send(gateway, makeBody(input, reasoning), "/responses", firstThread)).status, 200);
  assert.equal(stub.requests[1].body.input[1].encrypted_content, reasoning.encrypted_content);
  assert.equal((await send(gateway, makeBody(input), "/responses", forkThread)).status, 409);
  assert.equal((await send(gateway, makeBody(input))).status, 409);
  assert.equal(stub.requests.length, 2);
});

test("explicit namespaced custom text restoration rejects a grammar input", async t => {
  const custom = { type: "custom", name: "inspect", format: { type: "text" } };
  const catalog = code => [{ type: "namespace", name: "local_wallet", tools: [code] }];
  const { gateway } = await setup(t, body => responseFor(body.model, [
    { type: "custom_tool_call", status: "completed", id: "ct_fixture", call_id: "call_custom",
      name: custom.name, namespace: "local_wallet", input: body.input.match(tokenPattern)[0] },
  ]), { restoreTools: ["local_wallet:inspect"] });
  const permitted = await send(gateway, { model: "fixture", input: address, tools: catalog(custom) });
  assert.equal(permitted.status, 200);
  assert.equal((await permitted.json()).output[0].input, address);
  const grammar = { ...custom, format: { type: "grammar", syntax: "lark", definition: 'start: /.+/' } };
  const denied = await send(gateway, { model: "fixture", input: address, tools: catalog(grammar) });
  assert.equal(denied.status, 502);
  assert.ok(!(await denied.text()).includes(address));
});

test("gateway CLI listens locally, emits only its address, and serves JSON", async t => {
  const stub = await stubProvider(body => responseFor(body.model, [messageOutput(body.input)]));
  t.after(() => stub.close());
  const child = spawn(process.execPath, [executable, "gateway", "--mode", "filter", "--upstream", stub.url], {
    env: { ...process.env, CRYPTO_PRIVACY_CLIENT_TOKEN: localToken, CRYPTO_PRIVACY_UPSTREAM_KEY: upstreamKey },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = once(child, "close");
  t.after(async () => { child.kill("SIGTERM"); await closed; });
  const [output] = await once(child.stdout, "data");
  const announcement = JSON.parse(output);
  assert.equal(announcement.mode, "filter");
  assert.match(announcement.url, /^http:\/\/127\.0\.0\.1:\d+\/v1$/);
  assert.ok(!output.toString().includes(localToken));
  const reply = await send(announcement, { model: "fixture", input: address });
  assert.equal(reply.status, 200);
  assert.match((await reply.json()).output[0].content[0].text, tokenPattern);
});

test("paired gateway requests in flight share one local map, with no upstream secret", async t => {
  const { gateway, stub } = await setup(t, body => responseFor(body.model, [messageOutput(body.input)]));
  const output = await Promise.all(Array.from({ length: 4 }, () => send(gateway, { model: "fixture", input: address })));
  const replies = await Promise.all(output.map(response => response.json()));
  assert.equal(stub.requests.length, 4);
  assert.ok(!stub.requests.some(request => request.raw.includes(address)));
  assert.ok(replies.every(reply => reply.output[0].content[0].text === replies[0].output[0].content[0].text));
});

for (const mode of ["watch-only", "redact"]) {
  test(mode + " protects tool literals and placeholders, preserves thread binding and the existing tool list", async t => {
    let masked;
    const { gateway, stub } = await setup(t, body => {
      masked = body.input.split(" | ");
      return responseFor(body.model, [invoke(tool.name, { action: "a",
        nested: { seed: masked[1], literal: seed, address: masked[0] } }), messageOutput(seed)]);
    }, { mode, restoreTools: [tool.name] });
    const payload = { model: "fixture", input: address + " | " + seed, tools: [tool], stream: true };
    const result = await send(gateway, payload, "/responses", { ...headers, "thread-id": "one" });
    assert.equal(result.status, 200);
    const output = completedResponse(await result.text()).output;
    assert.match(masked[0], tokenPattern);
    assert.match(masked[1], tokenPattern);
    assert.deepEqual(JSON.parse(output[0].arguments).nested, {
      seed: masked[1], literal: masked[1], address: mode === "watch-only" ? address : masked[0],
    });
    assert.equal(output[1].content[0].text, masked[1]);
    const foreign = await send(gateway, payload, "/responses", { ...headers, "thread-id": "two" });
    assert.equal(foreign.status, 409);
    assert.equal(stub.requests.length, 1);
    assert.ok(!stub.requests[0].raw.includes(address) && !stub.requests[0].raw.includes(seed));
    const restricted = await setup(t, body => responseFor(body.model, [
      invoke(tool.name, { nested: { value: body.input } }),
    ]), { mode });
    const forbidden = await send(restricted.gateway, { ...payload, input: address });
    assert.equal(forbidden.status, mode === "redact" ? 200 : 502);
    assert.ok(!(await forbidden.text()).includes(address));
  });
}

test("watch-only gateway keeps the blinder masked when a tool receives the asset ID", async t => {
  const blinder = "42".repeat(32);
  const input = "asset ID: " + txid + " | ASSET_BLINDER: " + blinder;
  let tokens;
  const { gateway, stub } = await setup(t, body => {
    tokens = body.input.match(new RegExp(tokenPattern, "g"));
    return responseFor(body.model, [invoke(tool.name, { action: "a", nested: { values: tokens } })]);
  }, { mode: "watch-only", restoreTools: [tool.name] });
  const response = await send(gateway, { model: "fixture", input, tools: [tool], stream: true });
  assert.equal(response.status, 200);
  assert.equal(tokens.length, 2);
  assert.ok(!stub.requests[0].raw.includes(blinder) && !stub.requests[0].raw.includes(txid));
  const result = completedResponse(await response.text());
  assert.deepEqual(JSON.parse(result.output[0].arguments).nested.values, [txid, tokens[1]]);
});
