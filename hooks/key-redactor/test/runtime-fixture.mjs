import { once } from "node:events";
import { createServer } from "node:http";
import { setImmediate } from "node:timers/promises";
import { spawn } from "node:child_process";

export const localToken = "synthetic_fixture_gateway_token";
export const upstreamKey = "synthetic_fixture_upstream_key";
export const tokenPattern = /CPRV_[a-f0-9]{32}_END/;

export function messageOutput(text) {
  return { id: "msg_fixture", type: "message", role: "assistant", status: "completed",
    content: [{ type: "output_text", text, annotations: [] }] };
}

export function responseFor(model, output) {
  return { object: "response", id: "resp_fixture", status: "completed", created_at: 1, model, output,
    usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } };
}

async function fragmentStream(res, result) {
  let sequence = 0;
  const frames = [];
  const add = (type, fields) => frames.push("event: " + type + "\r\ndata: "
    + JSON.stringify({ type, sequence_number: sequence++, ...fields }) + "\r\n\r\n");
  add("response.created", { response: { ...result, status: "in_progress", output: [] } });
  for (const [output_index, item] of result.output.entries()) {
    const added = { ...item, status: "in_progress" };
    if (item.type === "message") added.content = [];
    if (item.type === "function_call") added.arguments = "";
    add("response.output_item.added", { output_index, item: added });
    const field = item.type === "function_call" ? "arguments" : "text";
    const event = field === "arguments" ? "function_call_arguments" : "output_text";
    const content = field === "arguments" ? item.arguments : item.content?.[0]?.text;
    // Fragment both the JSON event bodies on the wire and the logical model deltas.
    if (content) {
      for (let index = 0; index < content.length; index += 5) {
        add("response." + event + ".delta", { item_id: item.id, output_index, content_index: 0,
          delta: content.slice(index, index + 5) });
      }
    }
    add("response.output_item.done", { output_index, item });
  }
  if (result.status === "completed") add("response.completed", { response: result });
  const bytes = Buffer.from(frames.join(""));
  for (let i = 0; i < bytes.length; i += 83) {
    if (res.destroyed) return;
    res.write(bytes.subarray(i, i + 83));
    await setImmediate();
  }
  res.end();
}

export async function stubProvider(reply) {
  const requests = [];
  const faults = [];
  const server = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const raw = Buffer.concat(chunks).toString("utf8");
      const body = JSON.parse(raw);
      requests.push({ body, raw, auth: req.headers.authorization });
      const result = await reply(body, requests.length, req);
      if (result.httpStatus) {
        res.writeHead(result.httpStatus, { "content-type": "application/json" });
        res.end(JSON.stringify(result));
        return;
      }
      res.writeHead(200, { "content-type": body.stream ? "text/event-stream" : "application/json" });
      if (body.stream) await fragmentStream(res, result);
      else res.end(JSON.stringify(result));
    } catch (error) {
      faults.push(error);
      res.destroy();
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  return { url: "http://127.0.0.1:" + server.address().port + "/v1/responses", requests, faults,
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}

export function childResult(program, args, { cwd, env = process.env, chunks = [], timeout = 45_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(program, args, { cwd, env, stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeout);
    child.stdout.setEncoding("utf8").on("data", data => { stdout += data; });
    child.stderr.setEncoding("utf8").on("data", data => { stderr += data; });
    child.once("error", error => { clearTimeout(timer); reject(error); });
    child.once("close", (code, signal) => { clearTimeout(timer); resolve({ code, signal, stdout, stderr }); });
    child.stdin.on("error", () => {});
    void (async () => {
      for (const chunk of chunks) {
        if (child.stdin.destroyed) break;
        child.stdin.write(chunk);
        await setImmediate();
      }
      child.stdin.end();
    })();
  });
}
