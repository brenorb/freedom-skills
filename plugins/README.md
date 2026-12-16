# Freedom Skills plugins

A skill teaches an agent how to perform a task. A plugin bundles one or more
skills with the files an agent needs to discover and install them. Some plugins
also provide tools or hooks.

## Nostr VPN

Nostr VPN connects your devices over a private network without a VPN provider
account. For example, you can ask your agent to help your laptop join the
network and check whether it can reach a dashboard on your home server.
An administrator approves each new device.

This plugin includes one [skill](nostr-vpn/skills/nostr-vpn/SKILL.md) and the
files that let Codex, Claude Code, and Hermes install it. The agent uses the
separately installed `nvpn` command to request access, review a device, and
check the connection. The plugin adds no hooks or MCP server.

### Installation

From a checkout containing this package:

| Client | Local installation |
| --- | --- |
| Codex | `codex plugin marketplace add .` then `codex plugin add nostr-vpn@freedom-skills-plugins` |
| Claude Code | `claude --plugin-dir ./plugins/nostr-vpn` for one session, or add the repository marketplace and install `nostr-vpn@freedom-skills-plugins` |
| Hermes | `hermes plugins install ./plugins/nostr-vpn --no-enable`; review before enabling |

Install `nvpn` separately on a host you control. Installing the plugin does not
start a tunnel, change routes, or grant privileges. A VPN session requires host
networking permissions and administrator approval for device enrollment.

### Source

Sirius Business Ltd maintains the [official plugin](https://github.com/mmalmi/nostr-vpn/tree/master/plugins/nostr-vpn).
Freedom Skills v0.1.2 adapts [upstream v0.1.1](https://github.com/mmalmi/nostr-vpn/tree/2f69df0c55151d9dbb689eeefc11e37fd701e654/plugins/nostr-vpn)
with Freedom Skills marketplace listings, CLI capability checks, and explicit
approval steps. The original MIT license and icon are included.
