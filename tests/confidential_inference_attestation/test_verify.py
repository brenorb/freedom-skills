"""Offline tests for the probe's request boundary, not for the SDK's cryptography."""
import importlib.util
import sys
from contextlib import redirect_stderr, redirect_stdout
from io import StringIO
from pathlib import Path
from types import ModuleType, SimpleNamespace
import unittest
from unittest.mock import Mock, patch


SCRIPT = (
    Path(__file__).resolve().parents[2]
    / "skills/confidential-inference-attestation/scripts/verify.py"
)
DIGEST = "a" * 64
PIN = "example/enclave@v1@sha256:" + DIGEST
ORIGIN = "https://enclave.example/"


class AttestationError(Exception):
    pass


class NetworkError(Exception):
    pass


class VerifyBoundaryTest(unittest.TestCase):
    def setUp(self):
        self.client = Mock()
        self.client.__enter__ = Mock(return_value=self.client)
        self.client.__exit__ = Mock(return_value=False)
        self.client.base_url = ORIGIN
        self.client.current_verification.return_value.to_dict.return_value = {
            "verified_facts": {"code_digest": DIGEST, "config_repo": "example/enclave"}
        }
        self.client.http_client.get.return_value = SimpleNamespace(
            status_code=200, json=lambda: {"data": [{"id": "synthetic-model"}]}
        )
        self.sdk = ModuleType("tinfoil")
        self.sdk.AttestationError = AttestationError
        self.sdk.NetworkError = NetworkError
        self.sdk.RepoPin = Mock(side_effect=lambda pin: pin)
        self.sdk.EnclaveHTTPClient = Mock(return_value=self.client)
        spec = importlib.util.spec_from_file_location("verify_attestation", SCRIPT)
        self.probe = importlib.util.module_from_spec(spec)
        with patch.dict(sys.modules, {"tinfoil": self.sdk}):
            spec.loader.exec_module(self.probe)

    def run_probe(self, *options, pin=PIN):
        args = [str(SCRIPT), "--host", "enclave.example", "--repo-pin", pin, *options]
        with patch.object(sys, "argv", args), redirect_stdout(StringIO()), redirect_stderr(StringIO()):
            return self.probe.main()

    def test_valid_probe_uses_attested_client_once(self):
        self.assertEqual(self.run_probe("--models"), 0)
        self.sdk.EnclaveHTTPClient.assert_called_once_with("enclave.example", PIN, timeout=15)
        self.client.http_client.get.assert_called_once_with(ORIGIN + "v1/models")

    def test_verify_only_does_not_call_catalogue(self):
        self.assertEqual(self.run_probe(), 0)
        self.client.http_client.get.assert_not_called()

    def test_unpinned_input_never_constructs_client(self):
        with self.assertRaises(SystemExit) as exc:
            self.run_probe("--models", pin="example/enclave")
        self.assertEqual(exc.exception.code, 2)
        self.sdk.EnclaveHTTPClient.assert_not_called()
        self.client.http_client.get.assert_not_called()

    def test_attestation_rejection_never_calls_catalogue(self):
        self.sdk.EnclaveHTTPClient.side_effect = AttestationError
        self.assertEqual(self.run_probe("--models"), 3)
        self.client.http_client.get.assert_not_called()

    def test_attestation_unavailable_never_calls_catalogue(self):
        self.sdk.EnclaveHTTPClient.side_effect = NetworkError
        self.assertEqual(self.run_probe("--models"), 4)
        self.client.http_client.get.assert_not_called()

    def test_report_mismatch_never_calls_catalogue(self):
        self.client.current_verification.return_value.to_dict.return_value = {
            "verified_facts": {"code_digest": "b" * 64}
        }
        self.assertEqual(self.run_probe("--models"), 3)
        self.client.http_client.get.assert_not_called()
