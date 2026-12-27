// The landing draws leader lines to real code: the file is the one `qinit new counter` writes, every callout sits on
// the block it names, and the IDE window shows the starter project's own test.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { STARTER } from "../../src/ide/workspace/examples";
import { COUNTER_H, COUNTER_TEST, INSTALL, TEST_FIRST_LINE, blockLines, osOf } from "../../src/landing/content";

const TEMPLATE = new URL("../../../../Qinit/packages/build/src/assets/templates/counter.h", import.meta.url);

test("the drawn contract is the counter template", () => {
  const template = readFileSync(TEMPLATE, "utf8").replaceAll("CONTRACT_STATE2_TYPE", "Counter2").replaceAll("CONTRACT_STATE_TYPE", "Counter");
  expect(COUNTER_H).toBe(template.trimEnd());
});

test("each callout spans its own block", () => {
  const lines = COUNTER_H.split("\n");
  const blocks = [
    { opening: "struct StateData", touched: "uint64 counter;", closing: "};" },
    { opening: "PUBLIC_PROCEDURE(Inc)", touched: "state.mut().counter += 1;", closing: "}" },
    { opening: "PUBLIC_FUNCTION(Get)", touched: "output.value = state.get().counter;", closing: "}" },
  ];
  for (const { opening, touched, closing } of blocks) {
    const { first, last } = blockLines(COUNTER_H, opening);
    expect(lines[first - 1].trim()).toBe(opening);
    // the drawing lights the line two below the opening one
    expect(lines[first + 1].trim()).toBe(touched);
    expect(lines[last - 1].trim()).toBe(closing);
    expect(last - first).toBe(3);
  }
  expect(() => blockLines(COUNTER_H, "PUBLIC_FUNCTION(Missing)")).toThrow("no block opens with");
});

test("the IDE window shows the starter test, numbered as in the file", () => {
  const source = STARTER.find((file) => file.file === "Counter.test.ts")!.source;
  expect(source.trimEnd().split("\n").slice(TEST_FIRST_LINE - 1).join("\n")).toBe(COUNTER_TEST);
});

test("the install commands are the ones the docs give", () => {
  const overview = readFileSync(new URL("../../src/docs/content/overview.md", import.meta.url), "utf8");
  for (const { command } of Object.values(INSTALL)) {
    expect(overview).toContain(command);
  }
});

test("the install command opens on the visitor's own system", () => {
  expect(osOf("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/143.0.0.0 Safari/537.36")).toBe("Windows");
  expect(osOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15")).toBe("macOS");
  expect(osOf("Mozilla/5.0 (X11; Linux x86_64; rv:146.0) Gecko/20100101 Firefox/146.0")).toBe("Linux");
  expect(osOf("Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36")).toBe("Linux");
  expect(osOf("Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1")).toBe("macOS");
});
