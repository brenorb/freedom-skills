// OMP loads this module in-process. The provider, credentials and endpoint stay with OMP.
import { PrivacySession } from "../lib/session.mjs";
import { filterRequest } from "../lib/responses.mjs";
import { filterMessagesRequest } from "../lib/messages.mjs";
import { restoreArguments } from "../lib/tool-arguments.mjs";

const BLOCKED = { block: true, reason: "Key Redactor could not safely restore this tool call." };
const MARKER = /CPRV_[a-f0-9]{32}_END/;

export default function keyRedactor(pi) {
  const mode = process.env.KEY_REDACTOR_MODE ?? "watch-only";
  if (mode === "trusted") return;
  const mask32 = process.env.KEY_REDACTOR_MASK32 === "1";
  let session;
  let sessionId;
  function current(ctx) {
    const id = ctx.sessionManager.getSessionId();
    if (!id) throw new Error("Missing OMP session identity");
    if (!session || id !== sessionId) {
      session = new PrivacySession({ mode, mask32 });
      sessionId = id;
    }
    return session;
  }

  pi.on("before_provider_request", ({ payload }, ctx) => {
    try {
      const privacy = current(ctx);
      // Some OMP adapters pass optional fields (e.g. session_id) as undefined.
      // Validate the serialized shape, including any custom toJSON output.
      const body = JSON.parse(JSON.stringify(payload));
      // This hook cannot authenticate opaque blocks from prior responses.
      if (body.input != null) return filterRequest(body, privacy, new Set());
      if (body.messages != null) return filterMessagesRequest(body, privacy, new Set());
    } catch {
      // OMP keeps the original payload if we throw or return undefined.
    }
    console.error("Key Redactor withheld an unsupported or unsafe provider request.");
    return {};
  });

  pi.on("tool_call", ({ toolName, input }, ctx) => {
    try {
      // OMP persists revised tool inputs. Re-filter them at every provider request.
      // Never send a recovered value to a different tool or write a marker to a file.
      if (toolName !== "bash") return MARKER.test(JSON.stringify(input)) ? BLOCKED : undefined;
      const args = restoreArguments(input, toolName, current(ctx), true);
      if (JSON.stringify(args) !== JSON.stringify(input)) return { input: args };
    } catch {
      return BLOCKED;
    }
  });
}
