# Sources

- [Simplex 0.4.1](https://github.com/BlockstreamResearch/smplx/releases/tag/v0.4.1)
  at `1b13e1e65dcb43ecbff7840dc54b6383474c0976`, with `smplx-std` 0.4.1 and
  SimplicityHL 0.10.0. See the [SDK changes](https://github.com/BlockstreamResearch/smplx/blob/v0.4.1/CHANGELOG.md#041)
  and [CLI version check](https://github.com/BlockstreamResearch/smplx/blob/v0.4.1/crates/test/src/context/core.rs#L609-L626).
- The [packaging workflow](https://github.com/BlockstreamResearch/smplx/blob/v0.4.1/.github/workflows/release.yml#L89-L126)
  selects the Bitcoin indexer at a33e97e1a1fc63fa9c20a116bb92579bbf43b254.

## Earlier sources

- [Simplex 0.4.0 Bitcoin examples](https://github.com/BlockstreamResearch/smplx/tree/v0.4.0/examples/bitcoin) and [Bitcoin test fixtures](https://github.com/BlockstreamResearch/smplx/tree/v0.4.0/fixtures/bitcoin/tests)

Docs read on 2026-10-01, Simplex and standard library sources on 2026-12-01; these URLs record provenance, not a requirement to browse during an offline task.

- https://docs.simplicity-lang.org/ and https://docs.simplicity-lang.org/llms-full.txt
- https://docs.simplicity-lang.org/simplicityhl-reference/match_expression/
- https://docs.simplicity-lang.org/simplicityhl-reference/builtin/
- https://docs.simplicity-lang.org/documentation/timelocks/
- https://docs.simplicity-lang.org/documentation/simplex/
- https://docs.simplicity-lang.org/documentation/witness-format/
- https://github.com/BlockstreamResearch/smplx at `64f5fe738ae5b61de667d2ed8fb946c4812789fc` (tag `v0.3.0`)
- Simplex 0.4.0 [release](https://github.com/BlockstreamResearch/smplx/releases/tag/v0.4.0) and [Elements examples](https://github.com/BlockstreamResearch/smplx/tree/v0.4.0/examples/elements/tests) for the target, wallet and testing APIs
- Standard library https://github.com/BlockstreamResearch/simplicityhl-std at `b04a022420d81f094f49bbb8439b4e4eb679f6b7` (tag `v0.2.0`), used for the install and import instructions only
- SimplicityHL 0.9.0, the compiler library in that release: https://crates.io/crates/simplicityhl/0.9.0

Build behavior, jet names and signatures, the fixture, the module rules, the fuzz interface and the regtest sample were run by 2026-12-01 with Simplex 0.3.0 built from that commit and `smplx-std` 0.3.0.

The docs' examples and README contain older conventions. The CLI source defines `Simplex.toml`; relative-lock guidance is taken from the timelock page's current-input workaround, rather than older examples using deprecated jets. The actual executable and independent execution tests are the final checks of version-specific behavior.

Skill package imported from https://github.com/brenorb/smp-skills/tree/95721205fae96605fd732a66f50822ee8c4b31e5/skills/simplicityhl-simplex on 2026-12-02.
