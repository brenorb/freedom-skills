#!/usr/bin/env node
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { parseArgs } from "node:util";
import { utf8 } from "./lib/encoding.mjs";
import { MAX_REQUEST, readBytes, startGateway } from "./lib/gateway.mjs";
import { parseJson, PrivacyError, PrivacySession } from "./lib/session.mjs";

async function writeLine(value) {
  if (!process.stdout.write(JSON.stringify(value) + "\n")) await once(process.stdout, "drain");
}

async function loadState(path) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
}

function stateWriter(path) {
  let saved;
  return async session => {
    const next = JSON.stringify(session.snapshot());
    if (next === saved) return;
    const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
    await mkdir(dirname(path), { recursive: true, mode: 0o700 });
    await writeFile(temporary, next, { mode: 0o600, flag: "wx" });
    await rename(temporary, path);
    saved = next;
  };
}

async function stdio(session, save = async () => {}) {
  let pending = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    let start = 0;
    let newline;
    while ((newline = chunk.indexOf(10, start)) !== -1) {
      if (pending.length + newline - start > MAX_REQUEST) throw new PrivacyError("Line too large");
      const line = Buffer.concat([pending, chunk.subarray(start, newline)]);
      pending = Buffer.alloc(0);
      start = newline + 1;
      if (!line.length) continue;
      try {
        const request = parseJson(utf8.decode(line));
        if (!request || typeof request !== "object" || !Object.hasOwn(request, "value")) throw new PrivacyError("Invalid input");
        let value;
        if (request.op === "redact") value = session.redact(request.value);
        else if (request.op === "restore-tool") value = session.restore(request.value, { syntax: request.syntax, guard: request.guard });
        else if (request.op === "reveal-local") value = session.restore(request.value);
        else throw new PrivacyError("Invalid operation");
        if (Buffer.byteLength(JSON.stringify(value)) > MAX_REQUEST) throw new PrivacyError("Output too large");
        await save(session);
        await writeLine({ ok: true, value });
      } catch {
        await writeLine({ ok: false, error: "Local crypto privacy operation rejected" });
      }
    }
    if (pending.length + chunk.length - start > MAX_REQUEST) throw new PrivacyError("Line too large");
    pending = Buffer.concat([pending, chunk.subarray(start)]);
  }
  if (pending.length > 0) throw new PrivacyError("Incomplete line");
}

async function main() {
  const { positionals: [command, ...extra], values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: "boolean" }, mode: { type: "string" }, "mask32": { type: "boolean", default: false },
      port: { type: "string" }, upstream: { type: "string" }, "restore-tools": { type: "string" },
      "wire-api": { type: "string" }, "elements-network": { type: "string", multiple: true },
      state: { type: "string" },
    },
  });
  if (values.help) {
    process.stdout.write("Usage\n  node key-redactor.mjs stdio --mode watch-only|redact|filter|trusted [--mask32] [--state FILE]\n"
      + "  node key-redactor.mjs gateway --mode watch-only|redact|filter|trusted --upstream URL [--wire-api responses|anthropic-messages] [--port PORT] [--mask32] [--restore-tools LIST]\n"
      + "  node key-redactor.mjs report --mode redact < input.log > sanitized.log\n"
      + "Choose watch-only for public lookup data, redact for permanent placeholders, filter for full restoration, or trusted for passthrough.\n"
      + "All commands accept repeatable --elements-network JSON.\n"
      + "Gateway reads CRYPTO_PRIVACY_CLIENT_TOKEN and optionally CRYPTO_PRIVACY_UPSTREAM_KEY.\n");
    return;
  }
  if (extra.length) throw new PrivacyError("Unexpected arguments");
  const { mode, mask32 } = values;
  const elementsNetworks = values["elements-network"]?.map(value => JSON.parse(value));
  if (values.state !== undefined && (command !== "stdio" || !["watch-only", "redact"].includes(mode))) {
    throw new PrivacyError("State requires stdio in watch-only or redact mode");
  }
  if (["stdio", "report"].includes(command) && values.port === undefined && values.upstream === undefined
    && values["restore-tools"] === undefined && values["wire-api"] === undefined) {
    const session = new PrivacySession({ mode, mask32, elementsNetworks,
      snapshot: values.state === undefined ? undefined : await loadState(values.state) });
    if (command === "report") {
      if (mode !== "redact") throw new PrivacyError("Report requires redact mode");
      const report = session.redact(utf8.decode(await readBytes(process.stdin, MAX_REQUEST)));
      if (Buffer.byteLength(report) > MAX_REQUEST) throw new PrivacyError("Report too large");
      process.stdout.write(report);
    } else await stdio(session, values.state === undefined ? undefined : stateWriter(values.state));
    return;
  }
  if (command !== "gateway" || !values.upstream) throw new PrivacyError("Expected gateway configuration");
  const gateway = await startGateway({
    mode, mask32, elementsNetworks, port: Number(values.port ?? 0), upstream: values.upstream,
    wireApi: values["wire-api"],
    restoreTools: values["restore-tools"]?.split(","),
    clientToken: process.env.CRYPTO_PRIVACY_CLIENT_TOKEN,
    upstreamKey: process.env.CRYPTO_PRIVACY_UPSTREAM_KEY,
  });
  await writeLine({ mode, url: gateway.url });
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { void gateway.close(); });
}

try {
  await main();
} catch {
  process.stderr.write("Local crypto privacy hook stopped. Check mode, settings, and input framing.\n");
  process.exitCode = 1;
}
