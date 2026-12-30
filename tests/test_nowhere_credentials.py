from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parents[1] / "skills/hosted-nowhere"


class CredentialBoundary(unittest.TestCase):
    def test_documented_commands(self):
        for path in ROOT.rglob("*.md"):
            for line in path.read_text().splitlines():
                if "nowhere-cli" in line:
                    with self.subTest(path=path, command=line):
                        self.assertNotRegex(line, r"--(?:[\w-]*secret|[\w-]*password|bunker|access-code)\b")

    def test_authorization_and_protection(self):
        doc = (ROOT / "references/verification.md").read_text()
        self.assertLess(doc.index("signer status"), doc.index("create message"))
        for action in ("create message", "update"):
            self.assertRegex(doc, rf"nowhere-cli {action} .* --use-signer ")
        for guard in ("connected: true", "signed: true", "signaturePubkeyHex", "0600", "--input -"):
            self.assertIn(guard, doc)
