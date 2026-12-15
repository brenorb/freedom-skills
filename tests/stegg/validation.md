# Tested compatibility and provenance

Validated locally on macOS on 2026-12-08 with Python 3.13.18, Pillow 13.0.0, NumPy 2.5.5 and Typer 0.29.3. All 30 integration cases also passed on the Ubuntu GitHub runner in [run 48155260187](https://github.com/brenorb/freedom-skills/actions/runs/48155260187). Fixtures are generated locally; no user payloads or network transfers are involved in the tests.

## Published package

[PyPI `stegg==3.0.0`](https://pypi.org/project/stegg/3.0.0/) provides `stegg`, `stegg-tui` and `stegg-web`, but no `stegg-cli`. Tested through the installed `stegg` console entrypoint; the skill invokes that same entrypoint via `uvx --from stegg==3.0.0 stegg`.

Installed source SHA-256 values:

- `cli.py`: `baaacbff0f1141b85319ec8c2353bbdb13ca608281b28a6465d116858650516f`
- `steg_core.py`: `423c4c1cb20f319463d1bed97444f0c94853749aec109608d2c15ec9c243854c`

| Strategy | Encode settings tested | Decode path | Result |
| --- | --- | --- | --- |
| interleaved | RGB/1, RGB/2, RGBA/1 | automatic detection | byte-equal recovery |
| sequential | RGB/1, RGB/2, RGBA/1 | `--no-auto`, matching strategy/channels/bits | byte-equal recovery |
| randomized | RGB/1, seed 12345 | matching manual options/seed | header decode failure; excluded |
| spread | RGB/1, seed 12345 | matching manual options/seed | header decode failure; excluded |

The supported matrix covers UTF-8 text, compressible binary and deterministic incompressible binary, with default compression. Additional tests cover a bundled archive, a short text demo, damaged carriers, missing input and over-capacity input. Failure cases must leave the original carrier and payload unchanged and must not create a recovered payload on decode failure. CRC checking remains enabled.

`analyze` reproduced `KeyError: 'chi_square_indicator'`; do not promote it until a released fix passes testing. CLI stdout contains status messages even with `-q`. Use output files for byte comparisons.

## Optional upstream source

The optional JSON workflows use upstream [`35f8b2b8529a74091c97ce622ee0cbf1ae3bd260`](https://github.com/elder-plinius/ST3GG/tree/35f8b2b8529a74091c97ce622ee0cbf1ae3bd260). This revision adds `stegg-cli` and its [own strategy caveats](https://github.com/elder-plinius/ST3GG/blob/35f8b2b8529a74091c97ce622ee0cbf1ae3bd260/skills/stegg-cli/SKILL.md). It still reports version 3.0.0, so record the commit in addition to the package version.

Source tests cover capacity and oversize refusal, positive/negative header detection, interleaved encoding recovered by the published CLI, PNG attribution insertion/readback with unchanged pixels, and a missing-input JSON error. No claims are made for source-only encryption, EXIF, full analysis, JPEG resilience, SPECTER or Matryoshka.

## Reproduce

From the repository root, run the published CLI tests:

```bash
uv run --with stegg==3.0.0 --with pytest pytest -q tests/stegg
```

To include the optional source workflows while retaining the published package for the default tests, install the pinned source in a separate temporary environment:

```bash
uv venv /tmp/stegg-source-check
uv pip install --python /tmp/stegg-source-check/bin/python \
  'git+https://github.com/elder-plinius/ST3GG.git@35f8b2b8529a74091c97ce622ee0cbf1ae3bd260'
STEGG_SOURCE_CLI=/tmp/stegg-source-check/bin/stegg-cli \
  uv run --with stegg==3.0.0 --with pytest pytest -q tests/stegg
```

The documented shell recipes target a POSIX shell with `cmp`, `tar`, `file`, `hexdump` and `shasum` (macOS/Linux; Windows requires an equivalent environment such as WSL). No native Windows run was performed.

The source cases skip when `STEGG_SOURCE_CLI` is absent. Re-run on any package, source or dependency update before extending advertised combinations. These are controlled compatibility fixtures, not evidence of undetectability or successful transit through a particular service.
