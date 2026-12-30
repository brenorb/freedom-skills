---
name: nostr-cli
description: "Use this skill when Codex needs to work with the local `nostr` command from xdamman/nostr-cli for non-interactive Nostr social and bot workflows: account setup, relay management, profile lookup, note posting, replies, DMs, follow graph changes, long-form NIP-23 publishing, posts with images or video (uploaded through the blossom-cli skill), or JSON/JSONL streaming for automations."
metadata:
  version: "1.8.7"
  upstream_source: "https://github.com/xdamman/nostr-cli"
  upstream_cli: "1.8.7"
  upstream_revision: "6b18121afd3ce02e9b695e690827020e6bd44293"
---

# nostr-cli

Use the local `nostr` binary as a terminal-first Nostr client for non-interactive social and bot workflows.

Leave interactive TUI flows out of scope unless the user explicitly asks for them.

## Default workflow

1. Confirm the account context first:

```bash
nostr switch --json
```

2. If that fails because `nostr` is missing or no account is configured yet, read `references/onboarding.md`.
3. Before any write action, inspect the relay state for the account you intend to use:

```bash
nostr relays --json
```

4. For read-only work, use the CLI directly with machine-readable output:

```bash
nostr profile alice --json
nostr events --kinds 1 --since 1h --jsonl
nostr dm --watch --since 1h --jsonl
```

5. For DMs, public posting, replies, follows, or long-form publishing, prefer a dry run first when the command supports it, and pass `--account` explicitly for agent-initiated writes:

```bash
nostr dm alice "Hello" --account bot-account --json
nostr post "Hello Nostr" --account bot-account --dry-run --json
nostr reply note1abc... "Nice post" --account bot-account --dry-run --json
nostr post -f article.md --title "My Article" --account bot-account --dry-run --json
nostr follow alice --account bot-account --json
```

6. On v1.8.7 or later, long-form posts can set the publication date from article frontmatter or `--published-at`. Inspect the `published_at` tag in the dry-run event and confirm that date before publishing. `nostr feedback` is a public note, not private support; never invoke it automatically.

7. If the user needs raw command patterns beyond the defaults here, read `references/commands.md`.

## Images and video

`nostr` cannot upload media. When a post, reply, or article needs an image or video from a local file, upload it with the `blossom-cli` skill first, then reference the returned blob. Do not paste media into relays, base64-encode it into content, or upload it to a non-Blossom host.

1. Upload with the `blossom-cli` skill's Upload workflow (it keeps `--no-publish` and verifies the local SHA-256 against the descriptor). Blossom blobs are public to anyone with the URL, so confirm the file and server first, the same way as a post.
2. From the returned descriptor, keep `url`, `sha256`, `size`, and `type` as `MEDIA_URL`, `MEDIA_SHA256`, `MEDIA_SIZE`, and `MEDIA_TYPE`.
3. Put the URL in the note text so every client shows it, and add a NIP-92 `imeta` tag so clients know the media type and hash:

```bash
nostr post "Sunset at the beach $MEDIA_URL" \
  --tag imeta="url $MEDIA_URL;m $MEDIA_TYPE;x $MEDIA_SHA256;size $MEDIA_SIZE" \
  --account bot-account --dry-run --json
```

4. Check the dry-run event: the content contains `MEDIA_URL`, and the `imeta` tag's `url` and `x` match the descriptor. Then confirm and send without `--dry-run`.

- For replies, pass the same `--tag imeta=...` to `nostr reply`.
- For several files, upload each one, put each URL in the text, and add one `--tag imeta=...` per URL.
- For a long-form header image, upload it the same way and pass `--image "$MEDIA_URL"` to `nostr post -f ...`.
- Video works the same way (`MEDIA_TYPE` is for example `video/mp4`). Large videos can hit `413` limits; follow the blossom-cli skill's failure rules instead of retrying.
- When the user gives an existing `http(s)` media URL, skip the upload and use that URL; add `imeta` only with fields you actually know.

## Defaults

- Prefer `nostr-cli` when the task is non-interactive Nostr usage: posts, replies, DMs, follows, profiles, account inspection, relay management, or bot-style streaming.
- Prefer `--json` or `--jsonl` for automation and agent workflows.
- Prefer `nostr login --new` for fresh test identities.
- Prefer interactive `nostr login` over `nostr login --nsec ...` for real secrets, because putting an `nsec` in shell arguments leaks into shell history and process lists.
- Prefer an explicit `--account` for automation and agent-initiated writes so they do not depend on the active account.
- Prefer `nostr reply` over hand-assembling reply tags with `nostr event new` when replying to an existing note.
- Prefer `nostr post -f ...` or `nostr post --title ... --slug ...` for long-form content instead of building kind `30023` manually.
- Prefer the `blossom-cli` skill for every image or video upload, then attach the returned URL with an `imeta` tag.

## Safety rules

- Treat `post`, `reply`, `feedback`, `dm`, `follow`, `unfollow`, `profile update`, `alias`, `relays add`, `relays rm`, and `update` as external or state-changing actions.
- Confirm the final text and target before any post, reply, public feedback, or DM.
- Confirm the target account before follow, unfollow, alias changes, or profile edits.
- Confirm relay mutations before adding or removing relays.
- Resolve the intended sender from `nostr accounts --json`, then pass `--account` explicitly for agent-initiated writes and automation.
- Use `--dry-run` before publishing when available, then ask for confirmation before the real send.
- When a command has no `--dry-run`, use `--json` or `--jsonl` for inspection and ask for confirmation before the real send.
- Do not expose `nsec` values in chat output, command output, or saved logs.

## Gotchas

- The command name is `nostr`, not `nostr-cli`.
- `nostr switch --json` is the quickest check that both the binary and at least one local account are available.
- `nostr accounts --json` exits non-zero with `No accounts found. Run 'nostr login' to create one.` when no account exists yet.
- `nostr relays --json` also fails until an account is set up.
- `nostr switch --json` is a safe way to list local accounts before choosing an explicit `--account` for a write.
- `nostr dm` sends NIP-17 gift-wrapped DMs by default; use `--nip04` only when the other side requires the legacy mode.
- `nostr events --kinds 4 ...` auto-decrypts DMs when the private key is available; use `--no-decrypt` or `--raw` when you need wire-format inspection.
- `nostr dm --watch` and `nostr events --watch` keep running and stream data; remember to bound them with `--since` or stop them explicitly.
- `--raw` returns wire-format events, while `--json` and `--jsonl` include enriched metadata.
- All state lives under `~/.nostr/`; each account has its own isolated relays, aliases, cache, and local backups.
