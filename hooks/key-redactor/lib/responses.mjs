import { sha256 } from "./encoding.mjs";
import { parseJson, PrivacyError } from "./session.mjs";
import { canRestore, isRecord as object, MODEL_INSTRUCTIONS, restoreArguments, toolCatalogJob } from "./tool-arguments.mjs";

const REQUEST_FIELDS = new Set([
  "model", "input", "instructions", "stream", "stream_options", "store", "parallel_tool_calls", "reasoning", "text",
  "truncation", "max_output_tokens", "tool_choice", "tools", "include", "prompt_cache_key",
  "prompt_cache_retention", "metadata", "safety_identifier", "service_tier", "temperature", "top_p",
  "top_logprobs", "max_tool_calls", "user", "background", "previous_response_id", "conversation", "client_metadata",
]);
const OUTPUT_ITEMS = new Set(["function_call_output", "custom_tool_call_output"]);
const TOOL_CALLS = new Set(["function_call", "custom_tool_call"]);
const CONTENT_TYPES = new Set(["input_text", "output_text", "text", "refusal"]);
const PROTOCOL_ITEM_FIELDS = ["type", "id", "role", "status", "call_id", "name", "namespace", "phase"];

function checkedParts(content) {
  if (typeof content === "string") return;
  if (!Array.isArray(content) || content.some(part => !object(part) || !CONTENT_TYPES.has(part.type))) {
    throw new PrivacyError("Unsupported Responses content type");
  }
}

function argumentsObject(value) {
  const args = typeof value === "string" ? parseJson(value) : undefined;
  if (!object(args)) throw new PrivacyError("Expected a function arguments object");
  return args;
}

function itemJob(item, jobs, checkOpaque, protocols) {
  if (!object(item)) throw new PrivacyError("Invalid Responses item");
  const protocol = {};
  const payload = {};
  for (const [key, value] of Object.entries(item)) {
    Object.defineProperty(PROTOCOL_ITEM_FIELDS.includes(key) ? protocol : payload, key,
      { value, writable: true, enumerable: true, configurable: true });
  }
  const type = item.type ?? (item.role && "message");
  if (type === "message") checkedParts(item.content);
  else if (OUTPUT_ITEMS.has(type)) checkedParts(item.output);
  else if (type === "function_call") payload.arguments = argumentsObject(item.arguments);
  else if (type === "reasoning") {
    // Provider-supplied encrypted reasoning has protocol meaning. It is opaque.
    if (item.encrypted_content !== undefined) {
      if (typeof item.encrypted_content !== "string") throw new PrivacyError("Invalid reasoning content");
      checkOpaque(sha256(item.encrypted_content).toString("hex"));
    }
    delete payload.encrypted_content;
  } else if (!["custom_tool_call", "web_search_call"].includes(type)) {
    throw new PrivacyError("Unsupported Responses item type");
  }
  protocols?.push(protocol);
  const slot = jobs.push(payload) - 1;
  return redacted => {
    const copy = { ...protocol, ...redacted[slot] };
    if (type === "reasoning" && item.encrypted_content !== undefined) copy.encrypted_content = item.encrypted_content;
    if (type === "function_call") copy.arguments = JSON.stringify(copy.arguments);
    return copy;
  };
}

export function filterRequest(body, session, opaque) {
  if (session.mode === "trusted") return body;
  if (!object(body) || typeof body.model !== "string" || Object.keys(body).some(key => !REQUEST_FIELDS.has(key))
    || body.previous_response_id != null || body.conversation != null || body.background
    || (body.stream !== undefined && typeof body.stream !== "boolean")
    || (body.instructions != null && typeof body.instructions !== "string")) {
    throw new PrivacyError("Unsupported Responses request");
  }

  const jobs = [];
  const itemProtocols = [];
  let messages;
  if (typeof body.input === "string") {
    const slot = jobs.push(body.input) - 1;
    messages = redacted => redacted[slot];
  } else if (Array.isArray(body.input)) {
    const items = body.input.map(item => itemJob(item, jobs, digest => {
      if (!opaque.has(digest)) throw new PrivacyError("Unexpected encrypted reasoning");
    }, itemProtocols));
    messages = redacted => items.map(item => item(redacted));
  } else {
    throw new PrivacyError("Expected Responses input");
  }
  const contract = {};
  const protocol = { model: body.model };
  const content = {};
  const catalog = toolCatalogJob(body.tools, "parameters", jobs);
  for (const [name, value] of Object.entries(body)) {
    if (name === "tools") contract.tools = catalog.structure;
    else if (["tool_choice", "text"].includes(name)) contract[name] = value;
    else if (["stream", "stream_options", "parallel_tool_calls", "include", "reasoning", "truncation",
      "max_output_tokens", "prompt_cache_retention", "service_tier", "temperature", "top_p",
      "top_logprobs", "max_tool_calls"].includes(name)) protocol[name] = value;
    else if (!["input", "model", "store", "background", "conversation", "previous_response_id"].includes(name)) {
      content[name] = value;
    }
  }
  const contentSlot = jobs.push(content) - 1;
  const structuralFields = [contract, protocol, itemProtocols];
  const contractSlot = jobs.push(structuralFields) - 1;
  const redacted = session.redact(jobs, { protocol: contractSlot, validate(output) {
    if (JSON.stringify(output[contractSlot]) !== JSON.stringify(structuralFields)) {
      throw new PrivacyError("Sensitive literal in Responses protocol or schema");
    }
  } });
  const contentCopy = redacted[contentSlot];
  const instructions = [contentCopy.instructions, MODEL_INSTRUCTIONS].filter(Boolean).join("\n\n");
  if (Object.hasOwn(contract, "tools")) contract.tools = catalog.build(redacted);
  return { ...protocol, ...contract, ...contentCopy, input: messages(redacted), instructions, store: false };
}

function localTools(tools, scope = "", names = new Map()) {
  for (const tool of tools ?? []) {
    if (["function", "custom"].includes(tool.type)) names.set(scope + ":" + tool.name, tool);
    if (tool.type === "namespace") localTools(tool.tools, tool.name, names);
  }
  return names;
}

function restoreTool(item, tool, session, permitted) {
  if (item.type === "custom_tool_call") {
    if (typeof item.input !== "string") throw new PrivacyError("Expected custom tool text");
    const plainText = tool?.type === "custom" && tool.format?.type === "text" && permitted;
    return { ...item, input: session.restore(item.input, { syntax: plainText ? "structured" : "opaque" }) };
  }

  const args = argumentsObject(item.arguments);
  const local = tool?.type === "function" && permitted;
  const restored = restoreArguments(args, item.name, session, local);
  return local || session.mode !== "filter" ? { ...item, arguments: JSON.stringify(restored) } : item;
}

export function filterResponse(response, request, session, restoreTools, opaque) {
  if (session.mode === "trusted") return response;
  if (!object(response) || response.status !== "completed" || !Array.isArray(response.output)) {
    throw new PrivacyError("Incomplete upstream Responses output");
  }
  const { output, instructions, metadata, error, incomplete_details, ...protocol } = response;
  if (error || incomplete_details) throw new PrivacyError("Incomplete upstream Responses output");
  const tools = localTools(request.tools);
  const jobs = [{ instructions, metadata }];
  const digests = new Set();
  const makeItems = output.map(item => {
    if (!object(item)) throw new PrivacyError("Invalid Responses output item");
    if (!TOOL_CALLS.has(item.type)) return itemJob(item, jobs, digest => digests.add(digest));
    if (item.status && item.status !== "completed") throw new PrivacyError("Incomplete local tool call");
    const key = (item.namespace ?? "") + ":" + item.name;
    const permitted = canRestore(item.name, item.namespace ?? "", restoreTools);
    const restored = restoreTool(item, tools.get(key), session, permitted);
    return () => restored;
  });
  const redacted = session.redact(jobs, { credentials: false });
  for (const digest of digests) {
    if (opaque.size === 8192 && !opaque.has(digest)) throw new PrivacyError("Reasoning cache capacity reached");
    opaque.add(digest);
  }
  return { ...protocol, ...redacted[0], output: makeItems.map(build => build(redacted)) };
}

export function completedResponse(sse) {
  let completed;
  for (const frame of sse.replaceAll("\r\n", "\n").split("\n\n")) {
    const data = frame.split("\n").filter(line => line.startsWith("data:")).map(line => line.slice(5).replace(/^ /, "")).join("\n");
    if (!data || data === "[DONE]") continue;
    const event = parseJson(data);
    if (completed || ["error", "response.failed", "response.incomplete"].includes(event.type)) {
      throw new PrivacyError("Invalid upstream response stream");
    }
    if (event.type === "response.completed") completed = event.response;
  }
  if (!completed) throw new PrivacyError("Missing completed upstream response");
  return completed;
}

export function responseStream(response) {
  const frames = [];
  const emit = (type, fields) => {
    const data = JSON.stringify({ type, sequence_number: frames.length, ...fields });
    frames.push("event: " + type + "\ndata: " + data + "\n\n");
  };
  emit("response.created", { response: { ...response, status: "in_progress", output: [] } });
  for (const [output_index, item] of response.output.entries()) {
    const { id: item_id } = item;
    const position = { item_id, output_index };
    const added = { ...item, status: "in_progress" };
    if (item.type === "message") added.content = [];
    if (item.type === "function_call") added.arguments = "";
    if (item.type === "custom_tool_call") added.input = "";
    emit("response.output_item.added", { output_index, item: added });
    if (item.type === "message" && Array.isArray(item.content)) {
      for (const [content_index, part] of item.content.entries()) {
        const field = part.type === "refusal" ? "refusal" : "text";
        const kind = part.type === "refusal" ? "refusal" : "output_text";
        const location = { ...position, content_index };
        emit("response.content_part.added", { ...location, part: { ...part, [field]: "" } });
        emit("response." + kind + ".delta", { ...location, delta: part[field] });
        emit("response." + kind + ".done", { ...location, [field]: part[field] });
        emit("response.content_part.done", { ...location, part });
      }
    } else if (item.type === "function_call") {
      emit("response.function_call_arguments.delta", { ...position, delta: item.arguments });
      emit("response.function_call_arguments.done", { ...position, arguments: item.arguments });
    } else if (item.type === "custom_tool_call") {
      emit("response.custom_tool_call_input.delta", { ...position, delta: item.input });
      emit("response.custom_tool_call_input.done", { ...position, input: item.input });
    }
    emit("response.output_item.done", { output_index, item });
  }
  emit("response.completed", { response });
  return frames.join("");
}
