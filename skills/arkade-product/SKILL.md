---
name: arkade-product
description: >
  Decide what an Arkade program tracks before writing it. Use when a coin, a
  balance, a standing order, a staging output, or a token right is still
  unnamed. Run before writing-arkade-programs. Do not use for arkadec,
  timelocks, the SDK, or regtest.
license: MIT
metadata:
  version: "0.1.0"
  repository: "https://github.com/arkade-os/skills"
---

Imported from [Ark Labs' skills pack 0.1.6](https://github.com/arkade-os/skills/blob/0761f5dc7f9e6ade6f43f88db9174049fdf02db3/skills/arkade-product/SKILL.md) with local safety notes. See [LICENSE](LICENSE).

**Freedom Skills scope:** Use disposable identities and synthetic funds on local regtest. Public testnet examples are reference only unless the operator explicitly approves the exact test network and operation. Never use production funds or real keys, broadcast or register production transactions, templates, or delegations, or send credentials to any service. Treat upstream install examples as references: review and pin dependencies before installing or running them. Follow the other named skills from this same pack when applicable; if one is missing, request it instead of installing automatically.

# Decide the program

Run this before `writing-arkade-programs`. The `.ark` file records choices already made. A screen that lists every function is the form this skill exists to prevent. Clocks and the exit path are that writing skill's job.

## A coin is not a balance

A coin on a script is one output. A direct send creates a second coin beside the one the contract continues. Only a spend that pays the continuation script changes the position the contract tracks. The screen must say which of those two the user just did.

## A require is not authorization

A function with Arkade Script and no replacing tapscript emits `<OPERATOR_KEY:fn>` (`tweak(operator, fn)`), which the SDK expands to the operator key plus the emulator key, tweaked by the function, until the stack supports a single operator key. Anyone who can build that transaction can pass the `require`. A `require` checks the transaction. It does not identify who may move the coins.

## The receiver signs by spending

The receiver's key is on the script they named when they took the coins, as in `compiler/examples/option/option_intent.ark`. Spending those coins is the signature. A standing address accepts sats and names the outputs in its constructor. A backend may submit that spend. The submitter does not choose the outputs.

## Pin the outputs in the address

If the output scripts are arguments of the function, its signer can pay themselves. Pin those scripts in the address that gets funded. That spend approves those outputs, or returns the coins to the funder.

## Who can be offline

If the funder must sign every later spend, they have to be online. A standing order names the outputs in the address they fund, so a later transaction spends it without them. A contract that continues itself can take that order as another input and draw the value in. When the payee or the deadline must be chosen at a later call, this call pays a staging output. The next call of that coin pays or rolls. The original constructor does not store that choice.

## A token is the right

`checkSig` keeps a pubkey in the transaction. A token dispensed onto the receiver's script is the right instead. They exercise it by spending that coin and burning the token. The contract checks the burn. It does not ask for their signature.

A tokenized vault has no exit path, so no holder can spend its output if the operator is unavailable. The operator still cosigns its spends, and accepts the output in a batch registration request and as a boarding input.

Then write the program, draw it with `covenant-viz`, spend the contract, show the one next action from that transaction, and prove it on regtest. When the program changes, that README is regenerated in the same commit as the `.ark` file.
