from pathlib import Path
import re
import unittest


class LegacyLifecycle(unittest.TestCase):
    def test_only_safe_examples(self):
        root = Path(__file__).resolve().parents[1]
        skill = (root / "skills/p2p-transfer-filepizza/SKILL.md").read_text()
        card = (root / "site/catalog/skills/p2p-transfer-filepizza.yaml").read_text()
        commands = re.findall(r"npx --yes filepizza-cli@(\S+) (\S+)", skill + card)
        self.assertEqual(set(commands), {("0.1.0", "share"), ("0.1.0", "status")})
        self.assertIn("PID", skill[:skill.index("npx --yes")])
        self.assertLess(card.index("kind: confirm"), card.index("kind: run"))
        self.assertIn("shutdown is unverified", skill)
