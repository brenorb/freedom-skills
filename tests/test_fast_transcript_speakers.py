from pathlib import Path
import unittest


class SpeakerGuidance(unittest.TestCase):
    def test_explicit_diarization_and_uncertainty(self):
        doc = (Path(__file__).resolve().parents[1] / "skills/fast-transcript/SKILL.md").read_text()
        commands = [line for line in doc.splitlines() if line.startswith("fscript ")]
        explicit = [line for line in commands if "--diarize coreml" in line]
        self.assertTrue(explicit)
        self.assertTrue(all("--text" not in line for line in explicit))
        for text in ("--num-speakers", "summed temporal overlap", "lexicographically last",
                     "padded final windows", "Leave uncertain quotes unattributed"):
            self.assertIn(text, doc)
