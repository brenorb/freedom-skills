"""Public, unauthenticated Hodl Hodl offer observations."""
import argparse
import http.client
import json
import re
from datetime import datetime, timezone
from decimal import Decimal
from urllib.parse import urlencode


def get(resource, params):
    if resource not in ("payment_methods", "offers"):
        raise ValueError("unsupported collection")
    conn = http.client.HTTPSConnection("hodlhodl.com", timeout=12)
    try:
        conn.request("GET", "/api/v1/" + resource + "?" + urlencode(params),
                     headers={"Cache-Control": "no-cache", "Accept": "application/json",
                              "User-Agent": "FreedomSkills/1.0"})
        response = conn.getresponse()
        if response.status != 200 or int(response.getheader("Age", "0")) > 300:
            raise ValueError("failed or stale response")
        data = json.loads(response.read(2_000_001))
        if data["status"] != "success" or not isinstance(data[resource], list):
            raise ValueError("invalid collection")
        return data
    finally:
        conn.close()


def positive(value):
    if not re.fullmatch(r"[0-9]{1,18}(?:\.[0-9]{1,12})?", value) or Decimal(value) <= 0:
        raise ValueError("expected positive decimal")
    return Decimal(value)


def lookup(side, currency, value, method, fetch=get):
    amount = positive(value)
    if not re.fullmatch("[A-Z]{3}", currency):
        raise ValueError("expected a three-letter fiat code")
    maker = {"buy": "sell", "sell": "buy"}[side]
    result = dict(provider="Hodl Hodl v1", observed=datetime.now(timezone.utc).isoformat(),
                  maker=maker, user=side, currency=currency, method=method,
                  coverage="unavailable", offers=[])
    errors = (KeyError, TypeError, ValueError, OSError, http.client.HTTPException)
    try:
        methods = fetch("payment_methods", {})["payment_methods"]
        ids = {str(m["id"]) for m in methods if str(m["name"]).casefold() == method.casefold()}
        if len(ids) != 1 or not re.fullmatch("[0-9]+", next(iter(ids))):
            return dict(result, reason="unknown or ambiguous payment method")
        mid = result["method_id"] = ids.pop()
        seen = set()
        partial = False
        for offset in (0, 50, 100):
            page = fetch("offers", {
                "filters[asset_code]": "BTC", "filters[side]": maker,
                "filters[currency_code]": currency, "filters[payment_method_id]": mid,
                "filters[only_working_now]": "true", "pagination[limit]": 50,
                "pagination[offset]": offset,
            })
            rows = page["offers"]
            if (page["pagination"]["offset"] != offset or page["pagination"]["limit"] != 50
                    or len(rows) > 50):
                raise ValueError("unexpected pagination")
            result["coverage"] = "partial"
            for row in rows:
                try:
                    oid = row["id"]
                    if oid in seen or not re.fullmatch("[a-zA-Z0-9_-]{1,100}", oid):
                        partial = True
                        continue
                    seen.add(oid)
                    if (row["asset_code"], row["asset_layer"], row["side"],
                            row["currency_code"]) != ("BTC", "BTC", maker, currency):
                        continue
                    if row["working_now"] is not True or row["searchable"] is not True:
                        continue
                    if mid not in {str(p["payment_method_id"]) for p in row["payment_method_instructions"]}:
                        continue
                    lo, hi, price = (positive(row[k]) for k in ("min_amount", "max_amount", "price"))
                    if lo > hi:
                        raise ValueError("reversed range")
                    if lo <= amount <= hi:
                        result["offers"].append(dict(id=oid, minimum=str(lo), maximum=str(hi),
                                                     price=str(price)))
                except errors:
                    partial = True
            if len(rows) < 50:
                if not partial:
                    result["coverage"] = "complete"
                break
        else:
            result["reason"] = "page cap"
    except errors:
        result["reason"] = "failed, rate-limited, stale or invalid public response"
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("side", choices=("buy", "sell"))
    parser.add_argument("currency")
    parser.add_argument("amount")
    parser.add_argument("method")
    args = parser.parse_args()
    print(json.dumps(lookup(args.side, args.currency.upper(), args.amount, args.method)))
