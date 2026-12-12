---
name: confidential-inference-attestation
description: Verify a pinned confidential-inference endpoint before sending prompts, check attested TLS, and diagnose an unavailable or mismatched attestation. Use when validating a TEE inference provider, auditing its measurements, or checking that the client fails closed.
metadata:
  version: "0.1.0"
  repository: "https://github.com/tinfoilsh/tinfoil-python"
---

# Confidential inference attestation

Verify the endpoint without sending a prompt or credential. Run the bundled
helper with Python 3.11+ and Tinfoil Python SDK 0.16.1. Resolve the script
relative to this installed skill; the current working directory can be anywhere.

```sh
python3 "<skill-dir>/scripts/verify.py" --host <enclave-host> \
  --repo-pin 'owner/repo@tag@sha256:<reviewed-digest>'
```

Add `--models` only if the provider exposes a public `GET /v1/models`. This confirms
a successful request on the same attested TLS transport, not that inference is
available or authorized. The command prints one JSON object on success.
Exit 2 means invalid input; exit 3 means rejected attestation; exit 4 means
the attestation, attested connection, or model catalogue could not be used.
Do not fall back to a normal HTTPS client when this workflow fails.

If missing, install `tinfoil==0.16.1` into a disposable virtual environment.
The helper supports the SDK's GitHub-backed `RepoPin` flow. If a provider uses a
different trust scheme, use its official verifier and its specific reviewed
pinning policy instead of translating or weakening the pin.

## Choose and enforce trust

1. Obtain the expected hostname, source repository, and exact artifact digest
   from an independently reviewed release or trust policy. Never learn what to
   trust from the live endpoint or automatically accept the latest measurement.
   For a public example, see the [Tinfoil router releases](https://github.com/tinfoilsh/confidential-model-router/releases).
2. Confirm the attestation before opening the payload. Verify provenance,
   freshness, and the binding to the connection key with the official SDK; an
   ordinary TLS certificate or provider dashboard badge is not an attestation.
3. When sending an authorized inference request, construct an SDK
   `EnclaveHTTPClient(host, RepoPin(reviewed_pin))` in the same process and make
   the request through its `http_client`, or wrap **that client** with the SDK's
   OpenAI client. Do not run this helper once and treat later curl or generic
   OpenAI requests as verified. Do not follow cross-origin redirects or route
   failures to an unattested provider. Use a synthetic prompt first if testing
   inference with an authorized credential. Do not print credentials or prompts
   in evidence.
4. On rejection or unavailable evidence, stop. For a deployment change,
   review the new release independently before approving a new pin.

A router pin proves the router identity, not the measurement of a model replica
behind it. If policy requires pinning the model, use the provider's verified
model-replica flow and review that model's digest too. Attestation does not
establish no logging, protect prompts already supplied to the controlling
agent or model, or guarantee the absence of side channels. The verified code
still needs to be trusted with plaintext. See the
[Tinfoil SDK trust and transport docs](https://github.com/tinfoilsh/tinfoil-python/tree/v0.16.1).
