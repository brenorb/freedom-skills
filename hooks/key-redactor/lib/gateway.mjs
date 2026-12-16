import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { sha256, utf8 } from "./encoding.mjs";
import { completedMessage, filterMessagesRequest, filterMessagesResponse, messageStream } from "./messages.mjs";
import { completedResponse, filterRequest, filterResponse, responseStream } from "./responses.mjs";
import { parseJson, PrivacyError, PrivacySession } from "./session.mjs";

export const MAX_REQUEST = 8 * 1024 * 1024;
const MAX_RESPONSE = 16 * 1024 * 1024;

export async function readBytes(source, limit) {
  const chunks = [];
  let length = 0;
  for await (const chunk of source) {
    length += chunk.length;
    if (length > limit) throw new PrivacyError("Privacy payload too large");
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

function sendError(res, status, message) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify({ error: { type: "crypto_privacy_error", message } }));
}

function anthropicHeaders(request, headers) {
  const version = request.headers["anthropic-version"] ?? "2023-06-01";
  if (typeof version !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(version)) {
    throw new PrivacyError("Invalid Anthropic version header");
  }
  headers["anthropic-version"] = version;
  const beta = request.headers["anthropic-beta"];
  if (beta !== undefined) {
    if (typeof beta !== "string" || beta.length > 1024
      || beta.split(",").some(flag => !/^[a-z0-9-]+-(?:\d{8}|\d{4}-\d{2}-\d{2})$/.test(flag.trim()))) {
      throw new PrivacyError("Invalid Anthropic beta header");
    }
    headers["anthropic-beta"] = beta;
  }
}

export async function startGateway({
  mode, mask32 = false, elementsNetworks, port = 0, upstream, clientToken, upstreamKey, restoreTools,
  wireApi = "responses",
  timeoutMs = 180_000, maxEntries, maxMapBytes,
}) {
  const session = new PrivacySession({ mode, mask32, elementsNetworks, maxEntries, maxMapBytes });
  const anthropic = wireApi === "anthropic-messages";
  const route = anthropic ? "messages" : "responses";
  const target = new URL(upstream);
  if (!["responses", "anthropic-messages"].includes(wireApi)
    || target.username || target.password || target.search || target.hash || !target.pathname.endsWith("/" + route)
    || (target.protocol !== "https:" && !(target.protocol === "http:" && target.hostname === "127.0.0.1"))
    || !Number.isInteger(port) || port < 0 || port > 65535
    || !Number.isInteger(timeoutMs) || timeoutMs < 1
    || typeof clientToken !== "string" || !/^[A-Za-z0-9_-]{24,}$/.test(clientToken)
    || clientToken === upstreamKey) {
    throw new PrivacyError("Invalid gateway configuration");
  }
  const bearerDigest = sha256("Bearer " + clientToken);
  const keyDigest = sha256(clientToken);
  const allowed = restoreTools && new Set(restoreTools.map(name => name.includes(":") ? name : ":" + name));
  const opaque = new Set();
  let active = 0;
  let boundThread;
  const paths = ["/v1/" + route, "/" + route];
  const betaPaths = anthropic ? paths.map(path => path + "?beta=true") : [];
  const server = createServer({ requestTimeout: 30_000, headersTimeout: 15_000 }, async (req, res) => {
    const correctToken = timingSafeEqual(sha256(req.headers.authorization ?? ""), bearerDigest)
      || (anthropic && timingSafeEqual(sha256(req.headers["x-api-key"] ?? ""), keyDigest));
    if (!correctToken) {
      sendError(res, 401, "Local gateway authentication required");
      req.resume();
      return;
    }
    if (req.method !== "POST" || (!paths.includes(req.url) && !betaPaths.includes(req.url))) {
      sendError(res, 404, "Unsupported local gateway route");
      req.resume();
      return;
    }
    if (active === 4) {
      sendError(res, 429, "Local gateway is busy");
      req.resume();
      return;
    }
    const controller = new AbortController();
    res.once("close", () => controller.abort());
    active++;
    let forwarded = false;
    try {
      const raw = await readBytes(req.iterator({ destroyOnReturn: false }), MAX_REQUEST);
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] ?? "")
        || ![undefined, "identity"].includes(req.headers["content-encoding"])) {
        throw new PrivacyError("Expected uncompressed JSON");
      }
      const body = parseJson(utf8.decode(raw));
      // Prefer Codex's thread ID. Forks can intentionally reuse a session or
      // cache identifier. A bare Responses client shares the process scope.
      const thread = anthropic ? req.headers["x-claude-code-session-id"] ?? null
        : req.headers["thread-id"] ?? req.headers["session-id"] ?? null;
      if (mode !== "trusted" && boundThread !== undefined && thread !== boundThread) {
        sendError(res, 409, "Local privacy gateway is bound to a different conversation");
        return;
      }
      const filtered = (anthropic ? filterMessagesRequest : filterRequest)(body, session, opaque);
      if (mode !== "trusted") boundThread = thread;
      const outgoing = mode === "trusted" ? raw : JSON.stringify(filtered);
      if (Buffer.byteLength(outgoing) > MAX_REQUEST) throw new PrivacyError("Filtered request too large");
      const headers = { "content-type": "application/json",
        accept: body.stream ? "text/event-stream" : "application/json" };
      const destination = new URL(target);
      if (anthropic) {
        anthropicHeaders(req, headers);
        if (upstreamKey) headers["x-api-key"] = upstreamKey;
        if (betaPaths.includes(req.url)) destination.search = "?beta=true";
      } else if (upstreamKey) {
        headers.authorization = "Bearer " + upstreamKey;
      }
      const signal = AbortSignal.any([AbortSignal.timeout(timeoutMs), controller.signal]);
      forwarded = true;
      const result = await fetch(destination, {
        method: "POST", headers, redirect: "error", signal,
        body: outgoing,
      });
      const type = result.headers.get("content-type") ?? "";
      if (!result.ok || !result.body) {
        await result.body?.cancel();
        throw new PrivacyError("Upstream request failed");
      }
      const returned = await readBytes(result.body, MAX_RESPONSE);
      if (mode === "trusted") {
        if (!/^(?:application\/json|text\/event-stream)(?:\s*;|$)/i.test(type)) {
          throw new PrivacyError("Unexpected upstream content type");
        }
        res.writeHead(result.status, { "content-type": type, "cache-control": "no-store" }).end(returned);
        return;
      }
      const eventStream = /^text\/event-stream(?:\s*;|$)/i.test(type);
      const json = /^application\/json(?:\s*;|$)/i.test(type);
      if ((body.stream && !eventStream) || (!body.stream && !json)) {
        throw new PrivacyError("Unexpected upstream content type");
      }
      const text = utf8.decode(returned);
      let response;
      if (anthropic) {
        const completed = eventStream ? completedMessage(text) : undefined;
        const output = filterMessagesResponse(completed?.message ?? parseJson(text), filtered, session, allowed, opaque);
        response = eventStream ? messageStream(output, completed) : JSON.stringify(output);
      } else {
        const output = filterResponse(eventStream ? completedResponse(text) : parseJson(text), filtered, session, allowed, opaque);
        response = eventStream ? responseStream(output) : JSON.stringify(output);
      }
      if (Buffer.byteLength(response) > MAX_RESPONSE) throw new PrivacyError("Privacy response too large");
      res.writeHead(200, { "content-type": eventStream ? "text/event-stream" : "application/json", "cache-control": "no-store" });
      res.end(response);
    } catch {
      if (!res.destroyed) {
        sendError(res, forwarded ? 502 : 400, forwarded
          ? "Local crypto privacy gateway rejected the upstream response"
          : "Local crypto privacy gateway rejected the request");
      }
      if (!req.complete) req.resume();
    } finally {
      active--;
    }
  });
  server.on("upgrade", (_request, socket) => socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n"));
  server.on("clientError", (_error, socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    url: "http://127.0.0.1:" + server.address().port + (anthropic ? "" : "/v1"),
    close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }),
  };
}
