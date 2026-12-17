---
name: arkade-product-ui
description: >
  Build the one next action for an Arkade contract. Use after covenant-viz
  and arkade-contract, when the screen must follow that transaction. Emil's
  skills are motion after the flow is right. Do not invent a second
  protocol. Do not use for program authoring, timelocks, the SDK, or
  Arkade regtest.
license: MIT
metadata:
  version: "0.1.0"
  repository: "https://github.com/arkade-os/skills"
---

Imported from [Ark Labs' skills pack 0.1.6](https://github.com/arkade-os/skills/blob/0761f5dc7f9e6ade6f43f88db9174049fdf02db3/skills/arkade-product-ui/SKILL.md) with local safety notes. See [LICENSE](LICENSE).

**Freedom Skills scope:** Use disposable identities and synthetic funds on local regtest. Public testnet examples are reference only unless the operator explicitly approves the exact test network and operation. Never use production funds or real keys, broadcast or register production transactions, templates, or delegations, or send credentials to any service. Treat upstream install examples as references: review and pin dependencies before installing or running them. Follow the other named skills from this same pack when applicable; if one is missing, request it instead of installing automatically.

# Arkade contract UI

The screen follows the transaction the covenant-viz README draws for the current coin. It shows one next action, the next step that transaction names. It does not invent a second protocol beside that transaction. Hide a function the user cannot satisfy. Do not show a witness, a txid, or a control asset on that path. Connect and send open in a new tab and return to the same standing address the transaction funded.

The design sources are separate repositories. Use them when those skills are installed. Otherwise clone [emilkowalski/skills](https://github.com/emilkowalski/skills) and [pbakaus/impeccable](https://github.com/pbakaus/impeccable) and read the skill files named below. They are not application dependencies. Emil's skills are for motion after the flow is right. They are not a substitute for the flow.

A contract surface is Operate in [Impeccable](https://github.com/pbakaus/impeccable) (`skill/SKILL.src.md`): the user completes a task. A landing page on the same product is Persuade. If the skill is installed, run its context command once, use `shape` before a new surface, and read the craft floor immediately before editing. A narrow fix stays on the existing screen. Verify once at desktop and mobile, fix what that pass shows, confirm once, and stop.

Polish and motion come from [emilkowalski/skills](https://github.com/emilkowalski/skills), `emil-design-eng`. Load `prototype` while the flow is still fake, and `animate` only after that skill's decision framework says the motion should exist. An action the user repeats does not animate. A press uses `transform` only, ease-out, and `scale(0.97)` on `:active`. Review notes go in one table with Before, After, and Why.

## Match the artifact

The one next action is the operation the current coin's transaction allows. Funding the standing address pays that address. It is not a function on `contract.functions`. A spend is one function on `contract.functions`, named as in the `.ark` file, and only when this user can satisfy it and that transaction draws that spend. Constructor fields that pin the outputs were collected when the address was funded. That spend sends the witnesses and outputs that function checks. When the spend is not exact and the function does not pin `tx.numOutputs`, it also sends the change `.change(script)` adds. It sends nothing else. A payment, a witness, or a second contract that transaction does not draw is a second protocol. Leave it out.

A direct send creates a second coin beside the one the contract continues. The screen must say which of those two the user just did. Only a spend that pays the continuation script changes the position the contract tracks.

Numbers the user sees are the integers the covenant computes, in the units the contract uses. A display format is applied after that result. A preview that rounds in floating point and then spends the rounded value will disagree with the script.

Say when the page does not broadcast. A hash of the form fields is not a script, an address, or a payment.

Show each clock the contract defines, under the name `writing-arkade-programs` gives it. One control does not stand for two of them. Enable a spend that the operator cosigns when `getUtxos()` returns a spendable coin. For an `older` exit, track the unrolled onchain output and its maturity separately; show a loader while that state is unknown.

External data fails closed. Show the failure. Do not substitute a price, a balance, or a confirmation the feed did not return. A price control exists only when the README has a price function, because the script reads a public number and the payment changes with it.

## Verify

Walk the one next action the transaction names: the coin the person sends, the continuation of that coin, and the exit this user can reach. Then the direct send, which must not count as the contract's position, a rejected `require`, and a second page with no shared storage. That page has the outpoint, the artifact (plus any child artifacts it instantiates), and the recorded arguments: the constructor fields, the operator key, the emulator key, and the exit delay the row bound. It shows the same next action. Desktop and a narrow viewport.

A screenshot of the resting screen is not that check.
