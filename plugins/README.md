# Freedom Skills plugins

These are packaged agent plugins, separate from the standalone skills catalog.
Review a plugin and its prerequisites before installing it.

## Nostr VPN

This package is based on the [official Nostr VPN plugin v0.1.1](https://github.com/mmalmi/nostr-vpn/tree/2f69df0c55151d9dbb689eeefc11e37fd701e654/plugins/nostr-vpn)
by Sirius Business Ltd. The original MIT license, manifests, and icon are retained.
Freedom Skills adds its marketplace listings and skill metadata, checks headless
support against the installed CLI, and makes approval boundaries explicit.
The [upstream README](nostr-vpn/README.md) documents the original marketplace and
other supported clients.

From a checkout containing this package:

| Client | Local installation |
| --- | --- |
| Codex | `codex plugin marketplace add .` then `codex plugin add nostr-vpn@freedom-skills-plugins` |
| Claude Code | `claude --plugin-dir ./plugins/nostr-vpn` for one session, or add the repository marketplace and install `nostr-vpn@freedom-skills-plugins` |
| Hermes | `hermes plugins install ./plugins/nostr-vpn --no-enable`; review before enabling |

Install `nvpn` separately on a host you control. Installing the plugin does not
start a tunnel, change routes, or grant privileges. A VPN session requires host
networking permissions and administrator approval for device enrollment.
