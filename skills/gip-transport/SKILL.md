---
name: gip-transport
description: Use this skill when the user wants to create, host, seed, clone, fetch, or push a Git repository over Holepunch P2P remotes via `gip`, `gip-transport`, or `git+pear://` URLs, or when they need to configure blind peers or reseeding behavior for a Gip repo.
metadata:
  version: "3.0.0"
---

# gip-transport

Use the local `gip` CLI and `git-remote-git+pear` helper to work with P2P Git remotes over Holepunch.

## Runtime and updates

Use [Gip v3.0.0](https://github.com/holepunchto/gip-transport/tree/d3a1f7b264dcea72a4cb4bd035181e872d5c4d81).
Check the installation record for both binaries if the channel is uncertain.
A path or version alone cannot distinguish them. See [onboarding](references/onboarding.md).
Never install, switch channels or update without permission.

- The npm distribution runs on Node and has no P2P updater.
- Standalone Pear binaries bundle their runtime and can update while seeding
  or running the remote helper. For a fixed version, run `gip --no-updates seed`
  and prefix **each** Git transport invocation with `GIP_NO_UPDATES=1`.
  Use those controls by default unless updates are approved. Check both
  binaries against their release record before use. A disabled updater does
  not make a P2P operation offline.

## Default workflow

1. Start with the command that matches the user's goal. If the user wants a new P2P remote, create it with Gip:

```bash
gip new my-repo
```

2. Add the returned `git+pear://` URL as a normal Git remote inside the working tree:

```bash
git remote add origin git+pear://<key>/my-repo
```

3. Use normal Git transport commands once the remote exists:

```bash
GIP_NO_UPDATES=1 git push origin main
GIP_NO_UPDATES=1 git fetch origin
GIP_NO_UPDATES=1 git clone git+pear://<key>/my-repo
GIP_NO_UPDATES=1 git push origin --delete old-branch
```

4. If the user wants the repo available to other peers, start seeding and keep that process alive:

```bash
gip --no-updates seed
```

5. If the user wants to mirror a remote into local `.gip` storage without creating a checkout first, add it directly:

```bash
gip add git+pear://<key>/my-repo
```

6. Only fall back to setup checks or onboarding when the first useful command fails because Gip is missing, the remote helper is missing, or the local environment is otherwise uncertain. In that case:

```bash
command -v gip
command -v git-remote-git+pear
gip --no-updates list --json
```

Then read `references/onboarding.md`.

7. If the user needs raw command patterns beyond the defaults here, read `references/commands.md`.

## Defaults

- Treat Gip as Git transport plus a local P2P repo catalog, not as a full Git forge.
- Prefer standard `git push`, `git fetch`, and `git clone` once the `git+pear://` remote already exists.
- Prefer `gip` only for repo creation, local mirroring, seeding, identity, and config management.
- Prefer `gip --no-updates seed` in a dedicated long-lived terminal or tmux session instead of starting and forgetting it.
- Prefer explicit branch names on the first push.
- Prefer `gip add <url>` only when the user wants a local mirror or wants this machine to help reseed the repo. Direct `git clone` is enough for ordinary consumer use.
- Prefer action first. Do not front-load setup checks once Gip is already verified in the current environment.

## Safety rules

- Treat `gip new`, `gip add`, `gip seed`, `git push` to a `git+pear://` remote, `git push --delete`, `gip delete`, and `gip config ...` as state-changing or networked actions.
- Confirm before the first push to a new P2P remote.
- Confirm before deleting a branch or deleting a locally stored Gip repo.
- Call out that availability depends on peers actively seeding the repo.
- Call out that Gip does not provide GitHub-style PRs, issues, protected branches, CI, or hosted backups by itself.
- Confirm before adding or removing blind peers when the user is not already operating that infrastructure.

## Gotchas

- This is not 1:1 with Git hosting. The push, fetch, and clone verbs stay familiar, but remote creation and availability are separate concerns.
- `gip new` creates the P2P remote in local Gip storage under `~/.gip`; it does not initialize or replace the working tree in the current directory.
- A missing Node runtime breaks both npm entrypoints. An unexpected Bare shebang warrants checking the installed revision before proceeding.
- `git+pear://` remotes only work when `git-remote-git+pear` is installed and on `PATH`.
- If nobody is online seeding the repo, clone and fetch can stall or fail until a seeder comes back.
- `gip seed` is a long-lived availability process, not a one-shot publish step.
- Read-only mirrored repos reseed by default. Check with `gip config get seed-read-only`; disable with `gip config set seed-read-only off` when the user does not want this machine to re-announce cloned data.
- `gip add` mirrors a repo into local Gip storage. `git clone` creates a Git checkout. They overlap, but they are not interchangeable.
- Gip's repo URLs are stateful P2P addresses, not stable hostnames. Prefer the exact `git+pear://...` URL returned by `gip new` or `gip list` instead of hand-editing it.
- `gip delete <name>` deletes the locally stored Gip repo record and wipes the local core for that repo name. It is not the same operation as deleting a remote Git branch.
- Blind peers improve discoverability and availability, but they do not change the need for someone to actually hold and seed the repo data.
- Upstream still lists multi-signer support as TODO.
