# Providers, availability and privacy

Use this reference when choosing a backend, explaining dependencies or diagnosing availability. Deployment and test results below are dated observations, not uptime guarantees.

## Backend dependencies

| Backend | Public deployment documented on 2026-12-06 | Trust and availability |
| --- | --- | --- |
| Native wrapper: DPF | `wss://weikeng1.bitcoinpir.org` (Hetzner) plus `wss://bitcoin-pir-weikeng-laptop.chenweikeng.com` (MacBook) | Both servers must run compatible databases. DPF assumes non-collusion; the reference pair has one maintainer, not two independent operators. The MacBook is best-effort. |
| Browser: OnionPIR | Hetzner endpoint above | One server; homomorphic encryption protects the record selection under the scheme's cryptographic assumptions. |
| Browser: Direct ORAM | `wss://weikeng2.bitcoinpir.org` (VPSBG) | One server; trust depends on AMD SEV-SNP attestation, the protected runtime and ORAM access-pattern protection. This is not the second DPF server. |
| Browser: HarmonyPIR | Hetzner plus the MacBook | Stateful setup/hints; the public deployment depends on both servers and the MacBook's availability. |

Public providers already exist; users do not need to operate a node for ordinary lookups. Self-hosting is possible through upstream's operator guide, but the bundled native example does not expose arbitrary endpoint flags. Do not rent infrastructure or start servers just to answer an address query.

Read the live application's backend and access status before inferring current availability or fees. At the observed deployment, OnionPIR was free while capacity was available, with paid access when busy. Do not assume that policy applies to every backend or will remain unchanged; do not top up or spend credits without explicit authorization.

## Scope of privacy and verification

- PIR record privacy is not IP anonymity. Addresses still appear in the local client and, if given to the agent, its conversation context.
- Upstream documents approximate per-query UTXO-count leakage through PIR Merkle-proof traffic. Do not promise zero metadata leakage.
- Merkle verification proves consistency with a root; authenticating that root and its Bitcoin anchor is a separate trust step. The production web client and the native `fetch_addresses` example do not perform identical checks.
- An address absent from this dataset may have historical activity, later transactions or data excluded by dataset limits. Use the returned height; never copy a fixed snapshot height into a claim of current balance.

## Live observations on 2026-12-06

- The public app returned HTTP 200. All three provider endpoints accepted a WebSocket upgrade. That proves connectivity only, not a private lookup or attestation result.
- A separate **browser OnionPIR** test used the app's two public example addresses. It completed in approximately 70 seconds; both address results were marked `Verified` and its log reported `Merkle: 2/2 results verified`.
- The browser showed dataset height **976083**. The operational documentation still described generation 948454; use the live catalog/result instead of assuming the documentation's snapshot is current.
- A separate native DPF run cloned and built upstream `d7ae98ffbac41981236246f8e7fcdd4ef10c574d` and queried `1D4HSHPJxoPLqiBNFNarz34dcWPLvpiaeb`. It returned height **976083**, one UTXO of **1600 sats**, and `merkle_verified: true`. This checks the native example's result path, not authenticated Bitcoin anchoring.
- A second native run used the updated wrapper and reused the same unmodified checkout/build, with a 180-second limit and both public example addresses. Both returned `merkle_verified: true` at height **976083**, with one UTXO each (**1600** and **12900 sats**). The source checkout remained clean.
- No complete Direct ORAM or HarmonyPIR lookup was performed. No wallet was funded and no payment credentials were supplied.

## Primary sources

- [Public application](https://app.bitcoinpir.org/)
- [Production provider configuration at the reviewed revision](https://github.com/Bitcoin-PIR/Bitcoin-PIR/blob/d7ae98ffbac41981236246f8e7fcdd4ef10c574d/web/src/production-providers.ts)
- [Deployment state and maintainer dependencies](https://github.com/Bitcoin-PIR/Bitcoin-PIR/blob/main/docs/PROJECT_STATE.md)
- [Privacy leakage and verification scope](https://github.com/Bitcoin-PIR/Bitcoin-PIR/blob/main/docs/VERIFICATION_OVERVIEW.md)
- [Operator guide](https://github.com/Bitcoin-PIR/Bitcoin-PIR/blob/main/docs/OPERATOR_GUIDE.md)
