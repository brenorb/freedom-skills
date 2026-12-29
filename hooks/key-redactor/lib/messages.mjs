import { sha256 } from "./encoding.mjs";
import { parseJson, PrivacyError } from "./session.mjs";
import { canRestore, isRecord, MODEL_INSTRUCTIONS, restoreArguments, toolCatalogJob } from "./tool-arguments.mjs";

const REQUEST_FIELDS = new Set([
  "model", "messages", "system", "tools", "tool_choice", "metadata", "max_tokens", "stream", "thinking",
  "context_management", "output_config", "temperature", "top_k", "top_p", "stop_sequences", "service_tier",
  "inference_geo", "cache_control", "speed",
]);
const THINKING = new Set(["thinking", "redacted_thinking"]);
const STOP_REASONS = new Set(["end_turn", "max_tokens", "stop_sequence", "refusal", "tool_use", "model_context_window_exceeded"]);

function knownFields(value, fields) {
  return isRecord(value) && Object.keys(value).every(key => fields.includes(key));
}

function assignJob(jobs, value) {
  const slot = jobs.push(value) - 1;
  return transformed => transformed[slot];
}

function signedDigest(block) {
  if (block.type === "thinking" && knownFields(block, ["type", "thinking", "signature", "cache_control"])
    && typeof block.thinking === "string" && typeof block.signature === "string" && block.signature) {
    return sha256(JSON.stringify([block.type, block.thinking, block.signature])).toString("hex");
  }
  if (block.type === "redacted_thinking" && knownFields(block, ["type", "data", "cache_control"])
    && typeof block.data === "string" && block.data) {
    return sha256(JSON.stringify([block.type, block.data])).toString("hex");
  }
  throw new PrivacyError("Unsupported Anthropic thinking block");
}

function textJob(block, jobs, protocol) {
  if (!knownFields(block, ["type", "text", "cache_control", "citations"]) || typeof block.text !== "string"
    || (block.citations != null && (!Array.isArray(block.citations) || block.citations.length))) {
    throw new PrivacyError("Unsupported Anthropic text block");
  }
  const { text, ...structural } = block;
  protocol.push(structural);
  const build = assignJob(jobs, text);
  return masked => ({ ...structural, text: build(masked) });
}

function resultJob(block, jobs, protocol) {
  if (!knownFields(block, ["type", "tool_use_id", "content", "is_error", "cache_control"])
    || typeof block.tool_use_id !== "string" || (block.is_error !== undefined && typeof block.is_error !== "boolean")) {
    throw new PrivacyError("Invalid Anthropic tool result");
  }
  const { content, ...structural } = block;
  protocol.push(structural);
  if (content === undefined) return () => block;
  if (typeof content === "string") {
    const build = assignJob(jobs, content);
    return masked => ({ ...structural, content: build(masked) });
  }
  if (!Array.isArray(content) || content.some(item => item?.type !== "text")) {
    throw new PrivacyError("Unsupported Anthropic tool result content");
  }
  const parts = content.map(item => textJob(item, jobs, protocol));
  return masked => ({ ...structural, content: parts.map(build => build(masked)) });
}

function checkToolUse(block) {
  if (!knownFields(block, ["type", "id", "name", "input", "cache_control"])
    || typeof block.id !== "string" || typeof block.name !== "string" || !isRecord(block.input)) {
    throw new PrivacyError("Invalid Anthropic tool use");
  }
}

function messageJob(message, jobs, protocol, opaque) {
  if (!knownFields(message, ["role", "content"]) || !["user", "assistant"].includes(message.role)) {
    throw new PrivacyError("Invalid Anthropic message");
  }
  const { role, content } = message;
  if (typeof content === "string") {
    const build = assignJob(jobs, content);
    return masked => ({ role, content: build(masked) });
  }
  if (!Array.isArray(content)) throw new PrivacyError("Expected Anthropic message content");
  const parts = content.map(block => {
    if (block?.type === "text") return textJob(block, jobs, protocol);
    if (block?.type === "tool_result" && role === "user") return resultJob(block, jobs, protocol);
    if (block?.type === "tool_use" && role === "assistant") {
      checkToolUse(block);
      const { input, ...structural } = block;
      protocol.push(structural);
      const build = assignJob(jobs, input);
      return masked => ({ ...structural, input: build(masked) });
    }
    if (THINKING.has(block?.type) && role === "assistant" && opaque.has(signedDigest(block))) {
      protocol.push(block.cache_control);
      return () => block;
    }
    throw new PrivacyError("Unsupported Anthropic message content");
  });
  return masked => ({ role, content: parts.map(build => build(masked)) });
}

export function filterMessagesRequest(body, session, opaque) {
  if (session.mode === "trusted") return body;
  if (!isRecord(body) || typeof body.model !== "string" || !Array.isArray(body.messages)
    || Object.keys(body).some(key => !REQUEST_FIELDS.has(key))
    || (body.stream !== undefined && typeof body.stream !== "boolean")
    || (body.tools != null && (!Array.isArray(body.tools) || body.tools.some(tool => !isRecord(tool)
      || typeof tool.name !== "string" || (tool.type !== undefined && tool.type !== "custom"))))) {
    throw new PrivacyError("Unsupported Anthropic Messages request");
  }
  const { messages, system, metadata, tools, ...structural } = body;
  const jobs = [];
  const catalog = toolCatalogJob(tools, "input_schema", jobs);
  const protocol = [structural, catalog.structure];
  const buildMessages = messages.map(message => messageJob(message, jobs, protocol, opaque));
  let buildSystem = () => [];
  if (typeof system === "string") {
    const build = assignJob(jobs, system);
    buildSystem = masked => [build(masked)];
  } else if (system !== undefined) {
    if (!Array.isArray(system) || system.some(block => block?.type !== "text")) {
      throw new PrivacyError("Unsupported Anthropic system instructions");
    }
    const blocks = system.map(block => textJob(block, jobs, protocol));
    buildSystem = masked => blocks.map(build => build(masked));
  }
  const buildMetadata = assignJob(jobs, metadata);
  const protocolIndex = jobs.push(protocol) - 1;
  const masked = session.redact(jobs, { protocol: protocolIndex, validate(output) {
    if (JSON.stringify(output[protocolIndex]) !== JSON.stringify(protocol)) {
      throw new PrivacyError("Sensitive literal in Anthropic protocol or schema");
    }
  } });
  // Claude Code’s provider billing annotation can contain a fingerprint of
  // the original prompt. When filtering, keep only model instructions here.
  const instructions = buildSystem(masked).filter(block =>
    !(typeof block === "string" ? block : block.text).startsWith("x-anthropic-billing-header:"));
  return {
    ...structural,
    ...(tools === undefined ? {} : { tools: catalog.build(masked) }),
    ...(metadata === undefined ? {} : { metadata: buildMetadata(masked) }),
    system: [...instructions.map(block => typeof block === "string" ? { type: "text", text: block } : block),
      { type: "text", text: MODEL_INSTRUCTIONS }],
    messages: buildMessages.map(build => build(masked)),
  };
}

export function filterMessagesResponse(message, request, session, restoreTools, opaque) {
  if (!isRecord(message) || message.type !== "message" || message.role !== "assistant"
    || !Array.isArray(message.content) || !STOP_REASONS.has(message.stop_reason)) {
    throw new PrivacyError("Incomplete upstream Anthropic message");
  }
  const digests = new Set();
  const jobs = [];
  const { content, stop_sequence, ...structural } = message;
  const protocol = [structural];
  const buildStopSequence = assignJob(jobs, stop_sequence);
  const tools = new Set(request.tools?.map(tool => tool.name));
  const parts = content.map(block => {
    if (block?.type === "text") return textJob(block, jobs, protocol);
    if (block?.type === "tool_use") {
      if (message.stop_reason !== "tool_use") throw new PrivacyError("Incomplete upstream Anthropic tool call");
      checkToolUse(block);
      const input = restoreArguments(block.input, block.name, session, tools.has(block.name)
        && canRestore(block.name, "", restoreTools));
      return () => ({ ...block, input });
    }
    if (THINKING.has(block?.type)) {
      digests.add(signedDigest(block));
      if (block.type === "thinking") protocol.push(block.thinking);
      protocol.push(block.cache_control);
      return () => block;
    }
    throw new PrivacyError("Unsupported upstream Anthropic content block");
  });
  const index = jobs.push(protocol) - 1;
  const masked = session.redact(jobs, { protocol: index, credentials: false, validate(output) {
    if (JSON.stringify(output[index]) !== JSON.stringify(protocol)) {
      throw new PrivacyError("Sensitive value in signed upstream Anthropic content");
    }
  } });
  if (opaque.size + [...digests].filter(value => !opaque.has(value)).length > 8192) {
    throw new PrivacyError("Anthropic thinking cache capacity reached");
  }
  for (const digest of digests) opaque.add(digest);
  return { ...structural, stop_sequence: buildStopSequence(masked), content: parts.map(build => build(masked)) };
}

function appendDelta(block, delta) {
  const fields = {
    text: { text_delta: "text" },
    tool_use: { input_json_delta: "partial_json" },
    thinking: { thinking_delta: "thinking", signature_delta: "signature" },
  };
  const name = fields[block.value.type]?.[delta?.type];
  if (typeof name !== "string" || typeof delta[name] !== "string") {
    throw new PrivacyError("Invalid upstream Anthropic content delta");
  }
  if (name === "partial_json") {
    block.json.push(delta[name]);
  } else {
    const previous = block.value[name] ?? "";
    if (typeof previous !== "string") throw new PrivacyError("Invalid upstream Anthropic content");
    block.value[name] = previous + delta[name];
  }
}

export function completedMessage(sse) {
  let message;
  let ended = false;
  let block;
  let final;
  for (const frame of sse.replaceAll("\r\n", "\n").split("\n\n")) {
    const data = frame.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).replace(/^ /, "")).join("\n");
    if (!data) continue;
    const event = parseJson(data);
    if (event.type === "ping") continue;
    if (ended) throw new PrivacyError("Trailing upstream Anthropic event");
    if (event.type === "message_start" && !message && isRecord(event.message)
      && Array.isArray(event.message.content) && event.message.content.length === 0) {
      message = { ...event.message, content: [] };
    } else if (event.type === "content_block_start" && message && !block && !final
      && event.index === message.content.length && isRecord(event.content_block)) {
      block = { value: { ...event.content_block }, json: [] };
    } else if (event.type === "content_block_delta" && block && event.index === message.content.length) {
      appendDelta(block, event.delta);
    } else if (event.type === "content_block_stop" && block && event.index === message.content.length) {
      if (block.json.length) {
        if (!isRecord(block.value.input) || Object.keys(block.value.input).length) {
          throw new PrivacyError("Unexpected upstream Anthropic tool input");
        }
        block.value.input = parseJson(block.json.join(""));
      }
      message.content.push(block.value);
      block = undefined;
    } else if (event.type === "message_delta" && message && !block && isRecord(event.delta)) {
      final = {
        delta: { ...final?.delta, ...event.delta },
        usage: { ...final?.usage, ...event.usage },
      };
    } else if (event.type === "message_stop" && final) {
      ended = true;
    } else {
      throw new PrivacyError("Invalid upstream Anthropic stream");
    }
  }
  if (!ended) throw new PrivacyError("Incomplete upstream Anthropic stream");
  return {
    message: { ...message, stop_reason: final.delta.stop_reason, stop_sequence: final.delta.stop_sequence },
    startUsage: message.usage,
    final,
  };
}

export function messageStream(message, completed) {
  const frames = [];
  const emit = event => frames.push("event: " + event.type + "\ndata: " + JSON.stringify(event) + "\n\n");
  const { stop_reason, stop_sequence, content, ...start } = message;
  emit({ type: "message_start", message: {
    ...start, usage: completed.startUsage, stop_reason: null, stop_sequence: null, content: [],
  } });
  for (const [index, block] of content.entries()) {
    const { type } = block;
    const startBlock = { ...block };
    const deltas = [];
    if (type === "text") {
      startBlock.text = "";
      deltas.push({ type: "text_delta", text: block.text });
    } else if (type === "tool_use") {
      startBlock.input = {};
      deltas.push({ type: "input_json_delta", partial_json: JSON.stringify(block.input) });
    } else if (type === "thinking") {
      startBlock.thinking = "";
      startBlock.signature = "";
      deltas.push({ type: "thinking_delta", thinking: block.thinking }, { type: "signature_delta", signature: block.signature });
    }
    emit({ type: "content_block_start", index, content_block: startBlock });
    for (const delta of deltas) emit({ type: "content_block_delta", index, delta });
    emit({ type: "content_block_stop", index });
  }
  emit({ type: "message_delta", delta: { stop_reason, stop_sequence }, usage: completed.final.usage });
  emit({ type: "message_stop" });
  return frames.join("");
}
