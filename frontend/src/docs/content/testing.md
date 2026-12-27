---
title: Test a contract
group: Guides
order: 2
description: Test a Qubic contract two ways: GoogleTest against the contract, and TypeScript specs against a running node.
---

Qinit has two test paths. They test different boundaries, and `qinit new` writes a starter file for each.

## Contract logic: `qinit gtest`

Each test gets a fresh, isolated Qubic state. No running node is needed.

`tests/Counter.test.cpp` holds a small harness around the contract and the tests that use it:

```cpp
TEST(Counter, IncrementsOncePerCall)
{
    ContractTestingCounter t;
    const id user = id::randomValue();
    increaseEnergy(user, 1000000000);

    t.inc(user);
    t.inc(user);
    EXPECT_EQ(t.get(), 2ull);
}
```

Run only that test:

```bash
qinit gtest --filter Increments
```

```text
✓ Counter.IncrementsOncePerCall
✓ tests     1/1 passed

[passed ✓]
╭───────────────────────────────────────────────╮
│ contract Counter @ 31                         │
│ backend  TypeScript compiler                  │
│ test     tests/Counter.test.cpp               │
│ node     in-process engine (isolated genesis) │
╰───────────────────────────────────────────────╯
```

Drop `--filter` to run every test in the file.

The contract is built with your saved compiler. Change it for good with `qinit compiler clang`, or for one run with `--compiler clang`. The C++ test harness itself is always built with Clang.

The test file is compiled for wasm32: `long`, `size_t` and pointers are 4 bytes there and 8 on core, so hold amounts, ticks and indices in `sint64`/`uint64`, never in `long`.

Macros available: `TEST`, `TEST_F` (a `::testing::Test` fixture with `SetUp`/`TearDown`), `EXPECT_`/`ASSERT_` `EQ NE LT LE GT GE TRUE FALSE NEAR STREQ STRNE`, `SCOPED_TRACE`, `ADD_FAILURE`, `FAIL`, `SUCCEED` and `GTEST_SKIP`, which reports the test as skipped with its reason. Not available: `TEST_P`, `EXPECT_THROW`, `EXPECT_DEATH` and the float macros.

## RPC workflow: `qinit test`

Use this for deployment and generated-client behavior: the test talks to a node the way an application does.

`tests/Counter.test.ts` is already in the project:

```ts
import { test, expect, beforeAll } from "bun:test";
import { Counter, provider } from "./.qinit";

let c: Counter;
beforeAll(() => { c = new Counter(provider()); });

// every spec file shares one deployment, so assert on what this call changes, not on a fresh contract
test("Counter: increments by one", async () => {
  const before = (await c.Get()).value;
  const r = await c.Inc();   // auto-confirms via the tx-status RPC (resolves once processed)
  expect(r.confirmed).toBe(true);  // node gave an exact verdict (not a tick guess)
  expect(r.included).toBe(true);   // the tx landed in its tick
  expect(r.executed).toBe(true);   // the node's trace holds the dispatch: the body ran
  expect((await c.Get()).value).toBe(before + 1n);
}, 60000);                // procedures are tick-bound (confirm waits ~8 ticks); give them room
```

```bash
qinit test
```

```text
✓ node          simulator @ http://127.0.0.1:46611
✓ deploy        Counter @ slot 31
✓ sdk           tests/.qinit/ (1 fn / 1 proc)
✓ tests         all passed

[bun test ✓]
╭──────────────────────────────────────╮
│ bun test v1.3.14 (0d9b296a)          │
│  1 pass                              │
│  0 fail                              │
│  4 expect() calls                    │
│ Ran 1 test across 1 file. [517.00ms] │
╰──────────────────────────────────────╯
```

`qinit test` starts its own node, deploys the contract, and generates the typed client the test imports into `tests/.qinit/`. That folder is rewritten on every run, so the client always matches the contract.

One run is one deployment. Every spec file shares the contract's state and the node's tick, so a spec that needs a known starting point sets it up in a `beforeAll` rather than assuming a fresh contract. The whole `bun test` output is kept in `tests/.qinit/last-run.log`; the screen shows the last lines of it.

A procedure call returns more than a confirmation. `included` says the transaction was in its tick, which is also true for one whose body never ran, such as a call from an unfunded seed or to a contract that ran out of fees. `executed` says the node's trace holds the dispatch, so the body ran; `output` and `trap` come from that same trace. A spec that spawns `qinit` passes `env: process.env`, or the child starts as Bun instead.

It uses your saved runtime and compiler. Change them with `qinit runtime` and `qinit compiler`, or pass `--runtime core` or `--compiler clang` for one run.
