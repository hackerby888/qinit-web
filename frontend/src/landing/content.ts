// Landing data. qinit = a CLI framework + a browser IDE; both run the same compiler and contract engine.
// Every claim here is one the CLI or Qubic Core backs: keep it that way when editing.
import { REPO } from "../ui/site";

export const IDE_URL = "/ide";

export const NAV: { href: string; label: string }[] = [
  { href: "/docs", label: "Docs" },
  { href: "#cli", label: "CLI" },
  { href: IDE_URL, label: "IDE" },
  { href: "#features", label: "Features" },
];

export const FOOTER_LINKS: { href: string; label: string }[] = [
  { href: "/docs", label: "Docs" },
  { href: IDE_URL, label: "Browser IDE" },
  { href: REPO, label: "GitHub" },
  { href: `${REPO}/releases`, label: "Releases" },
];

// the install lines from docs/content/overview.md
const SH_INSTALL = "curl -fsSL https://raw.githubusercontent.com/hackerby888/qinit/main/install.sh | sh";
const PS_INSTALL = "irm https://raw.githubusercontent.com/hackerby888/qinit/main/install.ps1 | iex";

export const INSTALL = {
  Linux: { shell: "bash", command: SH_INSTALL },
  macOS: { shell: "zsh", command: SH_INSTALL },
  Windows: { shell: "powershell", command: PS_INSTALL },
};
export type Os = keyof typeof INSTALL;

// a phone gets the nearest system; every other one stays a click away.
export function osOf(userAgent: string): Os {
  if (/Windows/i.test(userAgent)) {
    return "Windows";
  }
  return /Mac|iPhone|iPad/i.test(userAgent) ? "macOS" : "Linux";
}

export const CLI = {
  title: "Build it from your terminal.",
  body: "The command-line framework. Scaffold, build, test, and deploy Qubic contracts against a local node, all from one binary.",
  points: ["Built-in compiler, cross-checked with Clang", "Local node with hot reload", "C++ and TypeScript tests from the start"],
};

export const IDE = {
  title: "Or build it in your browser.",
  body: "The same compiler and engine run in the page, so you write, test, and call a contract with nothing installed.",
  points: ["Full editor with QPI diagnostics", "Qubic contract engine in the page", "Compile, deploy, and test with no setup"],
};

export const FEATURES: { title: string; body: string }[] = [
  { title: "One-command deploy", body: "qinit deploy builds the contract, deploys it and its dependencies to your local node, and verifies the live code hash." },
  { title: "Two compilers, one source", body: "A built-in compiler for instant builds, and Clang to cross-check before you ship. Same C++ header." },
  { title: "In-process engine", body: "A Qubic node simulator inside the same binary. Nothing to download, nothing to configure." },
  { title: "Hot reload", body: "qinit dev redeploys on every save and keeps the state." },
  { title: "Editor extension", body: "Qubic QPI for VS Code, Cursor, Windsurf and VSCodium: auto-completion and IntelliSense for Qubic smart contracts, live QPI checks and quick fixes. qinit ext install sets it up." },
  { title: "Inter-contract calls", body: "Call QX, QUTIL, or your own contracts through the upstream QPI macros." },
  { title: "Ticks, epochs, oracles", body: "Qubic contracts run code on every tick and epoch and can ask oracles for real-world data. Skip time and answer oracle queries on your own node." },
];

// The road from an empty folder to a pull request on Qubic Core, one command per step.
export type PathStep = { step: number; title: string; cmd: string; body: string; href: string };
export const PATH: PathStep[] = [
  { step: 1, title: "Write", cmd: "qinit new counter", body: "One QPI C++ header. Templates for counters, maps, assets, and contract-to-contract calls.", href: "/docs/writing-a-contract" },
  { step: 2, title: "Test", cmd: "qinit gtest · qinit test", body: "Core-style C++ tests on an isolated chain, TypeScript tests through a generated client.", href: "/docs/testing" },
  { step: 3, title: "Run", cmd: "qinit deploy · qinit call", body: "A local Qubic node in one command. Call entries, read decoded state, trace every call.", href: "/docs/deploy-and-call" },
  { step: 4, title: "Ship", cmd: "qinit integrate", body: "Puts the contract into a Qubic Core checkout, ready for your pull request.", href: "/docs/core-integration" },
];

// The contract `qinit new counter` writes, verbatim.
export const COUNTER_H = `using namespace QPI;

struct Counter2
{
};

struct Counter : public ContractBase
{
    struct StateData
    {
        uint64 counter;
    };

    struct Inc_input {};
    struct Inc_output {};
    struct Get_input {};
    struct Get_output { uint64 value; };

    PUBLIC_PROCEDURE(Inc)
    {
        state.mut().counter += 1;
    }

    PUBLIC_FUNCTION(Get)
    {
        output.value = state.get().counter;
    }

    REGISTER_USER_FUNCTIONS_AND_PROCEDURES()
    {
        REGISTER_USER_PROCEDURE(Inc, 1);
        REGISTER_USER_FUNCTION(Get, 1);
    }

    INITIALIZE()
    {
        state.mut().counter = 0;
    }
};`;

// Line numbers (1-based, inclusive) of the block that opens on the line holding `opening`: it ends on the first
// closing brace at the same indent.
export function blockLines(source: string, opening: string): { first: number; last: number } {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.includes(opening));
  const indent = /^ */.exec(lines[start] ?? "")![0];
  const end = lines.findIndex((line, index) => index > start && line.startsWith(`${indent}}`));
  if (start < 0 || end < 0) {
    throw new Error(`no block opens with ${opening}`);
  }
  return { first: start + 1, last: end + 1 };
}

// The IDE window's open file: the starter project's Counter.test.ts from its first test on, verbatim.
export const TEST_FIRST_LINE = 11;
export const COUNTER_TEST = `test("Counter starts at zero and increments", async () => {
  expect((await c.Get()).value).toBe(0n);

  const r = await c.Inc();           // submits + auto-confirms (resolves once processed)
  expect(r.confirmed).toBe(true);
  expect((await c.Get()).value).toBe(1n);
});

test("increments again on the same chain", async () => {
  await c.Inc();
  expect((await c.Get()).value).toBe(2n);   // 2, not 1 — the chain persists across tests
});`;
