#!/usr/bin/env python3
"""
Domain Intelligence -- Passive OSINT via Python stdlib.

Usage:
    python domain_intel.py subdomains example.com
    python domain_intel.py ssl example.com
    python domain_intel.py whois example.com
    python domain_intel.py dns example.com
    python domain_intel.py available example.com
    python domain_intel.py bulk example.com github.com google.com --checks ssl,dns

All output is structured JSON. No dependencies beyond Python stdlib.
Works on Linux, macOS, and Windows.
"""

import json
import re
import socket
import ssl
import sys
import time
import urllib.error
import urllib.request
import urllib.parse
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
from http.client import HTTPException


# --- Subdomain Discovery (crt.sh) -----------------------------------------

def subdomains(domain, include_expired=False, limit=200):
    """Find subdomains via Certificate Transparency logs."""
    url = f"https://crt.sh/?q=%25.{urllib.parse.quote(domain)}&output=json"
    req = urllib.request.Request(url, headers={
        "User-Agent": "domain-intel-skill/1.0", "Accept": "application/json",
    })
    entries, last_error = None, None
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                entries = json.loads(r.read().decode())
            break
        except Exception as e:
            last_error = e
            if attempt == 0:
                time.sleep(3)
    if entries is None:
        return {
            "domain": domain,
            "error": f"crt.sh query failed: {last_error}",
            "hint": "crt.sh is often overloaded (HTTP 502/503 or timeouts); retry in a minute.",
        }

    seen, results = set(), []
    now = datetime.now(timezone.utc)
    for e in entries:
        not_after = e.get("not_after", "")
        if not include_expired and not_after:
            try:
                dt = datetime.strptime(not_after[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
                if dt <= now:
                    continue
            except ValueError:
                pass
        for name in e.get("name_value", "").splitlines():
            name = name.strip().lower()
            if name and name not in seen:
                seen.add(name)
                results.append({
                    "subdomain": name,
                    "issuer": e.get("issuer_name", ""),
                    "not_after": not_after,
                })

    results.sort(key=lambda r: (r["subdomain"].startswith("*"), r["subdomain"]))
    return {"domain": domain, "count": min(len(results), limit), "subdomains": results[:limit]}


# --- SSL Certificate Inspection -------------------------------------------

def check_ssl(host, port=443, timeout=10):
    """Inspect the TLS certificate of a host."""
    def flat(rdns):
        r = {}
        for rdn in rdns:
            for item in rdn:
                if isinstance(item, (list, tuple)) and len(item) == 2:
                    r[item[0]] = item[1]
        return r

    def parse_date(s):
        for fmt in ("%b %d %H:%M:%S %Y %Z", "%b  %d %H:%M:%S %Y %Z"):
            try:
                return datetime.strptime(s, fmt).replace(tzinfo=timezone.utc)
            except ValueError:
                pass
        return None

    warning = None
    try:
        ctx = ssl.create_default_context()
        with socket.create_connection((host, port), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as s:
                cert, cipher, proto = s.getpeercert(), s.cipher(), s.version()
    except ssl.SSLCertVerificationError as e:
        warning = str(e)
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with socket.create_connection((host, port), timeout=timeout) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as s:
                cert, cipher, proto = s.getpeercert(), s.cipher(), s.version()

    not_after = parse_date(cert.get("notAfter", ""))
    now = datetime.now(timezone.utc)
    days = (not_after - now).days if not_after else None
    is_expired = days is not None and days < 0

    if is_expired:
        status = f"EXPIRED ({abs(days)} days ago)"
    elif days is not None and days <= 14:
        status = f"CRITICAL -- {days} day(s) left"
    elif days is not None and days <= 30:
        status = f"WARNING -- {days} day(s) left"
    else:
        status = f"OK -- {days} day(s) remaining" if days is not None else "unknown"

    return {
        "host": host, "port": port,
        "subject": flat(cert.get("subject", [])),
        "issuer": flat(cert.get("issuer", [])),
        "subject_alt_names": [f"{t}:{v}" for t, v in cert.get("subjectAltName", [])],
        "not_before": parse_date(cert.get("notBefore", "")).isoformat() if parse_date(cert.get("notBefore", "")) else "",
        "not_after": not_after.isoformat() if not_after else "",
        "days_remaining": days, "is_expired": is_expired, "expiry_status": status,
        "tls_version": proto,
        "cipher_suite": cipher[0] if cipher else None,
        "serial_number": cert.get("serialNumber", ""),
        "verification_warning": warning,
    }


# --- WHOIS Lookup ---------------------------------------------------------

WHOIS_SERVERS = {
    "com": "whois.verisign-grs.com", "net": "whois.verisign-grs.com",
    "org": "whois.pir.org", "io": "whois.nic.io", "co": "whois.nic.co",
    "ai": "whois.nic.ai", "dev": "whois.nic.google", "app": "whois.nic.google",
    "tech": "whois.nic.tech", "shop": "whois.nic.shop", "store": "whois.nic.store",
    "online": "whois.nic.online", "site": "whois.nic.site", "cloud": "whois.nic.cloud",
    "digital": "whois.nic.digital", "media": "whois.nic.media", "blog": "whois.nic.blog",
    "info": "whois.afilias.net", "biz": "whois.biz", "me": "whois.nic.me",
    "tv": "whois.nic.tv", "cc": "whois.nic.cc", "ws": "whois.website.ws",
    "uk": "whois.nic.uk", "co.uk": "whois.nic.uk", "de": "whois.denic.de",
    "nl": "whois.domain-registry.nl", "fr": "whois.nic.fr", "it": "whois.nic.it",
    "es": "whois.nic.es", "pl": "whois.dns.pl", "ru": "whois.tcinet.ru",
    "se": "whois.iis.se", "no": "whois.norid.no", "fi": "whois.fi",
    "ch": "whois.nic.ch", "at": "whois.nic.at", "be": "whois.dns.be",
    "cz": "whois.nic.cz", "br": "whois.registro.br", "ca": "whois.cira.ca",
    "mx": "whois.mx", "au": "whois.auda.org.au", "jp": "whois.jprs.jp",
    "cn": "whois.cnnic.cn", "in": "whois.inregistry.net", "kr": "whois.kr",
    "sg": "whois.sgnic.sg", "hk": "whois.hkirc.hk", "tr": "whois.nic.tr",
    "ae": "whois.aeda.net.ae", "za": "whois.registry.net.za",
    "space": "whois.nic.space", "zone": "whois.nic.zone", "ninja": "whois.nic.ninja",
    "guru": "whois.nic.guru", "rocks": "whois.nic.rocks", "live": "whois.nic.live",
    "game": "whois.nic.game", "games": "whois.nic.games",
}


RDAP_BOOTSTRAP_URL = "https://data.iana.org/rdap/dns.json"
_rdap_cache = {}


def _domain_key(name):
    """Compare registry names in ASCII and reject URLs or invalid labels."""
    if not isinstance(name, str):
        return None
    try:
        ascii_name = name.encode("idna").decode("ascii").lower().rstrip(".")
    except UnicodeError:
        return None
    labels = ascii_name.split(".")
    if len(ascii_name) > 253 or len(labels) < 2 or labels[-1].isdigit():
        return None
    if all(re.fullmatch(r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", label) for label in labels):
        return ascii_name
    return None


def _rdap_base(domain):
    """Return the registry's RDAP base URL for this domain's TLD, from the IANA bootstrap file."""
    if "map" not in _rdap_cache:
        try:
            req = urllib.request.Request(RDAP_BOOTSTRAP_URL, headers={"User-Agent": "domain-intel-skill/1.1"})
            with urllib.request.urlopen(req, timeout=10) as r:
                data = json.loads(r.read().decode())
            services = {}
            for tlds, urls in data["services"]:
                base = next((url for url in urls if url.startswith("https://")), None)
                if base:
                    services.update((t.lower(), base) for t in tlds)
            _rdap_cache["map"] = services
        except (OSError, HTTPException, ValueError, TypeError, KeyError, AttributeError):
            return None
    return _rdap_cache["map"].get(domain.rsplit(".", 1)[-1].lower())


def _objects(items):
    """Ignore malformed optional members without losing a valid domain record."""
    if isinstance(items, list):
        yield from (item for item in items if isinstance(item, dict))


def _rdap_not_found(error):
    """RFC 7480 permits an empty 404. Reject generic proxy error pages."""
    with error:
        if error.code != 404:
            return False
        try:
            body = error.read().strip()
            if not body:
                return True
            detail = json.loads(body)
        except (OSError, HTTPException, ValueError):
            return False
        return isinstance(detail, dict) and detail.get("errorCode") == 404


def rdap_lookup(domain):
    """Query the registry's RDAP server. Returns None when the TLD has no RDAP service or RDAP is unreachable."""
    key = _domain_key(domain)
    if not key:
        return None
    base = _rdap_base(key)
    if not base:
        return None
    url = base.rstrip("/") + "/domain/" + key
    req = urllib.request.Request(url, headers={
        "User-Agent": "domain-intel-skill/1.1", "Accept": "application/rdap+json",
    })
    result = {"domain": domain, "source": "rdap", "rdap_server": base}
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            data = json.load(r)
    except urllib.error.HTTPError as error:
        return dict(result, registered=False) if _rdap_not_found(error) else None
    except (OSError, HTTPException, ValueError):
        return None

    if not isinstance(data, dict) or data.get("objectClassName") != "domain" or "errorCode" in data:
        return None
    name = data.get("ldhName") or data.get("unicodeName")
    if _domain_key(name) != key:
        return None

    result["registered"] = True
    for ent in _objects(data.get("entities")):
        roles, card = ent.get("roles"), ent.get("vcardArray")
        if not isinstance(roles, list) or "registrar" not in roles:
            continue
        if not isinstance(card, list) or len(card) < 2 or not isinstance(card[1], list):
            continue
        for item in card[1]:
            if isinstance(item, list) and len(item) >= 4 and item[0] == "fn" and isinstance(item[3], str):
                result["registrar"] = item[3]
    events = {e["eventAction"]: e["eventDate"] for e in _objects(data.get("events"))
              if isinstance(e.get("eventAction"), str) and isinstance(e.get("eventDate"), str)}
    for field, action in (("creation_date", "registration"), ("expiration_date", "expiration"),
                          ("updated_date", "last changed")):
        if events.get(action):
            result[field] = events[action]
    ns = [n["ldhName"].lower() for n in _objects(data.get("nameservers"))
          if isinstance(n.get("ldhName"), str) and n["ldhName"]]
    if ns:
        result["name_servers"] = ns
    if isinstance(data.get("status"), list) and data["status"]:
        result["status"] = data["status"]
    dnssec = data.get("secureDNS")
    if isinstance(dnssec, dict) and isinstance(dnssec.get("delegationSigned"), bool):
        result["dnssec"] = "signed" if dnssec["delegationSigned"] else "unsigned"
    if "expiration_date" in result:
        try:
            dt = datetime.fromisoformat(result["expiration_date"].replace("Z", "+00:00"))
            if dt.tzinfo is None:
                return result
            days = (dt - datetime.now(timezone.utc)).days
            result["expiration_days_remaining"] = days
            result["is_expired"] = days < 0
        except ValueError:
            pass
    return result


def _whois_server(domain):
    parts = domain.lower().split(".")
    return WHOIS_SERVERS.get(".".join(parts[-2:])) or WHOIS_SERVERS.get(parts[-1])


def whois_lookup(domain):
    """Registration info: RDAP first (the registries' current protocol), WHOIS port 43 as fallback."""
    key = _domain_key(domain)
    if not key:
        return {"domain": domain, "error": "Expected a domain name such as example.com"}
    rdap = rdap_lookup(key)
    if rdap is not None:
        return dict(rdap, domain=domain)

    parts = key.split(".")
    server = _whois_server(key)
    if not server:
        return {"error": f"No RDAP or WHOIS server known for .{parts[-1]}"}

    try:
        with socket.create_connection((server, 43), timeout=10) as s:
            s.sendall((key + "\r\n").encode())
            chunks = []
            while True:
                c = s.recv(4096)
                if not c:
                    break
                chunks.append(c)
            raw = b"".join(chunks).decode("utf-8", errors="replace")
    except Exception as e:
        return {"error": str(e)}

    patterns = {
        "registrar": r"(?:Registrar|registrar):\s*(.+)",
        "creation_date": r"(?:Creation Date|Created|created):\s*(.+)",
        "expiration_date": r"(?:Registry Expiry Date|Expiration Date|Expiry Date):\s*(.+)",
        "updated_date": r"(?:Updated Date|Last Modified):\s*(.+)",
        "name_servers": r"(?:Name Server|nserver):\s*(.+)",
        "status": r"(?:Domain Status|status):\s*(.+)",
        "dnssec": r"DNSSEC:\s*(.+)",
    }
    result = {"domain": domain, "source": "whois", "whois_server": server}
    for key, pat in patterns.items():
        matches = re.findall(pat, raw, re.IGNORECASE)
        if matches:
            if key in {"name_servers", "status"}:
                result[key] = list(dict.fromkeys(m.strip().lower() for m in matches))
            else:
                result[key] = matches[0].strip()

    for field in ("creation_date", "expiration_date", "updated_date"):
        if field in result:
            for fmt in ("%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%SZ", "%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
                try:
                    dt = datetime.strptime(result[field][:19], fmt).replace(tzinfo=timezone.utc)
                    result[field] = dt.isoformat()
                    if field == "expiration_date":
                        days = (dt - datetime.now(timezone.utc)).days
                        result["expiration_days_remaining"] = days
                        result["is_expired"] = days < 0
                    break
                except ValueError:
                    pass
    return result


# --- DNS Records ----------------------------------------------------------

def dns_records(domain, types=None):
    """Resolve DNS records using system DNS + Google DoH."""
    if not types:
        types = ["A", "AAAA", "MX", "NS", "TXT", "CNAME"]
    records = {}

    for qtype in types:
        if qtype == "A":
            try:
                records["A"] = list(dict.fromkeys(
                    i[4][0] for i in socket.getaddrinfo(domain, None, socket.AF_INET)
                ))
            except Exception:
                records["A"] = []
        elif qtype == "AAAA":
            try:
                records["AAAA"] = list(dict.fromkeys(
                    i[4][0] for i in socket.getaddrinfo(domain, None, socket.AF_INET6)
                ))
            except Exception:
                records["AAAA"] = []
        else:
            url = f"https://dns.google/resolve?name={urllib.parse.quote(domain)}&type={qtype}"
            try:
                req = urllib.request.Request(url, headers={"User-Agent": "domain-intel-skill/1.0"})
                with urllib.request.urlopen(req, timeout=10) as r:
                    data = json.loads(r.read())
                records[qtype] = [
                    a.get("data", "").strip().rstrip(".")
                    for a in data.get("Answer", []) if a.get("data")
                ]
            except Exception:
                records[qtype] = []

    return {"domain": domain, "records": records}


# --- Domain Availability Check --------------------------------------------

def check_available(domain):
    """Estimate availability from DNS, TLS and registration data."""
    original = domain
    domain = _domain_key(domain)
    if not domain:
        return {"domain": original, "error": "Expected a domain name such as example.com"}
    signals = {}

    # DNS
    try:
        a = [i[4][0] for i in socket.getaddrinfo(domain, None, socket.AF_INET)]
    except Exception:
        a = []

    try:
        ns_url = f"https://dns.google/resolve?name={urllib.parse.quote(domain)}&type=NS"
        req = urllib.request.Request(ns_url, headers={"User-Agent": "domain-intel-skill/1.0"})
        with urllib.request.urlopen(req, timeout=10) as r:
            ns = [x.get("data", "") for x in json.loads(r.read()).get("Answer", [])]
    except Exception:
        ns = []

    signals["dns_a"] = a
    signals["dns_ns"] = ns
    dns_exists = bool(a or ns)

    # SSL
    ssl_up = False
    try:
        ctx = ssl.create_default_context()
        ctx.check_hostname = False
        ctx.verify_mode = ssl.CERT_NONE
        with socket.create_connection((domain, 443), timeout=3) as s:
            with ctx.wrap_socket(s, server_hostname=domain):
                ssl_up = True
    except Exception:
        pass
    signals["ssl_reachable"] = ssl_up

    # Registration: RDAP first, then WHOIS (quick check)
    whois_avail = None
    whois_note = ""
    rdap = rdap_lookup(domain)
    server = None if rdap is not None else _whois_server(domain)
    if rdap is not None:
        whois_avail = not rdap["registered"]
        whois_note = "RDAP: not found" if whois_avail else "RDAP: registered"
    elif server:
        try:
            with socket.create_connection((server, 43), timeout=10) as s:
                s.sendall((domain + "\r\n").encode())
                raw = b""
                while True:
                    c = s.recv(4096)
                    if not c:
                        break
                    raw += c
                raw = raw.decode("utf-8", errors="replace").lower()
            if any(p in raw for p in ["no match", "not found", "no data found", "status: free"]):
                whois_avail = True
                whois_note = "WHOIS: not found"
            elif "registrar:" in raw or "creation date:" in raw:
                whois_avail = False
                whois_note = "WHOIS: registered"
            else:
                whois_note = "WHOIS: inconclusive"
        except Exception as e:
            whois_note = f"WHOIS error: {e}"

    signals["whois_available"] = whois_avail
    signals["whois_note"] = whois_note

    if dns_exists or ssl_up or whois_avail is False:
        verdict, conf = "REGISTERED / IN USE", "high"
    elif whois_avail is True:
        verdict, conf = "LIKELY AVAILABLE", "high"
    else:
        verdict, conf = "UNCERTAIN", "low"

    return {"domain": original, "verdict": verdict, "confidence": conf, "signals": signals}


# --- Bulk Analysis --------------------------------------------------------

COMMAND_MAP = {
    "subdomains": subdomains,
    "ssl": check_ssl,
    "whois": whois_lookup,
    "dns": dns_records,
    "available": check_available,
}


def bulk_check(domains, checks=None, max_workers=5):
    """Run multiple checks across multiple domains in parallel."""
    if not checks:
        checks = ["ssl", "whois", "dns"]

    def run_one(d):
        entry = {"domain": d}
        for check in checks:
            fn = COMMAND_MAP.get(check)
            if fn:
                try:
                    entry[check] = fn(d)
                except Exception as e:
                    entry[check] = {"error": str(e)}
        return entry

    results = []
    with ThreadPoolExecutor(max_workers=min(max_workers, 10)) as ex:
        futures = {ex.submit(run_one, d): d for d in domains[:20]}
        for f in as_completed(futures):
            results.append(f.result())

    return {"total": len(results), "checks": checks, "results": results}


# --- CLI Entry Point ------------------------------------------------------

def main():
    if len(sys.argv) < 3:
        print(__doc__)
        sys.exit(1)

    command = sys.argv[1].lower()
    args = sys.argv[2:]

    if command == "bulk":
        # Parse --checks flag
        checks = None
        domains = []
        i = 0
        while i < len(args):
            if args[i] == "--checks" and i + 1 < len(args):
                checks = [c.strip() for c in args[i + 1].split(",")]
                i += 2
            else:
                domains.append(args[i])
                i += 1
        result = bulk_check(domains, checks)
    elif command in COMMAND_MAP:
        try:
            result = COMMAND_MAP[command](args[0])
        except Exception as e:
            result = {"domain": args[0], "error": f"{type(e).__name__}: {e}"}
    else:
        print(f"Unknown command: {command}")
        print(f"Available: {', '.join(COMMAND_MAP.keys())}, bulk")
        sys.exit(1)

    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
