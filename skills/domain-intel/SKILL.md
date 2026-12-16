---
name: domain-intel
description: Passive domain reconnaissance using Python stdlib. Subdomain discovery, SSL certificate inspection, RDAP/WHOIS registration lookups, DNS records, domain availability checks, and bulk multi-domain analysis. No API keys required.
metadata:
  version: "0.2.1"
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

# DNS records (A, AAAA, MX, NS, TXT, CNAME)
python3 SKILL_DIR/scripts/domain_intel.py dns example.com

# Domain availability check (passive: DNS + RDAP/WHOIS + SSL signals)
python3 SKILL_DIR/scripts/domain_intel.py available coolstartup.io

# Bulk analysis -- multiple domains, multiple checks in parallel
python3 SKILL_DIR/scripts/domain_intel.py bulk example.com github.com google.com
python3 SKILL_DIR/scripts/domain_intel.py bulk example.com github.com --checks ssl,dns
```

`SKILL_DIR` is the directory containing this SKILL.md file. All output is structured JSON.

## Available commands

| Command | What it does | Data source |
|---------|-------------|-------------|
| `subdomains` | Find subdomains from certificate logs | crt.sh (HTTPS) |
| `ssl` | Inspect TLS certificate details | Direct TCP:443 to target |
| `whois` | Registration info, registrar, dates | Registry RDAP (HTTPS), WHOIS (TCP:43) fallback |
| `dns` | A, AAAA, MX, NS, TXT, CNAME records | System DNS + Google DoH |
| `available` | Check if domain is registered | DNS + RDAP/WHOIS + SSL signals |
| `bulk` | Run multiple checks on multiple domains | All of the above |

## When to use this vs built-in tools

- **Use this skill** for infrastructure questions: subdomains, SSL certs, WHOIS, DNS records, availability
- **Use `web_search`** for general research about what a domain/company does
- **Use `web_extract`** to get the actual content of a webpage
- **Use `terminal` with `curl -I`** for a simple "is this URL reachable" check

| Task | Better tool | Why |
|------|-------------|-----|
| "What does example.com do?" | `web_extract` | Gets page content, not DNS/WHOIS data |
| "Find info about a company" | `web_search` | General research, not domain-specific |
| "Is this website safe?" | `web_search` | Reputation checks need web context |
| "Check if a URL is reachable" | `terminal` with `curl -I` | Simple HTTP check |
| "Find subdomains of X" | **This skill** | Only passive source for this |
| "When does the SSL cert expire?" | **This skill** | Built-in tools can't inspect TLS |
| "Who registered this domain?" | **This skill** | WHOIS data not in web search |
| "Is coolstartup.io available?" | **This skill** | Passive availability via DNS+WHOIS+SSL |

## Platform compatibility

Pure Python stdlib (`socket`, `ssl`, `urllib`, `json`, `concurrent.futures`).
Works identically on Linux, macOS, and Windows with no dependencies.

- **crt.sh queries** use HTTPS (port 443) -- works behind most firewalls
- **RDAP queries** use HTTPS to the registry listed in IANA's bootstrap file -- works behind most firewalls
- **WHOIS queries** use TCP port 43 when RDAP is unavailable or returns an unusable response. Some networks block this port.
- **DNS queries** use Google DoH (HTTPS) for MX/NS/TXT -- firewall-friendly
- **SSL checks** connect to the target on port 443 -- the only "active" operation

## Data sources

Registration and certificate log queries use public services. Both `ssl` and `available` make a direct TLS connection to the requested host.

- **crt.sh** -- Certificate Transparency logs (subdomain discovery, HTTPS only)
- **RDAP** -- the registry's own RDAP server, found through IANA's bootstrap file (`data.iana.org/rdap/dns.json`); covers all gTLDs and many ccTLDs. Many gTLD registries have retired port-43 WHOIS, so RDAP is tried first
- **WHOIS servers** -- Direct TCP to a known registry server when RDAP cannot answer
- **Google DNS-over-HTTPS** -- MX, NS, TXT, CNAME resolution (firewall-friendly)
- **System DNS** -- A/AAAA record resolution

## Notes

- Pass the registrable domain to `whois` and `available` (e.g. `example.com`). Omit the URL scheme, path and subdomains.
- Successful `whois` responses identify the source as `rdap` or `whois`. A negative RDAP answer means the registry found no matching record.
- Some WHOIS servers redact registrant info (GDPR) -- mention this to the user
- crt.sh can be slow for very popular domains (thousands of certs) and is often overloaded; the script retries once and returns `{"error", "hint"}` JSON instead of crashing -- retry later rather than guessing
- `available` prioritizes DNS, TLS or registration evidence of use. Without those signals it reports `LIKELY AVAILABLE` only after a negative registration answer, otherwise `UNCERTAIN`. Confirm availability with a registrar before making a purchase.

---

*Contributed by [@FurkanL0](https://github.com/FurkanL0)*
