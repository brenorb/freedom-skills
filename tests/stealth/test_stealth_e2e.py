"""End-to-end tests for the stealth skill.

Each workflow runs the exact bash blocks from skills/stealth/SKILL.md with the
installed `stealth-cli` and `stealth-api` against a throwaway Bitcoin Core
regtest node. The node holds a wallet that reused a receive address and sent a
round payment with change, so the scans have real findings to report.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import os
import re
import shutil
import signal
import socket
import subprocess
import tempfile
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

    def __init__(self, txindex: bool) -> None:
        self.datadir = Path(tempfile.mkdtemp(prefix="stealth-skill-"))
        self.rpc_port = rpc_port()
        self.url = f"http://127.0.0.1:{self.rpc_port}"
        self.cookie = self.datadir / "regtest" / ".cookie"
        self.process = subprocess.Popen(
            [
                "bitcoind", "-regtest", f"-datadir={self.datadir}", f"-rpcport={self.rpc_port}",
                "-listen=0", "-fallbackfee=0.0001", f"-txindex={int(txindex)}",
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


@pytest.mark.parametrize("broken", ["string, not an array", "closing parenthesis missing"])
def test_private_route_keeps_the_key_out_of_errors(node, tmp_path, broken) -> None:
    regtest, wallet = node
    xpub = re.search(r"\]([tx]pub\w+)/", wallet["DESCRIPTOR"]).group(1)
    listed = tmp_path / "descriptors.json"
    content = wallet["DESCRIPTOR"] if broken.startswith("string") else [wallet["DESCRIPTOR"][:-1]]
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
    quoted = re.search(r"`(error: transaction not found[^`]*)`", skill_text("Node requirements")).group(1)
    for piece in quoted.split("..."):
        assert piece.strip() in result.stderr, piece


# --- API ---------------------------------------------------------------------


@pytest.fixture
def api(node, tmp_path):
    regtest, _ = node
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
