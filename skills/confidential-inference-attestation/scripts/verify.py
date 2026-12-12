#!/usr/bin/env python3
"""Verify a pinned Tinfoil enclave and optionally query its model catalogue."""
import argparse
import json
import re
import sys

from tinfoil import AttestationError, EnclaveHTTPClient, NetworkError, RepoPin


PIN = re.compile(r"[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+(?:@[^@\s]+)?@sha256:[a-f0-9]{64}")
HOST = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--host", required=True, help="Expected enclave DNS hostname (no URL)")
    parser.add_argument("--repo-pin", required=True, help="owner/repo[@tag]@sha256:<reviewed digest>")
    parser.add_argument("--models", action="store_true", help="GET the public model catalogue over pinned TLS")
    args = parser.parse_args()
    if not HOST.fullmatch(args.host) or "." not in args.host:
        parser.error("host must be a DNS hostname without a scheme, port or path")
    if not PIN.fullmatch(args.repo_pin):
        parser.error("repo-pin must include a reviewed 64-character lowercase SHA-256 digest")

    # Do not read prompts or credentials. Never construct an unverified fallback client.
    try:
        with EnclaveHTTPClient(args.host, RepoPin(args.repo_pin), timeout=15) as enclave:
            facts = enclave.current_verification().to_dict()["verified_facts"]
            if facts.get("code_digest") != args.repo_pin.rsplit(":", 1)[1]:
                print("Attested code digest did not match the requested pin.", file=sys.stderr)
                return 3
            result = {
                "status": "verified",
                "host": args.host,
                "config_repo": facts["config_repo"],
                "code_digest": facts["code_digest"],
                "code_tag": facts.get("code_tag"),
                "freshness_expires_at": facts.get("freshness_expires_at"),
            }
            if args.models:
                response = enclave.http_client.get(enclave.base_url + "v1/models")
                if response.status_code != 200:
                    print(f"Attested catalogue returned HTTP {response.status_code}.", file=sys.stderr)
                    return 4
                try:
                    data = response.json()["data"]
                    if not isinstance(data, list) or not data:
                        raise ValueError
                    if not all(isinstance(item, dict) and isinstance(item.get("id"), str)
                               and item["id"] for item in data):
                        raise ValueError
                except (ValueError, KeyError, TypeError):
                    print("Attested catalogue returned an invalid or empty model list.", file=sys.stderr)
                    return 4
                result["models_http_status"] = 200
                result["models_count"] = len(data)
            print(json.dumps(result, sort_keys=True))
            return 0
    except AttestationError:
        print("Attestation rejected; no unverified request was sent.", file=sys.stderr)
        return 3
    except NetworkError:
        print("Attestation or pinned TLS unavailable; no unverified request was sent.", file=sys.stderr)
        return 4


if __name__ == "__main__":
    raise SystemExit(main())
