from __future__ import annotations

import importlib.util
import json
import sys
from pathlib import Path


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
    def __init__(self, code):
        super().__init__("https://rdap.example/", code, "error", {}, None)


RDAP_BOOTSTRAP = {"services": [[["dev", "app"], ["https://rdap.example/"]]]}

RDAP_DOMAIN = {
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


def test_rdap_404_means_not_registered(monkeypatch):
    fake_rdap(monkeypatch, FakeHTTPError(404))

    result = domain_intel.rdap_lookup("free-name.dev")

    assert result["registered"] is False


def test_rdap_server_error_falls_back_to_whois(monkeypatch):
    fake_rdap(monkeypatch, FakeHTTPError(503))

    assert domain_intel.rdap_lookup("example.dev") is None


def test_subdomains_returns_json_error_when_crtsh_fails(monkeypatch):
    def fake_urlopen(*args, **kwargs):
        raise FakeHTTPError(502)

    monkeypatch.setattr(domain_intel.urllib.request, "urlopen", fake_urlopen)
    monkeypatch.setattr(domain_intel.time, "sleep", lambda seconds: None)

    result = domain_intel.subdomains("example.com")

    assert result["domain"] == "example.com"
    assert "crt.sh query failed" in result["error"]
    assert "hint" in result


def test_dns_records_returns_empty_lists_when_lookups_fail(monkeypatch):
    def fake_getaddrinfo(*args, **kwargs):
        raise OSError("no record")

    def fake_urlopen(*args, **kwargs):
        raise OSError("doh unavailable")

    monkeypatch.setattr(domain_intel.socket, "getaddrinfo", fake_getaddrinfo)
    monkeypatch.setattr(domain_intel.urllib.request, "urlopen", fake_urlopen)

    result = domain_intel.dns_records("example.com")

    assert result["domain"] == "example.com"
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


def test_dns_records_trims_trailing_dots_from_doh_answers(monkeypatch):
    def fake_getaddrinfo(*args, **kwargs):
        if args[2] == domain_intel.socket.AF_INET:
            return [(None, None, None, None, ("93.184.216.34", 0))]
        raise OSError("no ipv6")

    def fake_urlopen(*args, **kwargs):
        return FakeResponse({"Answer": [{"data": "ns1.example.com."}]})

    monkeypatch.setattr(domain_intel.socket, "getaddrinfo", fake_getaddrinfo)
    monkeypatch.setattr(domain_intel.urllib.request, "urlopen", fake_urlopen)

    result = domain_intel.dns_records("example.com", types=["A", "NS"])

    assert result["records"]["A"] == ["93.184.216.34"]
    assert result["records"]["NS"] == ["ns1.example.com"]
