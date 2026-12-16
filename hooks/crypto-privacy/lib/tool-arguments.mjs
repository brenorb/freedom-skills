import { PrivacyError } from "./session.mjs";

const SHELL_TOOLS = new Map([
  ["exec_command", ["cmd", "command"]], ["shell_command", ["cmd", "command"]],
  ["Bash", ["cmd", "command"]], ["bash", ["cmd", "command"]], ["write_stdin", ["chars"]],
]);
const SCHEMA_MAPS = new Set(["$defs", "definitions", "properties", "patternProperties", "dependentSchemas", "dependencies"]);
const SCHEMA_LISTS = new Set(["allOf", "anyOf", "oneOf", "prefixItems"]);
const SCHEMA_CHILDREN = new Set(["additionalItems", "additionalProperties", "unevaluatedItems", "unevaluatedProperties",
  "propertyNames", "contains", "not", "if", "then", "else", "contentSchema"]);

export const MODEL_INSTRUCTIONS = "CPRV_…_END strings represent private cryptocurrency values. Preserve each exact placeholder in tool arguments. Some placeholders are permanent and cannot be recovered. In shell commands, quote placeholders as data. Do not guess, decode, or change them. Use placeholders in replies. Their reuse indicates the same value.";

export function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value) && !JSON.isRawJSON(value);
}

function schemaProse(schema, prose) {
  if (!isRecord(schema)) return schema;
  return Object.fromEntries(Object.entries(schema).map(([key, value]) => {
    if ((key === "description" || key === "title") && typeof value === "string") return [key, prose(value)];
    if (SCHEMA_MAPS.has(key) && isRecord(value)) {
      return [key, Object.fromEntries(Object.entries(value).map(([name, child]) => [name, schemaProse(child, prose)]))];
    }
    if ((key === "items" || SCHEMA_LISTS.has(key)) && Array.isArray(value)) {
      return [key, value.map(child => schemaProse(child, prose))];
    }
    if (key === "items" || SCHEMA_CHILDREN.has(key)) return [key, schemaProse(value, prose)];
    return [key, value];
  }));
}

function catalogProse(tools, schemaKey, prose) {
  if (!Array.isArray(tools)) return tools;
  return tools.map(tool => {
    if (!isRecord(tool)) return tool;
    const result = { ...tool };
    if (typeof tool.description === "string") result.description = prose(tool.description);
    if (Object.hasOwn(tool, schemaKey)) result[schemaKey] = schemaProse(tool[schemaKey], prose);
    if (tool.type === "namespace") result.tools = catalogProse(tool.tools, schemaKey, prose);
    return result;
  });
}

export function toolCatalogJob(tools, schemaKey, jobs) {
  const slots = [];
  const structure = catalogProse(tools, schemaKey, text => {
    slots.push(jobs.push(text) - 1);
    return undefined;
  });
  return { structure, build(masked) {
    let index = 0;
    return catalogProse(tools, schemaKey, () => masked[slots[index++]]);
  } };
}

export function canRestore(name, scope, allow) {
  return allow ? allow.has(scope + ":" + name) : !scope && SHELL_TOOLS.has(name);
}

export function restoreArguments(args, name, session, permitted) {
  if (!isRecord(args)) throw new PrivacyError("Expected a function arguments object");
  if (!permitted) return session.restore(args, { syntax: "opaque" });
  const shellFields = SHELL_TOOLS.get(name) ?? [];
  if (!shellFields.length) return session.restore(args);
  return Object.fromEntries(Object.entries(args).map(([key, value]) => {
    if (shellFields.includes(key)) {
      if (typeof value !== "string") throw new PrivacyError("Expected shell source text");
      return [key, session.restore(value, { syntax: "shell" })];
    }
    session.restore(key, { syntax: "opaque" });
    return [key, session.restore(value)];
  }));
}
