# Blossom server workflows and edge cases

Read this file for multi-server replication, recovery, authorization, paid servers, transformed media, server-list publication, or ambiguous HTTP responses.

## Contents

- [Multi-server replication](#multi-server-replication)
- [Preflight is tri-state](#preflight-is-tri-state)
- [BUD-06 upload preflight](#bud-06-upload-preflight)
- [Authorization](#authorization)
- [Paid servers](#paid-servers)
- [Media processing](#media-processing)
- [Blob URI and server fallback](#blob-uri-and-server-fallback)
- [Errors and retries](#errors-and-retries)
- [Listing and large accounts](#listing-and-large-accounts)
- [Sources](#sources)

## Multi-server replication

Treat the SHA-256 as the blob's canonical identity. Use this workflow when the user requests redundancy:

1. Upload the bytes to one selected origin server with `--no-publish`.
2. Preserve the returned blob descriptor.
3. Check each destination for the returned hash when that can be done unambiguously.
4. Ask each remaining server to mirror the origin descriptor.
5. If mirroring fails and the local bytes remain available, use a direct upload fallback only when multi-server replication is already within the user's request and the failure is not a permanent rejection.
6. Verify the same hash on every destination.
7. Report a per-server result; never collapse partial success into a single success statement.
8. Publish NIP-94 metadata and a kind `10063` server list only after the final replica set is known and only when the user requested publication.

Do not publish a separate one-server list during every upload. Replaceable kind `10063` events can otherwise advertise only the last server rather than the intended ordered replica set.

## Preflight is tri-state

Existence checks need `present`, `absent`, and `unknown` states:

| Result | Classification | Next step |
|---|---|---|
| Successful `2xx` `HEAD /SHA256` | Present | Mirror/register ownership when needed; do not resend bytes unnecessarily. |
| `404` | Absent | Mirror from an existing URL or upload bytes. |
| `401` or `403` | Unknown/auth required | Resolve scoped authorization before deciding. |
| `429` | Unknown/rate limited | Respect retry guidance or report partial replication. |
| `5xx` | Unknown/server failure | Retry with bounds or attempt the authorized fallback; never call it present. |
| Timeout, DNS, TLS, reset | Unknown/transport failure | Retry with bounds, fail over, or report partial replication. |

The TypeScript SDK's `hasBlob()` returns true for every non-`404` response. Copying that behavior would allow a `500` to suppress a needed upload. Track the Rust-side design decision in [brenorb/blossom-cli#1](https://github.com/brenorb/blossom-cli/issues/1).

Even when bytes already exist, a destination may still require `/mirror` or another authenticated operation to register ownership. Presence and ownership are separate facts.

## BUD-06 upload preflight

Servers may support `HEAD /upload` using:

- `X-SHA-256`
- `X-Content-Length`
- `X-Content-Type`

Use it to discover authorization, payment, size, and content-type requirements before transferring bytes. Treat a missing preflight endpoint as a compatibility condition, not proof that upload is impossible. Fall back to the normal upload flow when the client supports it.

## Authorization

Generate a fresh authorization event for each signed request, including a retry
to the same URL before expiry. Let the client sign it. Never cache, log, forward
or replay an Authorization header. Preserve the user's original scope. If a
write times out, check the destination before deciding to repeat it.

**Runtime boundary.** The PyPI launcher `blossom-cli==0.5.6.post2` bundles
Rust 0.5.6. The [wrapper source](https://github.com/brenorb/blossom-cli/tree/fc85befccac0fbff8cac34979c351cdaf67252c3)
targets 0.6.0. When diagnosing a rejected binding, check the actual executable
with `blossom-cli --version` (or `uvx blossom-cli --version` for the uvx path).
If a server requires bindings the installed runtime cannot supply, stop and
report the incompatibility. Ask before switching installation channels.

For [Rust 0.6.0](https://github.com/MonumentalSystems/blossom-rs/blob/7fd99b563d3155e4675bc5580fba5852871802ea/src/auth/mod.rs),
request-bound kind `24242` events include the exact URL (`u`), uppercase
`method`, server base URL without trailing slashes (`server`), action (`t`),
a fresh `nonce`, short `expiration` and the operation-specific `x` hash.

| Request | Action | Hash input |
| --- | --- | --- |
| PUT /upload | upload | File bytes |
| PUT /media | upload | Original file bytes |
| PUT /mirror | upload | Exact source URL bytes |
| DELETE /HASH | delete | The blob identified by HASH |

For deletion, `x` is HASH itself. For mirror, the source URL digest is distinct
from the blob digest used to verify the resulting replica. See the
[Rust CLI](https://github.com/MonumentalSystems/blossom-rs/blob/7fd99b563d3155e4675bc5580fba5852871802ea/blossom-cli/src/main.rs)
and [client](https://github.com/MonumentalSystems/blossom-rs/blob/7fd99b563d3155e4675bc5580fba5852871802ea/src/client/mod.rs).
The TypeScript SDK links below describe a separate implementation.

Attempt anonymous reads first when appropriate and sign only after a `401`. Never send signed authorization or secret key material over remote plaintext HTTP.

## Paid servers

A Blossom server can return `402 Payment Required` with an `X-Cashu` payment request. Treat payment as a separate user-authorized action:

1. Parse and display the amount, unit, mint or token constraints, operation, and server without exposing secrets.
2. Confirm payment authority if it was not already granted.
3. Pay through the supported wallet flow.
4. Retry the same scoped operation with the returned `X-Cashu` token and fresh request authorization if required.

Do not treat `402` as a transient network error and do not pay a different server automatically.

## Media processing

The `/media` endpoint may resize, recompress, or otherwise transform a file. The processed descriptor's SHA-256 is therefore authoritative for replication.

Process media on one suitable server, then mirror the processed result. Do not mirror or upload the original bytes under the processed hash. If no `/media` endpoint exists, use raw upload only when the user accepts that fallback.

## Blob URI and server fallback

For a `blossom:` URI, try sources in this order:

1. Embedded `xs` server hints, preserving their order.
2. Servers found through each `as` author hint's kind `10063` event.
3. User-configured fallback servers.

Normalize each server to its origin, prefer HTTPS for bare domains, and deduplicate before requests. Verify the returned bytes against the URI hash regardless of source.

For ordinary HTTP Blossom URLs, extract the last valid 64-character hexadecimal hash before constructing fallback URLs. Preserve the extension only as a content hint; the hash remains canonical.

## Errors and retries

Handle protocol rejections separately from availability failures:

| Status | Meaning | Default behavior |
|---|---|---|
| `401` | Authentication required | Obtain narrowly scoped authorization, then retry once. |
| `402` | Payment required | Enter the explicit payment flow. |
| `403` | Not authorized | Stop and report policy failure. |
| `409` | Conflict | Report server state; do not retry blindly. |
| `413` | Too large | Skip that replica or select another user-approved server. |
| `415` | Unsupported media type | Correct metadata or skip that server. |
| `422` | Unprocessable blob/request | Stop and preserve the server reason. |
| `429` | Rate limited | Honor retry guidance with a bound. |
| `5xx` | Server failure | Retry with timeout/backoff or fail over reads. |

Use request timeouts and bounded retries. Preserve cancellation. For writes, continue to another destination only when the user requested replication; for reads, trying the next configured source is expected fallback behavior.

## Listing and large accounts

Prefer cursor pagination with bounded page sizes when the server supports `cursor`, `limit`, `since`, and `until`. Do not assume one `list` response represents the complete account. Preserve the cursor and report incomplete scans.

## Sources

- [blossom-client-sdk README](https://github.com/hzrd149/blossom-client-sdk)
- [SDK multi-server upload](https://github.com/hzrd149/blossom-client-sdk/blob/master/src/actions/multi-server.ts)
- [SDK authorization](https://github.com/hzrd149/blossom-client-sdk/blob/master/src/auth.ts)
- [SDK upload preflight](https://github.com/hzrd149/blossom-client-sdk/blob/master/src/actions/upload.ts)
- [SDK URI resolution](https://github.com/hzrd149/blossom-client-sdk/blob/master/src/actions/resolve.ts)
