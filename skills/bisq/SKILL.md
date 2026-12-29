---
name: bisq
description: Inspect fiat BTC offers in an operator-provided local Bisq 1 GetOffers snapshot. No daemon credentials, trades or wallet actions.
metadata:
  version: "1.10.13"
  repository: "https://github.com/bisq-network/bisq"
---
# Inspect a local Bisq 1 offer snapshot

Run from the installed skill directory with Python 3.10+ and the operator's
explicitly selected JSON file. Substitute the absolute snapshot path, user
side, fiat currency and positive whole fiat amount. Omit the last argument
to include all payment methods.

    python3 inspect_offers.py "/path/to/offers.json" buy BRL 500 PIX

Use python on Windows. Without a trusted snapshot, stop. Never seek a daemon
password, read its configuration, open a port or create a payment account.
The helper has no daemon client. No Bisq 2, wallet or trade operations.

## Operator handoff

Only the operator uses their existing authorized local Bisq 1 v1.10.13
installation. Check the release and the local getoffers help. The CLI
request for a user buying BTC has the form
`getoffers --direction=SELL --currency-code=BRL`. For selling BTC select BUY.
The [API guide](https://bisq-network.github.io/slate/) restricts GetOffers
to payment methods configured on the node. A successful empty response has
limited local coverage. A failed request must be marked as an error.

Use a sanitized export from that equivalent local GetOffers RPC. The input
is a handoff format, separate from CLI table output. Include version,
observed (UTC ISO 8601 time with offset), status ("ok" or "error"), direction
and currency of the request, and offers (array, explicitly [] when empty).
Keep only these [OfferInfo fields](https://github.com/bisq-network/bisq/blob/v1.10.13/proto/src/main/proto/grpc.proto)
with original snake_case names and unformatted decimal strings.

    id direction base_currency_code counter_currency_code
    price min_volume volume min_amount amount payment_method_id

Strip addresses, account identifiers and all other fields locally. Never
paste a raw response in chat. Reject snapshots older than five minutes.
This freshness limit applies to observation time, separate from offer creation.

## Report

Use only the filtered fields. Include provider/version, time, user and maker
direction, fiat per BTC, inclusive rounded fiat volume range, exact satoshi
bounds, method ID and local offer ID. Explain that fiat volumes are rounded
to whole units. An ID is maker-selected and may repeat. Never construct a URL,
deduplicate by ID or imply eligibility. Retain the account restriction and
any partial-data warning, including when zero rows match.
