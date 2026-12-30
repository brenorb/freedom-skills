# Protection and final verification

## Sign and encrypt

Version 0.3.0 has no protected credential-file flags. Shell quoting still
puts expanded values in process arguments. Do not supply private keys, bunker
URIs, session secrets, access codes or passwords there. Stop if the operation
requires one, including a new bunker connection or a password-protected edit.
Do not send credentials in chat or include them in diagnostics.

Use an already authorized NIP-46 signer. In a private working directory check
the persisted session without changing it.

```sh
umask 077
npx --yes nowhere-cli@0.3.0 signer status --json > signer-status.json
```

Require `connected: true` and match `pubkeyHex` to the intended role before
using `--use-signer`. Check again when changing roles (e.g. petitioner and
owner). Status only identifies the saved session. Confirm actual signing or
decryption separately. Set the creation input's `pubkey` to the authorized key.
**`--use-signer` does not fill a missing author key.** A CLI response can contain
a purported signed URL that `verify` still identifies as unsigned when the
embedded author is absent. Include the user's requested name/body in
`message.json` and the narrow requested changes in `patch.json`, then:

```sh
npx --yes nowhere-cli create message --input message.json --use-signer --json > original.json
SITE_URL=$(node -p 'JSON.parse(require("fs").readFileSync("original.json", "utf8")).url')
npx --yes nowhere-cli update "$SITE_URL" --patch patch.json --use-signer --json > final.json
SITE_URL=$(node -p 'JSON.parse(require("fs").readFileSync("final.json", "utf8")).url')
npx --yes nowhere-cli verify "$SITE_URL" --json > verify.json
```

Require `verify.json` to contain `signed: true` and `signaturePubkeyHex` matching
the connected public key. If either check fails, repair the author/signing state
before declaring success. Open and deliver **the URL read from `final.json`**;
do not copy an earlier tool response or rerun signing to capture output. Repeated
signatures can produce different URL fragments for identical content. Disconnect
only a test signer created for this task when requested, then check its status:

```sh
npx --yes nowhere-cli signer disconnect --json
npx --yes nowhere-cli signer status --json > disconnected.json
```

### Protected updates

Sign the final content before encryption. Decrypting an input **does not
re-encrypt the result**. Editing signed content requires a fresh signature.
If protection cannot be preserved, report that step as unfinished and withhold
the link. Only adopt credential-file options after checking a published build
and testing its file handling. Use owner-only files (0600 in a 0700 directory)
outside the checkout, separate from JSON stdin (`--input -`). Do not fall
back to inline options when a file option is rejected.

Create/update JSON `url` is the final output after requested signing/encryption.
Standalone sign returns `signedUrl`; encrypt returns `encryptedUrl`; decrypt
returns a plaintext `url`. inspection after decryption also exposes a decrypted URL.
Never deliver those plaintext variants when the requested artifact is encrypted.

## Completion checks

1. Inspect the final URL. Confirm `site.siteType`,
   `site.name`, intended `pubkeyHex`, and verification phrases. `forum` decodes as
   `discussion`. `inspect` provides a summary, not the complete content.
2. Open the exact final URL in a fresh browser view. Check requested body text,
   images/SVG, dates, destinations, or other app-specific details. For updates,
   check that fields outside the requested patch still appear correctly.
3. If signing is required, `verify` must return `signed: true` and the expected
   `signaturePubkeyHex`. Exit code zero also occurs for unsigned pages; it is not
   enough. Check the password flow when encryption is required.
4. For relay operations, save returned IDs/receipts and confirm the operation
   through the matching read path using the same URL, relays, and salt. Follow
   each app's limitations for counts, decryption, moderation, and ephemeral chat.
5. Deliver the final link, a concise account of what was verified, and any
   unresolved limitation. If no browser is available, report CLI verification
   and explicitly state that visual rendering remains unchecked. Do not claim
   delivery, payment, or retention from encoding or relay acknowledgement alone.

Keep old URLs when updating: static copies do not change automatically. A site
phrase identifies content; an author phrase identifies a key. Neither is a
substitute for a valid signature when authorship must be established.
