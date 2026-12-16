from __future__ import annotations

import importlib.util
import io
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import MagicMock
from urllib.parse import parse_qs, urlsplit

import pytest


def load_module():
    module_path = (
        Path(__file__).resolve().parents[2]
        / "skills"
        / "domain-intel"
        / "scripts"
        / "domain_intel.py"
    )
    spec = importlib.util.spec_from_file_location("domain_intel_skill", module_path)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    sys.modules[spec.name] = module
    spec.loader.exec_module(module)
    return module


domain_intel = load_module()


@pytest.fixture
def doh_open(monkeypatch):
    monkeypatch.delenv("DOMAIN_INTEL_DOH_URL", raising=False)
    opener = MagicMock()
    monkeypatch.setattr(domain_intel.urllib.request, "build_opener", lambda handler: opener)
    return opener.open


class FakeResponse:
    def __init__(self, payload: dict):
        self.payload = payload

    def read(self):
        return json.dumps(self.payload).encode()

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return None


class FakeHTTPError(domain_intel.urllib.error.HTTPError):
    def __init__(self, code, body=b""):
        super().__init__("https://rdap.example/", code, "error", {}, io.BytesIO(body))


RDAP_BOOTSTRAP = {"services": [[["dev", "app"], ["https://rdap.example/"]]]}

RDAP_DOMAIN = {
    "objectClassName": "domain",
    "ldhName": "EXAMPLE.DEV",
    "entities": [
        {"roles": ["registrar"], "vcardArray": ["vcard", [["version", {}, "text", "4.0"],
                                                          ["fn", {}, "text", "Example Registrar"]]]}
    ],
    "events": [
        {"eventAction": "registration", "eventDate": "2020-01-01T00:00:00Z"},
        {"eventAction": "expiration", "eventDate": "2099-01-01T00:00:00Z"},
    ],
    "nameservers": [{"ldhName": "NS1.EXAMPLE.NET"}],
    "status": ["client transfer prohibited"],
    "secureDNS": {"delegationSigned": False},
}


def fake_rdap(monkeypatch, domain_response):
    def fake_urlopen(req, *args, **kwargs):
        url = req.full_url if hasattr(req, "full_url") else req
        if url == domain_intel.RDAP_BOOTSTRAP_URL:
            return FakeResponse(RDAP_BOOTSTRAP)
        if isinstance(domain_response, Exception):
            raise domain_response
        return FakeResponse(domain_response)

    monkeypatch.setattr(domain_intel, "_rdap_cache", {})
    monkeypatch.setattr(domain_intel.urllib.request, "urlopen", fake_urlopen)


def test_whois_lookup_errors_for_unknown_tld(monkeypatch):
    monkeypatch.setattr(domain_intel, "_rdap_base", lambda domain: None)
    result = domain_intel.whois_lookup("example.unknown")
    assert result == {"error": "No RDAP or WHOIS server known for .unknown"}


def test_whois_lookup_prefers_rdap(monkeypatch):
    fake_rdap(monkeypatch, RDAP_DOMAIN)

    result = domain_intel.whois_lookup("example.dev")

    assert result["source"] == "rdap"
    assert result["registered"] is True
    assert result["registrar"] == "Example Registrar"
    assert result["creation_date"] == "2020-01-01T00:00:00Z"
    assert result["name_servers"] == ["ns1.example.net"]
    assert result["dnssec"] == "unsigned"
    assert result["is_expired"] is False


def test_bootstrap_recovers_after_timeout_and_uses_https(monkeypatch):
    services = [[["dev"], ["http://rdap.example/", "https://rdap.example/"]]]
    urlopen = MagicMock(side_effect=[TimeoutError(), FakeResponse({"services": services})])
    monkeypatch.setattr(domain_intel, "_rdap_cache", {})
    monkeypatch.setattr(domain_intel.urllib.request, "urlopen", urlopen)

    assert domain_intel._rdap_base("example.dev") is None
    assert domain_intel._rdap_base("example.dev") == "https://rdap.example/"
    assert domain_intel._rdap_base("another.dev") == "https://rdap.example/"
    assert urlopen.call_count == 2


@pytest.mark.parametrize("command", ["available", "whois"])
@pytest.mark.parametrize("name", ["https://example.dev", "bad..dev", "bad name.dev"])
def test_invalid_domain_is_rejected_before_lookup(monkeypatch, command, name):
    network = MagicMock(side_effect=AssertionError("unexpected network call"))
    monkeypatch.setattr(domain_intel.urllib.request, "urlopen", network)
    monkeypatch.setattr(domain_intel.socket, "create_connection", network)
    monkeypatch.setattr(domain_intel.socket, "getaddrinfo", network)
    result = domain_intel.COMMAND_MAP[command](name)
    network.assert_not_called()
    assert "error" in result
    assert "verdict" not in result


def test_international_domain_matches_registry_ascii_name(monkeypatch):
    fake_rdap(monkeypatch, dict(RDAP_DOMAIN, ldhName="xn--bcher-kva.dev"))
    result = domain_intel.rdap_lookup("bücher.dev")
    assert result["registered"] is True


@pytest.mark.parametrize("body", [b"", b'{"errorCode":404}'])
def test_rdap_404_means_not_registered(monkeypatch, body):
    fake_rdap(monkeypatch, FakeHTTPError(404, body))

    result = domain_intel.rdap_lookup("free-name.dev")

    assert result["registered"] is False


@pytest.mark.parametrize("response", [
    FakeHTTPError(503), FakeHTTPError(404, b"<html>Page missing</html>"),
    {}, [], {"errorCode": 429}, dict(RDAP_DOMAIN, ldhName="other.dev"),
])
def test_unusable_rdap_response_falls_back_to_whois(monkeypatch, response):
    fake_rdap(monkeypatch, response)
    connect = MagicMock()
    sock = connect.return_value.__enter__.return_value
    sock.recv.side_effect = [b"Registrar: Example Registrar\r\n", b""]
    monkeypatch.setattr(domain_intel.socket, "create_connection", connect)

    result = domain_intel.whois_lookup("example.dev")

    assert result["source"] == "whois"
    assert result["registrar"] == "Example Registrar"
    sock.sendall.assert_called_once_with(b"example.dev\r\n")


def test_bad_optional_fields_preserve_valid_registration(monkeypatch):
    fake_rdap(monkeypatch, dict(RDAP_DOMAIN, secureDNS={}, nameservers=None,
                               entities=[{"roles": ["registrar"], "vcardArray": ["vcard"]}],
                               events=[{"eventAction": "expiration", "eventDate": "2030-01-01"}]))
    result = domain_intel.rdap_lookup("example.dev")

    assert result["registered"] is True
    assert "dnssec" not in result
    assert "is_expired" not in result


@pytest.mark.parametrize("registration,tls,verdict,confidence", [
    (False, True, "REGISTERED / IN USE", "high"),
    (False, False, "LIKELY AVAILABLE", "high"),
    (True, False, "REGISTERED / IN USE", "high"),
    (None, False, "UNCERTAIN", "low"),
])
def test_availability_with_no_dns_records(monkeypatch, doh_open, registration, tls, verdict, confidence):
    monkeypatch.setattr(domain_intel.socket, "getaddrinfo", lambda *args: [])
    doh_open.return_value = FakeResponse({"Status": 0})
    monkeypatch.setattr(domain_intel.ssl, "create_default_context", MagicMock())
    connect = MagicMock(side_effect=None if tls else OSError("unreachable"))
    monkeypatch.setattr(domain_intel.socket, "create_connection", connect)
    rdap = None if registration is None else {"registered": registration}
    monkeypatch.setattr(domain_intel, "rdap_lookup", lambda domain: rdap)

    result = domain_intel.check_available("example.dev")

    assert result["resolver"] == "dns.google"
    assert doh_open.call_args.args[0].full_url == "https://dns.google/resolve?name=example.dev&type=NS"
    assert result["signals"]["ssl_reachable"] is tls
    assert (result["verdict"], result["confidence"]) == (verdict, confidence)


def test_subdomains_returns_json_error_when_crtsh_fails(monkeypatch):
    fake_urlopen = MagicMock(side_effect=FakeHTTPError(502))
    monkeypatch.setattr(domain_intel.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(domain_intel.time, "sleep", lambda seconds: None)

    result = domain_intel.subdomains("example.com")

    assert fake_urlopen.call_count == 2
    assert result["domain"] == "example.com"
    assert "crt.sh query failed" in result["error"]
    assert "hint" in result


def test_cli_prints_json_on_unexpected_lookup_error(monkeypatch, capsys):
    monkeypatch.setitem(domain_intel.COMMAND_MAP, "whois", MagicMock(side_effect=TimeoutError("timeout")))
    monkeypatch.setattr(sys, "argv", ["domain_intel.py", "whois", "example.dev"])
    domain_intel.main()
    output = capsys.readouterr()
    assert json.loads(output.out) == {"domain": "example.dev", "error": "TimeoutError: timeout"}
    assert output.err == ""


def test_dns_records_returns_empty_lists_when_lookups_fail(monkeypatch, doh_open):
    def fake_getaddrinfo(*args, **kwargs):
        raise OSError("no record")

    monkeypatch.setattr(domain_intel.socket, "getaddrinfo", fake_getaddrinfo)
    doh_open.side_effect = OSError("doh unavailable")

    result = domain_intel.dns_records("example.com")

    assert result["domain"] == "example.com"
    assert result["doh_failed"] == ["MX", "NS", "TXT", "CNAME"]
    assert result["records"] == {
        "A": [],
        "AAAA": [],
        "MX": [],
        "NS": [],
        "TXT": [],
        "CNAME": [],
    }


def test_bulk_check_limits_domains_to_first_twenty(monkeypatch):
    seen = []

    def fake_ssl(domain):
        seen.append(domain)
        return {"host": domain}

    monkeypatch.setitem(domain_intel.COMMAND_MAP, "ssl", fake_ssl)

    domains = [f"example{i}.com" for i in range(25)]
    result = domain_intel.bulk_check(domains, checks=["ssl"], max_workers=2)

    assert result["total"] == 20
    assert sorted(seen) == sorted(domains[:20])


def test_dns_records_trims_trailing_dots_from_doh_answers(monkeypatch, doh_open):
    def fake_getaddrinfo(*args, **kwargs):
        if args[2] == domain_intel.socket.AF_INET:
            return [(None, None, None, None, ("93.184.216.34", 0))]
        raise OSError("no ipv6")

    monkeypatch.setattr(domain_intel.socket, "getaddrinfo", fake_getaddrinfo)
    doh_open.return_value = FakeResponse({"Status": 0, "Answer": [{"data": "ns1.example.com."}]})

    result = domain_intel.dns_records("example.com", types=["A", "NS"])

    assert result["records"]["A"] == ["93.184.216.34"]
    assert result["records"]["NS"] == ["ns1.example.com"]


@pytest.mark.parametrize("no_doh", [False, True])
def test_bulk_resolver_policy_applies_to_both_checks(monkeypatch, doh_open, no_doh):
    monkeypatch.setenv("DOMAIN_INTEL_DOH_URL", "https://resolver.test:8443/private?key=secret")
    monkeypatch.setattr(domain_intel.socket, "getaddrinfo", lambda *a: [])
    monkeypatch.setattr(domain_intel.socket, "create_connection", MagicMock(side_effect=OSError))
    monkeypatch.setattr(domain_intel, "rdap_lookup", lambda d: {"registered": True})
    doh_open.return_value = FakeResponse({"Status": 0, "Answer": [{"data": "answer."}]})

    result = domain_intel.bulk_check(["example.test"], ["dns", "available"], no_doh=no_doh)
    entry = result["results"][0]
    assert "secret" not in json.dumps(result)
    for check in ("dns", "available"):
        assert entry[check]["resolver"] == ("system" if no_doh else "resolver.test")
    if no_doh:
        doh_open.assert_not_called()
        assert entry["dns"]["skipped"] == ["MX", "NS", "TXT", "CNAME"]
        assert entry["available"]["skipped"] == ["NS"]
        return

    assert entry["available"]["signals"]["dns_ns"] == ["answer."]
    assert entry["dns"]["records"]["NS"] == ["answer"]
    assert doh_open.call_count == 5
    for call, qtype in zip(doh_open.call_args_list, ["MX", "NS", "TXT", "CNAME", "NS"]):
        req = call.args[0]
        url = urlsplit(req.full_url)
        assert (url.scheme, url.netloc, url.path) == ("https", "resolver.test:8443", "/private")
        assert parse_qs(url.query) == {"key": ["secret"], "name": ["example.test"], "type": [qtype]}
        assert req.get_header("Accept") == "application/dns-json"


@pytest.mark.parametrize("url", [
    "", "http://resolver.test", "https://user:secret@resolver.test",
    "https://resolver.test:secret", "https://resolver.test?name=secret",
    "https://resolver.test#secret", "https://[secret",
])
def test_invalid_resolver_fails_before_lookup(monkeypatch, doh_open, url):
    monkeypatch.setenv("DOMAIN_INTEL_DOH_URL", url)
    system = MagicMock()
    monkeypatch.setattr(domain_intel.socket, "getaddrinfo", system)
    for lookup in (domain_intel.dns_records, domain_intel.check_available):
        with pytest.raises(ValueError, match="DOMAIN_INTEL_DOH_URL") as exc:
            lookup("example.test")
        assert "secret" not in str(exc.value)
    system.assert_not_called()
    doh_open.assert_not_called()


def test_failed_resolver_does_not_fall_back(monkeypatch, doh_open):
    monkeypatch.setenv("DOMAIN_INTEL_DOH_URL", "https://resolver.test/secret")
    doh_open.side_effect = [OSError("secret"), FakeResponse({"Status": 2}), FakeResponse({"Status": 3})]
    result = domain_intel.dns_records("example.test", ["TXT", "NS", "MX"])
    assert result["resolver"] == "resolver.test"
    assert result["doh_failed"] == ["TXT", "NS"]
    assert "secret" not in json.dumps(result)
    assert doh_open.call_count == 3
    assert all(urlsplit(c.args[0].full_url).hostname == "resolver.test" for c in doh_open.call_args_list)


@pytest.mark.parametrize("args", [
    ["dns", "localhost", "--no-doh"],
    ["bulk", "--no-doh", "localhost", "--checks", "dns"],
])
def test_system_only_cli_from_unrelated_directory(tmp_path, args):
    run = subprocess.run(
        [sys.executable, domain_intel.__file__, *args], cwd=tmp_path,
        env={**os.environ, "DOMAIN_INTEL_DOH_URL": "invalid"},
        capture_output=True, text=True, timeout=10, check=True,
    )
    result = json.loads(run.stdout)
    if args[0] == "bulk":
        assert result["total"] == 1
        result = result["results"][0]["dns"]
    assert result["resolver"] == "system"
    assert result["records"]["A"] or result["records"]["AAAA"]
    assert result["skipped"] == ["MX", "NS", "TXT", "CNAME"]


def test_resolver_redirect_is_not_followed(monkeypatch):
    monkeypatch.setenv("DOMAIN_INTEL_DOH_URL", "https://resolver.test/query")
    redirect = MagicMock(code=302, msg="Found", headers={"Location": "https://other.test/query"})
    send = MagicMock(side_effect=[redirect, OSError("unexpected second request")])
    monkeypatch.setattr(domain_intel.urllib.request.HTTPSHandler, "https_open", send)

    result = domain_intel.dns_records("example.test", ["NS"])

    assert result["doh_failed"] == ["NS"]
    send.assert_called_once()
