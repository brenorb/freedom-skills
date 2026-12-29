"""Read one sanitized operator export, without daemon access."""
import argparse
import json
import re
from datetime import datetime, timezone
from decimal import Decimal
from pathlib import Path


def inspect(data, side, currency, amount, method=None):
    maker = {"buy": "SELL", "sell": "BUY"}[side]
    if (data["version"] != "1.10.13" or data["direction"] != maker
            or data["currency"] != currency or not re.fullmatch("[A-Z]{3}", currency)
            or amount <= 0):
        raise ValueError("wrong release, market or amount")
    if data["status"] != "ok" or not isinstance(data["offers"], list):
        raise ValueError("daemon failure or missing result")
    observed = datetime.fromisoformat(data["observed"].replace("Z", "+00:00"))
    if not 0 <= (datetime.now(timezone.utc) - observed).total_seconds() <= 300:
        raise ValueError("stale or future observation")
    result = dict(provider="Bisq 1.10.13", observed=observed.isoformat(), user=side,
                  maker=maker, fiat=currency, coverage="local, account-filtered",
                  partial=False, matches=[])
    for row in data["offers"]:
        try:
            if (row["direction"], row["base_currency_code"],
                    row["counter_currency_code"]) != (maker, "BTC", currency):
                raise ValueError()
            if not re.fullmatch("[a-zA-Z0-9_-]{1,128}", row["id"]):
                raise ValueError()
            if not re.fullmatch("[A-Z0-9_]{1,64}", row["payment_method_id"]):
                raise ValueError()
            if not re.fullmatch(r"\d{1,18}(\.\d{1,4})?", row["price"]) or Decimal(row["price"]) <= 0:
                raise ValueError()
            limits = [str(row[k]) for k in ("min_volume", "volume", "min_amount", "amount")]
            if not all(re.fullmatch("[0-9]{1,20}", x) for x in limits):
                raise ValueError()
            low, high, minimum, maximum = map(int, limits)
            if low > high or not 0 < minimum <= maximum:
                raise ValueError()
            if low <= amount <= high and (method is None or row["payment_method_id"] == method):
                result["matches"].append(dict(id=row["id"], price=row["price"],
                                              method=row["payment_method_id"],
                                              rounded_fiat=[low, high], sats=[minimum, maximum]))
        except (KeyError, TypeError, ValueError):
            result["partial"] = True
    return result


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("path", type=Path)
    cli.add_argument("side", choices=["buy", "sell"])
    cli.add_argument("currency")
    cli.add_argument("amount", type=int)
    cli.add_argument("method", nargs="?")
    args = cli.parse_args()
    try:
        snapshot = json.loads(args.path.read_text(encoding="utf-8"))
        print(json.dumps(inspect(snapshot, args.side, args.currency, args.amount, args.method)))
    except (KeyError, OSError, TypeError, AttributeError, ValueError, OverflowError):
        cli.exit(1, "Unavailable: check daemon status, market, release and snapshot freshness.\n")
