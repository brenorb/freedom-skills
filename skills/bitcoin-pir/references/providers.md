# Provider troubleshooting and backend selection

## Identify the selected providers

For the native wrapper, read `fetch_addresses.rs` in the selected upstream checkout. Identify its `DEFAULT_SERVER0`, `DEFAULT_SERVER1` and client constructor. The wrapper forwards addresses to that example; it does not expose endpoint or backend flags. Do not substitute an endpoint serving another protocol to work around a failure.

For browser requests, inspect the public app's selected backend, provider details and access policy. Use the [production provider configuration](https://github.com/Bitcoin-PIR/Bitcoin-PIR/blob/main/web/src/production-providers.ts) and [deployment documentation](https://github.com/Bitcoin-PIR/Bitcoin-PIR/blob/main/docs/PROJECT_STATE.md) when more detail is needed. Verify live state before reporting availability, dataset height, operator ownership or pricing.

## Diagnose availability

1. Read the actual lookup error. Separate local DNS, proxy and permitted-network restrictions from a remote service failure before declaring a provider unavailable.
2. For DPF, check both configured endpoints: the lookup requires both servers and compatible datasets. Report a failed connection or dataset mismatch without interpreting it as an address result.
3. Use an HTTP response or WebSocket upgrade only as evidence of connectivity. To establish that lookups work, complete an authorized query and inspect its result and verification status.
4. If the service requires credits, report the requirement. Obtain authorization before funding a wallet, supplying payment credentials or spending credits.
5. Keep the selected backend unless the user chooses another. If changing it, report the different provider dependencies and trust assumptions before interpreting the result.

## Explain backend choices

| Backend | Dependency and trust model |
| --- | --- |
| DPF | Two servers that must not collude. Verify ownership separately when independent operators are required. |
| OnionPIR | One server; homomorphic encryption protects record selection under the scheme's cryptographic assumptions. |
| Direct ORAM | One server using a protected runtime and ORAM; evaluate the client's attestation result and hardware trust assumptions. |
| HarmonyPIR | Stateful setup and hints; inspect the deployed configuration to determine its server roles and availability dependencies. |

For a requested browser lookup, open [the app](https://app.bitcoinpir.org/), select the backend and query the intended addresses. Report the live dataset height and the verification checks that actually completed. Do not carry over verification or availability claims from a different backend or an earlier run.

Consult [upstream's leakage and verification model](https://github.com/Bitcoin-PIR/Bitcoin-PIR/blob/main/docs/VERIFICATION_OVERVIEW.md) before making stronger privacy claims. Keep database-root consistency, authentication of that root and freshness relative to Bitcoin's chain tip separate in the answer.
