import { randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { sha256 } from "./encoding.mjs";
import { PrivacyError, PrivacySession } from "./session.mjs";
import { isRecord, MODEL_INSTRUCTIONS } from "./tool-arguments.mjs";

const MARKER = /CPRV_[a-f0-9]{32}_END/g;
const SHELL_TOOLS = new Set(["Bash", "PowerShell", "Monitor"]);
const WRITE_TOOLS = new Set(["Write", "Edit", "MultiEdit", "NotebookEdit"]);
const LOCAL_TOOLS = new Set([...SHELL_TOOLS, ...WRITE_TOOLS, "Read", "Grep", "Glob", "LSP"]);
const BINARY = new Set(["image", "pdf", "audio", "parts"]);
const LOCK_WAIT_MS = 15_000;
const LOCK_STALE_MS = 60_000;
const MAX_MENTION = 4 * 1024 * 1024;
const KEEP_MS = 90 * 24 * 60 * 60 * 1000;
const WITHHELD = "[Key Redactor withheld this output because it could not be checked]";

// Claude Code checks an Edit's old_string against the file before hooks run.
const CONTEXT = MODEL_INSTRUCTIONS + " An Edit old_string cannot contain a placeholder. Match nearby text without one, or "
  + "change the file with a shell command.";

const markers = value => new Set(JSON.stringify(value)?.match(MARKER));

// Hooks run as separate, sometimes concurrent processes. A lock directory
// serializes them, and the state file is replaced atomically.
async function withLock(path, run) {
  const lock = path + ".lock";
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      await mkdir(lock);
      break;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
      const age = await stat(lock).then(info => Date.now() - info.mtimeMs, () => 0);
      if (age > LOCK_STALE_MS) await rm(lock, { recursive: true, force: true });
      else if (Date.now() > deadline) throw new PrivacyError("Privacy state is busy");
      else await sleep(10 + Math.random() * 20);
    }
  }
  try {
    return await run();
  } finally {
    await rm(lock, { recursive: true, force: true });
  }
}

async function withState({ directory, mode }, sessionId, run) {
  if (typeof sessionId !== "string" || !sessionId) throw new PrivacyError("Missing session ID");
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const path = join(directory, sha256(sessionId).toString("hex") + ".json");
  return withLock(path, async () => {
    const text = await readFile(path, "utf8").catch(error => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
    const state = text === undefined ? {} : JSON.parse(text);
    const session = new PrivacySession({ mode, snapshot: state.session });
    const output = await run(session, state);
    const next = JSON.stringify({ ...state, session: session.snapshot() });
    if (next !== text) {
      const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
      await writeFile(temporary, next, { mode: 0o600, flag: "wx" });
      await rename(temporary, path);
    }
    return output;
  });
}

async function prune(directory) {
  for (const name of await readdir(directory).catch(() => [])) {
    const path = join(directory, name);
    const info = await stat(path).catch(() => undefined);
    if (info?.isFile() && Date.now() - info.mtimeMs > KEEP_MS) await rm(path, { force: true });
  }
}

// Images and documents are not text. Leave them alone and filter the rest.
function redactOutput(session, value) {
  const held = [];
  const hold = input => {
    if (Array.isArray(input)) return input.map(hold);
    if (!isRecord(input)) return input;
    if (BINARY.has(input.type) || input.isImage === true) return { heldBinary: held.push(input) - 1 };
    return Object.fromEntries(Object.entries(input).map(([key, member]) => [key, hold(member)]));
  };
  const release = input => {
    if (Array.isArray(input)) return input.map(release);
    if (!isRecord(input)) return input;
    if (typeof input.heldBinary === "number") return held[input.heldBinary];
    return Object.fromEntries(Object.entries(input).map(([key, member]) => [key, release(member)]));
  };
  return release(session.redact(hold(value)));
}

function withhold(value, key) {
  if (typeof value === "string") return key === "type" ? value : WITHHELD;
  if (Array.isArray(value)) return value.map(member => withhold(member));
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([name, member]) => [name, withhold(member, name)]));
  return value;
}

function newPolicies(session, before, after) {
  const existing = markers(before);
  return new Set([...markers(after)].filter(marker => !existing.has(marker)).map(marker => session.policy(marker)));
}

// Claude Code attaches files mentioned with @ without running a tool hook, so
// look at them before the prompt is accepted.
async function mentionedSecret(session, prompt, folders) {
  for (const [, quoted, plain] of prompt.matchAll(/(?<![^\s([{'"`])@(?:"([^"]+)"|([^\s"]+))/g)) {
    const name = (quoted ?? plain).replace(/#L\d+(?:-L?\d+)?.*$/, "");
    for (const candidate of new Set([name, name.replace(/[)\]}'"`.,;:!?]+$/, "")])) {
      for (const folder of folders) {
        const path = resolve(folder, candidate.replace(/^~(?=\/)/, homedir()));
        const info = await stat(path).catch(() => undefined);
        if (!info?.isFile()) continue;
        if (info.size > MAX_MENTION) return candidate;
        const text = await readFile(path, "utf8");
        const found = newPolicies(session, text, session.redact(text));
        if (session.mode === "redact" ? found.size : found.has("hidden")) return candidate;
      }
    }
  }
}

async function submitPrompt(session, state, { prompt, cwd }) {
  const block = reason => ({ decision: "block", reason,
    hookSpecificOutput: { hookEventName: "UserPromptSubmit", suppressOriginalPrompt: true } });
  if (state.exposed) {
    delete state.exposed;
    return block("Key Redactor: the last tool output contains a value it could not mask. Rewind to before that step or start a "
      + "new session to keep it from Claude. Sending another message here lets Claude see it.");
  }
  const digest = sha256(session.snapshot().key + prompt).toString("hex");
  const confirmed = state.confirm === digest;
  delete state.confirm;
  const masked = session.redact(prompt);
  const found = newPolicies(session, prompt, masked);
  if (session.mode === "redact" ? found.size : found.has("hidden")) {
    return block("Key Redactor: this message contains wallet data, so it was not sent. Send this masked copy instead:\n\n" + masked);
  }
  const folders = [cwd, process.env.CLAUDE_PROJECT_DIR].filter(folder => typeof folder === "string" && folder);
  const file = await mentionedSecret(session, prompt, folders);
  if (file !== undefined) {
    return block("Key Redactor: @" + file + " contains wallet data or is too large to check, and mentioned files cannot be "
      + "masked. Write the path without @ so Claude reads the file through a filtered tool.");
  }
  // A bare 32-byte hex string can be a private key or an ordinary checksum.
  if (found.has("unspecified") && !confirmed) {
    state.confirm = digest;
    return block("Key Redactor: this message contains 32-byte hex that could be a private key, so it was not sent. If it is "
      + "harmless, send the same message again. Otherwise send this masked copy:\n\n" + masked);
  }
  if (found.has("public")) {
    return { systemMessage: "Key Redactor: Claude can see the address or other public identifier typed in this message. "
      + "Claude Code hooks cannot mask prompts." };
  }
}

function preTool(session, { tool_name: tool, tool_input: input, permission_mode: permissionMode }, restoreTools) {
  const respond = fields => ({ hookSpecificOutput: { hookEventName: "PreToolUse", ...fields } });
  const deny = reason => respond({ permissionDecision: "deny", permissionDecisionReason: "Key Redactor: " + reason });
  const used = [...markers(input)];
  const enabled = LOCAL_TOOLS.has(tool) || restoreTools.includes(tool);
  if (!enabled) {
    // Subagents, questions and task lists stay on the masked side.
    const remote = tool.startsWith("mcp__") || tool === "WebFetch" || tool === "WebSearch";
    if (remote && used.some(marker => session.policy(marker) === "public")) {
      return deny("this tool is not allowed to receive original values. Use a local command, or ask the user to add the tool "
        + "name to the plugin's restore_tools setting.");
    }
    return;
  }
  if (used.some(marker => session.policy(marker) === undefined)) {
    return deny("this call contains a placeholder that was not issued in this session. Read the source again to get a current one.");
  }
  // Writing a permanent marker would destroy the real value in the file.
  if (WRITE_TOOLS.has(tool) && used.some(marker => session.policy(marker) !== "public")) {
    return deny("this edit contains a permanently masked value and would write the placeholder into the file. Edit a smaller "
      + "part that leaves the masked value out, or ask the user to make this change.");
  }
  let updatedInput;
  try {
    updatedInput = Object.fromEntries(Object.entries(input).map(([key, value]) => [key,
      session.restore(value, { guard: false, syntax: SHELL_TOOLS.has(tool) && key === "command" ? "shell" : "structured" })]));
  } catch (error) {
    if (!(error instanceof PrivacyError)) throw error;
    return deny("a placeholder cannot be restored here. Pass each one as a complete, separate argument.");
  }
  if (JSON.stringify(updatedInput) === JSON.stringify(input)) return;
  // Auto mode reviewed the masked call and would hand the changed one back to
  // the model. Asking the user keeps the original on this computer.
  return respond({ updatedInput, ...(permissionMode === "auto" ? { permissionDecision: "ask",
    permissionDecisionReason: "Key Redactor restored a public value in this call" } : {}) });
}

function postTool(session, { tool_response: response }) {
  let updatedToolOutput;
  try {
    updatedToolOutput = redactOutput(session, response);
  } catch (error) {
    if (!(error instanceof PrivacyError)) throw error;
    updatedToolOutput = withhold(response);
  }
  if (JSON.stringify(updatedToolOutput) === JSON.stringify(response)) return;
  return { hookSpecificOutput: { hookEventName: "PostToolUse", updatedToolOutput } };
}

// Last check before the next model request. It sees the final text of every
// result, including errors, which PostToolUse cannot replace.
function toolBatch(session, state, { tool_calls: calls, agent_id: agent }) {
  const results = calls.map(call => call.tool_response);
  const found = newPolicies(session, results, redactOutput(session, results));
  if (!(session.mode === "redact" ? found.size : found.has("hidden"))) return;
  if (!agent) state.exposed = true;
  const reason = "Key Redactor stopped before the next model request. A tool result, usually from a failed command, "
    + "contains wallet data that Claude Code does not let hooks mask. Rewind to before that step or start a new session.";
  return { decision: "block", reason, systemMessage: reason };
}

export async function handleClaudeEvent(event, { mode, directory, restoreTools = [] }) {
  if (mode !== "watch-only" && mode !== "redact") throw new PrivacyError("Unsupported Claude Code mode");
  const settings = { mode, directory };
  switch (event.hook_event_name) {
    case "SessionStart":
      await prune(directory);
      return { hookSpecificOutput: { hookEventName: "SessionStart", additionalContext: CONTEXT } };
    case "UserPromptSubmit":
      return withState(settings, event.session_id, (session, state) => submitPrompt(session, state, event));
    case "PreToolUse":
      if (!markers(event.tool_input).size) return;
      return withState(settings, event.session_id, session => preTool(session, event, restoreTools));
    case "PostToolUse":
      return withState(settings, event.session_id, session => postTool(session, event));
    case "PostToolBatch":
      return withState(settings, event.session_id, (session, state) => toolBatch(session, state, event));
  }
}
