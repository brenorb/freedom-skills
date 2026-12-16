---
name: domain-intel
description: Passive domain reconnaissance using Python stdlib. Subdomain discovery, SSL certificate inspection, RDAP/WHOIS registration lookups, DNS records, domain availability checks, and bulk multi-domain analysis. No API keys required.
metadata:
  version: "0.3.0"
---

# Domain Intelligence -- Passive OSINT

Passive domain reconnaissance using only Python stdlib.
**Zero dependencies. Zero API keys. Works on Linux, macOS, and Windows.**

## Helper script

This skill includes `scripts/domain_intel.py` -- a complete CLI tool for all domain intelligence operations.

```bash
# Subdomain discovery via Certificate Transparency logs
python3 SKILL_DIR/scripts/domain_intel.py subdomains example.com

# SSL certificate inspection (expiry, cipher, SANs, issuer)
python3 SKILL_DIR/scripts/domain_intel.py ssl example.com

# Registration lookup: RDAP first, WHOIS port 43 fallback (registrar, dates, name servers)
python3 SKILL_DIR/scripts/domain_intel.py whois example.com

# DNS records (system A/AAAA, Google DoH by default for MX, NS, TXT, CNAME)
python3 SKILL_DIR/scripts/domain_intel.py dns example.com

# Use only the system resolver for DNS
python3 SKILL_DIR/scripts/domain_intel.py dns example.com --no-doh

# Domain availability check (passive: DNS + RDAP/WHOIS + SSL signals)
python3 SKILL_DIR/scripts/domain_intel.py available coolstartup.io

# Bulk analysis -- multiple domains, multiple checks in parallel
python3 SKILL_DIR/scripts/domain_intel.py bulk example.com github.com google.com
python3 SKILL_DIR/scripts/domain_intel.py bulk example.com github.com --checks ssl,dns
```

`SKILL_DIR` is the directory containing this SKILL.md file. Commands return structured JSON. On Windows, use `py -3` if needed.

## DNS privacy

By default, **Google (`dns.google`) receives the domain name** for MX, NS, TXT and CNAME
queries in `dns` and the NS query in `available`. The same rules apply inside `bulk`.
The operating system resolves A and AAAA addresses. Tell the user which resolver was
selected when reporting results.

- To change the provider, set `DOMAIN_INTEL_DOH_URL` to a trusted HTTPS endpoint that
  supports JSON GET requests with `name`, `type` and `Accept: application/dns-json`.
  A wire-format-only DoH service will not work. Use the final URL, as redirects are blocked.
- For system DNS only, add `--no-doh` to `dns`, `available` or `bulk`. This overrides the
  environment variable. The system resolver may itself use a third-party service.
  Other checks still run, including TLS and RDAP/WHOIS for `available`.
- Read `resolver` in each result for the selected DoH hostname or `system`.
  `skipped` lists record types omitted by choice. `doh_failed` lists failed queries.
  Treat either as missing evidence even when the record list is empty. An invalid
  endpoint produces an error. Failures never switch to another DoH provider.

For example, replace this placeholder with your resolver's JSON endpoint.

```bash
export DOMAIN_INTEL_DOH_URL="https://resolver.example/dns-query"
python3 SKILL_DIR/scripts/domain_intel.py dns example.com
```

In PowerShell, set `$env:DOMAIN_INTEL_DOH_URL = "https://resolver.example/dns-query"` instead.

## Available commands

| Command | What it does | Data source |
|---------|-------------|-------------|
| `subdomains` | Find subdomains from certificate logs | crt.sh (HTTPS) |
| `ssl` | Inspect TLS certificate details | Direct TCP:443 to target |
| `whois` | Registration info, registrar, dates | Registry RDAP (HTTPS), WHOIS (TCP:43) fallback |
| `dns` | A, AAAA, MX, NS, TXT, CNAME records | System DNS + configurable DoH |
| `available` | Check if domain is registered | DNS + RDAP/WHOIS + SSL signals |
| `bulk` | Run multiple checks on multiple domains | All of the above |

## When to use this skill or your agent's built-in tools

| Task | Tool |
|------|------|
| Read a website's content | Your agent's page fetch tool |
| Research a company or a site's reputation | Your agent's web search |
| Check HTTP reachability | Your shell with `curl -I` |
| Look up DNS, certificate details, registration or availability | This skill |

## Platform compatibility

Pure Python stdlib (`socket`, `ssl`, `urllib`, `json`, `concurrent.futures`).
Requires Python 3.7 or later on Linux, macOS or Windows.

- **crt.sh queries** use HTTPS (port 443) -- works behind most firewalls
- **RDAP queries** use HTTPS to the registry listed in IANA's bootstrap file -- works behind most firewalls
- **WHOIS queries** use TCP port 43 when RDAP is unavailable or returns an unusable response. Some networks block this port.
- **SSL checks** connect to the target on port 443 -- the only "active" operation

## Data sources

Registration and certificate log queries use public services. Both `ssl` and `available` make a direct TLS connection to the requested host.

- **crt.sh** -- Certificate Transparency logs (subdomain discovery, HTTPS only)
- **RDAP** -- the registry's own RDAP server, found through IANA's bootstrap file (`data.iana.org/rdap/dns.json`); covers all gTLDs and many ccTLDs. Many gTLD registries have retired port-43 WHOIS, so RDAP is tried first
- **WHOIS servers** -- Direct TCP to a known registry server when RDAP cannot answer
- **DNS-over-HTTPS** -- defaults to Google (`dns.google`). See [DNS privacy](#dns-privacy) to change or disable it.
- **System DNS** -- A/AAAA record resolution

## Notes

- Pass the registrable domain to `whois` and `available` (e.g. `example.com`). Omit the URL scheme, path and subdomains.
- Successful `whois` responses identify the source as `rdap` or `whois`. A negative RDAP answer means the registry found no matching record.
- Some WHOIS servers redact registrant info (GDPR) -- mention this to the user
- crt.sh can be slow for very popular domains (thousands of certs) and is often overloaded; the script retries once and returns `{"error", "hint"}` JSON instead of crashing -- retry later rather than guessing
- `available` prioritizes DNS, TLS or registration evidence of use. Without those signals it reports `LIKELY AVAILABLE` only after a negative registration answer, otherwise `UNCERTAIN`. Confirm availability with a registrar before making a purchase.

---

*Contributed by [@FurkanL0](https://github.com/FurkanL0)*
