"""Test frontmatter rules and the actual pre-commit hook against Git snapshots."""

import importlib.util
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("metadata_check", ROOT / "scripts/check_skill_metadata.py")
checker = importlib.util.module_from_spec(spec)
spec.loader.exec_module(checker)

VALID = "---\nname: example\ndescription: Example skill.\nmetadata:\n  version: '0.1.0'\n  repository: 'https://example.com/repo'\n---\n# Example\n"
MISSING = "---\nname: example\ndescription: Example skill.\n---\n# Example\n"


class MetadataRulesTests(unittest.TestCase):
    def test_tool_revision_sequence_and_reset(self):
        source = {"tool": "1.2.3"}
        for old, new in [(None, "1.2.3"), ("0.1.0", "1.2.3"), ("1.2.2+s7", "1.2.3"),
                         ("1.2.3", "1.2.3+s1"), ("1.2.3+s9", "1.2.3+s10")]:
            with self.subTest(old=old, new=new):
                self.assertIsNone(checker.version_error(source, new, old, changed=True))
        for old, new in [(None, "1.2.3+s1"), ("1.2.2+s7", "1.2.3+s8"),
                         ("1.2.3", "1.2.4"), ("1.2.3", "1.2.3+s2"),
                         ("1.2.3+s1", "1.2.3"), ("1.2.3+s10", "1.2.3+s2")]:
            with self.subTest(old=old, new=new):
                self.assertIsNotNone(checker.version_error(source, new, old, changed=True))
        for suffix in ("", "+1", "+s0", "+s01", "+r1", ".s1", "+skill.1", "a", ".1", "-1", "+s1+s1"):
            with self.subTest(suffix=suffix):
                self.assertIsNotNone(checker.version_error(source, "1.2.3" + suffix, "1.2.3", changed=True))

    def test_tool_revision_preserves_prerelease_and_build_metadata(self):
        for release, prefix in [("1.2.3-rc.1", "+s"), ("1.2.3+linux", ".s"),
                                ("1.2.3+linux.4", ".s"), ("1.2.3+s1", ".s")]:
            with self.subTest(release=release):
                source = {"tool": release}
                first = release + prefix + "1"
                second = release + prefix + "2"
                self.assertIsNone(checker.version_error(source, first, release, changed=True))
                self.assertIsNone(checker.version_error(source, second, first, changed=True))
                self.assertIsNone(checker.version_error(source, second, release, changed=True, history=[first]))
                for invalid in (release + ".1", release + "+s1" if "+" in release else release + ".s1"):
                    self.assertIn(first, checker.version_error(source, invalid, release, changed=True))

    def test_source_must_be_explicit_and_unambiguous(self):
        for source in (None, "tool", {}, {"tool": 1}, {"tool": " "}, {"upstream": None},
                       {"tool": "1.2.3", "upstream": "1.2.3"}):
            with self.subTest(source=source):
                self.assertIsNotNone(checker.version_error(source, "1.2.3", None, changed=True))

    def test_requires_nonempty_string_mapping(self):
        self.assertIsNone(checker.metadata_error(VALID))
        for metadata in ("", "metadata: null\n", "metadata: {}\n", "metadata: text\n",
                         "metadata: []\n", "metadata:\n  version: 1.0\n",
                         "metadata:\n  repository: ''\n", "metadata:\n  enabled: true\n"):
            with self.subTest(metadata=metadata):
                text = "---\nname: example\ndescription: Example.\n" + metadata + "---\n# Example\n"
                self.assertIsNotNone(checker.metadata_error(text))
        self.assertIsNone(checker.metadata_error(VALID.replace("  repository:", "  author:")))

    def test_repository_is_optional(self):
        for metadata in ("  version: '0.1.0'\n", "  author: 'Example author'\n"):
            with self.subTest(metadata=metadata):
                text = MISSING.replace("---\n# Example", "metadata:\n" + metadata + "---\n# Example")
                self.assertIsNone(checker.metadata_error(text))

    def test_body_text_does_not_count_as_frontmatter_metadata(self):
        self.assertIsNotNone(checker.metadata_error(MISSING + "\nmetadata:\n  repository: text\n"))
        for text in ("# No header\n", "---\nname: example\n", "---\nmetadata: [\n---\n"):
            with self.subTest(text=text):
                self.assertIsNotNone(checker.metadata_error(text))


class GitSnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory(prefix="skill-metadata-hook-")
        self.addCleanup(self.temporary.cleanup)
        self.repo = Path(self.temporary.name)
        self.command("git", "init", "--quiet", check=True)
        self.command("git", "config", "user.name", "Metadata Test", check=True)
        self.command("git", "config", "user.email", "metadata-test@example.invalid", check=True)
        self.command("git", "config", "core.hooksPath", ".githooks", check=True)
        (self.repo / ".githooks").mkdir()
        (self.repo / "scripts").mkdir()
        shutil.copyfile(ROOT / ".githooks/pre-commit", self.repo / ".githooks/pre-commit")
        (self.repo / ".githooks/pre-commit").chmod(0o755)
        shutil.copyfile(ROOT / "scripts/check_skill_metadata.py", self.repo / "scripts/check_skill_metadata.py")
        # Other validators are outside this focused test; the actual hook and
        # metadata checker run unchanged, with no dependency download/network.
        reference = self.repo / "scripts/validate_skills_ref.sh"
        reference.write_text("#!/bin/sh\nexit 0\n"); reference.chmod(0o755)
        binaries = self.repo / "test-bin"; binaries.mkdir()
        uv = binaries / "uv"
        uv.write_text("#!/bin/sh\nwhile [ $# -gt 0 ]; do\n"
                      "  if [ \"$1\" = python ]; then\n    shift\n"
                      f"    exec '{sys.executable}' \"$@\"\n  fi\n  shift\ndone\nexit 2\n")
        uv.chmod(0o755)
        self.env = {**os.environ, "PATH": str(binaries) + os.pathsep + os.environ["PATH"]}

    def command(self, *args, check=False):
        result = subprocess.run(args, cwd=self.repo, env=getattr(self, "env", None),
                                text=True, capture_output=True)
        if check and result.returncode:
            raise AssertionError(result.stderr + result.stdout)
        return result

    def write(self, relative, text):
        path = self.repo / relative
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
        return path

    def stage(self, *paths):
        self.command("git", "add", "--", *paths, check=True)

    def stage_source(self, source="independent", slug="example"):
        card = f"site/catalog/skills/{slug}.yaml"
        self.write(card, f"version_source: {source}\n")
        self.stage(card)
        return card

    def test_hook_blocks_staged_missing_metadata_even_when_working_tree_is_fixed(self):
        path = "skills/example/SKILL.md"
        self.write(path, MISSING); self.stage(path)
        self.write(path, VALID)
        result = self.command("git", "commit", "--quiet", "-m", "Should be blocked")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata must be a non-empty mapping", result.stderr)
        self.assertNotEqual(self.command("git", "rev-parse", "--verify", "HEAD").returncode, 0)

    def test_hook_accepts_valid_staged_metadata_even_when_working_tree_differs(self):
        self.stage_source()
        path = "skills/example/SKILL.md"
        self.write(path, VALID); self.stage(path)
        self.write(path, MISSING)
        self.command("git", "commit", "--quiet", "-m", "Valid staged skill", check=True)
        self.assertEqual(self.command("git", "show", f"HEAD:{path}", check=True).stdout, VALID)

    def test_staged_check_handles_spaces_unicode_and_multiple_files(self):
        paths = ("skills/path with spaces/SKILL.md", "nested/ç/SKILL.md")
        for path in paths:
            self.write(path, MISSING)
        self.stage(*paths)
        result = self.command(sys.executable, "scripts/check_skill_metadata.py", "--staged")
        self.assertEqual(result.returncode, 1)
        for path in paths:
            self.assertIn(path, result.stderr)

    def test_hook_and_ci_accept_metadata_without_repository(self):
        self.write("README.md", "baseline\n"); self.stage("README.md")
        self.command("git", "commit", "--quiet", "-m", "Baseline", check=True)
        base = self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()
        path = "skills/no-repository/SKILL.md"
        self.stage_source(slug="no-repository")
        text = VALID.replace("  repository: 'https://example.com/repo'\n", "")
        self.write(path, text); self.stage(path)
        self.command("git", "commit", "--quiet", "-m", "Skill without repository", check=True)
        head = self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()
        self.assertEqual(self.command("git", "show", f"HEAD:{path}", check=True).stdout, text)
        result = self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", head, check=True)
        self.assertIn("OK: metadata and versions in 1 changed skill(s).", result.stdout)

    def baseline_skill(self, root="skills/example", text=VALID, source="independent"):
        if root.startswith("skills/"):
            self.stage_source(source, Path(root).name)
        self.write(f"{root}/SKILL.md", text)
        self.write(f"{root}/references/guide.md", "Original guide\n")
        self.stage(root)
        self.command("git", "commit", "--quiet", "-m", "Initial skill", check=True)
        return self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()

    def bump(self, root="skills/example"):
        path = f"{root}/SKILL.md"
        self.write(path, VALID.replace("'0.1.0'", "'0.1.1'"))
        self.stage(path)

    def test_tool_hook_and_ci_use_snapshot_pins_and_allow_multiple_commits(self):
        base = self.baseline_skill(source='{tool: "0.1.0"}')
        path = "skills/example/SKILL.md"
        self.bump()
        self.write("site/catalog/skills/example.yaml", 'version_source: {tool: "0.1.1"}\n')
        result = self.command("git", "commit", "--quiet", "-m", "Unstaged tool release")
        self.assertIn("expected metadata.version '0.1.0+s1'", result.stderr)
        for n in (1, 2):
            self.write(path, VALID.replace("0.1.0", f"0.1.0+s{n}"))
            self.stage(path)
            self.command("git", "commit", "--quiet", "-m", f"Revision {n}", check=True)
        self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", "HEAD", check=True)
        self.stage_source('{tool: "0.1.1"}')
        result = self.command(sys.executable, "scripts/check_skill_metadata.py", "--staged")
        self.assertIn("does not track tool", result.stderr)
        self.bump()
        self.command("git", "commit", "--quiet", "-m", "New tool release", check=True)

    def test_tool_pin_disambiguates_release_that_looks_like_a_skill_revision(self):
        path = "skills/example/SKILL.md"
        base = self.baseline_skill(text=VALID.replace("0.1.0", "0.1.0+linux.s1"),
                                   source='{tool: "0.1.0+linux.s1"}')
        self.stage_source('{tool: "0.1.0+linux"}')
        self.write(path, VALID.replace("0.1.0", "0.1.0+linux"))
        self.stage(path)
        self.command("git", "commit", "--quiet", "-m", "Change tool build", check=True)
        self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", "HEAD", check=True)

    def test_ci_rejects_skipped_revision_with_working_tree_fix(self):
        base = self.baseline_skill(source='{tool: "0.1.0"}')
        path = "skills/example/SKILL.md"
        self.write(path, VALID + "Extra instructions.\n")
        self.stage(path)
        self.command("git", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", "Body only", check=True)
        self.write(path, VALID.replace("0.1.0", "0.1.0+s2"))
        self.stage(path)
        self.command("git", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", "Skip", check=True)
        self.write(path, VALID.replace("0.1.0", "0.1.0+s1"))
        result = self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", "HEAD")
        self.assertEqual(result.returncode, 1)
        self.assertIn("expected metadata.version '0.1.0+s1'", result.stderr)

    def test_upstream_copy_preserves_exact_version_even_when_unchanged(self):
        base = self.baseline_skill(source='{upstream: "0.1.0"}')
        self.write("skills/example/references/guide.md", "Updated upstream guide\n")
        self.stage("skills/example")
        self.command("git", "commit", "--quiet", "-m", "Sync upstream", check=True)
        self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", "HEAD", check=True)
        self.bump()
        result = self.command(sys.executable, "scripts/check_skill_metadata.py", "--staged")
        self.assertIn("match upstream exactly", result.stderr)
        self.stage_source('{upstream: "0.1.1"}')
        self.command("git", "commit", "--quiet", "-m", "Sync new release", check=True)

    def test_legacy_card_requires_source_on_first_skill_change_only(self):
        card = "site/catalog/skills/example.yaml"
        self.write(card, "name: Example\n")
        self.write("skills/example/SKILL.md", VALID)
        self.stage(card, "skills/example")
        self.command("git", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", "Legacy", check=True)
        self.write(card, "name: New title\n")
        self.stage(card)
        self.command("git", "commit", "--quiet", "-m", "Website edit", check=True)
        self.bump()
        result = self.command(sys.executable, "scripts/check_skill_metadata.py", "--staged")
        self.assertIn("set version_source", result.stderr)
        self.stage_source('{tool: "0.1.1"}')
        self.command("git", "commit", "--quiet", "-m", "Adopt tool version", check=True)

    def test_reference_change_requires_staged_version_change(self):
        self.baseline_skill()
        self.write("skills/example/references/guide.md", "Changed guide\n")
        self.stage("skills/example/references/guide.md")
        self.write("skills/example/SKILL.md", VALID.replace("'0.1.0'", "'0.1.1'"))
        result = self.command("git", "commit", "--quiet", "-m", "Unstaged bump")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata.version is still '0.1.0'", result.stderr)
        self.stage("skills/example/SKILL.md")
        self.write("skills/example/SKILL.md", VALID)
        self.command("git", "commit", "--quiet", "-m", "Staged bump", check=True)

    def test_ci_uses_committed_versions_for_reference_changes(self):
        base = self.baseline_skill()
        self.write("skills/example/references/guide.md", "Changed guide\n")
        self.stage("skills/example/references/guide.md")
        self.command("git", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", "Invalid unchanged version", check=True)
        head = self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()
        self.bump()
        result = self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", head)
        self.assertEqual(result.returncode, 1)
        self.assertIn("metadata.version is still '0.1.0'", result.stderr)
        self.command("git", "commit", "--quiet", "-m", "Version change", check=True)
        head = self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()
        self.write("skills/example/SKILL.md", MISSING)
        self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", head, check=True)

    def test_reference_deletion_requires_version_change(self):
        self.baseline_skill()
        self.command("git", "rm", "skills/example/references/guide.md", check=True)
        result = self.command("git", "commit", "--quiet", "-m", "Delete reference")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata.version is still", result.stderr)
        self.bump()
        self.command("git", "commit", "--quiet", "-m", "Delete reference with version change", check=True)

    def test_reference_rename_requires_version_change(self):
        self.baseline_skill()
        self.command("git", "mv", "skills/example/references/guide.md", "skills/example/references/renamed.md", check=True)
        result = self.command("git", "commit", "--quiet", "-m", "Rename reference")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata.version is still", result.stderr)
        self.bump()
        self.command("git", "commit", "--quiet", "-m", "Rename reference with version change", check=True)

    def test_moving_file_between_skills_requires_both_versions_to_change(self):
        self.baseline_skill("skills/source")
        self.baseline_skill("skills/destination")
        self.command("git", "mv", "skills/source/references/guide.md", "skills/destination/references/moved.md", check=True)
        result = self.command("git", "commit", "--quiet", "-m", "Move reference")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("skills/source/SKILL.md", result.stderr)
        self.assertIn("skills/destination/SKILL.md", result.stderr)
        self.bump("skills/destination")
        result = self.command("git", "commit", "--quiet", "-m", "Only destination bump")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("skills/source/SKILL.md", result.stderr)
        self.bump("skills/source")
        self.command("git", "commit", "--quiet", "-m", "Both version changes", check=True)

    def test_added_script_requires_version_change(self):
        self.baseline_skill()
        self.write("skills/example/scripts/tool.py", "print('example')\n")
        self.stage("skills/example/scripts/tool.py")
        result = self.command("git", "commit", "--quiet", "-m", "Add script")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata.version is still", result.stderr)
        self.bump()
        self.command("git", "commit", "--quiet", "-m", "Add script with version change", check=True)

    def test_previously_unversioned_skill_requires_initial_version(self):
        self.stage_source()
        text = VALID.replace("  version: '0.1.0'\n", "")
        self.write("skills/example/SKILL.md", text)
        self.stage("skills/example/SKILL.md")
        self.command("git", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", "Legacy skill", check=True)
        self.write("skills/example/references/guide.md", "New guide\n")
        self.stage("skills/example/references/guide.md")
        result = self.command("git", "commit", "--quiet", "-m", "Missing initial version")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata.version must be a non-empty string", result.stderr)
        self.write("skills/example/SKILL.md", VALID)
        self.stage("skills/example/SKILL.md")
        self.command("git", "commit", "--quiet", "-m", "Initial version", check=True)

    def test_new_skill_requires_initial_version(self):
        self.stage_source()
        self.write("skills/example/SKILL.md", VALID.replace("  version: '0.1.0'\n", ""))
        self.stage("skills/example/SKILL.md")
        result = self.command("git", "commit", "--quiet", "-m", "Unversioned new skill")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata.version must be a non-empty string", result.stderr)
        self.write("skills/example/SKILL.md", VALID)
        self.stage("skills/example/SKILL.md")
        self.command("git", "commit", "--quiet", "-m", "Versioned new skill", check=True)

    def test_whitespace_only_version_change_is_rejected(self):
        self.baseline_skill()
        self.write("skills/example/SKILL.md", VALID.replace("'0.1.0'", "' 0.1.0 '"))
        self.stage("skills/example/SKILL.md")
        result = self.command("git", "commit", "--quiet", "-m", "Whitespace bump")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("change the skill version", result.stderr)

    def test_authoring_skill_with_spaces_and_unicode_requires_version_change(self):
        root = ".claude/skills/ç authoring"
        self.baseline_skill(root)
        self.write(f"{root}/references/guide.md", "Changed guide\n")
        self.stage(f"{root}/references/guide.md")
        result = self.command("git", "commit", "--quiet", "-m", "Authoring reference change")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(f"{root}/SKILL.md", result.stderr)
        self.bump(root)
        self.command("git", "commit", "--quiet", "-m", "Authoring version change", check=True)

    def test_skill_folder_rename_requires_version_change(self):
        base = self.baseline_skill()
        self.command("git", "mv", "skills/example", "skills/renamed", check=True)
        self.command("git", "mv", "site/catalog/skills/example.yaml", "site/catalog/skills/renamed.yaml", check=True)
        result = self.command("git", "commit", "--quiet", "-m", "Rename skill")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("skills/renamed/SKILL.md", result.stderr)
        self.assertIn("metadata.version is still", result.stderr)
        self.bump("skills/renamed")
        self.command("git", "commit", "--quiet", "-m", "Rename skill with version change", check=True)
        head = self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()
        self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", head, check=True)

    def test_removing_skill_md_does_not_bypass_version_check(self):
        self.baseline_skill()
        self.command("git", "rm", "skills/example/SKILL.md", check=True)
        result = self.command("git", "commit", "--quiet", "-m", "Remove only skill entry point")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("removed while files remain", result.stderr)

    def test_entire_skill_deletion_is_allowed_in_hook_and_ci(self):
        base = self.baseline_skill()
        self.command("git", "rm", "-r", "skills/example", check=True)
        self.command("git", "commit", "--quiet", "-m", "Remove entire skill", check=True)
        head = self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()
        self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", head, check=True)

    def test_skill_body_edit_requires_version_change(self):
        self.baseline_skill()
        self.write("skills/example/SKILL.md", VALID + "\nNew instructions.\n")
        self.stage("skills/example/SKILL.md")
        result = self.command("git", "commit", "--quiet", "-m", "Change skill body")
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("metadata.version is still", result.stderr)

    def test_ci_checks_committed_head_instead_of_working_tree(self):
        self.write("README.md", "baseline\n"); self.stage("README.md")
        self.command("git", "commit", "--quiet", "-m", "Baseline", check=True)
        base = self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()
        path = "skills/example/SKILL.md"
        self.write(path, MISSING); self.stage(path)
        # Create a deliberately invalid PR head only in this disposable fixture.
        self.command("git", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", "Invalid head", check=True)
        head = self.command("git", "rev-parse", "HEAD", check=True).stdout.strip()
        self.write(path, VALID)
        result = self.command(sys.executable, "scripts/check_skill_metadata.py", "--base", base, "--head", head)
        self.assertEqual(result.returncode, 1)
        self.assertIn(path, result.stderr)

    def test_deleted_skills_and_untouched_legacy_skills_do_not_block(self):
        path = "skills/legacy/SKILL.md"
        self.write(path, MISSING); self.stage(path)
        self.command("git", "-c", "core.hooksPath=/dev/null", "commit", "--quiet", "-m", "Legacy baseline", check=True)
        self.write("README.md", "unrelated change\n"); self.stage("README.md")
        self.command("git", "commit", "--quiet", "-m", "Unrelated change", check=True)
        self.command("git", "rm", path, check=True)
        self.command("git", "commit", "--quiet", "-m", "Remove legacy skill", check=True)


if __name__ == "__main__":
    unittest.main()
