---
name: iroh
description: Use this skill when the user wants to test peer-to-peer connectivity with n0-computer/iroh, run the official transfer or search examples from a local iroh checkout, or start a local iroh-relay server for development and self-hosted connectivity experiments.
metadata:
  version: "1.7.0"
---

# iroh

Use the official `n0-computer/iroh` source checkout. This upstream repo is primarily a Rust library plus runnable examples and binaries, not a single end-user CLI.

## Check provenance before building or serving

Use [v1.7.0](https://github.com/n0-computer/iroh/releases/tag/v1.7.0)
at `21eba9a79aacee3542db5ca2e820c8414e36f26f` with its committed Cargo.lock
(SHA-256 `540bca1eea777448066c40e343910f5e3a696bc757c90fd181eece31261f8eaf`).
In the checkout verify `git rev-parse HEAD`, `git status --short` (clean)
and `shasum -a 256 Cargo.lock`. If provenance differs or is unknown, stop
before starting a service. Explain the risk and get permission for a separate
pinned checkout, build or installation. Never upgrade an existing checkout
automatically. Use a fresh target directory for a verified build.

[1.4.0](https://github.com/n0-computer/iroh/releases/tag/v1.4.0) required
relay and DNS rebuilds for RUSTSEC-2026-0346 through RUSTSEC-2026-0349.
[1.4.1](https://github.com/n0-computer/iroh/releases/tag/v1.4.1) updated
webpki but predates the [proxy log fix](https://github.com/n0-computer/iroh/pull/4653).
The pinned [client](https://github.com/n0-computer/iroh/blob/v1.7.0/iroh-relay/src/client/tls.rs)
masks proxy passwords and marks the authorization header sensitive.
Avoid generating or sharing debug logs with authenticated proxy settings,
especially on older or unknown binaries. To check the synthetic proxy tests
with build permission, run `cargo test --locked -p iroh-relay --features server --lib proxy_`.

Get explicit permission for public ingress, public relays, cross-device
traffic or endpoint publication. Search uses network discovery too.
For local service tests set `CONFIG` to the absolute directory containing
the two bundled TOML files in `references/`. Check the files first.
Relay `--dev` alone may bind every interface. The example DNS configuration
in the upstream checkout enables Mainline. The bundled configs bind IPv4
loopback, omit HTTPS and disable metrics and Mainline. Keep endpoints in an
isolated network if all external traffic must be excluded.

## Default workflow

1. Start with the command that matches the user's goal in a local `iroh` checkout.

To test real connectivity between two devices with the official transfer example:

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh --example transfer --all-features -- provide --env prod
```

On the other device:

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh --example transfer --all-features -- fetch <endpoint-id> --env prod
```

2. For a local-only development setup with your own relay and DNS server, start the upstream binaries in separate terminals:

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh-relay --bin iroh-relay --features server -- --dev --config-path "${CONFIG:?}/relay.toml"
```

```bash
cd /absolute/path/to/iroh
IROH_DNS_DATA_DIR="$(mktemp -d)" cargo run --locked -p iroh-dns-server --bin iroh-dns-server -- --config "${CONFIG:?}/dns.toml"
```

Then run the transfer example against that local infra:

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh --example transfer --all-features -- provide --env dev
```

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh --example transfer --all-features -- fetch <endpoint-id> --env dev
```

3. For a simple request-response protocol example built on iroh:

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh --example search --all-features -- listen "hello-world" "foo-bar" "hello-moon"
```

In another terminal:

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh --example search --all-features -- query <endpoint-id> hello
```

4. If the user wants raw flags or command discovery, inspect the upstream help before improvising:

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh --example transfer --all-features -- help
cargo run --locked -p iroh --example search --all-features -- help
cargo run --locked -p iroh-relay --bin iroh-relay --features server -- --help
```

5. Only fall back to setup or cloning when the first useful command fails because the local checkout or Rust toolchain is missing. In that case, read `references/onboarding.md`.

6. If the user needs more exact command patterns, environment notes, or relay details, read `references/commands.md`.

7. If the sharing or connectivity context is high-risk or surveillance-sensitive, read `references/trust-assumptions.md` before recommending public relays or publishing endpoint information.

## Defaults

- Prefer the official upstream examples and binaries over inventing a local wrapper.
- Prefer `transfer` to validate real network reachability and throughput between endpoints.
- Prefer `search` when the user needs a minimal example of a custom protocol layered on iroh.
- Prefer explicit `--env prod` or `--env dev` instead of relying on the upstream default environment.
- Use `--locked` for every build and run.
- Prefer `--all-features` for `transfer`, especially when the workflow uses `--env dev`.
- Prefer self-hosted or tightly controlled relay infrastructure over public relays when the user is handling sensitive identities, locations, or relationships.

## Safety rules

- Treat any cross-device `transfer` run as an external network action.
- Confirm before using public relays or sharing endpoint ids in sensitive contexts.
- Confirm before starting a self-hosted relay on a machine with exposed ports or public ingress.
- For high-risk or surveillance-sensitive contexts, prefer local or self-hosted relay experiments over public relay infrastructure unless the user explicitly accepts that tradeoff.

## Gotchas

- The `iroh` repo is not the same thing as `iroh-blobs`, `iroh-docs`, or `iroh-gossip`. If the user really wants content-addressed blob sync, mutable document sync, or pub-sub overlays, those sibling repos are usually the better fit.
- The transfer example is a connectivity and throughput tool, not a polished file-sharing app.
- `transfer` defaults to the upstream staging environment when `--env` is omitted. Be explicit.
- `--env dev` depends on local relay and DNS infrastructure and needs the right feature set enabled.
- If `IROH_SECRET` is unset, the transfer example generates a fresh identity each run.
