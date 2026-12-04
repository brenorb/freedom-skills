#!/usr/bin/env python3
"""Validate skill metadata and require version changes for modified skill files."""

import argparse
from pathlib import PurePosixPath
import subprocess
import sys

import yaml


def frontmatter(text):
    lines = text.splitlines()
    if not lines or lines[0].strip() != "---":
        raise ValueError("missing YAML frontmatter")
    end = next((i for i in range(1, len(lines)) if lines[i].strip() == "---"), None)
    if end is None:
        raise ValueError("unterminated YAML frontmatter")
    try:
        header = yaml.safe_load("\n".join(lines[1:end]))
    except yaml.YAMLError as error:
        raise ValueError("invalid YAML frontmatter") from error
    if not isinstance(header, dict):
        raise ValueError("YAML frontmatter must be a mapping")
    return header


def metadata_error(text):
    try:
        header = frontmatter(text)
    except ValueError as error:
        return str(error)
    metadata = header.get("metadata")
    if not isinstance(metadata, dict) or not metadata:
        return "metadata must be a non-empty mapping (for example, metadata: {version: '0.1.0'}); repository is optional"
    if any(not isinstance(key, str) or not key.strip() or
           not isinstance(value, str) or not value.strip() for key, value in metadata.items()):
        return "metadata keys and values must be non-empty strings; quote version numbers"
    return None


def git(*args):
    return subprocess.check_output(["git", *args])


def paths(output):
    return {path for path in output.decode("utf-8").split("\0") if path}


def skill_roots(files):
    return {PurePosixPath(path).parent for path in files
            if PurePosixPath(path).name == "SKILL.md"}


def version(text):
    try:
        metadata = frontmatter(text).get("metadata")
    except ValueError:
        return None
    return metadata.get("version") if isinstance(metadata, dict) else None


def snapshot_errors(base, head):
    # Disabling rename detection includes both the source and destination paths.
    options = ["diff", "--no-renames", "--name-only", "--diff-filter=ACMDT", "-z"]
    revisions = [base, head] if head is not None else ["--cached"]
    options += revisions
    changed = {PurePosixPath(path) for path in paths(git(*options))}
    before = paths(git("ls-tree", "-r", "--name-only", "-z", base)) if base else set()
    after = paths(git("ls-tree", "-r", "--name-only", "-z", head)) if head else paths(git("ls-files", "--cached", "-z"))
    old_roots, new_roots = skill_roots(before), skill_roots(after)
    previous_roots = {root: root for root in old_roots & new_roots}
    if old_roots - new_roots and new_roots - old_roots:
        # Preserve the version history when a whole skill folder is renamed.
        renames = git("diff", "--find-renames", "--diff-filter=R", "--name-status", "-z",
                      *revisions, "--", "**/SKILL.md", "SKILL.md").decode("utf-8").split("\0")
        for _, source, destination in zip(renames[0::3], renames[1::3], renames[2::3]):
            old_root, new_root = PurePosixPath(source).parent, PurePosixPath(destination).parent
            if old_root in old_roots - new_roots and new_root in new_roots - old_roots:
                previous_roots[new_root] = old_root
    touched = sorted(root for root in new_roots
                     if any(root in path.parents for path in changed))
    errors = []
    for root in sorted(old_roots - new_roots):
        if any(root in PurePosixPath(path).parents for path in after):
            errors.append(f"{root}/SKILL.md: removed while files remain inside the skill; restore SKILL.md and change metadata.version, or delete the entire skill")
    for root in touched:
        path = str(root / "SKILL.md")
        revision = f"{head}:{path}" if head else f":{path}"
        text = git("show", revision).decode("utf-8")
        error = metadata_error(text)
        if error:
            errors.append(f"{path}: {error}")
            continue
        current_version = version(text)
        if not isinstance(current_version, str) or not current_version.strip():
            errors.append(f"{path}: metadata.version must be a non-empty string; add an initial version for a new or previously unversioned skill")
            continue
        if root in previous_roots:
            previous_path = previous_roots[root] / "SKILL.md"
            previous_version = version(git("show", f"{base}:{previous_path}").decode("utf-8"))
            if previous_version is not None and current_version.strip() == str(previous_version).strip():
                errors.append(f"{path}: files inside {root} changed but metadata.version is still {current_version!r}; change the skill version")
    return touched, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--staged", action="store_true", help="Validate the index snapshot used by git commit")
    parser.add_argument("--base", help="Base commit for CI range validation")
    parser.add_argument("--head", help="Head commit for CI range validation")
    args = parser.parse_args()
    if (args.base is None) != (args.head is None) or (args.staged and args.base is not None):
        parser.error("use --staged, or both --base and --head")
    try:
        if args.head is None:
            previous = subprocess.run(["git", "rev-parse", "--verify", "--quiet", "HEAD"], capture_output=True, check=False)
            if previous.returncode not in (0, 1):
                raise subprocess.CalledProcessError(previous.returncode, previous.args)
            base = previous.stdout.decode("utf-8").strip() if previous.returncode == 0 else None
        else:
            base = args.base
        touched, errors = snapshot_errors(base, args.head)
    except (subprocess.CalledProcessError, UnicodeError):
        print("Cannot read the Git snapshot for skill metadata/version validation.", file=sys.stderr)
        return 2
    if errors:
        print("Skill metadata/version validation failed:", file=sys.stderr)
        for error in errors:
            print(f" - {error}", file=sys.stderr)
        return 1
    print(f"OK: metadata and versions in {len(touched)} changed skill(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
