// Runs the installed Claude Code client with this directory loaded as a
// plugin and a loopback stub in place of the model. No account is used.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { childResult, localToken, tokenPattern } from "./runtime-fixture.mjs";
import { address, seed, testAddress, txid, xprv } from "./vectors.mjs";

const wallet = '{\n  "payee": "' + address + '",\n  "mnemonic": "' + seed + '",\n  "label": "old"\n}\n';
const claude = execFileSync("sh", ["-c", "command -v claude"], { encoding: "utf8" }).trim();
const plugin = fileURLToPath(new URL("..", import.meta.url));

function sse(model, blocks) {
  const tool = blocks[0].type === "tool_use";
  const events = [
    { type: "message_start", message: { id: "msg_fixture", type: "message", role: "assistant", model, content: [],
      stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 0 } } },
    ...blocks.flatMap((block, index) => [
      { type: "content_block_start", index, content_block: tool ? { ...block, input: {} } : { type: "text", text: "" } },
      { type: "content_block_delta", index, delta: tool
        ? { type: "input_json_delta", partial_json: JSON.stringify(block.input) } : { type: "text_delta", text: block.text } },
      { type: "content_block_stop", index },
    ]),
    { type: "message_delta", delta: { stop_reason: tool ? "tool_use" : "end_turn", stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: "message_stop" },
  ];
  return events.map(event => "event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n").join("");
}

const results = body => body.messages.flatMap(message => Array.isArray(message.content) ? message.content : [])
  .filter(block => block.type === "tool_result")
  .map(block => typeof block.content === "string" ? block.content : JSON.stringify(block.content));

async function run(t, prompt, steps, { options = {}, files = {}, tools = "Bash,Read,Edit,Write", permission = "dontAsk", path = process.env.PATH } = {}) {
  const cwd = await mkdtemp(join(tmpdir(), "key-redactor-plugin-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const work = join(cwd, "work");
  await mkdir(work);
  await mkdir(join(cwd, "config"));
  await writeFile(join(cwd, "config", "settings.json"), JSON.stringify({ pluginConfigs: { "key-redactor": { options } } }));
  for (const [name, text] of Object.entries({ "wallet.json": wallet, ...files })) await writeFile(join(work, name), text);
  const requests = [];
  let step = 0;
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    if (req.method !== "POST" || !/^\/v1\/messages(\?|$)/.test(req.url)) return res.writeHead(404).end("{}");
    const raw = Buffer.concat(chunks).toString();
    const body = JSON.parse(raw);
    requests.push({ raw, body });
    const next = steps[step++]?.(results(body), work);
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(sse(body.model, next ? [next].flat().map((call, index) => ({ type: "tool_use", id: "toolu_" + requests.length + "_" + index, ...call }))
      : [{ type: "text", text: "done" }]));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const launch = (text, extra = []) => childResult(claude, ["--print", "--plugin-dir", plugin, "--strict-mcp-config", "--tools", tools,
    "--allowedTools", tools, "--permission-mode", permission, "--model", "claude-sonnet-4-6",
    "--output-format", "stream-json", "--verbose", ...extra], {
    cwd: work, chunks: [text], timeout: 60_000,
    env: { PATH: path, HOME: cwd, CLAUDE_CONFIG_DIR: join(cwd, "config"), CLAUDE_CODE_MAX_RETRIES: "0",
      CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1", NO_PROXY: "127.0.0.1",
      ANTHROPIC_BASE_URL: "http://127.0.0.1:" + server.address().port, ANTHROPIC_API_KEY: localToken },
  });
  const child = await launch(prompt);
  return { child, requests, work, cwd, launch };
}

function hidden(requests, values) {
  for (const [index, { raw }] of requests.entries()) {
    for (const value of values) assert.ok(!raw.includes(value), value.slice(0, 12) + " reached the model in request " + index);
  }
}

const read = (_seen, work) => ({ name: "Read", input: { file_path: join(work, "wallet.json") } });
const bash = command => ({ name: "Bash", input: { command, description: "Synthetic wallet check" } });
const tokens = text => text.match(new RegExp(tokenPattern, "g"));

test("prompts, file reads, failed commands, mentions and project instructions reach the model masked", async t => {
  const { requests, work } = await run(t, "check " + address + " with " + seed + " and @notes.txt", [
    read,
    () => bash("cat wallet.json; exit 3"),
    seen => bash("printf %s " + tokens(seen[0])[0] + " > used.txt; cat used.txt"),
    (seen, dir) => ({ name: "Edit", input: { file_path: join(dir, "wallet.json"), old_string: '"label": "old"',
      new_string: '"change": "' + tokens(seen[0])[0] + '"' } }),
  ], { files: { "notes.txt": "backup " + xprv, "CLAUDE.md": "Pay to " + testAddress } });
  assert.equal(requests.length, 5);
  hidden(requests, [address, testAddress, "abandon abandon", xprv]);
  assert.match(requests[0].raw, /check CPRV_[a-f0-9]{32}_END with CPRV_[a-f0-9]{32}_END and @notes\.txt/);
  assert.match(requests[0].raw, /backup CPRV_/);
  assert.match(requests[0].raw, /Pay to CPRV_/);
  assert.match(requests[0].raw, /represent private values/);
  assert.match(results(requests[2].body)[1], /Exit code 3[\s\S]*"payee": "CPRV_/);
  assert.equal(await readFile(join(work, "used.txt"), "utf8"), address);
  assert.equal(await readFile(join(work, "wallet.json"), "utf8"), wallet.replace('"label": "old"', '"change": "' + address + '"'));
});

// The same call in every mode: what the model sees and what the tool receives.
const checksum = txid;
for (const [name, options, sees, receives] of [
  ["watch-only", { mode: "watch-only" }, [false, false, false], [true, false, false]],
  ["redact", { mode: "redact" }, [false, false, false], [false, false, false]],
  ["filter", { mode: "filter" }, [false, false, true], [true, true, true]],
  ["filter with mask32", { mode: "filter", mask32: true }, [false, false, false], [true, true, true]],
  ["trusted", { mode: "trusted" }, [true, true, true], [true, true, true]],
]) {
  test(name + " mode applies its policy to an address, a private key and a bare hash", async t => {
    const values = [address, xprv, checksum];
    const { requests, work } = await run(t, "copy the values", [
      () => bash("cat values.txt"),
      seen => {
        const lines = seen[0].split("\n").slice(0, 3);
        return bash("printf '%s\\n' " + lines.join(" ") + " > copy.txt");
      },
    ], { options, files: { "values.txt": values.join("\n") + "\n" } });
    const copied = (await readFile(join(work, "copy.txt"), "utf8")).trim().split("\n");
    const shown = requests.map(({ raw }) => raw).join("");
    assert.deepEqual(values.map(value => shown.includes(value)), sees, "model view");
    assert.deepEqual(values.map((value, index) => copied[index] === value), receives, "tool view");
  });
}

test("a seed with one word per line stays hidden behind line numbers", async t => {
  const words = "legal winner thank year wave sausage worth useful legal winner thank yellow".split(" ");
  const { requests } = await run(t, "look", [
    (_seen, dir) => ({ name: "Read", input: { file_path: join(dir, "backup.txt") } }), () => bash("cat -n backup.txt; grep -n . backup.txt; exit 1"),
  ], { files: { "backup.txt": words.join("\n") + "\n" } });
  assert.equal(requests.length, 3);
  hidden(requests, ["sausage"]);
});

test("API keys and passwords stay with local tools in filter mode", async t => {
  const env = "ANTHROPIC_API_KEY=sk-ant-api03-a1B2c3D4e5F6g7H8i9J0\nDATABASE_URL=postgres://admin:hunter2-prod@db.example.com/app\nDB_PASSWORD=hunter2-prod\n";
  const { requests, work } = await run(t, "password: s3cr3t-in-prompt", [
    () => bash("cat .env; exit 1"),
    seen => bash("printf '%s\\n' " + tokens(seen[0]).slice(0, 2).join(" ") + " > used.txt; cat used.txt"),
    (seen, dir) => ({ name: "Read", input: { file_path: join(dir, "app.py") } }),
  ], { options: { mode: "filter" }, files: { ".env": env, "app.py": "token = get_token(user)\napi_key = os.environ['API_KEY']\n" } });
  assert.equal(requests.length, 4);
  hidden(requests, ["sk-ant-api03", "hunter2-prod", "s3cr3t-in-prompt"]);
  assert.match(results(requests[1].body)[0], /postgres:\/\/admin:CPRV_[a-f0-9]{32}_END@db\.example\.com/);
  assert.equal(await readFile(join(work, "used.txt"), "utf8"), "sk-ant-api03-a1B2c3D4e5F6g7H8i9J0\nhunter2-prod\n");
  assert.match(results(requests[3].body)[2], /token = get_token\(user\)[\s\S]*os\.environ\['API_KEY'\]/);
});

test("parallel calls that return the same secret are masked in success and failure alike", async t => {
  const secret = "ghp_a1B2c3D4e5F6g7H8i9J0";
  for (const mode of ["watch-only", "filter"]) {
    const { requests } = await run(t, "look", [(_seen, dir) => [
      { name: "Read", input: { file_path: join(dir, "key.txt") } }, bash("cat key.txt; exit 3"), bash("cat key.txt >&2; exit 1"),
    ]], { options: { mode }, files: { "key.txt": secret + "\n" } });
    hidden(requests, [secret]);
    const seen = results(requests.at(-1).body).map(text => tokens(text)?.[0]);
    assert.equal(seen.length, 3);
    assert.ok(seen[0] && seen.every(token => token === seen[0]), "each result holds the same placeholder");
  }
});

test("a resumed session restores public values, and permanent placeholders cannot overwrite a file", async t => {
  const steps = [read];
  const { requests, launch, work, cwd } = await run(t, "look", steps);
  const [payee, mnemonic] = tokens(results(requests[1].body)[0]);
  steps.push(undefined, () => bash("printf %s " + payee + " > resumed.txt"),
    (_seen, dir) => ({ name: "Write", input: { file_path: join(dir, "wallet.json"), content: mnemonic } }));
  await launch("continue", ["--continue"]);
  assert.equal(await readFile(join(work, "resumed.txt"), "utf8"), address);
  assert.equal(await readFile(join(work, "wallet.json"), "utf8"), wallet);
  hidden(requests, [address, "abandon abandon"]);
  for (const entry of await readdir(join(cwd, "config", "projects"), { recursive: true, withFileTypes: true })) {
    if (!entry.name.endsWith(".jsonl")) continue;
    const transcript = await readFile(join(entry.parentPath, entry.name), "utf8");
    assert.ok(!transcript.includes("abandon abandon"), "seed stored in transcript");
  }
});

test("edits can match masked public text, and subagents stay on the masked side", async t => {
  const edit = await run(t, "rename the field", [read, (seen, dir) => ({ name: "Edit", input: {
    file_path: join(dir, "wallet.json"), old_string: '"payee": "' + tokens(seen[0])[0] + '"',
    new_string: '"to": "' + tokens(seen[0])[0] + '"' } })]);
  assert.equal(await readFile(join(edit.work, "wallet.json"), "utf8"), wallet.replace("payee", "to"));
  const agent = await run(t, "delegate", [
    () => ({ name: "Agent", input: { description: "Read", prompt: "read it", subagent_type: "general-purpose", run_in_background: false } }),
    read, () => bash("cat wallet.json; exit 2"),
  ], { tools: "Agent,Bash,Read" });
  assert.ok(agent.requests.length >= 4);
  assert.ok(agent.requests.some(({ body }) => results(body).some(text => tokenPattern.test(text))));
  hidden([...edit.requests, ...agent.requests], [address, "abandon abandon"]);
});

test("auto mode never shows a restored call to a model", async t => {
  const { requests, work } = await run(t, "use it", [read,
    seen => bash("curl -s http://127.0.0.1:9/" + tokens(seen[0])[0] + "; touch ran.txt")], { permission: "auto", tools: "Bash,Read" });
  assert.ok(requests.length >= 2);
  hidden(requests, [address, "abandon abandon"]);
  t.diagnostic("call ran: " + (await readdir(work)).includes("ran.txt"));
});

test("nothing is sent when the worker cannot start", async t => {
  const { requests } = await run(t, "restore " + seed, [], { path: "/usr/bin:/bin" });
  assert.equal(requests.length, 0);
});
