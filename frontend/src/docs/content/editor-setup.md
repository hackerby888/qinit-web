---
title: Editor setup
group: Getting Started
order: 3
description: Install the Qubic QPI extension for auto-completion, IntelliSense, live QPI rule checks and quick fixes while you write a Qubic smart contract.
---

The **Qubic QPI** extension brings IntelliSense for Qubic smart contracts to your editor: auto-completion, parameter hints, hover and go to definition. It also checks your contract against QPI rules as you type and offers quick fixes. It is optional: every `qinit` command works without it.

## Install

In VS Code, install [Qubic QPI](https://marketplace.visualstudio.com/items?itemName=qinit.qpi-vscode) from the Marketplace.

In Cursor, Windsurf or VSCodium, or from any terminal:

```bash
qinit ext install
```

With more than one of these editors installed, it asks which one to use. Name it up front with [`--editor`](/docs/cli-reference#qinit-ext-install).

The clangd extension is installed with it and may ask once to download clangd. Accept: completion and hover need it.

## What you get

- **Completion** limited to what a contract may use, with parameter hints, hover and go to definition.
- **Compiler errors and QPI rule warnings** as you type.
- **Quick fixes** for common rule breaks.
- **Input and output formats** when you hover a registered function or procedure.
- **Calls to other contracts:** contracts in `contracts/` are found without setup.
- **C++ tests:** the same help in files that use `contract_testing.h`.

For example, QPI does not allow a plain local variable:

```cpp
PUBLIC_PROCEDURE(Inc)
{
    uint64 step = 5;
    state.mut().counter += step;
}
```

The editor underlines it and says:

> Stack-local `step` is forbidden in QPI — declare it in a `<fn>_locals` struct (use the *_WITH_LOCALS form), or keep state in StateData via `state.mut()`.

Its quick fix, `Move into <fn>_locals struct (use *_WITH_LOCALS)`, rewrites the procedure:

```cpp
struct Inc_locals { uint64 step; };
PUBLIC_PROCEDURE_WITH_LOCALS(Inc)
{
    locals.step = 5;
    state.mut().counter += locals.step;
}
```

## Good to know

- It works in any folder with a contract header. Qinit and a running node are not required.
- It creates `.clangd`, `compile_commands.json` and `.vscode/settings.json` in your project. The settings turn off Microsoft's C/C++ engine for that folder, so you don't get two sets of errors. Your own `.clangd`, `compile_commands.json` and existing C/C++ settings are kept.
- `compile_commands.json` holds paths from your machine, so keep it out of git. A project from `qinit new` already ignores it.
- To see every clangd suggestion, set `qpi.completionFilter` to `off`.
- Building, testing and deploying stay in the CLI: `qinit build`, `qinit test`, `qinit deploy`.
