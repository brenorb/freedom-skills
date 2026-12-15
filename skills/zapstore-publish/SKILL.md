---
name: zapstore-publish
description: Build, sign, check, or publish an Android release APK to Zapstore with zsp and optional hotbox signing. Use when asked to release to Zapstore, validate a signed APK, or edit zapstore.yaml. Keep build, signing, and publication separate.
license: MIT
metadata:
  version: "0.1.0"
  author: "Zapstore; adapted by Freedom Skills"
  repository: "https://github.com/zapstore/zsp"
  upstream-revision: "d9193ccbb2c45e84afd6c4902bbeedcf5011067f"
---

# Publish an Android app to Zapstore

Adapted from the [upstream zsp skill](https://github.com/zapstore/zsp/blob/d9193ccbb2c45e84afd6c4902bbeedcf5011067f/SKILL.md). Preserve its MIT notice in [LICENSE](LICENSE). Consult the [publisher guide](https://zapstore.dev/help/publish) for setup or claiming an app for the first time.

Start with the requested stage. A listing edit only changes the requested fields in `zapstore.yaml`; keep other settings, including an explicitly empty `metadata_sources`. A build request stops after building, a signing request stops after signing, and a check request does not publish. Never infer authorization to alter a signing key, switch relays, publish, or overwrite a release.

## Build

Use the Android project's release task; for a standard Gradle project:

```sh
./gradlew assembleRelease
```

Use the project-specific task if flavors make the default ambiguous. Identify the intended release APK. Prefer arm64-v8a or a universal release APK; never publish a debug APK. If the project's signing status is uncertain, inspect the actual output rather than interpreting empty output as proof it was signed.

## Sign and check

For an unsigned APK and an explicitly requested signing action, confirm the artifact and the intended configured signing identity. Use the project's existing signing workflow, or `hotbox sign <apk>` if the project uses it. Never obtain, print, or insert signing secrets, bunker URIs, or PINs into commands, logs, or listing files. If the tool needs the user to approve, stop and let them approve through the configured signer.

For a signed APK, check the intended artifact:

```sh
zsp check --json <signed-apk>
```

This checks the release and may query the configured catalog. Report the package, version and version code, certificate fingerprint and any unresolved check. Do not equate a local signature with a successful publication.

## Publish only the approved release

1. Read the project's `zapstore.yaml`. `zsp publish` consumes this file, not a positional APK. For a local release source, require it to resolve to the checked signed artifact. If the source is a forge release or other URL, verify that the selected remote artifact is the intended signed one; do not silently substitute a local artifact or alter the release source.
2. Before publishing, show the package, version, APK hash, destination catalog/relay, configured signing identity (only the public identifier), and whether a local APK will be uploaded. Proceed only after explicit authorization covers the exact release and destination. Do not change or display `SIGN_WITH`, `HOTBOX_PIN`, or other secret settings. Do not renew or add a claim or permit overwrite unless separately authorized.
3. From the directory containing the listing, run `zsp publish --json`. Interpret the result: pending means accepted for review, not listed; published or already published needs no duplicate attempt; rejection requires reporting the reason. Report the release event ID if returned, without leaking private configuration. Do not push tags or other repository changes as a side effect.
