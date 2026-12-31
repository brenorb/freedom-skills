---
name: wayback-archive
description: Use this skill when the user wants to archive a live webpage in the Internet Archive Wayback Machine, get a stable citation URL for a page that may change or disappear, check whether a URL is already archived, or batch-save a list of URLs with a local command-line wrapper.
metadata:
  version: "1.0.0"
---

# wayback-archive

Use the bundled wrapper around the Internet Archive Wayback Machine to save a live URL, check whether a URL already has a snapshot, or batch-save a list of URLs.

## Default workflow

1. Save a single live page:

```bash
python3 skills/wayback-archive/scripts/wayback_archive.py save https://example.com/article
```

2. Read the JSON result:
- `archived_url` is the permanent Wayback snapshot URL.
- `timestamp` is the 14-digit Wayback capture timestamp when available.
- `source` shows whether the result came directly from the save endpoint or from the availability lookup fallback.
- `save_error` appears only with that fallback and says why the save itself did not return a snapshot. The snapshot may be old.
- If the goal is simply to obtain a stable archived URL, an existing snapshot returned by the availability fallback is acceptable.
- If the goal is to force a fresh capture now, inspect `timestamp` and do not assume `save` created a new snapshot unless the returned time is actually new.

3. Check whether a URL is already archived without submitting a new save:

```bash
python3 skills/wayback-archive/scripts/wayback_archive.py available https://example.com/article
```

- `"available": false` means the Internet Archive answered that it has no snapshot. If the lookup itself fails, the wrapper returns an `error` instead: do not report the page as unarchived.

4. If the user has a file with one URL per line, batch-save it:

```bash
python3 skills/wayback-archive/scripts/wayback_archive.py batch-save \
  --input /absolute/path/to/urls.txt
```

5. If the user wants the snapshot history for one URL:

```bash
python3 skills/wayback-archive/scripts/wayback_archive.py history https://example.com/article
```

6. If the user wants the snapshot nearest a specific date or time:

```bash
python3 skills/wayback-archive/scripts/wayback_archive.py nearest \
  https://example.com/article \
  --timestamp 20260101120000
```

7. If the user wants the wrapper to try to auto-select two archived versions of the same URL for comparison:

```bash
python3 skills/wayback-archive/scripts/wayback_archive.py compare https://example.com/article
```

- Treat this auto-selection mode as best-effort. It depends on the CDX history endpoint being responsive.
- The wrapper retries transient CDX failures a few times, but this mode can still fail when the CDX endpoint is unavailable.

8. If the user already knows the two times they care about, compare the nearest snapshots to those requested timestamps:

```bash
python3 skills/wayback-archive/scripts/wayback_archive.py compare \
  https://example.com/article \
  --from-timestamp 20260101120000 \
  --to-timestamp 20260201120000
```

- Prefer this explicit-timestamp mode over auto-selection when reliability matters.

## Defaults

- Prefer the bundled wrapper over handwritten `curl` because it handles redirects, structured JSON output, and a retry path through the official availability API.
- Prefer Wayback Machine for programmatic archiving by default.
- Prefer `available` when the user only wants to inspect archive state and has not asked to create a new snapshot.
- Prefer `history` when the user wants a timeline of revisions.
- Prefer `nearest` or its alias `at` when the user is asking for the version closest to a known date.
- Prefer `compare` with explicit `--from-timestamp` and `--to-timestamp` when the user wants to inspect how a page changed over time reliably.
- Prefer batch-save from a file when the user gives a long URL list.
- For `nearest` and explicit-timestamp `compare`, the wrapper will probe both `http` and `https` variants before giving up because Wayback lookup APIs sometimes disagree about the canonical scheme.
- All timestamp flags must use a 14-digit Wayback timestamp in `YYYYMMDDhhmmss` format.

## Safety rules

- Treat `save` and `batch-save` as external network actions because they submit URLs to the Internet Archive.
- Call out that the save flow archives a single page, not a whole site crawl.
- Do not claim that a newly submitted page is instantly visible in all query surfaces; the wrapper may need to poll the availability API briefly.
- If the user explicitly asks for `archive.is` or `archive.today`, note that those services do not provide a stable public write API for automated submission and may require CAPTCHA; use Wayback unless the user explicitly wants the brittle path.

## Gotchas

- The official lookup API is `https://archive.org/wayback/available?url=...`.
- The CDX API is `https://web.archive.org/cdx/search/cdx?url=...` and exposes snapshot rows with fields such as `timestamp`, `original`, `statuscode`, and `digest`.
- The save path is `https://web.archive.org/save/<url>` and commonly answers with a redirect to the archived snapshot.
- `compare` returns a `changes_url` for the built-in Wayback comparison UI and also returns two concrete snapshot URLs.
- `compare <url>` without explicit timestamps is an auto-selection mode built on CDX history and can fail when the CDX endpoint is slow, reset, or unavailable.
- `history` and auto-selection `compare` retry transient CDX `5xx`, timeout, and connection-reset failures a few times before returning an error.
- `compare --from-timestamp ... --to-timestamp ...` is the recommended mode because it can often succeed through `nearest` lookups even when free-form history lookup is unreliable.
- `compare` accepts either both `--from-timestamp` and `--to-timestamp`, or neither. Supplying only one is rejected as invalid input.
- When explicit timestamps are provided, the wrapper first tries the availability API, then an exact-timestamp CDX lookup, and only then falls back to scanning full history for the nearest snapshot.
- Raw save example: `curl -I "https://web.archive.org/save/https://example.com"`.
- Raw availability example: `curl "https://archive.org/wayback/available?url=https://example.com"`.
- Raw history example: `curl "https://web.archive.org/cdx/search/cdx?url=https://example.com"`.
- Some sites still fail to archive because of crawler, SSL, or server-side restrictions.
- A returned archive URL can point to an existing close snapshot when the save fallback path is used after a save attempt fails.
- This skill treats `save` as successful when it can return a usable archived snapshot, even if that snapshot already existed before the current request.
