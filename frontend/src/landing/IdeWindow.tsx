import { highlight } from "../docs/CodeBlock";
import { Window } from "../ui/site";
import { COUNTER_TEST, TEST_FIRST_LINE } from "./content";

const LINES = COUNTER_TEST.split("\n");
const TESTS = LINES.flatMap((line) => /^test\("([^"]+)"/.exec(line)?.[1] ?? []);

// The IDE with the starter project's test file open, after a run.
export function IdeWindow({ className }: { className?: string }) {
  return (
    <Window title="qinit ide" right="qinit.dev/ide" className={className}>
      <div className="grid font-mono text-[13px] text-mist lg:grid-cols-[170px_minmax(0,1fr)_264px]">
        <div className="hidden border-r border-white/10 py-4 lg:block">
          <div className="px-4 py-1">counter</div>
          <div className="py-1 pl-8 pr-4">Counter.h</div>
          <div className="bg-white/5 py-1 pl-8 pr-4 text-bone">Counter.test.ts</div>
        </div>
        <pre className="min-w-0 overflow-x-auto py-4 leading-[1.85]">
          <code className="hljs block w-max min-w-full">
            {LINES.map((line, index) => (
              <span key={index} className="flex">
                <span aria-hidden="true" className="w-12 shrink-0 select-none pr-4 text-right text-mist/60">{TEST_FIRST_LINE + index}</span>
                <span className="pr-4" dangerouslySetInnerHTML={{ __html: highlight(line, "ts") || " " }} />
              </span>
            ))}
          </code>
        </pre>
        <div className="border-t border-white/10 p-4 lg:border-l lg:border-t-0">
          <div className="text-green">✓ {TESTS.length}/{TESTS.length} passed</div>
          <ul className="mt-3 space-y-2 border-t border-white/10 pt-3">
            {TESTS.map((name) => <li key={name} className="flex gap-2"><span className="text-green">✓</span>{name}</li>)}
          </ul>
        </div>
      </div>
    </Window>
  );
}
