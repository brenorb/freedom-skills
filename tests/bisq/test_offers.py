import ast
import runpy
from datetime import datetime, timezone
from pathlib import Path
import pytest

script = Path(__file__).resolve().parents[2] / "skills/bisq/inspect_offers.py"
inspect = runpy.run_path(str(script))["inspect"]
offer = dict(direction="SELL", base_currency_code="BTC", counter_currency_code="BRL",
             price="500000.0000", min_volume="100", volume="500", id="mock",
             min_amount="20000", amount="100000", payment_method_id="PIX")
snapshot = dict(version="1.10.13", currency="BRL", observed=datetime.now(timezone.utc).isoformat(),
                direction="SELL", status="ok", offers=[offer, dict(offer, payment_method_id="WIRE")])


@pytest.mark.parametrize("amount,count", [(99, 0), (100, 1), (500, 1), (501, 0)])
def test_local(amount, count):
    result = inspect(snapshot, "buy", "BRL", amount, "PIX")
    assert len(result["matches"]) == count and "account-filtered" in result["coverage"]


def test_maker():
    other = dict(snapshot, direction="BUY", offers=[dict(offer, direction="BUY")])
    assert inspect(other, "sell", "BRL", 200)["matches"]
    assert len(inspect(snapshot, "buy", "BRL", 200)["matches"]) == 2
    with pytest.raises(ValueError):
        inspect(other, "buy", "BRL", 200)


def test_empty():
    assert not inspect(dict(snapshot, offers=[]), "buy", "BRL", 200)["matches"]
    assert inspect(dict(snapshot, offers=[{}]), "buy", "BRL", 200)["partial"]
    for change in (dict(version="2"), dict(status="error"), dict(observed="2000-01-01T00:00:00Z")):
        with pytest.raises(ValueError):
            inspect(dict(snapshot, **change), "buy", "BRL", 200)


def test_read_only():
    tree = ast.parse(script.read_text())
    allowed = {"argparse", "datetime", "decimal", "json", "pathlib", "re"}
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            assert all(alias.name in allowed for alias in node.names)
        if isinstance(node, ast.ImportFrom):
            assert node.module in allowed
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute):
            assert node.func.attr in {"read_text", "loads", "dumps", "add_argument",
                                      "parse_args", "exit", "ArgumentParser", "isoformat",
                                      "now", "total_seconds", "replace", "fromisoformat",
                                      "fullmatch", "append"}
