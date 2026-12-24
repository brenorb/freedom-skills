import assert from "node:assert/strict";
import { test } from "node:test";
import { filterMessagesRequest } from "../lib/messages.mjs";
import { filterRequest } from "../lib/responses.mjs";
import { PrivacySession } from "../lib/session.mjs";
import { address, seed, xprv } from "./vectors.mjs";

const apiKey = "sk-ant-api03-a1B2c3D4e5F6g7H8i9J0";
const routes = {
  Responses: (parameters, session) => filterRequest({ model: "fixture", input: "hello",
    tools: [{ type: "function", name: "lookup", parameters }] }, session, new Set()).tools[0].parameters,
  Messages: (input_schema, session) => filterMessagesRequest({ model: "fixture", max_tokens: 8, messages: [{ role: "user", content: "hello" }],
    tools: [{ name: "lookup", input_schema }] }, session, new Set()).tools[0].input_schema,
};
const schema = property => ({ type: "object", properties: { limit: { type: "integer" }, ...property }, required: ["limit"] });

// Names in a schema describe values, so they are not evidence by themselves.
const USABLE = [
  { seed: { type: "integer", default: 42 } },
  { seed: { type: "string", enum: ["random", "fixed"], default: "random" } },
  { private_key: { type: "string", minLength: 8, pattern: "^[a-z0-9]{64}$" }, password: { type: "string", default: "" } },
  { api_key: { type: "string", default: "none" }, token: { anyOf: [{ type: "string" }, { type: "null" }] } },
  { query: { type: "string", pattern: "^token=[a-z0-9]+$" }, header: { type: "string", pattern: "^sk-ant-[A-Za-z0-9_-]{20,}$" } },
  { options: { type: "object", default: { seed: 7, cache_key: "orders.v1", token: "" } } },
  { database: { type: "string", default: "postgres://user:password@localhost/db" } },
];
// Literal secrets in a schema cannot be masked without changing it.
const REJECTED = [
  { key: { type: "string", default: apiKey } },
  { key: { type: "string", enum: ["none", apiKey] } },
  { header: { type: "string", const: "Bearer a1B2c3D4e5F6g7H8i9J0" } },
  { env: { type: "string", examples: ["DB_PASSWORD=violet-harbor-4182"] } },
  { database: { type: "string", default: "postgres://admin:violet-harbor-4182@db.example.com/app" } },
  { key: { type: "string", default: xprv } },
  { note: { type: "string", default: seed } },
  { options: { type: "object", default: { api_key: "violet-harbor-4182" } } },
  { payee: { type: "string", const: address } },
];

for (const [route, send] of Object.entries(routes)) {
  for (const mode of ["watch-only", "redact", "filter"]) {
    test(route + " requests keep ordinary tool schemas and reject literal secrets in " + mode, () => {
      for (const property of USABLE) {
        const input = schema(property);
        assert.deepEqual(send(input, new PrivacySession({ mode })), input);
      }
      for (const property of REJECTED) {
        assert.throws(() => send(schema(property), new PrivacySession({ mode })), /Sensitive literal/, JSON.stringify(property));
      }
    });
  }
  // As with ordinary fields, filter mode relies on the format of the value.
  test(route + " requests reject unrecognized secrets under a wallet secret name", () => {
    for (const mode of ["watch-only", "redact"]) {
      for (const property of [{ mnemonic: { type: "string", default: "my own recovery words" } },
        { private_key: { type: "string", enum: ["custom-key-material"] } }]) {
        assert.throws(() => send(schema(property), new PrivacySession({ mode })), /Sensitive literal/);
      }
    }
  });
}
