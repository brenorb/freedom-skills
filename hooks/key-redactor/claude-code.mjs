#!/usr/bin/env node
// Claude Code runs this file once per hook event. See lib/claude-code.mjs.
import { homedir } from "node:os";
import { join } from "node:path";
import { handleClaudeEvent } from "./lib/claude-code.mjs";
import { utf8 } from "./lib/encoding.mjs";

try {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const output = await handleClaudeEvent(JSON.parse(utf8.decode(Buffer.concat(chunks))), {
    mode: process.env.CLAUDE_PLUGIN_OPTION_MODE || "watch-only",
    restoreTools: (process.env.CLAUDE_PLUGIN_OPTION_RESTORE_TOOLS ?? "").split(",").map(name => name.trim()).filter(Boolean),
    directory: join(process.env.CLAUDE_PLUGIN_DATA || join(homedir(), ".claude", "key-redactor"), "sessions"),
  });
  if (output) process.stdout.write(JSON.stringify(output) + "\n");
} catch {
  // Exit code 2 blocks the prompt, tool call or next model request. Never
  // print the cause, since it can quote the input.
  process.stderr.write("Key Redactor could not check this step, so it was blocked. Check the plugin's mode setting and its data directory.\n");
  process.exitCode = 2;
}
