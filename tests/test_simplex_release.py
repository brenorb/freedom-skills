from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]
SKILL = ROOT / "skills/simplicityhl-simplex"


class SimplexRelease(unittest.TestCase):
    def test_version_and_api(self):
        self.assertIn('version: "0.4.1"', (SKILL / "SKILL.md").read_text())
        card = ROOT / "site/catalog/skills/simplicityhl-simplex.yaml"
        self.assertIn('version_source: {tool: "0.4.1"}', card.read_text())
        for name in ("regtest", "bitcoin", "fuzz"):
            doc = (SKILL / "references" / (name + ".md")).read_text()
            sample = doc.split("```rust", 1)[1].split("```", 1)[0]
            self.assertIn("DraftTransaction::new()", sample)
            self.assertNotIn("FinalTransaction", sample)

    def test_startup_is_separate_from_rejection(self):
        doc = (SKILL / "references/regtest.md").read_text()
        for guard in ("OutdatedCli", "Bad CPU type", "ProgramExecution", "owner_spends"):
            self.assertIn(guard, doc)
