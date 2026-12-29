# gip-transport onboarding

Read this file only when `gip` or `git-remote-git+pear` is missing, `gip list --json` fails because Gip is not installed yet, or the user explicitly asks for setup help.

## Identify the channel

Resolve both commands, follow their symlinks and compare the targets with
the original package or standalone release manifest. Stop on mixed or
unknown provenance. Check `git --exec-path` too if Git selects a stale helper.

```bash
command -v git
command -v gip
command -v git-remote-git+pear
gip --version
gip --no-updates list --json
```

- For npm, compare both scripts to the package's bin map in
  `$(npm root -g)/gip-transport/package.json` (or the known local prefix).
  Verify `command -v node` and `node --version`. Both 3.0.0 shebangs use Node.
  Missing Node explains an env lookup failure. Bare is unnecessary.
- For standalone, compare the binaries to the matching platform pair in
  [the release archive](https://github.com/holepunchto/gip-transport/releases/tag/v3.0.0).
  Verify the asset digest before extraction. Neither system runtime is needed.
  Check the exit status even if list prints JSON. The bundled runtime may
  attempt a socket bind, so do not promise network isolation.

## Install only on request

After explicit approval for the npm channel and with Node available, use
`npm install -g gip-transport@3.0.0`. Verify both executables again. Never
silently replace a standalone installation. For a fixed standalone build
disable updates for seed and every Git helper call as shown below. Get
authorization before creating, sharing or mirroring a repository.

## First repo creation

Create a P2P remote and record the returned URL:

```bash
gip new my-repo
```

This creates the remote in Gip's local store. It does not create a Git working tree in the current directory.

## Attach the remote to an existing Git repo

Inside the Git checkout that should publish to the new Gip remote:

```bash
git remote add origin git+pear://<key>/my-repo
GIP_NO_UPDATES=1 git push origin main
```

If the local branch is not `main`, replace it with the real branch name.

## Keep the repo available

Start seeding from a long-lived shell:

```bash
gip --no-updates seed
```

If the process stops and no other peer is seeding the repo, other users may no longer be able to clone or fetch.

## Optional: mirror an existing Gip remote locally

If the user already has a `git+pear://` URL and wants this machine to cache or reseed it:

```bash
gip add git+pear://<key>/my-repo
gip list --json
```

## Optional: inspect identity and config

```bash
gip id
gip config
gip config get seed-read-only
```

By default, Gip can reseed read-only repos that this machine has mirrored. Turn that off only when the user explicitly wants a non-reseeding client:

```bash
gip config set seed-read-only off
```

## Local state

Gip stores its local database, keys, mirrored repos, and config under:

```text
~/.gip
```

Treat that directory as important local state. Deleting it or running `gip delete <name>` affects locally stored Gip repos on this machine.
