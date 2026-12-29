# Key Redactor for Oh My Pi

From the repository root, load the [native extension](https://github.com/can1357/oh-my-pi/blob/main/docs/extensions.md) for one invocation.

```sh
omp --no-extensions -e "$PWD/hooks/key-redactor/omp/index.mjs" --no-title --no-session --offline --thinking off
```

Use a configured OpenAI Responses or Anthropic Messages text model with thinking disabled. OMP keeps its own provider, endpoint and authentication. The extension runs in the OMP process and needs the adjacent `../lib/` directory. No proxy, worker or gateway is involved. Check for extension loading errors before entering private text. An extension that did not load cannot protect a request.

`KEY_REDACTOR_MODE` defaults to `watch-only`. To mask public values even during local execution, use this invocation.

```sh
KEY_REDACTOR_MODE=redact omp --no-extensions -e "$PWD/hooks/key-redactor/omp/index.mjs" --no-title --no-session --offline --thinking off
```

| Mode | Provider sees | OMP bash receives |
| --- | --- | --- |
| `watch-only` | Markers | Public values and permanent markers for secrets |
| `redact` | Markers | Markers |
| `filter` | Markers | Restorable originals, including secrets |
| `trusted` | Originals | Originals |

The table applies to recognized values. Set `KEY_REDACTOR_MASK32=1` with `filter` to include unlabelled 32-byte hex. Bash substitutions must be safe shell atoms. An unknown marker, a multi-word recovery phrase requested by Bash in `filter`, or a marker passed to a different tool blocks that call in protected modes. Keep only trusted tools enabled. Bash can still send its inputs over the network.

## Boundaries

- The extension checks text in `before_provider_request`, including system instructions, user input, prior tool arguments, outputs and failures. The in-memory map is replaced on session ID changes and lost on restart. The extension revises the input at `tool_call`, before execution and approval.
- Local history, approval UI, tool events and other extensions can see originals. Use `--no-session` to avoid ordinary session persistence. The extension does not protect messages outside the provider hook, file uploads, auxiliary services or other extensions that change a request later. `--offline` is not a firewall.
- Unsupported request shapes, image blocks, opaque reasoning blocks and unsafe schema literals are withheld. OMP can ignore a thrown handler error, so the hook explicitly replaces the request with an empty object and reports the problem on stderr. The provider can still receive an empty request, including on retry.
- Tested with OMP 18.20.2 and local simulated providers. OpenAI Responses covered Bash and replay. Anthropic Messages covered prompt masking. Hosted accounts, other wire formats and provider-specific reasoning flows are unverified.

From `hooks/key-redactor/`, run `node --test test/omp-native.test.mjs` for unit tests or `node --test test/omp-native.integration.mjs` for the installed OMP client and loopback fixtures.
