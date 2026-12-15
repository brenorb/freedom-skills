"""Preview one NIP-01 event or request one reviewed signature via Amber."""

import argparse
import hashlib
import json
import re
import subprocess
import sys


def digest(value):
    return hashlib.sha256(
        json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()
    ).hexdigest()


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def load(value):
    return json.loads(value, object_pairs_hook=strict_object)


def hex_value(value, length):
    return isinstance(value, str) and re.fullmatch(f"[0-9a-f]{{{length}}}", value)


def event_id(event, pubkey):
    if not isinstance(event, dict) or set(event) != {"kind", "created_at", "tags", "content"}:
        raise ValueError("Expected exactly kind, created_at, tags and content")
    kind, stamp, tags, content = (event[k] for k in ("kind", "created_at", "tags", "content"))
    if type(kind) is not int or not 0 <= kind <= 65535:
        raise ValueError("Invalid event kind")
    if type(stamp) is not int or not 0 < stamp < 2**63:
        raise ValueError("Invalid timestamp; specify created_at explicitly")
    if not isinstance(content, str) or not isinstance(tags, list) or any(
        not isinstance(tag, list) or any(not isinstance(v, str) for v in tag) for tag in tags
    ):
        raise ValueError("Invalid content or tags")
    return digest([0, pubkey, stamp, kind, tags, content])


def call_amber(profile, command, payload=None):
    completed = subprocess.run(
        ["amber", "--profile", profile, "--timeout", "90", "--json", *command],
        input=payload or "",
        capture_output=True,
        text=True,
        encoding="utf-8",
        timeout=100,
    )
    if completed.returncode:
        raise ValueError(f"Amber exited with code {completed.returncode}; no retry attempted")
    response = load(completed.stdout)
    if not isinstance(response, dict) or response.get("ok") is not True or "result" not in response:
        raise ValueError("Unexpected Amber response")
    return response["result"]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--profile", required=True)
    parser.add_argument("--pubkey", required=True)
    parser.add_argument("--approved-id")
    args = parser.parse_args()

    try:
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]{0,63}", args.profile):
            raise ValueError("Explicit named Amber profile required")
        if not hex_value(args.pubkey, 64):
            raise ValueError("Expected lowercase hex account public key")
        event = load(sys.stdin.read())
        identifier = event_id(event, args.pubkey)
        if args.approved_id is None:
            print(json.dumps({"profile": args.profile, "pubkey": args.pubkey, "id": identifier, **event}))
            return 0
        if args.approved_id != identifier:
            raise ValueError("The event differs from the approved event ID")
        if call_amber(args.profile, ["get-public-key"]) != args.pubkey:
            raise ValueError("Amber profile does not match the expected account")
        signed = call_amber(args.profile, ["sign-event", "-"], json.dumps(event))
        fields = {"pubkey", "id", "sig"}
        if not isinstance(signed, dict) or set(signed) != set(event) | fields:
            raise ValueError("Unexpected signed event structure")
        if signed["pubkey"] != args.pubkey or signed["id"] != identifier or not hex_value(signed["sig"], 128):
            raise ValueError("Signed event identity, ID or signature format did not match")
        if event_id({k: signed[k] for k in event}, args.pubkey) != identifier:
            raise ValueError("Amber returned different event data")
        print(json.dumps(signed))
        return 0
    except subprocess.TimeoutExpired:
        print("Amber timed out; no retry attempted", file=sys.stderr)
    except OSError:
        print("Official Amber CLI could not be started", file=sys.stderr)
    except (json.JSONDecodeError, UnicodeError):
        print("Invalid JSON or text; refusing signing", file=sys.stderr)
    except ValueError as error:
        print(str(error), file=sys.stderr)
    return 1


if __name__ == "__main__":
    sys.exit(main())
