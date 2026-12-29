---
name: fast-transcript
description: Use this skill when the user wants to transcribe or inspect audio or video with fast-transcript via `fscript`, including local files and remote URLs such as social media links. It can also do diarization.
metadata:
  version: "1.3.0"
---

# fast-transcript

Use the local `fscript` CLI for transcript-first analysis of media.


## Default workflow

1. For questions, summaries, note-taking, quote-finding, and general information extraction, use text output:

```bash
fscript "<media-or-url>" --stdout --text
fscript "<media-or-url>" "/tmp/transcript.txt" --text
```

Use `--stdout` when you want printed output and a file path when you want a saved transcript. `--text` keeps timestamps but removes speaker labels. In current upstream `fscript`, text modes do not run diarization.

2. If you want to remove timestamps, switch to plain text:

```bash
fscript "<media-or-url>" --stdout --text=plain
```

3. If you need speaker attribution, use diarization:

```bash
fscript "<media-or-url>" --stdout --diarize coreml
```

Explicit mode surfaces a missing helper. Plain output after a no-speech
warning contains no speaker evidence. Never infer a person from a cluster ID.
For a known count add `--num-speakers N` only to CoreML. This constrains
clustering and cannot verify how many people spoke.

4. Read the transcript, answer the user, and only keep the transcript on disk when it helps with follow-up work.

5. Only check availability or open help when there is a real reason:

```bash
command -v fscript
fscript --version
```

Use these checks on first-session failures, when `fscript` is missing from `PATH`, or when you need to confirm flags. Do not run them mechanically before every transcription.

5.1 Installation

Install with Homebrew:

```bash
brew tap brenorb/tap
brew install fast-transcript
```

Run without installing:

```bash
uvx fscript --help
```

Or install the Python entrypoint with `uv`:

```bash
uv tool install fscript
```

First use downloads the ASR model automatically. Remote URLs also rely on `yt-dlp`, so make sure `yt-dlp` is on `PATH` or available via `uvx yt-dlp`.

## Interpreting speaker output

Check the actual helper path, including `FSCRIPT_DIARIZATION_BINARY` and
bundled helpers, before comparing runs. Capture the fscript version, helper
revision, backend, model and flags. A Homebrew formula alone does not identify
the executable selected at runtime.

The [0.18.2 helper](https://github.com/FluidInference/FluidAudio/tree/e396cf780c4abf8e395087467c0585d3b0d17f68)
preserves simultaneous intervals by default in offline mode. The adapter
retains one label per transcript segment by summed temporal overlap. Equal
totals select the lexicographically last label. Overlap, ties, silence and
padded final windows merit a listening check before attributing a quote.
A single label cannot rule out another voice. Leave uncertain quotes unattributed.

Higher offline AHC cut distances merge more clusters in that helper.
The `fscript` 1.3.0 `--threshold` option belongs to `lseend-dihard3`
and does not expose the CoreML AHC setting. Avoid translating thresholds
between models. The older 0.15.2 helper predates these offline fixes.

## When to use diarization

Only opt in to diarization when the task depends on speaker identity, turn-taking, or quotes attributed to different people.

```bash
fscript "<media-or-url>" --stdout
```

Examples:

- Interviews where the user asks who said a quote
- Podcasts with multiple recurring speakers
- Panels or debates where attribution matters

## Defaults

- Prefer `--text` for faster general information retrieval.
- Prefer stdout for quick one-off analysis and a file path for longer transcripts you will revisit.
- Use `--text=plain` if timestamps are noise.
- Diarization is slower; only enable it when speaker attribution matters.

## Remote media notes

- `fscript` accepts remote URLs directly, including YouTube links and other social media URLs that `yt-dlp` supports.
- For remote URLs, `fscript` prefers platform-provided manual subtitles when they exist.
- If you want to override that and transcribe locally anyway, rerun with `-l` / `--local`.
- If only auto-captions or no captions exist, `fscript` falls back to downloading the media and transcribing locally.

## Gotchas

- The default speaker-aware mode enables diarization when available, but `--text` avoids that path.
- `--speakers` is useful for attribution, but it adds clutter when the user only wants facts or answers.
- `--clean` is on by default and compresses pathological repetition such as `we we we we` into `we... we`. Use `--raw` to disable that cleanup for a run.
- If stdout is too large for the current task, write to a temporary file and search or summarize from there.
