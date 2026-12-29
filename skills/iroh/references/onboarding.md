# iroh onboarding

Read this file only when the first useful `iroh` command cannot run because the upstream checkout or Rust toolchain is missing.

## Prerequisites

- Rust toolchain with `cargo`
- `git`
- Enough disk space and build time for a Rust workspace

## Clone the upstream repo

```bash
cd /absolute/path/where/repos/live
git clone --branch v1.7.0 --single-branch https://github.com/n0-computer/iroh.git
cd iroh
```

Obtain permission before cloning or building. Verify the clean revision and lockfile in SKILL.md before using any existing checkout.

## Build the common entrypoints

```bash
cd /absolute/path/to/iroh
cargo build --locked -p iroh --example transfer --all-features
cargo build --locked -p iroh --example search
cargo build --locked -p iroh-relay --bin iroh-relay --features server
```

If the user plans to use the local dev environment from the transfer example comments, also build:

```bash
cd /absolute/path/to/iroh
cargo build --locked -p iroh-dns-server --bin iroh-dns-server
```

## First command to try after setup

```bash
cd /absolute/path/to/iroh
cargo run --locked -p iroh --example transfer --all-features -- help
```

If that works, go back to the main workflow in `SKILL.md` and run the user-facing command that matches the request.

## Notes

- The upstream repo is library-first. Practical command-line workflows come mostly from `cargo run --example ...` and the `iroh-relay` binary.
- If the user needs a stable reusable tool rather than an example, call that out explicitly before building extra wrappers.
- If the user wants blob sync, document sync, or gossip overlays rather than raw transport testing, check whether `iroh-blobs`, `iroh-docs`, or `iroh-gossip` is the real target.
