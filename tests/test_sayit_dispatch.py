"""Check all narration examples without touching the user's audio service."""
from pathlib import Path
import re
import shutil
import subprocess
import unittest


class SayItDispatch(unittest.TestCase):
    def test_examples(self):
        skill = (Path(__file__).resolve().parents[1] / "skills/sayit/SKILL.md").read_text()
        blocks = re.findall(r"```zsh\n(.*?)```", skill.replace("\n> ", "\n"), re.S)
        commands = [line for block in blocks for line in block.splitlines()
                    if line.startswith("sayit ")]
        self.assertGreaterEqual(len(commands), 3)
        for command in commands:
            with self.subTest(command=command):
                self.assertRegex(command, r'^sayit "[^"$`!]+" --enqueue --detach >/dev/null 2>&1 &!$')
                if shutil.which("zsh"):
                    subprocess.run(["zsh", "-fn"], input=command, text=True, check=True)
