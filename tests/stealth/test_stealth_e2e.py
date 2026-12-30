"""End-to-end tests for the stealth skill.

Each workflow runs the exact bash blocks from skills/stealth/SKILL.md with the
installed `stealth-cli` and `stealth-api` against a throwaway Bitcoin Core
regtest node. The node holds a wallet that reused a receive address and sent a
round payment with change, so the scans have real findings to report.
"""

from __future__ import annotations

import contextlib
import hashlib
import hmac
import http.server
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import tempfile
import threading
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SKILL = ROOT / "skills" / "stealth" / "SKILL.md"
CARD = ROOT / "site" / "catalog" / "skills" / "stealth.yaml"

REQUIRED = ("bitcoind", "bitcoin-cli", "stealth-cli", "stealth-api", "curl", "jq")
pytestmark = pytest.mark.skipif(
    any(shutil.which(tool) is None for tool in REQUIRED),
    reason=f"needs {', '.join(REQUIRED)} on PATH",
)


# --- SKILL.md command extraction --------------------------------------------


def skill_sections() -> dict[str, list[str]]:
    """Map each `## Heading` in SKILL.md to the bash blocks beneath it."""
    sections: dict[str, list[str]] = {}
    current = ""
    for part in re.split(r"(?m)^(## .+)$", SKILL.read_text()):
        if part.startswith("## "):
            current = part[3:].strip()
            continue
        blocks = re.findall(r"```bash\n(.*?)```", part, flags=re.S)
        if blocks:
            sections.setdefault(current, []).extend(blocks)
    return sections


def skill_commands(section: str) -> list[str]:
    """Every command under `## section`, with line continuations joined."""
    commands = []
    for block in skill_sections()[section]:
        commands.extend(line.strip() for line in block.replace("\\\n", " ").splitlines() if line.strip())
    return commands


def skill_command(section: str, needle: str) -> str:
    """Return the single SKILL.md command under `## section` that contains `needle`."""
    matches = [command for command in skill_commands(section) if needle in command]
    assert len(matches) == 1, f"expected one command with {needle!r} under ## {section}, found {matches}"
    return matches[0].replace('"/absolute/path/to/utxos.json"', '"$UTXO_FILE"')


def skill_block(section: str, needle: str) -> str:
    """Return the single bash block under `## section` that contains `needle`, as written."""
    matches = [block for block in skill_sections()[section] if needle in block]
    assert len(matches) == 1, f"expected one block with {needle!r} under ## {section}, found {matches}"
    return matches[0]


# --- Regtest node --------------------------------------------------------------


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


# Separate hooks so a local run can pin the node and the API to known port ranges.
rpc_port = free_port
api_port = free_port


# An RPC user for the skill's rpcuser/rpcpassword variant; regtest only.
RPC_USER, RPC_PASSWORD, RPC_SALT = "stealth", "regtest-only-password", "00112233445566778899aabbccddeeff"
RPC_AUTH = f"{RPC_USER}:{RPC_SALT}${hmac.new(RPC_SALT.encode(), RPC_PASSWORD.encode(), 'sha256').hexdigest()}"


class RegtestNode:
    """A bitcoind regtest node in its own datadir, on free ports, cookie and rpcauth."""

    def __init__(self, txindex: bool, *, pruned: bool = False) -> None:
        self.datadir = Path(tempfile.mkdtemp(prefix="stealth-skill-"))
        self.rpc_port = rpc_port()
        self.url = f"http://127.0.0.1:{self.rpc_port}"
        self.cookie = self.datadir / "regtest" / ".cookie"
        self.process = subprocess.Popen(
            [
                "bitcoind", "-regtest", f"-datadir={self.datadir}", f"-rpcport={self.rpc_port}",
                "-listen=0", f"-prune={550 if pruned else 0}", "-fallbackfee=0.0001", f"-txindex={int(txindex)}",
                f"-blockfilterindex={int(txindex)}", "-printtoconsole=0", f"-rpcauth={RPC_AUTH}",
            ],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        deadline = time.monotonic() + 60
        while subprocess.run(self.cli_args("getblockchaininfo"), capture_output=True).returncode != 0:
            assert self.process.poll() is None, "bitcoind exited during startup"
            assert time.monotonic() < deadline, "bitcoind did not answer RPC within 60 s"
            time.sleep(0.2)

    def cli_args(self, *args: str, wallet: str | None = None) -> list[str]:
        base = ["bitcoin-cli", "-regtest", f"-datadir={self.datadir}", f"-rpcport={self.rpc_port}"]
        return base + ([f"-rpcwallet={wallet}"] if wallet else []) + list(args)

    def cli(self, *args: str, wallet: str | None = None) -> str:
        result = subprocess.run(self.cli_args(*args, wallet=wallet), capture_output=True, text=True, check=True)
        return result.stdout.strip()

    def env(self) -> dict[str, str]:
        return {"BITCOIN_RPC_URL": self.url, "BITCOIN_RPC_COOKIE": str(self.cookie)}

    def stop(self) -> None:
        subprocess.run(self.cli_args("stop"), capture_output=True)
        try:
            self.process.wait(timeout=30)
        except subprocess.TimeoutExpired:
            self.process.kill()
        shutil.rmtree(self.datadir, ignore_errors=True)


def fund_wallet_with_leaks(node: RegtestNode) -> dict[str, str]:
    """Reuse one receive address twice, then send a round payment with change."""
    node.cli("createwallet", "miner")
    node.cli("createwallet", "alice")
    mine_to = node.cli("getnewaddress", wallet="miner")
    node.cli("generatetoaddress", "101", mine_to)
    reused = node.cli("getnewaddress", wallet="alice")
    node.cli("sendtoaddress", reused, "1", wallet="miner")
    node.cli("sendtoaddress", reused, "2", wallet="miner")
    node.cli("generatetoaddress", "1", mine_to)
    node.cli("sendtoaddress", mine_to, "2.5", wallet="alice")
    node.cli("generatetoaddress", "1", mine_to)

    receive = next(
        d["desc"]
        for d in json.loads(node.cli("listdescriptors", wallet="alice"))["descriptors"]
        if d["desc"].startswith("wpkh(") and not d["internal"]
    )
    # One multipath descriptor covers the receive and change chains.
    multipath = re.sub(r"/0/\*\)#\w+$", "/<0;1>/*)", receive)
    assert multipath != receive, receive
    unspent = json.loads(node.cli("listunspent", wallet="alice"))
    return {
        "DESCRIPTOR": multipath,
        "ADDRESS": reused,
        "UTXOS": json.dumps([{"txid": u["txid"], "vout": u["vout"]} for u in unspent]),
    }


@pytest.fixture(scope="module")
def node():
    node = RegtestNode(txindex=True)
    try:
        yield node, fund_wallet_with_leaks(node)
    finally:
        node.stop()


def run_skill(command: str, env: dict[str, str], cwd: Path | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["bash", "-c", command], env={**os.environ, **env}, capture_output=True, text=True, timeout=300, cwd=cwd
    )


def scan_cli(node: RegtestNode, needle: str, env: dict[str, str]) -> subprocess.CompletedProcess[str]:
    return run_skill(skill_command("Scan with the CLI", needle), {**node.env(), **env})


def types(report: dict, key: str = "findings") -> set[str]:
    return {item["type"] for item in report[key]}


# --- Static checks on the skill ---------------------------------------------


def test_every_scan_names_the_node_explicitly() -> None:
    commands = [c for blocks in skill_sections().values() for b in blocks for c in b.replace("\\\n", " ").splitlines()]
    scans = [c for c in commands if "stealth-cli scan" in c]
    apis = [c for c in commands if re.match(r"(\w+=\S+\s+)*(nohup\s+)?stealth-api\b", c.strip())]
    assert scans and apis
    for command in scans:
        assert '--rpc-url "$BITCOIN_RPC_URL"' in command, command
    for command in apis:
        assert 'STEALTH_RPC_URL="$BITCOIN_RPC_URL"' in command, command


def test_no_command_reaches_a_third_party() -> None:
    commands = "\n".join(b for blocks in skill_sections().values() for b in blocks)
    for host in re.findall(r"https?://([^/\s\"':]+)", commands):
        assert host in {"127.0.0.1", "localhost", "github.com"}, host
    assert "--cache-wallet" not in commands


def skill_text(section: str) -> str:
    parts = re.split(r"(?m)^## ", SKILL.read_text())
    return next(p for p in parts if p.startswith(section + "\n"))


def test_skill_says_what_the_model_provider_sees() -> None:
    text = " ".join(skill_text("Where the data goes").split())
    assert "model provider" in text
    assert "local model" in text
    assert "--descriptors" in text  # the route that keeps the key out of the chat


def test_card_promises_nothing_the_skill_cannot_keep() -> None:
    card = " ".join(CARD.read_text().split())
    assert "Here is my zpub" not in card
    assert "stays on this machine" not in card
    assert "local model" in card


def test_card_demo_ends_with_confirm() -> None:
    kinds = re.findall(r"(?m)^\s*- kind: (\w+)", CARD.read_text())
    assert kinds and kinds[-1] == "confirm", kinds


def test_install_url_is_the_skill_repository() -> None:
    repository = re.search(r'(?m)^  repository: "([^"]+)"', SKILL.read_text()).group(1)
    assert install_line()[install_line().index("--git") + 1] == repository


# The sections whose blocks run jq, as the frontmatter's compatibility names them.
JQ_USERS = {"Scan through the API": "the API example", "Remove the scan wallets": "removing the scan wallets",
            "Filtered sessions": "the filtered route"}
JQ_CLAUSE = ("the API example and removing the scan wallets also use curl and jq, and the filtered route uses jq")


def test_compatibility_names_jq_where_the_skill_uses_it() -> None:
    compatibility = re.search(r"(?m)^compatibility: (.*)$", SKILL.read_text()).group(1)
    users = {section for section, blocks in skill_sections().items()
             if any(re.search(r"(^|[|(;&]\s*)jq ", block, flags=re.M) for block in blocks)}
    assert users == set(JQ_USERS) and JQ_CLAUSE in compatibility, (
        f"SKILL.md frontmatter, compatibility, the clause {JQ_CLAUSE!r}: the sections that run jq are {sorted(users)}; "
        "name each of them there and bump metadata.version")


def test_card_demo_runs_the_private_route() -> None:
    card = CARD.read_text()
    demo_cmd = " ".join(re.search(r"(?ms)^    cmd: (.*?)\n  - kind", card).group(1).split())
    route = " ".join(skill_block("Where the data goes", "--descriptors").replace("\\\n", " ").split())
    assert demo_cmd == route


def test_skill_states_what_stealth_does_not_check() -> None:
    privacy = " ".join(skill_text("Privacy rules").split())
    assert "WIF" in privacy and "do not run the scan" in privacy
    scan = " ".join(skill_text("Scan with the CLI").split())
    assert "`1` scan done with findings or warnings" in scan
    assert "Bitcoin Core 29.0" in scan  # multipath descriptors


def install_line() -> list[str]:
    lines = [c for c in skill_commands("Install") if c.startswith("cargo install ")]
    assert len(lines) == 1, lines
    return lines[0].split()


def test_install_line_installs_the_binaries_the_skill_runs() -> None:
    words = install_line()
    assert "--locked" not in words  # Stealth publishes no Cargo.lock; the flag would do nothing
    revision = words[words.index("--rev") + 1]
    workflow = (ROOT / ".github/workflows/test-stealth.yml").read_text()
    assert re.fullmatch("[a-f0-9]{40}", revision) and f"STEALTH_REV: {revision}" in workflow
    words.remove(revision)
    packages = [w for w in words[2:] if not w.startswith("-") and not w.startswith("https://")]
    assert packages == ["stealth-cli", "stealth-api"], words
    for package in packages:
        assert shutil.which(package), f"{package} is not installed; CI installs it with this exact line"


# --- CLI scans ---------------------------------------------------------------


def test_descriptor_scan_reports_findings_with_corrections(node) -> None:
    regtest, wallet = node
    result = scan_cli(regtest, "--descriptor \"$DESCRIPTOR\"", {"DESCRIPTOR": wallet["DESCRIPTOR"]})

    # Exit 1 means the scan finished and found something; it is not a failure.
    assert result.returncode == 1, result.stderr
    report = json.loads(result.stdout)
    assert {"ADDRESS_REUSE", "CHANGE_DETECTION"} <= types(report)
    assert all(f["severity"] in {"LOW", "MEDIUM", "HIGH", "CRITICAL"} for f in report["findings"])
    assert all(f["correction"] for f in report["findings"])
    reuse = next(f for f in report["findings"] if f["type"] == "ADDRESS_REUSE")
    assert reuse["severity"] == "HIGH"
    assert reuse["details"]["address"] == wallet["ADDRESS"]
    assert report["summary"] == {"findings": len(report["findings"]), "warnings": len(report["warnings"]),
                                 "clean": False, "analyzed_nothing": False}


def test_text_report_lists_findings_worst_first(node) -> None:
    regtest, wallet = node
    result = run_skill(skill_command("Read the report", "--format text"), {**regtest.env(), **wallet})

    assert result.returncode == 1, result.stderr
    lines = result.stdout.splitlines()
    assert lines[0].startswith("Scanned 3 transactions")
    findings = [line.strip() for line in lines if line.startswith("  [")]
    assert findings[0].startswith("[HIGH] ADDRESS_REUSE: ")
    assert any(line.startswith("[MEDIUM] CHANGE_DETECTION: ") for line in findings)


def test_address_scan_finds_reuse(node) -> None:
    regtest, wallet = node
    result = scan_cli(regtest, "addr(", {"ADDRESS": wallet["ADDRESS"]})

    assert result.returncode == 1, result.stderr
    report = json.loads(result.stdout)
    assert types(report) == {"ADDRESS_REUSE"}
    assert report["stats"]["addresses_seen"] == 1


def test_descriptor_list_scan_finds_reuse(node, tmp_path) -> None:
    regtest, wallet = node
    listed = tmp_path / "descriptors.json"
    listed.write_text(json.dumps([f"addr({wallet['ADDRESS']})"]))
    command = skill_command("Scan with the CLI", "--descriptors").replace(
        '"/absolute/path/to/descriptors.json"', '"$DESCRIPTORS_FILE"'
    )
    result = run_skill(command, {**regtest.env(), "DESCRIPTORS_FILE": str(listed)})

    assert result.returncode == 1, result.stderr
    assert types(json.loads(result.stdout)) == {"ADDRESS_REUSE"}


def private_route(regtest: RegtestNode, listed: Path, cwd: Path) -> subprocess.CompletedProcess[str]:
    command = skill_block("Where the data goes", "--descriptors").replace(
        '"/absolute/path/to/descriptors.json"', '"$DESCRIPTORS_FILE"'
    )
    return run_skill(command, {**regtest.env(), "DESCRIPTORS_FILE": str(listed)}, cwd=cwd)


def test_private_route_keeps_key_and_report_out_of_the_output(node, tmp_path) -> None:
    regtest, wallet = node
    # Below Core 29 a multipath descriptor is passed as its two paths.
    paths = [wallet["DESCRIPTOR"].replace("/<0;1>/*)", f"/{n}/*)") for n in (0, 1)]
    listed = tmp_path / "descriptors.json"
    listed.write_text(json.dumps(paths))
    result = private_route(regtest, listed, tmp_path)

    assert (result.stdout, result.stderr) == ("exit 1\n", "")
    assert {"ADDRESS_REUSE", "CHANGE_DETECTION"} <= types(json.loads((tmp_path / "stealth-report.json").read_text()))


# Stealth's error text redacts from any of these prefixes on, even inside a public key, so the
# error test quotes a fixed key that holds none of them, not the node's random one.
STEALTH_REDACTS = ("xprv", "tprv", "yprv", "zprv", "uprv", "vprv", "Yprv", "Zprv", "Uprv", "Vprv")


@pytest.mark.parametrize("broken", ["string, not an array", "closing parenthesis missing"])
def test_private_route_keeps_the_key_out_of_errors(node, tmp_path, broken) -> None:
    regtest, _ = node
    xpub = TPUB  # BIP-32 vector 1; both cases fail before the chain is read
    assert not any(prefix in xpub for prefix in STEALTH_REDACTS)
    descriptor = f"wpkh([d34db33f/84h/1h/0h]{xpub}/<0;1>/*)"
    listed = tmp_path / "descriptors.json"
    content = descriptor if broken.startswith("string") else [descriptor[:-1]]
    listed.write_text(json.dumps(content))
    result = private_route(regtest, listed, tmp_path)

    assert (result.stdout, result.stderr) == ("exit 2\n", "")
    assert xpub in (tmp_path / "stealth-error.txt").read_text()  # for the user, not the agent


def test_history_limit_stops_with_the_count(node) -> None:
    regtest, wallet = node
    help_text = subprocess.run(["stealth-cli", "--help"], capture_output=True, text=True).stderr
    assert "(default: 5000)" in help_text and "5,000 transactions" in skill_text("Scan with the CLI")
    command = skill_command("Scan with the CLI", '--descriptor "$DESCRIPTOR"') + " --max-txs 1"
    result = run_skill(command, {**regtest.env(), "DESCRIPTOR": wallet["DESCRIPTOR"]})

    assert result.returncode == 2
    assert "holds 3 transactions, more than the limit of 1" in result.stderr


def test_rpc_user_variant(node) -> None:
    regtest, wallet = node
    command = skill_command("Scan with the CLI", '--descriptor "$DESCRIPTOR"').replace(
        '--rpc-cookie "$BITCOIN_RPC_COOKIE"', '--rpc-user "$USER_NAME"'
    )
    assert '`--rpc-user "$USER_NAME"`' in SKILL.read_text() and "`STEALTH_RPC_PASS`" in SKILL.read_text()
    env = {"BITCOIN_RPC_URL": regtest.url, "USER_NAME": RPC_USER, "STEALTH_RPC_PASS": RPC_PASSWORD,
           "DESCRIPTOR": wallet["DESCRIPTOR"]}
    result = run_skill(command, env)

    assert result.returncode == 1, result.stderr
    assert "ADDRESS_REUSE" in types(json.loads(result.stdout))


def test_utxo_scan_reads_only_the_listed_coins(node, tmp_path) -> None:
    regtest, wallet = node
    utxo_file = tmp_path / "utxos.json"
    utxo_file.write_text(wallet["UTXOS"])
    result = scan_cli(regtest, "--utxos", {"UTXO_FILE": str(utxo_file)})

    assert result.returncode in (0, 1), result.stderr
    report = json.loads(result.stdout)
    assert report["stats"]["utxos_current"] == len(json.loads(wallet["UTXOS"]))
    assert report["stats"]["addresses_without_history"] == 0


def test_unused_descriptor_is_nothing_analyzed_not_clean(node) -> None:
    regtest, wallet = node
    unused = wallet["DESCRIPTOR"].replace("/<0;1>/*)", "/7/*)")
    result = scan_cli(regtest, "--descriptor \"$DESCRIPTOR\"", {"DESCRIPTOR": unused})

    assert result.returncode == 0, result.stderr
    summary = json.loads(result.stdout)["summary"]
    assert summary["analyzed_nothing"] is True
    assert summary["clean"] is False


def test_bare_address_is_rejected_until_wrapped(node) -> None:
    regtest, wallet = node
    command = skill_command("Scan with the CLI", "addr(").replace('"addr($ADDRESS)"', '"$ADDRESS"')
    result = run_skill(command, {**regtest.env(), "ADDRESS": wallet["ADDRESS"]})

    assert result.returncode == 2
    assert "is not a valid descriptor function" in result.stderr


def test_bare_xpub_scans_both_chains(node) -> None:
    regtest, wallet = node
    xpub = re.search(r"\]([tx]pub\w+)/", wallet["DESCRIPTOR"]).group(1)
    result = scan_cli(regtest, '--descriptor "$DESCRIPTOR"', {"DESCRIPTOR": xpub})

    assert result.returncode == 1, result.stderr
    assert {"ADDRESS_REUSE", "CHANGE_DETECTION"} <= types(json.loads(result.stdout))


# BIP-32 test vector 1, chain m: a published private key, never a real wallet's.
BIP32_VECTOR1_XPRV = (
    "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi"
)


def test_bare_private_key_is_refused_without_echo(node) -> None:
    regtest, _ = node
    result = scan_cli(regtest, '--descriptor "$DESCRIPTOR"', {"DESCRIPTOR": BIP32_VECTOR1_XPRV})

    assert result.returncode == 2
    assert "private key detected" in result.stderr
    assert BIP32_VECTOR1_XPRV not in result.stdout + result.stderr


def b58check_reencode(key: str, version: bytes) -> str:
    """Re-encode a BIP-32 extended key under another network's version bytes."""
    alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"
    number = 0
    for char in key:
        number = number * 58 + alphabet.index(char)
    payload = version + number.to_bytes(82, "big")[4:78]
    data = payload + hashlib.sha256(hashlib.sha256(payload).digest()).digest()[:4]
    number, out = int.from_bytes(data, "big"), ""
    while number:
        number, rem = divmod(number, 58)
        out = alphabet[rem] + out
    return out


@pytest.mark.xfail(
    reason="Stealth refuses a bare private extended key, but passes one inside a descriptor to the node",
    strict=True,
)
def test_private_key_inside_a_descriptor_is_refused(node) -> None:
    regtest, _ = node
    tprv = b58check_reencode(BIP32_VECTOR1_XPRV, bytes.fromhex("04358394"))
    result = scan_cli(regtest, '--descriptor "$DESCRIPTOR"', {"DESCRIPTOR": f"wpkh({tprv}/0/*)"})

    assert result.returncode == 2


def test_long_scan_runs_in_the_background(node, tmp_path) -> None:
    regtest, wallet = node
    env = {**regtest.env(), "DESCRIPTOR": wallet["DESCRIPTOR"]}
    started = run_skill_within(skill_block("Long scans", "nohup stealth-cli"), env, timeout=15, cwd=tmp_path)
    try:
        assert started.returncode == 0, started.stderr
        # `$!` is set only when the scan really went to the background.
        assert re.fullmatch(r"\d+\n", (tmp_path / "stealth-scan.pid").read_text())
        deadline = time.monotonic() + 120
        while run_skill(skill_block("Long scans", "kill -0"), env, cwd=tmp_path).stdout.strip() != "done":
            assert time.monotonic() < deadline, "the background scan did not finish"
            time.sleep(0.2)
    finally:
        kill_group(started.pgid)

    assert (tmp_path / "stealth-error.txt").read_text() == ""
    assert {"ADDRESS_REUSE", "CHANGE_DETECTION"} <= types(json.loads((tmp_path / "stealth-report.json").read_text()))


@pytest.mark.parametrize(
    ("report", "error", "alive_scan", "state"),
    [
        ("", "", True, "running"),
        ('{"findings": []}', "", False, "done"),
        ("", "error: ...", False, "failed"),
        ("", "", False, "interrupted"),  # killed: nothing written, wallet left loaded
    ],
)
def test_long_scan_check_tells_a_killed_scan_from_a_finished_one(tmp_path, report, error, alive_scan, state) -> None:
    sleeper = subprocess.Popen(["sleep", "60"])
    if not alive_scan:
        sleeper.kill()
        sleeper.wait()
    try:
        (tmp_path / "stealth-scan.pid").write_text(f"{sleeper.pid}\n")
        (tmp_path / "stealth-report.json").write_text(report)
        (tmp_path / "stealth-error.txt").write_text(error)
        result = run_skill(skill_block("Long scans", "kill -0"), {}, cwd=tmp_path)
    finally:
        sleeper.kill()
        sleeper.wait()

    assert result.stdout.strip() == state
    text = " ".join(skill_text("Long scans").split())
    assert f"`{state}`" in text


def wallet_dir(node: RegtestNode) -> Path:
    return node.datadir / "regtest" / "wallets"


def test_scan_leaves_a_wallet_holding_the_key_until_removed(node) -> None:
    regtest, wallet = node
    xpub = re.search(r"\]([tx]pub\w+)/", wallet["DESCRIPTOR"]).group(1)
    env = {**regtest.env(), "BITCOIN_WALLET_DIR": str(wallet_dir(regtest))}
    scan_cli(regtest, '--descriptor "$DESCRIPTOR"', {"DESCRIPTOR": wallet["DESCRIPTOR"]})

    listed = run_skill(skill_command("Remove the scan wallets", "ls "), env)
    assert listed.returncode == 0, listed.stderr
    left = [Path(line) for line in listed.stdout.split()]
    assert left and all(re.fullmatch(r"_stealth_scan_\d+_\d+_\d+", p.name) for p in left)
    assert "_stealth_scan_<time>_<pid>_<n>" in skill_text("Remove the scan wallets")
    assert any(xpub.encode() in (p / "wallet.dat").read_bytes() for p in left)
    assert "_stealth_scan_" not in regtest.cli("listwallets")  # unloaded, but still on disk

    # A scan that was killed leaves its wallet loaded; stand one up the same way.
    regtest.cli("createwallet", "_stealth_scan_1_2_3", "true", "true")
    assert "_stealth_scan_1_2_3" in regtest.cli("listwallets")
    unloaded = run_skill(skill_block("Remove the scan wallets", "unloadwallet"), env)
    assert unloaded.returncode == 0, unloaded.stderr
    # abortrescan through /wallet/<name>, then unloadwallet: both answer without an error.
    assert unloaded.stdout.split() == ["null", "null"], unloaded.stdout
    assert "_stealth_scan_" not in regtest.cli("listwallets")
    assert {"miner", "alice"} <= set(json.loads(regtest.cli("listwallets")))

    removed = run_skill(skill_command("Remove the scan wallets", "rm "), env)
    assert removed.returncode == 0, removed.stderr
    assert not list(wallet_dir(regtest).glob("_stealth_scan_*"))
    assert {"miner", "alice"} <= {p.name for p in wallet_dir(regtest).iterdir()}


def test_node_without_txindex_stops_the_scan() -> None:
    bare = RegtestNode(txindex=False)
    try:
        wallet = fund_wallet_with_leaks(bare)
        result = scan_cli(bare, "--descriptor \"$DESCRIPTOR\"", {"DESCRIPTOR": wallet["DESCRIPTOR"]})
    finally:
        bare.stop()

    assert result.returncode == 2
    quoted = re.search(r"`(error: the node cannot serve this history:[^`]*)`", skill_text("Node requirements")).group(1)
    for piece in quoted.split("..."):
        assert piece.strip() in result.stderr, piece


# --- API ---------------------------------------------------------------------


@pytest.fixture
def api(node, tmp_path):
    with local_api(node[0], tmp_path) as service:
        yield service


@contextlib.contextmanager
def local_api(regtest, tmp_path):
    port = api_port()
    command = skill_block("Scan through the API", "nohup stealth-api").replace("127.0.0.1:20899", f"127.0.0.1:{port}")
    # The start block must hand the shell back; an agent cannot run the next block otherwise.
    started = run_skill_within(command, regtest.env(), timeout=15, cwd=tmp_path)
    try:
        assert started.returncode == 0, started.stderr
        pid = int((tmp_path / "stealth-api.pid").read_text())
        deadline = time.monotonic() + 30
        while True:
            try:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/api/wallet/scan", timeout=1)
            except urllib.error.HTTPError:
                break  # the API answers (405 to a GET)
            except OSError:
                assert alive(pid), "stealth-api exited during startup"
                assert time.monotonic() < deadline, "stealth-api did not start within 30 s"
                time.sleep(0.2)
        yield port, pid, tmp_path
    finally:
        kill_group(started.pgid)


def run_skill_within(command: str, env: dict[str, str], timeout: int, cwd: Path) -> subprocess.CompletedProcess[str]:
    """Run a block that must return promptly; on timeout kill everything it started."""
    process = subprocess.Popen(
        ["bash", "-c", command], env={**os.environ, **env}, cwd=cwd, start_new_session=True,
        stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
    )
    try:
        stdout, stderr = process.communicate(timeout=timeout)
    except subprocess.TimeoutExpired:
        kill_group(process.pid)
        process.communicate()
        raise
    result = subprocess.CompletedProcess(process.args, process.returncode, stdout, stderr)
    result.pgid = process.pid  # what the block left running in the background is in this group
    return result


def kill_group(pgid: int) -> None:
    try:
        os.killpg(pgid, signal.SIGKILL)
    except ProcessLookupError:
        pass


def alive(pid: int) -> bool:
    try:
        os.kill(pid, 0)
    except ProcessLookupError:
        return False
    # A zombie left by the exited shell counts as gone.
    status = Path(f"/proc/{pid}/status")
    return not (status.exists() and "State:\tZ" in status.read_text())


def post_scan(port: int, body: dict) -> tuple[int, dict]:
    request = urllib.request.Request(
        f"http://127.0.0.1:{port}/api/wallet/scan", data=json.dumps(body).encode(),
        headers={"content-type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status, json.load(response)
    except urllib.error.HTTPError as error:
        return error.code, json.load(error)


def test_api_scan_returns_the_same_report(node, api) -> None:
    regtest, wallet = node
    port, pid, cwd = api
    command = skill_command("Scan through the API", "curl").replace("127.0.0.1:20899", f"127.0.0.1:{port}")
    result = run_skill(command, {**regtest.env(), "DESCRIPTOR": wallet["DESCRIPTOR"]})

    assert result.returncode == 0, result.stderr
    report = json.loads(result.stdout)
    assert {"ADDRESS_REUSE", "CHANGE_DETECTION"} <= types(report)
    assert all(f["correction"] for f in report["findings"])

    assert "`400`" in skill_text("Scan through the API") and "`422`" in skill_text("Scan through the API")
    assert post_scan(port, {"descriptor": "nope"})[0] == 400
    status, body = post_scan(port, {"descriptor": wallet["DESCRIPTOR"], "max_txs": 1})
    assert (status, body["error"]["code"]) == (422, "history_too_large")

    stopped = run_skill(skill_command("Scan through the API", "kill "), {}, cwd=cwd)
    assert stopped.returncode == 0, stopped.stderr
    deadline = time.monotonic() + 10
    while alive(pid):
        assert time.monotonic() < deadline, "stealth-api still running after the stop block"
        time.sleep(0.1)


# --- Filtered sessions (Key Redactor) -----------------------------------------
#
# The skill sends users who want filtering to the repo's Key Redactor hook. These
# tests run the hook from hooks/key-redactor as its `stdio` worker (one worker is
# one session: one placeholder map), and its gateway library from a short Node
# script, on real Stealth reports and on the exact command shapes the skill gives
# for a filtered session. Each test measures the hook, then requires the SKILL.md
# sentence that states what it measured.

HOOK_DIR = ROOT / "hooks" / "key-redactor"
HOOK = HOOK_DIR / "key-redactor.mjs"
HOOK_README = HOOK_DIR / "README.md"
PLACEHOLDER = re.compile(r"CPRV_[0-9a-f]{32}_END")
FIX = ("If the hook changed, change that sentence in skills/stealth/SKILL.md, bump its metadata.version and "
       "regenerate the site files (scripts/build_site_data.py).")


def words(section: str) -> str:
    return " ".join(skill_text(section).split())


def hint(section: str, sentence: str, measured: str) -> str:
    return f"SKILL.md ## {section}, the sentence {sentence!r}: {measured}. {FIX}"


def must_say(section: str, phrase: str, measured: str) -> None:
    assert phrase in words(section), hint(section, phrase, f"missing; it states that {measured}")


def node_major() -> int:
    found = shutil.which("node")
    version = subprocess.run([found, "--version"], capture_output=True, text=True).stdout if found else ""
    return int(re.match(r"v(\d+)\.", version).group(1)) if re.match(r"v\d+\.", version) else 0


# The Node the hook declares; 22 if its package.json stops saying.
HOOK_NODE = int(re.search(r"\d+", json.loads((HOOK_DIR / "package.json").read_text()).get("engines", {}).get(
    "node", ">=22")).group())
# On a desk without Node these tests skip; in CI a missing or old Node fails them.
needs_node = pytest.mark.skipif(
    node_major() < HOOK_NODE and not os.environ.get("CI"), reason=f"needs Node {HOOK_NODE} (Key Redactor) on PATH"
)


@pytest.mark.skipif(not os.environ.get("CI"), reason="CI only")
def test_ci_has_the_node_the_hook_needs() -> None:
    assert node_major() >= HOOK_NODE, f"Key Redactor needs Node {HOOK_NODE}; set it up in test-stealth.yml"


def hook_flags(mode: str, mask32: bool) -> list[str]:
    return ["node", str(HOOK), "stdio", "--mode", mode] + (["--mask32"] if mask32 else [])


def redaction(value, mode: str = "filter", mask32: bool = False) -> dict:
    """The worker's answer to redacting `value` in a fresh session."""
    result = subprocess.run(
        hook_flags(mode, mask32), input=json.dumps({"op": "redact", "value": value}) + "\n",
        capture_output=True, text=True, timeout=60, check=True,
    )
    return json.loads(result.stdout)


def redacted(value, mode: str = "filter", mask32: bool = False):
    """What the model receives for `value` in a fresh session."""
    answer = redaction(value, mode, mask32)
    assert answer["ok"] is True, "the hook refused to redact a value the test gave it"
    return answer["value"]


@contextlib.contextmanager
def hook_session(mask32: bool = True):
    """One stdio worker in filter mode, that is one session; yields ask(request) -> answer."""
    worker = subprocess.Popen(hook_flags("filter", mask32), stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)

    def ask(request: dict) -> dict:
        worker.stdin.write(json.dumps(request) + "\n")
        worker.stdin.flush()
        return json.loads(worker.stdout.readline())

    try:
        yield ask
    finally:
        worker.stdin.close()
        worker.wait(timeout=10)


def through_the_hook(originals: dict, compose, mask32: bool = True, syntax: str = "shell") -> tuple[dict, dict]:
    """One session: redact each original as the model would read it, then restore the
    tool call the model composes from those placeholders. Returns (masked, answer)."""
    with hook_session(mask32) as ask:
        masked = {name: ask({"op": "redact", "value": value})["value"] for name, value in originals.items()}
        return masked, ask({"op": "restore-tool", "syntax": syntax, "value": compose(masked)})


GATEWAY_TOKEN = "stealth_skill_test_gateway_token"


@contextlib.contextmanager
def hook_gateway(wire: str, reply):
    """The hook's gateway in filter mode with --mask32, as a user starts it, in front of a
    loopback stub that answers each forwarded request with reply(body). Yields post(body),
    which returns the HTTP status and the JSON the client receives."""
    anthropic = wire == "anthropic-messages"

    class Stub(http.server.BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            data = json.dumps(reply(json.loads(self.rfile.read(int(self.headers["content-length"]))))).encode()
            self.send_response(200)
            self.send_header("content-type", "application/json")
            self.send_header("content-length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def log_message(self, *args) -> None:
            pass

    stub = http.server.ThreadingHTTPServer(("127.0.0.1", api_port()), Stub)
    threading.Thread(target=stub.serve_forever, daemon=True).start()
    upstream = f"http://127.0.0.1:{stub.server_port}/v1/{'messages' if anthropic else 'responses'}"
    gateway = subprocess.Popen(
        ["node", str(HOOK), "gateway", "--mode", "filter", "--mask32", "--wire-api", wire, "--upstream", upstream,
         "--port", str(api_port())],
        env={**os.environ, "CRYPTO_PRIVACY_CLIENT_TOKEN": GATEWAY_TOKEN}, stdout=subprocess.PIPE, text=True,
    )
    headers = {"content-type": "application/json", **(
        {"x-api-key": GATEWAY_TOKEN, "anthropic-version": "2023-06-01"} if anthropic
        else {"authorization": f"Bearer {GATEWAY_TOKEN}"})}

    def post(body: dict) -> tuple[int, dict]:
        request = urllib.request.Request(url + ("/v1/messages" if anthropic else "/responses"),
                                         data=json.dumps(body).encode(), headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=60) as response:
                return response.status, json.load(response)
        except urllib.error.HTTPError as error:
            return error.code, json.load(error)

    try:
        url = json.loads(gateway.stdout.readline())["url"]
        yield post
    finally:
        gateway.terminate()
        try:
            gateway.wait(timeout=10)
        except subprocess.TimeoutExpired:
            gateway.kill()
        stub.shutdown()
        stub.server_close()


def send(node: RegtestNode, wallet: str, outputs: dict, inputs: list[dict] | None = None,
         change: str | None = None) -> str:
    """Send with coin control: only `inputs` when given, change to `change`."""
    options = {"add_inputs": inputs is None, **({"inputs": inputs} if inputs else {}),
               **({"change_address": change} if change else {})}
    sent = node.cli("send", json.dumps(outputs), "null", "unset", "null", json.dumps(options), wallet=wallet)
    return json.loads(sent)["txid"]


def output_to(node: RegtestNode, txid: str, address: str) -> dict:
    decoded = json.loads(node.cli("getrawtransaction", txid, "true"))
    return {"txid": txid, "vout": next(o["n"] for o in decoded["vout"] if o["scriptPubKey"].get("address") == address)}


def fund_wallet_with_every_leak(node: RegtestNode) -> list[str]:
    """A history that triggers most detectors; returns the wallet's descriptors."""
    for name in ("miner", "alice", "bob"):
        node.cli("createwallet", name)
    mine_to = node.cli("getnewaddress", wallet="miner")
    node.cli("generatetoaddress", "110", mine_to)

    def alice(kind: str = "bech32") -> str:
        return node.cli("getnewaddress", "", kind, wallet="alice")

    def bob() -> str:
        return node.cli("getnewaddress", wallet="bob")

    def confirm() -> None:
        node.cli("generatetoaddress", "1", mine_to)

    reused, legacy, dusted, big, small = alice(), alice("legacy"), alice(), alice(), alice()
    first = send(node, "miner", {reused: 1})
    send(node, "miner", {reused: 2})
    legacy_coin = output_to(node, send(node, "miner", {legacy: 1.5}), legacy)
    # A dust attack: ten outputs to distinct addresses, six of them dust, one to alice.
    send(node, "miner", {dusted: 0.000004, **{bob(): 0.000004 for _ in range(5)}, **{bob(): 0.1 for _ in range(4)}})
    peel_from = output_to(node, send(node, "miner", {big: 10}), big)
    small_coin = output_to(node, send(node, "miner", {small: 0.3}), small)
    confirm()
    # Two script types and two funding chains in one spend.
    send(node, "alice", {bob(): 2.4}, inputs=[legacy_coin, output_to(node, first, reused)])
    confirm()
    for _ in range(3):  # a peel chain
        change = alice()
        peel_from = output_to(node, send(node, "alice", {bob(): 1}, inputs=[peel_from], change=change), change)
        confirm()
    # Toxic change: a payment leaves a few thousand sats, later spent with a larger coin.
    change = alice()
    toxic = output_to(node, send(node, "alice", {bob(): 0.29995}, inputs=[small_coin], change=change), change)
    confirm()
    send(node, "alice", {bob(): 0.5}, inputs=[toxic, peel_from])
    confirm()
    return [d["desc"] for d in json.loads(node.cli("listdescriptors", wallet="alice"))["descriptors"]]


@pytest.fixture(scope="module")
def leaky_node(tmp_path_factory):
    """Both report forms of a scan of every descriptor of the leaky wallet."""
    node = RegtestNode(txindex=True)
    try:
        descriptors = fund_wallet_with_every_leak(node)
        listed = tmp_path_factory.mktemp("leaky") / "descriptors.json"
        listed.write_text(json.dumps(descriptors))
        command = skill_command("Scan with the CLI", "--descriptors").replace(
            '"/absolute/path/to/descriptors.json"', '"$DESCRIPTORS_FILE"'
        )
        env = {**node.env(), "DESCRIPTORS_FILE": str(listed)}
        reports = {fmt: run_skill(command.replace("--format json", f"--format {fmt}"), env) for fmt in ("json", "text")}
        assert all(r.returncode == 1 for r in reports.values()), [r.stderr for r in reports.values()]
        addresses = {
            token for token in set(re.findall(r"[A-Za-z0-9]{26,90}", reports["text"].stdout + reports["json"].stdout))
            if json.loads(node.cli("validateaddress", token))["isvalid"]
        }
        yield {"descriptors": descriptors, "json": reports["json"].stdout, "text": reports["text"].stdout,
               "addresses": addresses, "kinds": {"findings": reports["json"].stdout, **other_reports(node, descriptors)}}
    finally:
        node.stop()


def other_reports(node: RegtestNode, descriptors: list[str]) -> dict[str, str]:
    """JSON reports that hold no finding: a clean coin, an unused path, a warning alone, a failed scan."""
    node.cli("createwallet", "carol")
    mine_to = node.cli("getnewaddress", wallet="miner")
    clean, warned = (node.cli("getnewaddress", wallet="carol") for _ in range(2))
    coins = [c for c in json.loads(node.cli("listunspent", wallet="miner")) if c["amount"] >= 50][:3]
    # A stranger's three-input payment: a warning about whose inputs those are, no finding.
    send(node, "miner", {warned: 120}, inputs=[{"txid": c["txid"], "vout": c["vout"]} for c in coins], change=mine_to)
    send(node, "miner", {clean: 1})
    node.cli("generatetoaddress", "1", mine_to)
    unused = next(re.sub(r"/0/\*\)#\w+$", "/7/*)", d) for d in descriptors if d.startswith("wpkh(") and "/0/*)" in d)

    def scan(needle: str, env: dict) -> str:
        return run_skill(skill_command("Scan with the CLI", needle), {**node.env(), **env}).stdout

    # A scan's stdout is what `> stealth-report.json` leaves in the file; a failed scan leaves it empty.
    return {"clean": scan("addr(", {"ADDRESS": clean}),
            "analyzed nothing": scan('--descriptor "$DESCRIPTOR"', {"DESCRIPTOR": unused}),
            "a warning and no finding": scan("addr(", {"ADDRESS": warned}),
            "failed scan": scan('--descriptor "$DESCRIPTOR"', {"DESCRIPTOR": "wpkh(not a key)"})}


def txids_in(text: str) -> set[str]:
    return set(re.findall(r"(?<![0-9a-f])[0-9a-f]{64}(?![0-9a-f])", text))


def string_fields(value, key: str = "") -> list[tuple[str, str]]:
    """Every (innermost key, string) pair in a JSON value."""
    if isinstance(value, dict):
        return [pair for k, v in value.items() for pair in string_fields(v, k)]
    if isinstance(value, list):
        return [pair for v in value for pair in string_fields(v, key)]
    return [(key, value)] if isinstance(value, str) else []


def hook_link(anchor: str) -> str:
    return f"https://github.com/brenorb/freedom-skills/blob/main/hooks/key-redactor/README.md#{anchor}"


def github_anchor(heading: str) -> str:
    return re.sub(r"[^\w\- ]", "", heading.strip().lower()).replace(" ", "-")


def opening_text() -> str:
    return " ".join(SKILL.read_text().split("\n## ")[0].split())


def test_skill_asks_first_and_routes_filtering_through_key_redactor() -> None:
    assert ("run the matching scan first, once they have answered the question in "
            "[Where the data goes](#where-the-data-goes)") in opening_text(), \
        "SKILL.md opening: the scan waits for the answer to the question in Where the data goes"
    must_say("Where the data goes", "Before the first scan, and before you read a wallet file, a descriptor or a "
             "report, ask the user whether their model may see the wallet data", "the question comes first")
    must_say("Where the data goes", "Anything already pasted into an unfiltered session has reached the provider; a "
             "later choice cannot undo that.", "a late choice cannot undo what was pasted")
    must_say("Where the data goes", "The model is trusted, or it is a local model: go on as usual.",
             "a trusted or local model keeps the ordinary workflow")
    must_say("Where the data goes", "`--mode filter` with `--mask32`", "filtering needs the gateway with --mask32")
    for client, anchor in (("Codex CLI", "codex-cli-over-http-responses"),
                           ("Claude Code", "claude-code-over-anthropic-messages"),
                           ("Oh My Pi", "oh-my-pi-over-http-responses")):
        must_say("Where the data goes", f"[{client}]({hook_link(anchor)})", f"{client} is a supported client")
    must_say("Where the data goes", "point the user to that setup and ask them to come back in a session started "
             "through it", "the agent sends the user to the hook's setup")
    must_say("Where the data goes", "The user wants filtering on a client the hook does not support, or nothing in "
             "the chat at all: offer the file-only route", "other clients keep the file-only route")
    assert "--descriptors" in words("Where the data goes")  # the file-only route's block
    must_say("Where the data goes", "the agent runs the key check of [Privacy rules](#privacy-rules), then the block "
             "below, without opening the file", "the file-only route checks the key before its scan")
    must_say("Where the data goes", "Or give the user this skill's commands to run themselves.",
             "the run-it-yourself route stays")


@needs_node
def test_the_filter_cannot_be_switched_on_inside_a_session() -> None:
    # The mode is fixed when the hook starts: without one it does not start at all.
    started = subprocess.run(["node", str(HOOK), "stdio"], input="", capture_output=True, text=True, timeout=60)
    assert started.returncode != 0, hint("Where the data goes", "You cannot switch the filter on from inside a "
                                         "session.", "the stdio worker now starts without a mode")
    must_say("Where the data goes", "You cannot switch the filter on from inside a session.",
             "the mode is set when the gateway starts")


def test_long_scans_name_the_file_only_route() -> None:
    must_say("Long scans", "on the file-only route of [Where the data goes](#where-the-data-goes), use the "
             "`--descriptors` file", "the background scan has a file-only form")
    must_say("Long scans", "(on the file-only route, the user reads it)", "the agent does not read the error file")


def test_skill_links_only_to_sections_the_hook_readme_has() -> None:
    headings = {github_anchor(h) for h in re.findall(r"(?m)^#+ (.+)$", HOOK_README.read_text())}
    linked = re.findall(re.escape(hook_link("")) + r"([\w-]+)", SKILL.read_text())
    assert linked and set(linked) <= headings and "boundaries-and-limitations" in linked, hint(
        "Where the data goes", "the links to the hook's README", f"no heading in the README for "
        f"{sorted(set(linked) - headings)}")
    must_say("Where the data goes", f"[Key Redactor]({hook_link('')[:-1]})", "the hook's README is the main link")
    # Referenced, not bundled: the skill folder holds only SKILL.md.
    assert [p.name for p in SKILL.parent.iterdir()] == ["SKILL.md"]


SESSION_CHECK = re.compile(r"address\s+`(\w+)`\s+and\s+the\s+32-byte\s+hex\s+`([0-9a-f]{64})`")
STOP = "stop if the user wants the data filtered"
SAMPLES_SEEN = {(True, True): "Both", (True, False): "Only the address", (False, True): "Only the hex",
                (False, False): "Neither"}


def session_check_outcomes() -> dict[str, str]:
    """The bullets that map what the samples look like to the session's state."""
    check = skill_text("Filtered sessions").split("In a filtered session:")[0]
    return dict(re.findall(r"(?m)^- (Both|Only the \w+|Neither)\b[^:\n]*: (.+)$", check))


@needs_node
@pytest.mark.parametrize(
    ("mode", "mask32", "state", "action"),
    [("trusted", False, "not filtered", STOP), ("filter", False, "filtered without `--mask32`", STOP),
     ("filter", True, "filtered with `--mask32`", "go on")],
)
def test_session_check_tells_the_three_cases_apart(mode, mask32, state, action) -> None:
    skill = SKILL.read_text()
    address, hex32 = SESSION_CHECK.search(skill).groups()
    seen = redacted(skill, mode, mask32)

    samples = SAMPLES_SEEN[(address not in seen, hex32 not in seen)]
    outcome = session_check_outcomes().get(samples, "")
    assert outcome.startswith(f"{state}; {action}"), hint(
        "Filtered sessions", f"- {samples} ...: {outcome}", f"in a session {state} the samples read as {samples!r}, "
        f"so that bullet must say '{state}; {action}'")
    # The skill's own text reaches the model filtered: nothing else in it changes.
    unmasked = seen.replace(PLACEHOLDER.findall(seen)[0], address) if address not in seen else seen
    unmasked = unmasked.replace(PLACEHOLDER.findall(seen)[-1], hex32) if hex32 not in seen else unmasked
    assert unmasked == skill, hint("Filtered sessions", "Look at two samples as they reach you", "the hook masks more "
                                   "of SKILL.md than the two samples")
    must_say("Filtered sessions", "this file included", "the skill's own text is filtered")
    must_say("Filtered sessions", "not that the hook catches every value", "the check shows filtering only")
    if action == STOP:
        must_say("Where the data goes", "shows this one is not filtered, or filtered without `--mask32`, stop before "
                 "reading anything", f"a session {state} stops")


@needs_node
@pytest.mark.parametrize("fmt", ["json", "text"])
def test_mask32_leaves_no_address_or_txid_of_a_real_report(leaky_node, fmt) -> None:
    report = leaky_node[fmt]
    seen = redacted(report, mask32=True)

    assert txids_in(report) and leaky_node["addresses"]
    leaked = {value for value in txids_in(report) | leaky_node["addresses"] if value in seen}
    assert not leaked, hint("Filtered sessions", "What the model still sees", f"with --mask32 {len(leaked)} "
                            "addresses or txids of the report pass")
    if fmt == "json":
        original, filtered = json.loads(report), json.loads(seen)
        # What stays readable: types, severities, counts and exact amounts.
        readable = "finding types, severities and description text, timing and counts"
        assert [(f["type"], f["severity"]) for f in filtered["findings"]] == \
               [(f["type"], f["severity"]) for f in original["findings"]], hint(
            "Filtered sessions", readable, "with --mask32 finding types or severities were masked")
        assert filtered["summary"] == original["summary"] and filtered["stats"]["transactions_analyzed"] == \
               original["stats"]["transactions_analyzed"], hint("Filtered sessions", readable, "counts were masked")
        dust = next(f for f in filtered["findings"] if f["type"] == "DUST")
        assert "400 sats" in dust["description"], hint("Filtered sessions", "What the model still sees: exact "
                                                       "amounts", "with --mask32 the dust amount was masked")
        must_say("Filtered sessions", "What the model still sees: exact amounts, derivation paths and descriptor "
                 "shape", "exact amounts stay readable")
        must_say("Filtered sessions", "finding types, severities and description text, timing and counts",
                 "types, severities and counts stay readable")


@needs_node
def test_without_mask32_unlabelled_txids_reach_the_model(leaky_node) -> None:
    report, text = leaky_node["json"], leaky_node["text"]
    seen, seen_text = redacted(report), redacted(text)

    assert not {a for a in leaky_node["addresses"] if a in seen + seen_text}, hint(  # addresses are masked either way
        "Filtered sessions", "Without `--mask32` the model also sees any txid", "addresses passed without --mask32")
    passed = {key for key, value in string_fields(json.loads(report)) if any(t in value for t in txids_in(seen))}
    passed_text = txids_in(text) & txids_in(seen_text)
    sentence = "Without `--mask32` the model also sees any txid the hook has not already recognized"
    assert passed == {"funding_txid"}, hint("Filtered sessions", sentence, f"in default mode {sorted(passed)} "
                                            "carried a txid of the real JSON report to the model")
    assert passed_text and all(f"TX {t}" in text for t in passed_text), hint(
        "Filtered sessions", "`TX <txid>` in finding descriptions", "the text report's txids that pass")
    must_say("Filtered sessions", sentence, "txids pass in default mode")
    must_say("Filtered sessions", "`TX <txid>` in finding descriptions", "the text form passes them there")


TEST_TXID = hashlib.sha256(b"stealth skill test txid").hexdigest()


def keys_in(value) -> set[str]:
    if isinstance(value, dict):
        return set(value) | {key for child in value.values() for key in keys_in(child)}
    if isinstance(value, list):
        return {key for child in value for key in keys_in(child)}
    return set()


def passes(field: str, mask32: bool) -> bool:
    value = [TEST_TXID] if field.endswith("s") else TEST_TXID
    return TEST_TXID in redacted(json.dumps({"details": {field: value}}), mask32=mask32)


@needs_node
def test_txid_fields_of_a_real_report_pass_only_without_mask32(leaky_node) -> None:
    # The field names come from Stealth's own report; each is measured on its own.
    keys = keys_in(json.loads(leaky_node["json"]))
    named = {key for key in keys if re.search(r"_txids?$", key)}
    labelled = {key for key in keys if key in ("txid", "txids")}
    assert named and labelled, sorted(keys)
    passing = {field for field in named | labelled if passes(field, mask32=False)}
    sentence = "fields whose names end in `_txid` or `_txids`"

    assert passing == named, hint("Filtered sessions", sentence, f"in default mode these report fields pass: "
                                  f"{sorted(passing)}; these are masked: {sorted((named | labelled) - passing)}")
    assert not {field for field in named if passes(field, mask32=True)}, hint(
        "Filtered sessions", sentence, "with --mask32 a field of the report passes")
    must_say("Filtered sessions", sentence, "every `_txid`/`_txids` field of the report passes in default mode")
    listed = words("Filtered sessions").split(sentence, 1)[1].split(";", 1)[0]
    examples = set(re.findall(r"`(\w+)`", listed))
    assert examples and examples <= passing, hint("Filtered sessions", f"such as {listed}", f"the examples must be "
                                                  f"report fields that pass: {sorted(passing)}")


@needs_node
def test_filter_hides_descriptor_keys_but_keeps_their_shape(leaky_node) -> None:
    descriptors = leaky_node["descriptors"]
    seen = redacted(json.dumps(descriptors))

    shape = "derivation paths and descriptor shape"
    for descriptor in descriptors:
        fingerprint, key = re.search(r"\[([0-9a-f]{8})/[^\]]+\]([tx]pub\w+)/", descriptor).groups()
        checksum = descriptor.rsplit("#", 1)[1]
        assert fingerprint not in seen and key not in seen and f"#{checksum}" not in seen, hint(
            "Filtered sessions", shape, f"a key, fingerprint or checksum of {descriptor[:12]}... passed")
    shapes = [PLACEHOLDER.sub("K", d) for d in json.loads(seen)]
    assert "wpkh([K/84h/1h/0h]K/0/*)#K" in shapes, hint("Filtered sessions", shape, f"shapes seen: {shapes}")
    must_say("Filtered sessions", "derivation paths and descriptor shape", "paths and shape stay readable")


def typo(value: str, at: int) -> str:
    """`value` with one character changed."""
    return value[:at] + ("z" if value[at] != "z" else "y") + value[at + 1:]


@needs_node
def test_a_mistyped_or_cut_off_value_reaches_the_model() -> None:
    # Published vectors: the BIP173 address, BIP-32 vector 1's xpub, the wiki's WIF key.
    valid = [BIP173_ADDRESS, BIP32_VECTOR1_XPUB, wif(0x80, compressed=True)]
    # The Base58 typos sit in the checksum characters, so only the checksum tells them from a key.
    unrecognized = [typo(BIP173_ADDRESS, 20), typo(BIP32_VECTOR1_XPUB, len(BIP32_VECTOR1_XPUB) - 2),
                    typo(valid[2], len(valid[2]) - 2),
                    b58check_reencode(BIP32_VECTOR1_XPUB, bytes.fromhex("043587cf"))[:-6]]
    seen = redacted(json.dumps(valid + unrecognized), mask32=True)

    sentence = ("it replaces an address, extended key or WIF key only when its checksum holds, so one with a typo or "
                "cut short arrives as typed")
    measured = {value: value in seen for value in valid + unrecognized}
    assert measured == {**dict.fromkeys(valid, False), **dict.fromkeys(unrecognized, True)}, hint(
        "Filtered sessions", sentence, f"measured (readable to the model): {measured}")
    must_say("Filtered sessions", sentence, "an unrecognized value reaches the model")
    must_say("Filtered sessions", "If a key or address reaches you readable, tell the user it has reached the "
             "provider.", "an unrecognized value reaches the provider")


@needs_node
def test_the_same_value_gets_the_same_placeholder(node) -> None:
    _, wallet = node
    with hook_session() as ask:
        answers = [ask({"op": "redact", "value": wallet["ADDRESS"]}) for _ in range(2)]
    first, again = (str(answer.get("value", "")) for answer in answers)

    assert PLACEHOLDER.fullmatch(first) and first == again, hint(
        "Filtered sessions", "the same exact value gets the same one in a session", f"the hook answered {answers}")
    must_say("Filtered sessions", "the same exact value gets the same one in a session", "placeholders are stable")
    must_say("Filtered sessions", "Never ask the user to paste an original to check it.", "originals stay out")


def labelled(count: int, part: str = "") -> list[dict]:
    """`count` distinct txids under a `txid` label, which the hook always replaces."""
    return [{"txid": hashlib.sha256(f"{part}{n}".encode()).hexdigest()} for n in range(count)]


def responses_reply(body: dict, output: list[dict]) -> dict:
    return {"object": "response", "id": "resp_1", "status": "completed", "created_at": 1, "model": body["model"],
            "output": output, "usage": {"input_tokens": 1, "output_tokens": 1, "total_tokens": 2}}


def text_output(text: str) -> dict:
    return {"type": "message", "id": "msg_1", "role": "assistant", "status": "completed",
            "content": [{"type": "output_text", "text": text, "annotations": []}]}


@needs_node
def test_a_session_holds_as_many_values_as_the_skill_says() -> None:
    sentence = re.search(r"The hook holds at most ([\d,]+) values per session", words("Filtered sessions"))
    assert sentence, hint("Filtered sessions", "The hook holds at most 8,192 values per session", "missing")
    limit = int(sentence.group(1).replace(",", ""))
    measured = (redaction(labelled(limit))["ok"], redaction(labelled(limit + 1))["ok"])
    assert measured == (True, False), hint("Filtered sessions", sentence.group(0), f"measured (holds {limit}, "
                                           f"holds {limit + 1}) = {measured}")
    assert re.search(rf"{limit // 1000},?{limit % 1000:03} map entries", HOOK_README.read_text()), hint(
        "Filtered sessions", sentence.group(0), "the hook's README no longer gives that limit")

    # Reads add up: three parts of 3,000 new values in one session, the third is refused.
    with hook_session() as ask:
        parts = [ask({"op": "redact", "value": labelled(3000, f"part{n}:")})["ok"] for n in range(3)]
    adds_up = "every value you read counts"
    assert parts == [True, True, False], hint("Filtered sessions", adds_up, f"three parts of 3,000 values: {parts}")
    # Through the gateway the client resends its history, so the part stays and every later request fails.
    with hook_gateway("responses", lambda body: responses_reply(body, [text_output("ok")])) as post:
        history = [{"role": "user", "content": [{"type": "input_text", "text": "audit"}]}]
        statuses = []
        for n in range(3):
            history = history + [
                {"type": "function_call", "name": "exec_command", "call_id": f"call_{n}",
                 "arguments": json.dumps({"cmd": "jq -c .findings stealth-report.json"})},
                {"type": "function_call_output", "call_id": f"call_{n}", "output": json.dumps(labelled(3000, f"{n}:"))}]
            statuses = statuses + [post({"model": "m", "input": history})[0]]
        statuses = statuses + [post({"model": "m", "input": history + [
            {"role": "user", "content": [{"type": "input_text", "text": "go on"}]}]})[0]]
    refuses = "past that the gateway refuses every later request"
    assert statuses == [200, 200, 400, 400], hint("Filtered sessions", refuses, f"gateway answers: {statuses}")
    must_say("Filtered sessions", adds_up, "reads add up")
    must_say("Filtered sessions", refuses, "a full session is over")


@needs_node
def test_count_first_then_the_worst_findings(leaky_node, tmp_path) -> None:
    (tmp_path / "stealth-report.json").write_text(leaky_node["json"])
    count_line, worst_line = skill_block("Filtered sessions", "jq -c").splitlines()
    count, worst = (run_skill(line, {}, cwd=tmp_path) for line in (count_line, worst_line))
    assert count.returncode == worst.returncode == 0, hint("Filtered sessions", "Count the findings first (the first "
                                                          "line prints no value), then read only the worst few",
                                                          f"the lines failed: {count.stderr + worst.stderr}")
    report = json.loads(leaky_node["json"])

    shown = {value for value in txids_in(leaky_node["json"]) | leaky_node["addresses"] if value in count.stdout}
    assert txids_in(leaky_node["json"]) and not shown and redacted(count.stdout, mask32=True) == count.stdout, hint(
        "Filtered sessions", "the first line prints no value", f"it printed {sorted(shown)} or text the hook masks")
    groups = json.loads(count.stdout.splitlines()[-1])
    assert isinstance(groups, list) and all(isinstance(group, dict) and "count" in group for group in groups) and sum(
        group["count"] for group in groups) == len(report["findings"]) and len(groups) == len(
        {(f["type"], f["severity"]) for f in report["findings"]}), hint(
        "Filtered sessions", "Count the findings first", f"the first line printed {count.stdout}, not one count per "
        "type and severity")
    rank = ["CRITICAL", "HIGH", "MEDIUM", "LOW"]
    printed = [json.loads(line)["severity"] for line in worst.stdout.splitlines()]
    expected = sorted((f["severity"] for f in report["findings"]), key=rank.index)[:5]
    assert printed == expected, hint("Filtered sessions", "then read only the worst few", f"printed {printed}")
    must_say("Filtered sessions", "Count the findings first (the first line prints no value), then read only the "
             "worst few", "the report is read in two bounded steps")


SUMMARY = ("The first line starts with the summary: how many findings and warnings, and whether the result is "
           "`clean` or `analyzed_nothing`; it prints nothing, or `null` and an error, if the scan failed.")
WARNINGS = "For warnings, put `.warnings` in place of `.findings` in the second line"
WARNINGS_SWAP = re.compile(r"For warnings, put `([^`]+)` in place of `([^`]+)` in the second line")
SUMMARY_FIELDS = {"findings", "warnings", "clean", "analyzed_nothing"}


def json_lines(text: str) -> list | None:
    try:
        return [json.loads(line) for line in text.splitlines()]
    except ValueError:
        return None


def only_counts(text: str) -> bool:
    """The first line's output holds the summary's four fields, then type, severity and count per group."""
    lines = json_lines(text)
    return lines is not None and len(lines) == 2 and isinstance(lines[0], dict) and set(lines[0]) == SUMMARY_FIELDS \
        and isinstance(lines[1], list) and all(isinstance(row, dict) and set(row) == {"type", "severity", "count"}
                                               for row in lines[1])


@needs_node
def test_the_first_line_tells_the_results_apart(leaky_node, tmp_path) -> None:
    count_line, worst_line = skill_block("Filtered sessions", "jq -c").splitlines()
    report_file = tmp_path / "stealth-report.json"

    def run(line: str, report: str) -> subprocess.CompletedProcess[str]:
        report_file.write_text(report)
        return run_skill(line, {}, cwd=tmp_path)

    kinds = leaky_node["kinds"]
    printed = {kind: run(count_line, report) for kind, report in kinds.items()}
    failed = {kind: out.stderr for kind, out in printed.items() if out.returncode}
    assert not failed, hint("Filtered sessions", "the first line prints no value", f"it failed: {failed}")
    values = txids_in("".join(kinds.values())) | leaky_node["addresses"]
    for kind, out in printed.items():
        assert redacted(out.stdout, mask32=True) == out.stdout and not any(v in out.stdout for v in values), hint(
            "Filtered sessions", "the first line prints no value", f"on the report with {kind} it printed text the "
            "hook masks")
        assert not out.stdout or only_counts(out.stdout), hint(
            "Filtered sessions", "the first line prints no value", f"on the report with {kind} it printed more than "
            f"the summary and the counts: {out.stdout!r}")
    shapes = {kind: json.loads(report)["summary"] if report else None for kind, report in kinds.items()}
    assert shapes["findings"]["findings"] and shapes["clean"]["clean"] and shapes["analyzed nothing"][
        "analyzed_nothing"] and [shapes["a warning and no finding"][key] for key in ("findings", "warnings")] == [0, 1] \
        and shapes["failed scan"] is None, shapes  # each report is of the kind it is named after
    summaries = {kind: json.loads(out.stdout.splitlines()[0]) if out.stdout else None for kind, out in printed.items()}
    assert summaries == shapes and len({json.dumps(summary) for summary in summaries.values()}) == len(kinds), hint(
        "Filtered sessions", SUMMARY, f"the first line printed {summaries}")
    must_say("Filtered sessions", SUMMARY, "the first line tells a clean result, nothing analyzed, warnings and a "
             "failed scan apart")
    # Warnings are read like findings, with the second line on `.warnings`.
    warned = json.loads(kinds["a warning and no finding"])["warnings"]
    swap = WARNINGS_SWAP.search(words("Filtered sessions"))
    assert swap, hint("Filtered sessions", WARNINGS, "missing; it states how to read warnings")
    shown = run(worst_line.replace(swap.group(2), swap.group(1)), kinds["a warning and no finding"]).stdout
    assert [json.loads(line) for line in shown.splitlines()] == warned, hint("Filtered sessions", WARNINGS,
                                                                            f"it printed {shown!r}")
    must_say("Filtered sessions", WARNINGS, "the worst line reads warnings the same way")


def test_the_first_line_after_a_refused_api_scan(node, api) -> None:
    # The API's error body is what the redirect leaves in the file when a scan is refused.
    regtest, _ = node
    port, _, cwd = api
    redirect = REPORT_REDIRECT.search(words("Filtered sessions")).group(1)
    curl = skill_command("Scan through the API", "curl").replace("127.0.0.1:20899", f"127.0.0.1:{port}")
    refused = run_skill(f"{curl} {redirect}", {**regtest.env(), "DESCRIPTOR": "wpkh(not a key)"}, cwd=cwd)
    count_line = skill_block("Filtered sessions", "jq -c").splitlines()[0]
    printed = run_skill(count_line, {}, cwd=cwd)
    assert refused.returncode == 22 and "error" in json.loads((cwd / "stealth-report.json").read_text()) and \
        printed.stdout == "null\n" and printed.returncode and printed.stderr, hint(
            "Filtered sessions", SUMMARY, f"after a refused API scan the first line printed {printed.stdout!r} and "
            f"{printed.stderr!r}")


# Shell variables the skill's filtered route sets from placeholders, then the block.
def assigned(masked: dict) -> str:
    return "".join(f"{name}='{value}'\n" for name, value in masked.items())


# The filtered route as the skill words it: its variable example and the redirect it adds to the scan.
SKILL_ASSIGNMENT = re.compile(r"set a variable: `DESCRIPTOR=(\S?)wpkh\(")
REPORT_REDIRECT = re.compile(r"the scan block with `([^`]+)` added")


@needs_node
@pytest.mark.parametrize("needle", ['--descriptor "$DESCRIPTOR"', "addr("])
def test_placeholders_restore_in_the_scan_commands(node, tmp_path, needle) -> None:
    regtest, wallet = node
    text = words("Filtered sessions")
    quote, redirect = SKILL_ASSIGNMENT.search(text), REPORT_REDIRECT.search(text)
    assert quote and redirect, hint("Filtered sessions", "single-quoted when you set a variable ... the scan block "
                                    "with `> stealth-report.json` added", "the example or the redirect is gone")
    originals = {"DESCRIPTOR": wallet["DESCRIPTOR"]} if "DESCRIPTOR" in needle else {"ADDRESS": wallet["ADDRESS"]}

    def as_skill(values: dict) -> str:
        return "".join(f"{name}={quote.group(1)}{value}{quote.group(1)}\n" for name, value in values.items())

    command = f"{skill_command('Scan with the CLI', needle)} {redirect.group(1)}"
    masked, answer = through_the_hook(originals, lambda m: as_skill(m) + command)

    assert all(PLACEHOLDER.search(value) and value != originals[name] for name, value in masked.items()), hint(
        "Filtered sessions", "Values reach you as placeholders", f"the model received {masked}")
    assert answer == {"ok": True, "value": as_skill(originals) + command}, hint(
        "Filtered sessions", "single-quoted when you set a variable", "the scan command did not restore")
    result = run_skill(answer["value"], regtest.env(), cwd=tmp_path)
    assert result.returncode == 1, hint("Filtered sessions", "single-quoted when you set a variable",
                                        f"the restored command failed: {result.stderr}")
    report = (tmp_path / "stealth-report.json").read_text()
    assert result.stdout == "" and wallet["ADDRESS"] in report, hint(
        "Filtered sessions", "the scan block with `> stealth-report.json` added", "the report did not go to the file")
    assert "ADDRESS_REUSE" in types(json.loads(report))
    must_say("Filtered sessions", "the report (with the original values) goes to that file, never into the chat",
             "the report on disk is restored and stays out of the chat")
    must_say("Filtered sessions", "Copy each placeholder as it reached you into this skill's commands",
             "the agent keeps the placeholders whole")


@needs_node
@pytest.mark.parametrize("kind", ["descriptors", "utxos"])
def test_placeholders_restore_in_list_files_written_through_the_shell(node, tmp_path, kind) -> None:
    regtest, wallet = node
    content = json.dumps([wallet["DESCRIPTOR"]]) if kind == "descriptors" else wallet["UTXOS"]
    path = tmp_path / f"{kind}.json"
    command = skill_command("Scan with the CLI", f"--{kind}").replace(f'"/absolute/path/to/{kind}.json"', f'"{path}"')
    command = command.replace('"$UTXO_FILE"', f'"{path}"')

    def heredoc(masked: dict) -> str:
        return f"cat > '{path}' <<'EOF'\n{masked['content']}\nEOF\n{command}"

    masked, answer = through_the_hook({"content": content}, heredoc)
    assert PLACEHOLDER.search(masked["content"]), hint("Filtered sessions", "Values reach you as placeholders",
                                                       f"the {kind} list reached the model unmasked")
    sentence = "write a `--descriptors` or `--utxos` file through the shell too (a heredoc)"
    assert answer["ok"] is True, hint("Filtered sessions", sentence, "the hook refused the heredoc")
    body, tail = re.fullmatch(rf"cat > '{re.escape(str(path))}' <<'EOF'\n(.*)\nEOF\n(.*)", answer["value"], re.S).groups()
    assert (json.loads(body), tail) == (json.loads(content), command), hint(
        "Filtered sessions", sentence, "the restored heredoc is not the original list")
    result = run_skill(answer["value"], regtest.env())
    assert result.returncode in (0, 1), result.stderr
    assert json.loads(path.read_text()) == json.loads(content)
    must_say("Filtered sessions", sentence, "list files are written through the shell")


@needs_node
def test_placeholders_restore_in_the_api_and_background_blocks(node, api) -> None:
    regtest, wallet = node
    port, _, cwd = api
    curl = skill_command("Scan through the API", "curl").replace("127.0.0.1:20899", f"127.0.0.1:{port}")
    long_scan = skill_block("Long scans", "nohup stealth-cli")
    for block in (curl, long_scan):
        _, answer = through_the_hook({"DESCRIPTOR": wallet["DESCRIPTOR"]}, lambda m: assigned(m) + block)
        assert answer == {"ok": True, "value": assigned({"DESCRIPTOR": wallet["DESCRIPTOR"]}) + block}, hint(
            "Filtered sessions", "Copy each placeholder as it reached you into this skill's commands",
            f"the block did not restore: {block[:30]}...")
    result = run_skill(assigned({"DESCRIPTOR": wallet["DESCRIPTOR"]}) + curl, regtest.env())
    assert "ADDRESS_REUSE" in types(json.loads(result.stdout))


@needs_node
def test_summary_written_through_the_shell_reads_in_full(node, tmp_path) -> None:
    regtest, wallet = node
    block = skill_block("Filtered sessions", "stealth-summary.txt")

    def summary(masked: dict) -> str:
        return block.replace("CPRV_…_END", masked["ADDRESS"], 1)

    masked, answer = through_the_hook({"ADDRESS": wallet["ADDRESS"]}, summary)
    assert answer["ok"] is True, hint("Filtered sessions", "write your summary to a file through the shell, where "
                                      "the hook restores them", "the hook refused the summary block")
    result = run_skill(answer["value"], {}, cwd=tmp_path)
    assert result.returncode == 0, result.stderr
    written = (tmp_path / "stealth-summary.txt").read_text()
    assert wallet["ADDRESS"] in written and "CPRV_" not in written, hint(
        "Filtered sessions", "where the hook restores them", "the summary file does not hold the original")
    assert wallet["ADDRESS"] not in redacted(written), hint(
        "Filtered sessions", "Read back into the chat, they show placeholders again.", "a read-back showed originals")
    must_say("Filtered sessions", "write your summary to a file through the shell, where the hook restores them",
             "the summary file holds originals")
    must_say("Filtered sessions", "Read back into the chat, they show placeholders again.", "read-backs are masked")
    must_say("Filtered sessions", "tell the user to open it and `stealth-report.json`", "the user reads both files")


# The gateway as a user starts it: which tool calls it restores by default, and what a reply keeps.
# Claude Code tools go through the Messages wire API, Codex and Oh My Pi tools through Responses.
CLAUDE_TOOLS = {"Bash": "command", "Write": "content", "Edit": "new_string", "Grep": "pattern", "Glob": "pattern",
                "Task": "prompt", "NotebookEdit": "new_source"}
CODEX_TOOLS = {"exec_command": "cmd", "shell_command": "command", "bash": "command", "write_stdin": "chars",
               "write": "content", "search": "query", "spawn_agent": "prompt"}
SHELL_TOOLS = {"Bash", "exec_command", "shell_command", "bash", "write_stdin"}


def asked_for(body: dict) -> tuple[str, str, str]:
    """The tool and field the test's prompt names, and the placeholder the stub model received."""
    seen = json.dumps(body.get("messages", body.get("input")))
    return (*re.search(r"Call (\w+)\.(\w+)", seen).groups(), PLACEHOLDER.search(seen).group())


def claude_reply(body: dict) -> dict:
    name, field, token = asked_for(body)
    content = ([{"type": "text", "text": f"{token} was reused"}] if name == "none" else
               [{"type": "tool_use", "id": "toolu_1", "name": name, "input": {field: f"echo '{token}'"}}])
    return {"id": "msg_1", "type": "message", "role": "assistant", "model": body["model"], "content": content,
            "stop_reason": "end_turn" if name == "none" else "tool_use", "stop_sequence": None,
            "usage": {"input_tokens": 1, "output_tokens": 1}}


def codex_reply(body: dict) -> dict:
    name, field, token = asked_for(body)
    return responses_reply(body, [{"type": "function_call", "id": "fc_1", "call_id": "call_1", "status": "completed",
                                   "name": name, "arguments": json.dumps({field: f"'{token}'"})}])


def outcome(status: int, answer: dict, address: str) -> str:
    return "refused" if status == 502 else "restored" if status == 200 and address in json.dumps(answer) else (
        "kept" if status == 200 else f"HTTP {status}")


@needs_node
def test_only_shell_tools_restore_by_default(node) -> None:
    _, wallet = node
    address = wallet["ADDRESS"]
    with hook_gateway("anthropic-messages", claude_reply) as post:
        tools = [{"name": name, "input_schema": {"type": "object"}} for name in CLAUDE_TOOLS]

        def ask(name: str, field: str) -> tuple[int, dict]:
            return post({"model": "m", "max_tokens": 10, "tools": tools,
                         "messages": [{"role": "user", "content": f"Call {name}.{field} on {address}"}]})

        claude = {name: outcome(*ask(name, field), address) for name, field in CLAUDE_TOOLS.items()}
        reply_status, reply = ask("none", "none")
    with hook_gateway("responses", codex_reply) as post:
        tools = [{"type": "function", "name": name, "parameters": {"type": "object"}} for name in CODEX_TOOLS]
        codex = {name: outcome(*post({"model": "m", "tools": tools, "input": f"Call {name}.{field} on {address}"}),
                               address) for name, field in CODEX_TOOLS.items()}
    outcomes = {**claude, **codex}

    restoring = {name for name, result in outcomes.items() if result == "restored"}
    assert restoring == SHELL_TOOLS, hint("Filtered sessions", "By default the hook restores placeholders only in "
                                          "shell commands", f"the gateway restored a placeholder in {sorted(restoring)}")
    others = {name: result for name, result in outcomes.items() if name not in SHELL_TOOLS}
    assert set(others.values()) == {"refused"}, hint(
        "Filtered sessions", "A placeholder in any other tool (file editing, search, a sub-agent prompt) makes the "
        "gateway refuse the reply, and the turn fails", f"measured {others}")
    text = reply["content"][0]["text"] if reply_status == 200 else ""
    assert PLACEHOLDER.search(text) and address not in text, hint(
        "Filtered sessions", "Your replies keep the placeholders.", f"a reply came back as {reply_status} {text!r}")
    must_say("Filtered sessions", "By default the hook restores placeholders only in shell commands", "only shells "
             "restore")
    must_say("Filtered sessions", "A placeholder in any other tool (file editing, search, a sub-agent prompt) makes "
             "the gateway refuse the reply, and the turn fails.", "other tools are refused")
    must_say("Filtered sessions", "Your replies keep the placeholders.", "replies stay masked")


@needs_node
def test_a_forged_placeholder_is_refused() -> None:
    _, forged = through_the_hook({}, lambda m: "echo CPRV_" + "0" * 32 + "_END")
    assert forged["ok"] is False, hint("Filtered sessions", "Copy each placeholder as it reached you",
                                       "a placeholder the session never issued was restored")


# Published test vectors only: BIP-32 vector 1, the private key of the Bitcoin wiki's WIF example, BIP173.
WIKI_KEY = bytes.fromhex("0c28fca386c7a227600b2fe50b7cae11ec86d3bf1fbe471be89827e19d72aa1d")
BIP32_VECTOR1_XPUB = (
    "xpub661MyMwAqRbcFtXgS5sYJABqqG9YLmC4Q1Rdap9gSE8NqtwybGhePY2gZ29ESFjqJoCu1Rupje8YtGqsefD265TMg7usUDFdp6W1EGMcet8"
)
GENERATOR = "0279be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"
BIP173_ADDRESS = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"


def wif(version: int, compressed: bool) -> str:
    payload = bytes([version]) + WIKI_KEY + (b"\x01" if compressed else b"")
    data = payload + hashlib.sha256(hashlib.sha256(payload).digest()).digest()[:4]
    alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz"

    def digits(number: int) -> str:
        return digits(number // 58) + alphabet[number % 58] if number else ""

    return digits(int.from_bytes(data, "big"))


# Fixed values built for the check's boundaries: BIP-32 vector 1's public key under the SLIP-132
# Vpub version has an L 52 characters from its end (a WIF shape without the leading boundary);
# this x-only key (SHA-256 of "stealth skill x-only 301", a valid x) starts with 5 and has no 0
# in its first 51 digits (a WIF shape without the trailing boundary).
SLIP132_PRIVATE = ("049d7878", "04b2430c", "0295b005", "02aa7a99", "044a4e28", "045f18bc", "024285b5", "02575048")
VPUB = b58check_reencode(BIP32_VECTOR1_XPUB, bytes.fromhex("02575483"))
WIF_SHAPED_XONLY = "5b244aee3bd1e61d97f234a72e252eaf7b3efffc976d8f5715c06717b753ab17"
# Descriptors whose checksum after `#` starts like an extended private key: one public, one holding a tprv.
TPUB = b58check_reencode(BIP32_VECTOR1_XPUB, bytes.fromhex("043587cf"))
TPRV = b58check_reencode(BIP32_VECTOR1_XPRV, bytes.fromhex("04358394"))
PRV_CHECKSUM_PUBLIC = f"wpkh([d34db33f/84h/1h/0h]{TPUB}/428/*)#mprv8cp5"
PRV_CHECKSUM_PRIVATE = f"wpkh([d34db33f/84h/1h/0h]{TPRV}/149271/*)#sprva3yd"


def key_cases(wallet: dict) -> list[tuple[str, str]]:
    return [
        ("private", BIP32_VECTOR1_XPRV),
        ("private", f"wpkh([d34db33f/84h/0h/0h]{BIP32_VECTOR1_XPRV}/<0;1>/*)"),
        ("private", f"tr({TPRV}/0/*)"),
        ("private", PRV_CHECKSUM_PRIVATE),
        *[("private", f"wpkh({b58check_reencode(BIP32_VECTOR1_XPRV, bytes.fromhex(v))}/0/*)") for v in SLIP132_PRIVATE],
        ("private", wif(0x80, compressed=False)),
        ("private", f"wpkh({wif(0x80, compressed=True)})"),
        ("private", f"pkh({wif(0xEF, compressed=False)})"),
        ("private", f"sh(wpkh({wif(0xEF, compressed=True)}))"),
        ("public", wallet["DESCRIPTOR"]),
        ("public", BIP32_VECTOR1_XPUB),
        ("public", f"wsh(sortedmulti(1,{VPUB}/0/*))"),
        ("public", f"wpkh({GENERATOR})"),
        ("public", f"tr({GENERATOR[2:]})"),
        ("public", f"tr({WIF_SHAPED_XONLY})"),
        ("public", f"addr({wallet['ADDRESS']})"),
        ("public", f"addr({BIP173_ADDRESS})"),
        ("public", PRV_CHECKSUM_PUBLIC),
    ]


KEY_CHECK = "When you cannot see the key (a placeholder, or a file you do not open), run this check before any scan"
READS = "on what you scan: `DESCRIPTOR` as printed, in the command that sets it"
ADDRESS_SWAP = re.compile(r"for an address, replace both `([^`]+)` with `([^`]+)`, set in that command")
UNREAD = "On `unread` it read nothing or `grep` failed: fix the variable, the path or `grep`."


def test_boundary_cases_have_their_shape(node) -> None:
    # Without these shapes the cases above would not test the boundaries.
    regtest, _ = node
    assert VPUB[-52] in "5KLc9" and VPUB[-53].isalnum()
    assert WIF_SHAPED_XONLY[0] in "5c9" and "0" not in WIF_SHAPED_XONLY[:51]
    # The node takes both checksums, and only the second descriptor as holding a private key.
    infos = [json.loads(regtest.cli("getdescriptorinfo", d)) for d in (PRV_CHECKSUM_PUBLIC, PRV_CHECKSUM_PRIVATE)]
    assert [info["hasprivatekeys"] for info in infos] == [False, True]


@needs_node
def test_key_check_tells_a_private_key_from_a_public_one_behind_placeholders(node) -> None:
    _, wallet = node
    block = skill_block("Privacy rules", "echo private")
    for expected, value in key_cases(wallet):
        masked, answer = through_the_hook({"DESCRIPTOR": value}, lambda m: assigned(m) + block)
        keys = re.findall(r"[1-9A-HJ-NP-Za-km-z]{50,}|[0-9a-f]{64}", value)
        assert PLACEHOLDER.search(masked["DESCRIPTOR"]) and not any(key in masked["DESCRIPTOR"] for key in keys), hint(
            "Privacy rules", "tell the user the key did not reach the model provider", f"{value[:12]}... reached it")
        assert answer["ok"] is True, hint("Privacy rules", KEY_CHECK, "the hook refused the check")
        printed = run_skill(answer["value"], {}).stdout
        assert printed == f"{expected}\n", hint("Privacy rules", KEY_CHECK, f"the check printed {printed!r} for a "
                                                f"{expected} key: {value[:12]}...")
    # Nothing to read: an empty or unset variable, as when the assignment ran in another shell.
    for setup in ("DESCRIPTOR=''\n", "unset DESCRIPTOR\n"):
        printed = run_skill(setup + block, {}).stdout
        assert printed == "unread\n", hint("Privacy rules", UNREAD, f"{setup.strip()!r} then the check printed "
                                                                    f"{printed!r}")
    must_say("Privacy rules", f"{KEY_CHECK}, {READS}", "the check works on placeholders")
    must_say("Privacy rules", "Scan only on `public`. On `private`, do not scan: tell the user the key did not reach "
             "the model provider (a filtered client may still keep it) and ask for the public form.",
             "a private key stays away from the node, and away from the provider behind a placeholder")
    must_say("Privacy rules", UNREAD, "the check says when it read nothing")
    must_say("Privacy rules", "If you can read one in the user's input, even inside a descriptor, do not run the "
             "scan", "the older rule is for a key the agent can read")
    must_say("Privacy rules", "Tell the user the key is now exposed to this chat and its model provider, that the "
             "wallet should be treated as compromised", "a key the agent read has reached the provider")
    must_say("Filtered sessions", "Then run the key check of [Privacy rules](#privacy-rules) and the scan block with",
             "the filtered route checks the key before its scan")


@needs_node
def test_key_check_reads_the_address_an_address_scan_sets(node) -> None:
    _, wallet = node
    swap = ADDRESS_SWAP.search(words("Privacy rules"))
    assert swap, hint("Privacy rules", "for an address, replace both `\"$DESCRIPTOR\"` with `\"$ADDRESS\"`, set in "
                      "that command", "missing; it states what the check reads on an address scan")
    block = skill_block("Privacy rules", "echo private")
    assert block.count(swap.group(1)) == 2, hint("Privacy rules", swap.group(0), "the block does not hold it twice")
    by_address = block.replace(swap.group(1), swap.group(2))
    cases = [("private", wif(0xEF, compressed=True)), ("public", wallet["ADDRESS"]), ("public", BIP173_ADDRESS)]
    for expected, value in cases:
        masked, answer = through_the_hook({"ADDRESS": value}, lambda m: assigned(m) + by_address)
        printed = run_skill(answer.get("value", ""), {}).stdout
        assert PLACEHOLDER.fullmatch(masked["ADDRESS"]) and printed == f"{expected}\n", hint(
            "Privacy rules", swap.group(0), f"the model received {masked['ADDRESS'][:12]}... and the check printed "
            f"{printed!r} for a {expected} value")
    for setup in ("ADDRESS=''\n", "unset ADDRESS\n"):
        printed = run_skill(setup + by_address, {}).stdout
        assert printed == "unread\n", hint("Privacy rules", swap.group(0), f"{setup.strip()!r} then the check "
                                                                          f"printed {printed!r}")


@pytest.mark.parametrize("refused", ["-E", "-q"])
def test_key_check_prints_unread_when_grep_fails(refused) -> None:
    # A grep that rejects an option the check uses: an error, then never `public`.
    failing = f'grep() {{ case " $* " in *" {refused}"*) echo "grep: invalid option" >&2; return 2;; esac; ' \
              'command grep "$@"; }\n'
    block = skill_block("Privacy rules", "echo private")
    printed = {shell: subprocess.run([shell, "-c", failing + f"DESCRIPTOR='wpkh({TPRV}/0/*)'\n" + block],
                                     capture_output=True, text=True).stdout
               for shell in ("bash", "zsh") if shutil.which(shell)}
    assert set(printed.values()) == {"unread\n"}, hint("Privacy rules", UNREAD, f"with a grep that rejects "
                                                                              f"{refused} it printed {printed}")


@pytest.mark.parametrize("option", ["set -e", "set -eu", "set -euo pipefail"])
def test_key_check_answers_under_errexit(option) -> None:
    # A shell that stops on a failing command still gets the word, never public for a failed grep.
    failing = 'grep() { case " $* " in *" -E"*) return 2;; esac; command grep "$@"; }\n'
    cases = {"public": f"DESCRIPTOR='wpkh([d34db33f/84h/1h/0h]{TPUB}/0/*)'\n",
             "private": f"DESCRIPTOR='wpkh({TPRV}/0/*)'\n", "unread": "DESCRIPTOR=''\n",
             "unread with a failing grep": failing + f"DESCRIPTOR='wpkh({TPRV}/0/*)'\n"}
    block = skill_block("Privacy rules", "echo private")
    printed = {(shell, case): subprocess.run([shell, "-c", f"{option}\n{setup}{block}"], capture_output=True,
                                             text=True).stdout
               for shell in ("bash", "zsh") if shutil.which(shell) for case, setup in cases.items()}
    wrong = {key: out for key, out in printed.items() if out != f"{key[1].split()[0]}\n"}
    assert not wrong, hint("Privacy rules", KEY_CHECK, f"under {option} the check printed {wrong}")


def test_key_check_reads_a_file_the_agent_does_not_open(node, tmp_path) -> None:
    _, wallet = node
    swap = ('for a file, replace both `<<< "$DESCRIPTOR"` with `< "/absolute/path/to/descriptors.json"` (the '
            '`--descriptors` or `--utxos` file)')
    must_say("Privacy rules", swap, "the check runs on the file-only route and on a list file")
    block = skill_block("Privacy rules", "echo private").replace('<<< "$DESCRIPTOR"', '< "$DESCRIPTORS_FILE"')

    def check(path: Path) -> str:
        return run_skill(block, {"DESCRIPTORS_FILE": str(path)}).stdout

    for n, (expected, value) in enumerate(key_cases(wallet)):
        listed = tmp_path / f"descriptors-{n}.json"
        listed.write_text(json.dumps([value]))
        printed = check(listed)
        assert printed == f"{expected}\n", hint("Privacy rules", KEY_CHECK, f"on a file the check printed "
                                                f"{printed!r} for a {expected} key")
    utxos = tmp_path / "utxos.json"
    utxos.write_text(wallet["UTXOS"])
    assert check(utxos) == "public\n", hint("Privacy rules", swap, f"on a --utxos file it printed {check(utxos)!r}")
    # A seed is not a key the check knows (the BIP39 vector of all-zero entropy).
    seed = tmp_path / "seed.txt"
    seed.write_text(" ".join(["abandon"] * 11 + ["about"]))
    assert check(seed) == "public\n", hint("Privacy rules", "It finds extended private keys and WIF keys, not a "
                                           "seed.", f"for a seed it printed {check(seed)!r}")
    must_say("Privacy rules", "It finds extended private keys and WIF keys, not a seed.", "the check knows no seed")
    # Nothing to read: a missing, empty or unreadable file, or a directory.
    empty, locked = tmp_path / "empty.json", tmp_path / "locked.json"
    empty.write_text("")
    locked.write_text(json.dumps([wif(0x80, compressed=True)]))
    locked.chmod(0)
    unreadable = [tmp_path / "missing.json", empty, tmp_path] + ([locked] if not os.access(locked, os.R_OK) else [])
    printed = {path.name: check(path) for path in unreadable}
    assert set(printed.values()) == {"unread\n"}, hint("Privacy rules", UNREAD, f"the check printed {printed}")


def test_skill_states_the_limits_the_hook_readme_documents() -> None:
    sentences = re.split(r"(?<=\.) ", " ".join(HOOK_README.read_text().split()))

    def documented(*terms: str) -> bool:
        return any(all(term.lower() in sentence.lower() for term in terms) for sentence in sentences)

    logs = "The client can keep the original values in its own UI, history and logs."
    assert documented("original prompts", "UI", "history", "logs"), hint(
        "Filtered sessions", logs, "the hook's README no longer says the host keeps originals in its UI, history "
        "and logs")
    must_say("Filtered sessions", logs, "README, Local logs and storage")
    routes = ("The hook's tests cover typed input, a shell read of a file and a failing command's output on Codex CLI, "
              "Claude Code and Oh My Pi; other routes are unverified.")
    assert documented("Codex", "Claude Code", "OMP", "direct user input", "shell read", "nonzero shell exit"), hint(
        "Filtered sessions", routes, "the hook's README no longer lists these routes as tested")
    must_say("Filtered sessions", routes, "README, Pasted prompts, file results and tool errors")


def test_card_offers_the_filtered_route() -> None:
    caveats = re.split(r"(?m)^- ", re.search(r"(?ms)^caveats:\n(.*?)^\w", CARD.read_text()).group(1))[1:]
    first = " ".join(caveats[0].split())
    assert "Key Redactor's filter with --mask32, which replaces keys, addresses and txids, not amounts." in first, \
        "the card's first caveat names Key Redactor with --mask32 and what it leaves readable"
    assert len(first.split()) < 35, f"the card's first caveat has {len(first.split())} words; keep it under 35"
    assert "I started this session through Key Redactor." in " ".join(CARD.read_text().split())  # the prompt
    assert len(caveats) == 4, caveats


@pytest.mark.parametrize("indexed,pruned,expected", [
    (True, False, "transaction not found"),
    (False, False, "synced -txindex"),
    (False, True, "pruned"),
])
def test_missing_outpoint_error_contract(tmp_path, indexed, pruned, expected):
    regtest = RegtestNode(txindex=indexed, pruned=pruned)
    try:
        missing = [{"txid": "7a" * 32, "vout": 3}]
        path = tmp_path / "missing.json"
        path.write_text(json.dumps(missing))
        result = scan_cli(regtest, "--utxos", {"UTXO_FILE": str(path)})
        assert result.returncode == 2 and expected in result.stderr
        with local_api(regtest, tmp_path) as (port, _, _):
            status, body = post_scan(port, {"utxos": missing})
            assert (status, body["error"]["code"]) == (502, "scan_failed")
            assert expected in body["error"]["message"]
    finally:
        regtest.stop()


def test_high_unsigned_version_is_scanned(tmp_path):
    regtest = RegtestNode(txindex=True)
    try:
        regtest.cli("createwallet", "miner")
        def mine(*args):
            return regtest.cli(*args, wallet="miner")
        miner = mine("getnewaddress")
        destination = mine("getnewaddress")
        mine("generatetoaddress", "110", miner)
        coin = json.loads(mine("listunspent"))[0]
        assert coin["amount"] == 50
        raw = mine("createrawtransaction",
                   json.dumps([{"txid": coin["txid"], "vout": coin["vout"]}]),
                   json.dumps({destination: 0.001, miner: 49.9989}))
        signed = json.loads(mine("signrawtransactionwithwallet", "00000080" + raw[8:]))
        assert signed["complete"]
        assert json.loads(mine("decoderawtransaction", signed["hex"]))["version"] == 2**31
        mine("generateblock", miner, json.dumps([signed["hex"]]))
        descriptor = f"addr({destination})"
        result = scan_cli(regtest, '--descriptor "$DESCRIPTOR"', {"DESCRIPTOR": descriptor})
        assert result.returncode in (0, 1), result.stderr
        assert json.loads(result.stdout)["stats"]["transactions_analyzed"] == 1
        with local_api(regtest, tmp_path) as (port, _, _):
            status, report = post_scan(port, {"descriptor": descriptor})
            assert status == 200 and report["stats"]["transactions_analyzed"] == 1
    finally:
        regtest.stop()
