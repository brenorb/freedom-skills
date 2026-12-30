import runpy
from pathlib import Path
from unittest.mock import patch
import pytest

api = runpy.run_path(str(Path(__file__).resolve().parents[2] / "skills/hodl-hodl/offers.py"))
offer = dict(id="a", price="100", min_amount="10", max_amount="20", side="sell",
             asset_code="BTC", asset_layer="BTC", currency_code="BRL", searchable=True,
             working_now=True, payment_method_instructions=[dict(payment_method_id="4")])


def lookup(rows, amount="10", side="buy"):
    def fetch(resource, params):
        if resource == "payment_methods":
            return {"payment_methods": [dict(id="4", name="PIX"), dict(id="5", name="PIX Plus")]}
        assert params["filters[payment_method_id]"] == "4"
        assert params["filters[side]"] != side
        i = params["pagination[offset]"]
        assert i <= 100
        if i and len(rows) == 50:
            raise OSError()
        return dict(pagination=dict(offset=i, limit=50), offers=rows[i:i+50])
    return api["lookup"](side, "BRL", amount, "Pix", fetch)


@pytest.mark.parametrize("amount,match", [("10", True), ("20", True), ("9.99", False), ("21", False)])
def test_limits(amount, match):
    assert bool(lookup([offer], amount)["offers"]) == match


def test_methods_and_side():
    assert not lookup([offer], side="sell")["offers"]
    assert lookup([dict(offer, side="buy")], side="sell")["offers"]
    assert not lookup([dict(offer, payment_method_instructions=[dict(payment_method_id="5")])])["offers"]
    assert not lookup([dict(offer, working_now=False)])["offers"]


def test_partial_and_empty():
    assert lookup([])["coverage"] == "complete"
    assert lookup([{}])["coverage"] == "partial"
    assert len(lookup([offer, offer])["offers"]) == 1
    assert lookup([offer, offer])["coverage"] == "partial"
    assert lookup([dict(offer, id=str(i)) for i in range(50)])["coverage"] == "partial"
    assert lookup([dict(offer, id=str(i)) for i in range(200)])["reason"] == "page cap"


@pytest.mark.parametrize("status,age", [(429, "0"), (500, "0"), (302, "0"), (200, "301")])
def test_only_public_get(status, age):
    with patch("http.client.HTTPSConnection") as https:
        conn = https.return_value
        response = conn.getresponse.return_value
        response.status = status
        response.getheader.return_value = age
        assert api["lookup"]("buy", "BRL", "10", "PIX")["coverage"] == "unavailable"
        https.assert_called_once_with("hodlhodl.com", timeout=12)
        conn.request.assert_called_once_with("GET", "/api/v1/payment_methods?",
                                             headers={"Cache-Control": "no-cache", "Accept": "application/json",
                              "User-Agent": "FreedomSkills/1.0"})
    with pytest.raises(ValueError):
        api["get"]("contracts", {})
