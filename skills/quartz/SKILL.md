---
name: quartz
description: "Building on Quartz, the Kotlin Multiplatform Nostr library (com.vitorpamplona.quartz): NostrClient, fetchAll/fetchAllPages/publishAndConfirm, typed event builders, NostrSigner, NIP-19/NIP-44, NIP-85 assertions, IEventStore conformance, NIP-50 SearchQuery. Use in projects that depend on Quartz."
license: MIT
metadata:
  version: "1.0.0"
  repository: "https://github.com/vitorpamplona/quartz"
  upstream_source: "https://github.com/vitorpamplona/quartz/tree/c630d17b2d006c69def4354485d465bfc5f91b29/quartz/agent-skill/quartz"
---

# Quartz (Nostr for Kotlin Multiplatform)

Quartz is the protocol library behind the Amethyst Nostr client, with Gradle coordinates
`com.vitorpamplona.quartz:quartz`. This skill is for **projects that depend on it**.
The full guides live in the repo:

- [Client guide](https://github.com/vitorpamplona/quartz/blob/c630d17b2d006c69def4354485d465bfc5f91b29/quartz/CLIENT.md) —
  transports, subscriptions, publishing, filters, connection lifecycle.
- [Relay guide](https://github.com/vitorpamplona/quartz/blob/c630d17b2d006c69def4354485d465bfc5f91b29/quartz/RELAY.md) —
  running a relay on Quartz: event stores, policies, NIP-11 limits and documents.
- [Client architecture](https://github.com/vitorpamplona/quartz/blob/c630d17b2d006c69def4354485d465bfc5f91b29/quartz/README.md) —
  how to structure a feed-style app on top of it.
- [One-shot relay operations](https://github.com/vitorpamplona/quartz/blob/c630d17b2d006c69def4354485d465bfc5f91b29/quartz/src/commonMain/kotlin/com/vitorpamplona/quartz/nip01Core/relay/client/accessories/README.md) —
  the catalog of `fetch*`, `count`, publish and negentropy helpers.

Two references beside this file go deeper, read them when the task touches them:

- `references/nip85-trusted-assertions.md` — kind 10040 provider lists and 30382–30385
  assertions: subjects, `providerFor`, rank readings, building and downloading cards.
- `references/search-and-stores.md` — running your own `IEventStore` or search engine: the
  conformance battery, `StoreQueryContext`, the `SearchQuery` grammar, `EventSearchMatcher`,
  which text each kind indexes, `SubjectReferences`.

## Setup

Use the project's pinned Quartz version when available. Review dependency changes before applying them.

```kotlin build.gradle.kts
// commonMain, or a JVM/Android module. Take the latest version from the GitHub releases:
// https://github.com/vitorpamplona/quartz/releases
implementation("com.vitorpamplona.quartz:quartz:<version>")
```

Since 2.19.0, Quartz and its crypto-kmp and libschnorr256k1-kotlin dependencies (and, since
2.19.1, negentropy-kmp) are released on Nostr + Blossom, not Maven Central, so the build needs Magpie's settings plugin, in
`settings.gradle.kts`:

```kotlin settings.gradle.kts
plugins {
    id("com.vitorpamplona.magpie") version "0.2.3"
}

magpie {
    group("com.vitorpamplona.crypto")
    group("com.vitorpamplona.schnorr256k1")
    group("com.vitorpamplona.negentropy")
    group("com.vitorpamplona.quartz")
}
```

Commit the `gradle/magpie.lock` it writes; Gradle has to run on Java 21 or newer.

Targets: Android, JVM, iosArm64, iosSimulatorArm64, macosArm64, linuxX64, js, wasmJs (the web
targets have no SQLite store, `nip01Core.store.sqlite`, and sign with a pure-Kotlin secp256k1 that
is not constant-time; per-target artifacts such as `quartz-jvm` and `quartz-android`
exist for non-KMP builds). Ktor is not a dependency: on JVM and Android, Quartz talks to
relays through OkHttp. JSON is Quartz's own code on every target (Kite plus kotlinx.serialization); there is no Jackson.

## Where things are

Packages are named after the NIP they implement: `nip01Core` (events, filters, relay
client, crypto, signers), `nip19Bech32`, `nip05DnsIdentifiers`, `nip17Dm`, `nip44Encryption`,
`nip57Zaps`, and so on, under `com.vitorpamplona.quartz`. To find a NIP, look for its
`nipNN…` package first; event classes expose `const val KIND` and a `build(...)` template.

## Connect and read

`NostrClient` is transport-agnostic: it needs a `WebsocketBuilder`. On JVM and Android,
use the bundled OkHttp one (add `com.squareup.okhttp3:okhttp` to construct the client);
on other targets, implement the three small interfaces shown in the client guide.

```kotlin
import com.vitorpamplona.quartz.nip01Core.relay.client.NostrClient
import com.vitorpamplona.quartz.nip01Core.relay.client.accessories.fetchAll
import com.vitorpamplona.quartz.nip01Core.relay.client.accessories.fetchFirst
import com.vitorpamplona.quartz.nip01Core.relay.filters.Filter
import com.vitorpamplona.quartz.nip01Core.relay.sockets.okhttp.BasicOkHttpWebSocket
import com.vitorpamplona.quartz.nip01Core.metadata.MetadataEvent
import okhttp3.OkHttpClient

suspend fun read(pubkey: String) {
    val okHttp = OkHttpClient()
    val client = NostrClient(BasicOkHttpWebSocket.Builder { okHttp })

    val notes = client.fetchAll("wss://nos.lol", Filter(kinds = listOf(1), authors = listOf(pubkey), limit = 20))
    val profile = client.fetchFirst("wss://nos.lol", Filter(kinds = listOf(MetadataEvent.KIND), authors = listOf(pubkey)))
    println("${notes.size} notes; has profile: ${profile != null}")

    client.disconnect()
}
```

**Reach for the accessories before writing a REQ loop.** They are extension functions in
`nip01Core.relay.client.accessories` (live flows are in `…client.reqs`), so they don't show
in `NostrClient` completion — import them by name:

| Need | Use |
| --- | --- |
| All events for a filter | `fetchAll(relay, filter)` |
| Every event one relay sends for a filter, as it arrives, until EOSE | `fetchEvents(relay, filters)` (a `Flow<Event>`) or `fetch(relay, filters) { event -> }` (returns the count): not verified, deduped or sorted; a CLOSED throws `SubscriptionClosedException`, an unreachable relay `RelayUnreachableException` |
| First match | `fetchFirst(relay, filter)` |
| More than a relay's per-REQ cap | `fetchAllPages(relay, filters) { event -> }`; only `PagedFetchResult.End.DRAINED` proves there is nothing more |
| Verify/store as events arrive, per-relay results | `fetchAllWithHooks` |
| Many relays at once | `fetchAllPagesFromPool`, `fetchAllPagesFromPoolWithHooks` |
| Live subscription | `subscribeAsFlow(relay, filter)` (a list, for a screen) or `subscribe(relay, filters) { event -> }` (a callback; returns a `DynamicSubscription`), both in `…client.reqs`. Both resume after a reconnect and stay open through a CLOSED, which the client sends again on the next reconnect or AUTH |
| Live tail for a long-running consumer (indexer, mirror) | `subscribeEvents(relay, filters, resume = CaughtUpResume())`, or `subscribeEvents(mapOf(relay to filters, …))` for several: one `Flow<Event>` with backpressure that, after a reconnect, resumes where its `ResumePolicy` says, per relay (by default from the newest event it delivered; read `resumeFrom(relay, filters)` or watch `CaughtUpResume.caughtUpAtFlow(relay)` to persist for restarts), and ends with `SubscriptionClosedException` naming the relay when one closes it. Writing in batches: `subscribeEventBatches(relay, filters, resume, maxBatch = 500)`, a `Flow<List<Event>>` whose resume point counts only processed batches. It resumes by `created_at`: events a relay stores late are not re-sent |
| What a relay refuses | `client.disallowedKinds(relay)` (kinds it said it won't serve: stripped from every REQ sent there) and `client.maxFilters(relay)` (its cap on filters per REQ, stated by the relay or guessed from a refused REQ's size and never under what it served, so possibly under its real cap: past it filters are merged, then dropped). A listener's `forFilters` are the REQ as that relay was sent it, one list per REQ, so leave `disallowedKinds` out when comparing what an EOSE covered |
| NIP-45 count | `count(relay, filter)`, `countMerged(relays, filter)` |
| NIP-77 sync | `negentropySync`, `negentropySyncOrFetch`; with a `targetWindow` and an empty or small local side, pass `localIndex = index.withRelayCount(client, relay)` so windows split on the relay's count too |
| Publish and wait for `OK` | `publishAndConfirm(event, relays)`, `publishAndConfirmDetailed` |
| Publish many events to one relay | `publishStream(relay, events, maxInFlight) { event, ok -> }`; `publishRawStream` for events already held as JSON |
| Keep one relay's socket between bursts | `client.keepConnected(relay)` … `client.releaseConnection(relay)` (counted holds; a member method, not an extension) |

Their waits are **idle windows** (`idleTimeoutMs`) that reset on real progress, never
wall-clock deadlines, and that never count time spent in your own `onEvent` (your
backpressure is not the relay's silence); wrap a call in `withTimeoutOrNull` for a hard bound. Relay URLs are
`NormalizedRelayUrl` (`"wss://…".normalizeRelayUrl()`); most helpers also accept a `String`.
Build them through the normalizer, not the constructor: it repairs the url and interns it, so
every spelling of a relay is one shared instance.

Relay-list parsers (`allWriteRelaysNorm()`, `allReadRelaysNorm()`, `DmRelayListEvent.allRelays()`,
`WelcomeEvent.allRelays()`) return every relay, `localhost` and LAN ones included, because
whether one may be dialed depends on whose data it is. A local relay in the user's OWN list is
theirs to use. One in SOMEONE ELSE's list, hint or Welcome names their machine, so filter with
`relay.isDialableFromOthers()` before dialing it, and pass the same predicate to `HintIndexer`
and `RelayListRecommendationProcessor.reliableRelaySetFor(accept = …)`. It reads the url only:
wire `publicAddressesOnly()` into the OkHttp client that dials others' relays to refuse names
that resolve to private addresses.

Holding hundreds or thousands of relays at once on OkHttp: each open websocket holds one
`Dispatcher` slot and one thread until it closes, so set `maxRequests` above the most sockets held
at once (at the default 64 the rest queue silently). Resolve through `SurgeDns()`, which caches
answers and, through its default `BoundedDns`, asks at most 64 names at once. `quartz/CLIENT.md`,
"Holding many relays at once", has the client.

## Keys, events and publishing

Use disposable keys and an explicitly configured test relay for examples. Do not print or copy private
keys into source, logs, or prompts. Before using a real account to sign or publish, confirm the
identity, content, and destination with the user.

```kotlin
import com.vitorpamplona.quartz.nip01Core.crypto.KeyPair
import com.vitorpamplona.quartz.nip01Core.crypto.verify
import com.vitorpamplona.quartz.nip01Core.relay.client.NostrClient
import com.vitorpamplona.quartz.nip01Core.relay.client.accessories.publishAndConfirm
import com.vitorpamplona.quartz.nip01Core.relay.normalizer.normalizeRelayUrl
import com.vitorpamplona.quartz.nip01Core.signers.NostrSignerInternal
import com.vitorpamplona.quartz.nip10Notes.TextNoteEvent
import com.vitorpamplona.quartz.nip19Bech32.toNpub

suspend fun post(client: NostrClient, testRelay: String) {
    val keys = KeyPair() // random; pass privKey = … to load an existing key
    val signer = NostrSignerInternal(keys)
    println("npub: ${keys.pubKey.toNpub()}")

    val event = signer.sign(TextNoteEvent.build("Hello from Quartz"))
    check(event.verify())

    val accepted = client.publishAndConfirm(event, setOf(testRelay.normalizeRelayUrl()))
    println("accepted by at least one relay: $accepted")
}
```

- Build events with the event class's `build(...)` template, then `signer.sign(template)`.
  Don't assemble tag arrays by hand when a typed builder exists.
- A few kinds must not carry the user's own key, so don't hand their `build(...)` straight to
  the user's signer:
  - **Anonymous zap requests** (NIP-57): sign the template with `ZapRequestEvent.sign(template,
    signer)`, which uses a throwaway key for an anonymous request (`ZapRequestEvent.create`
    does this for you). Signed with the user's key, the `anon` tag hides nothing.
  - **Gift wraps** (NIP-59) and NIP-17 DMs: use `GiftWrapEvent.create(...)`, which signs each
    wrap with a fresh key, or `NIP17Factory` for whole messages. A wrap signed by the user's
    key puts the sender's identity on the outside.
- **Re-publishing a replaceable or addressable event** (a profile, a relay list, your own
  NIP-66 record): stamp it `TimeUtils.nextCreatedAt(previous?.createdAt)`, i.e. now, or one
  second past the version it replaces. A replacement stamped at or before the stored one is
  rejected. A NIP-66 monitor edits its own 30166 with `RelayDiscoveryEvent.edit(relay, current,
  owns) { … }`, which keeps every tag `owns` does not claim (another writer's, or unknown ones).
- **The address an event occupies** (the key supersession compares under, what a NIP-09 `a` tag
  names): `event.addressTagOrNull()` (`kind:pubkey:d`) or `event.addressOrNull()` (`Address`) in
  `nip01Core.core`. Dispatched on the kind, so it works on a plain `Event` too; null for regular
  and ephemeral kinds. `event.supersedes(other)` is the NIP-01 winner rule (newest, then lowest id).
- **What a pointer event is about** (a NIP-32 label's targets, a NIP-85 assertion's `d` subject, a
  Trusted List's members with their scores, a NIP-51 people list's `p`s):
  `SubjectReferences.of(event)` in `nip01Core.hints`, kind-dispatched, values canonical. Mentions
  and threading links are the hint providers' (`linkedPubKeys()`, …), not subjects.
- **The markup of an event's `content`**, as its NIP names it: `ContentFormats.of(event)` (or
  `ContentFormats.of(kind)`) in `kinds` returns `PLAIN_TEXT` (kinds 1, 14, 24, 1111), `MARKDOWN`
  (NIP-23, NIP-34 issues and pull requests, NIP-99, …), `DJOT` (NIP-54 wiki) or `ASCIIDOC`
  (NKBIP-01 sections), and null when the NIP names none. Pick a renderer from it rather than
  guessing from the text. It is the spec's answer: a client that still draws markdown it finds in
  a kind-1 note decides that itself.
- `NostrSigner` is the abstraction to code against (`sign`, `nip44Encrypt` /
  `nip44Decrypt`, `nip04Encrypt` / `nip04Decrypt`, all `suspend`).
  `NostrSignerInternal` holds a local key; remote (NIP-46), local-socket (NIP-5F,
  `NostrSignerSocket`, see `CLIENT.md`) and Android external-app (NIP-55) signers implement the
  same class. `NostrSignerExternal` streams payloads over 128 KB
  through the signer's `content://<package>.PAYLOADS` handles when it exports them
  (`Nip55PayloadStreams`, NIP-55's large-payloads extension); don't cap payload sizes for such a
  signer yourself.
- `Event.verify()` checks the id and signature of events you receive from relays. It refuses an
  id, pubkey or sig that is not lowercase hex (NIP-01).
- A channel whose authenticity rests on NIP-44 checks the payload's form before decrypting:
  `Nip44.payloadVersion(payload)` / `Nip44.isV2Payload(payload)`, or `Nip44.decryptV2Only(...)`.
  `Nip44.decrypt` still opens NIP-04 and NIP-44 v1 for old direct messages.
- `event.toJson()` and `Event.fromJson(json)` / `Event.fromJsonOrNull(json)` (de)serialize one
  event; parsing returns the kind's typed subclass (`as? TextNoteEvent`).
- Nostr JSON goes through `OptimizedJsonMapper`: Kite (`nip01Core.kite`, Quartz's own reader
  and writer) for events, relay frames, filters, tags, rumors, templates and NIP-46/NIP-55
  signer messages, and kotlinx.serialization for everything else, on every target.

## Identifiers

- **Parse anything a user pastes** (npub, nprofile, note, nevent, naddr, `nostr:` URIs):
  `Nip19Parser.uriToRoute(text)` in `nip19Bech32`.
- **Read a PUBLIC key from config or a form**: `decodePublicKeyOnlyAsHexOrNull(input)` in
  `nip19Bech32` (npub, nprofile, `nostr:` URI, or 64 hex). Not `decodePublicKeyAsHexOrNull`:
  it also accepts an nsec and returns its pubkey, so a pasted secret is silently accepted.
- **Resolve a user to a pubkey** from hex, npub, nprofile or a NIP-05 `name@domain`:
  `resolveUserHexOrNull(input, nip05Client)` in `nip05DnsIdentifiers`. Pass a
  `Nip05Client` to enable the NIP-05 lookup; without one only key formats resolve.
- **Find a remote signer for an address**: `Nip05Client.loadRemoteSigner(Nip05Id)` reads the
  domain's NIP-46 `nip46` field (both the `nip46[pubkey]` and the `name=_` shapes) into a
  `Nip05RemoteSigner`; connect to its `signerPubKey` on its `relays`, and check the account the
  signer reports against `userPubKey`. `NostrConnectURI.fillNostrConnectUrl` fills its
  `nostrConnectUrl` page with a `nostrconnect://` code.
- **Fetch what a profile points at** (a NIP-05 domain, a lightning address): build the
  `OkHttpClient` with `publicAddressesOnly(direct, …)` (`utils.okhttp`), so a profile can't aim
  the request at a private or loopback address. `direct = true` on a server; `false` on a client
  behind Tor, which keeps its proxy (`true` would bypass Tor). `OkHttpNip05Fetcher` caps the body and fails with a
  `Nip05FetchException` that says why: `Status(code)`, `TooLarge`, `Refused` or `Unreachable`.
  For zaps, `LnurlForm.toUrl(lud16OrLnurl)` gives the LNURL-pay URL and
  `LnurlEndpointInfo.parse(body)` reads its `allowsNostr` and `nostrPubkey` (`nip57Zaps.validate`).
- **Encode**: `ByteArray.toNpub()` and the other `to*` helpers in `nip19Bech32`.

## Running a relay

Quartz also contains a relay server (event stores, policies, NIP-11, NIP-42, NIP-77) and a
standalone Ktor relay built on it (`geode`). Start from the relay guide linked above rather
than wiring `NostrServer` from scratch.

Implementing your own `IEventStore`? Diff it against Quartz's SQLite store with
`StoreConformance` and `ConformanceCorpus` (`nip01Core.store.conformance`): it reports every
set, order or COUNT mismatch with the STORE-* rules it breaks. An observer-relative store reads
the caller's NIP-42 identity from `StoreQueryContext` (first authenticated key) and may rank and
gate by it, never widen past the filter.
