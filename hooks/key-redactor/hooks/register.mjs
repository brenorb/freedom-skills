// Claude Code loads this module in an environment without Node. Filtering
// happens in one key-redactor.mjs stdio worker, which lives as long as the
// session and holds the placeholder map.
import { MODEL_INSTRUCTIONS } from "../lib/instructions.mjs";

const MARKER = /CPRV_[a-f0-9]{32}_END/;
const SHELL_TOOLS = ["Bash", "PowerShell", "Monitor"];
const WRITE_TOOLS = ["Write", "Edit", "NotebookEdit"];
const LOCAL_TOOLS = [...SHELL_TOOLS, ...WRITE_TOOLS, "Read", "Grep", "Glob", "LSP"];
const PIPE_CHARACTERS = 1_000_000;
const WITHHELD = "[Key Redactor withheld this text because it could not be checked]";

async function start($, options) {
  const env = await $.process.hookEnv();
  const argv = ["node", env.CLAUDE_PLUGIN_ROOT + "/key-redactor.mjs", "stdio", "--mode", options.mode];
  if (options.mask32) argv.push("--mask32");
  const session = env.CLAUDE_CODE_SESSION_ID;
  // Filter mode can restore secrets, so its map stays in memory.
  if (options.mode !== "filter" && /^[\w-]+$/.test(session ?? "")) {
    argv.push("--state", env.CLAUDE_PLUGIN_DATA + "/sessions/" + session + ".json");
  }
  const { token } = await $.process.open({ argv });
  return { token, pending: "" };
}

async function exchange($, worker, request) {
  worker.child ??= await start($, worker.options);
  const { child } = worker;
  const line = JSON.stringify(request) + "\n";
  for (let at = 0; at < line.length; at += PIPE_CHARACTERS) {
    await $.process.send({ token: child.token, text: line.slice(at, at + PIPE_CHARACTERS) });
  }
  while (!child.pending.includes("\n")) {
    const piece = await $.process.read({ token: child.token });
    if (typeof piece.text !== "string") throw new Error("Key Redactor worker stopped");
    if (piece.stream !== "stderr") child.pending += piece.text;
  }
  const end = child.pending.indexOf("\n");
  const reply = JSON.parse(child.pending.slice(0, end));
  child.pending = child.pending.slice(end + 1);
  return reply;
}

async function attempt($, worker, request) {
  try {
    return await exchange($, worker, request);
  } catch (error) {
    const failed = worker.child;
    worker.child = undefined;
    if (failed) await $.process.close({ token: failed.token }).catch(() => {});
    throw error;
  }
}

// One request at a time, because replies carry no ID.
function call($, worker, request) {
  const result = worker.queue.then(() => attempt($, worker, request));
  worker.queue = result.catch(() => {});
  return result;
}

async function redact($, worker, value) {
  const reply = await call($, worker, { op: "redact", value });
  if (!reply.ok) throw new Error("Key Redactor could not filter this text");
  return reply.value;
}

// Rewrite the text of a row and leave images, IDs and signed blocks alone.
async function mapText(content, change) {
  const texts = [];
  const slot = text => texts.push(text) - 1;
  const visit = blocks => blocks.map(block => {
    if (block.type === "text" && typeof block.text === "string") {
      const index = slot(block.text);
      return changed => ({ ...block, text: changed[index] });
    }
    if (block.type === "tool_result" && typeof block.content === "string") {
      const index = slot(block.content);
      return changed => ({ ...block, content: changed[index] });
    }
    if (block.type === "tool_result" && Array.isArray(block.content)) {
      const parts = visit(block.content);
      return changed => ({ ...block, content: parts.map(build => build(changed)) });
    }
    return () => block;
  });
  const builders = visit(content);
  if (!texts.length) return content;
  const changed = await change(texts);
  return builders.map(build => build(changed));
}

/** @type {import("claude-code").Register} */
export const register = (on, options) => {
  if (options.mode === "trusted") return;
  const worker = { options, child: undefined, queue: Promise.resolve() };
  const extra = String(options.restore_tools ?? "").split(",").map(name => name.trim()).filter(Boolean);
  const restored = new Set();

  // Before the model: every row, before it is stored or sent.
  on("session.append", async ($, e, next) => {
    const content = await mapText(e.message.content, texts => redact($, worker, texts));
    return next({ ...e, message: { ...e.message, content } });
  }).catch(async ($, e, next) => {
    if (next.called) return next(e);
    const content = await mapText(e.message.content, async texts => texts.map(() => WITHHELD));
    return next({ ...e, message: { ...e.message, content } });
  });

  on("prompt.submit", async ($, e, next) => {
    const [text, ...context] = await redact($, worker, [e.text, ...(e.context ?? [])]);
    return next({ ...e, text: e.command ? e.text : text, ...(e.context ? { context } : {}) });
  }).catch(($, e, next) => next.called ? next(e)
    : { drop: "Key Redactor could not check this message, so it was not sent. Check that Node.js 22 or later is installed." });

  on("prompt.compose", async ($, e, next) => {
    const { sections } = await next(e);
    const texts = await redact($, worker, sections.map(section => section.text));
    return { sections: [...sections.map((section, index) => ({ ...section, text: texts[index] })),
      { id: "key-redactor:placeholders", scope: "session", text: MODEL_INSTRUCTIONS }] };
  }).catch(async ($, e, next) => ({ sections: (await next(e)).sections.map(section => ({ ...section, text: WITHHELD })) }));

  on("prompt.context", async ($, e, next) => {
    const { blocks, instructionFiles } = await next(e);
    const texts = await redact($, worker, [...blocks.map(block => block.text), ...(instructionFiles ?? []).map(file => file.content)]);
    return {
      blocks: blocks.map((block, index) => ({ ...block, text: texts[index] })),
      ...(instructionFiles ? { instructionFiles: instructionFiles.map((file, index) =>
        ({ ...file, content: texts[blocks.length + index] })) } : {}),
    };
  }).catch(() => ({ blocks: [] }));

  // After the model: restore the execution copy of a tool call.
  on("tool.call", async ($, e, next) => {
    const { tool, tool_use_id: id, agentId: _agent, requestMeta: _meta, ...input } = e;
    if (!MARKER.test(JSON.stringify(input))) return next(e);
    const enabled = LOCAL_TOOLS.includes(tool) || extra.includes(tool);
    if (!enabled) {
      // Subagents and task lists are model-facing and keep placeholders.
      if (!tool.startsWith("mcp__") && tool !== "WebFetch" && tool !== "WebSearch") return next(e);
      const reply = await call($, worker, { op: "restore-tool", value: input, syntax: "opaque", guard: false });
      return reply.ok ? next(e) : { deny: "Key Redactor: this tool may not receive original values. Use a local command, or ask "
        + "the user to add its exact name to the plugin's restore_tools setting." };
    }
    const output = {};
    for (const [key, value] of Object.entries(input)) {
      const syntax = SHELL_TOOLS.includes(tool) && key === "command" ? "shell" : "structured";
      const reply = await call($, worker, { op: "restore-tool", value, syntax, guard: false });
      if (!reply.ok) {
        return { deny: "Key Redactor: a placeholder in this call cannot be restored. Read its source again if it comes from an "
          + "earlier session, and pass it as a complete, separate argument." };
      }
      output[key] = reply.value;
    }
    if (WRITE_TOOLS.includes(tool) && MARKER.test(JSON.stringify(output))) {
      return { deny: "Key Redactor: this edit would write a permanent placeholder over the real value. Edit a smaller part that "
        + "leaves it out, or ask the user to make this change." };
    }
    if (JSON.stringify(output) === JSON.stringify(input)) return next(e);
    restored.add(id);
    try {
      return await next({ ...e, ...output });
    } finally {
      restored.delete(id);
    }
  }).catch(($, e, next) => next.called ? next(e) : { deny: "Key Redactor could not check this call, so it was blocked." });

  // Auto mode's classifier is a model too. Ask the person instead of showing
  // it a call that now holds original values.
  on("tool.judge", ($, e, next) => restored.has(e.tool_use_id)
    ? { decision: "ask", reason: "Key Redactor restored original values in this call" } : next(e))
    .catch(() => ({ decision: "ask" }));
};
