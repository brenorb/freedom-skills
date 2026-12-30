"""Run the optional provider contract with SkillSpector 2.13.4 installed."""

from pathlib import Path
from unittest.mock import patch

import pytest


def test_recipes_keep_static_mode_and_exclude_disabled_provider():
    root = Path(__file__).resolve().parents[2] / "skills/skillspector"
    for path in root.rglob("*"):
        if path.suffix not in {".yaml", ".md"}:
            continue
        text = path.read_text(encoding="utf-8")
        assert "SKILLSPECTOR_PROVIDER=codex_cli" not in text
        assert "SkillSpector.git'" not in text
    assert "--recursive --no-llm" in (root / "SKILL.md").read_text(encoding="utf-8")


def test_disabled_provider_never_starts_a_process():
    pytest.importorskip("skillspector")
    from skillspector.providers._agent_cli import AgentCLIError
    from skillspector.providers.codex_cli.provider import CodexCLIProvider

    provider = CodexCLIProvider()
    with patch("subprocess.Popen", side_effect=AssertionError("unexpected process")) as popen:
        available, reason = provider.is_available()
        assert not available and "disabled" in reason
        with pytest.raises(AgentCLIError, match="codex_cli is disabled"):
            provider.complete("synthetic fixture", model="default")
        popen.assert_not_called()
