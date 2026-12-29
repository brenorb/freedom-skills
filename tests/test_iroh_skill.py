from pathlib import Path


REPO_ROOT = Path(__file__).resolve().parents[1]
SKILL_ROOT = REPO_ROOT / "skills" / "iroh"


def test_iroh_skill_files_exist() -> None:
    assert (SKILL_ROOT / "SKILL.md").is_file()
    assert (SKILL_ROOT / "agents" / "openai.yaml").is_file()
    assert (SKILL_ROOT / "references" / "commands.md").is_file()
    assert (SKILL_ROOT / "references" / "onboarding.md").is_file()
    assert (SKILL_ROOT / "references" / "trust-assumptions.md").is_file()


def test_iroh_skill_mentions_official_entrypoints() -> None:
    skill = (SKILL_ROOT / "SKILL.md").read_text()
    commands = (SKILL_ROOT / "references" / "commands.md").read_text()
    trust = (SKILL_ROOT / "references" / "trust-assumptions.md").read_text()

    assert "cargo run --locked -p iroh --example transfer --all-features -- provide --env prod" in skill
    assert "cargo run --locked -p iroh --example search --all-features -- query <endpoint-id> hello" in skill
    assert "cargo run --locked -p iroh-relay --bin iroh-relay --features server -- --dev" in skill
    assert "transfer" in commands
    assert "search" in commands
    assert "iroh-relay" in commands
    assert "Public relays" in trust
    assert "No anonymity." in trust


def test_pinned_services():
    import tomllib

    refs = SKILL_ROOT / "references"
    skill = (SKILL_ROOT / "SKILL.md").read_text()
    assert "21eba9a79aacee3542db5ca2e820c8414e36f26f" in skill
    assert "proxy_" in skill and "RUSTSEC-2026-0346" in skill
    relay = tomllib.loads((refs / "relay.toml").read_text())
    dns = tomllib.loads((refs / "dns.toml").read_text())
    assert relay["http_bind_addr"] == "127.0.0.1:3340"
    assert not relay["enable_metrics"] and not relay["enable_quic_addr_discovery"]
    assert dns["dns"]["bind_addr"] == dns["http"]["bind_addr"] == "127.0.0.1"
    assert dns["metrics"]["disabled"] and not dns["mainline"]["enabled"]
    assert "https" not in dns
    for text in (skill, (refs / "commands.md").read_text()):
        assert "--dev --config-path" in text and "--config " in text
        assert "cargo run --release" not in text
