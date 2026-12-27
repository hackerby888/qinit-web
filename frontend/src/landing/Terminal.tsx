import { useEffect, useRef, useState } from "react";
import { Window } from "../ui/site";

// Types the qinit loop once, when it scrolls into view: scaffold, deploy, call. Every echoed line is one the CLI
// prints (see docs/content/quickstart.md). With reduced motion the whole transcript is there from the start.
type Line = { prompt?: boolean; text: string; tone?: "ok" | "dim" };

const LINES: Line[] = [
  { prompt: true, text: "qinit new counter" },
  { text: "✓ created counter/  (template: counter)", tone: "ok" },
  { prompt: true, text: "qinit deploy" },
  { text: "  Counter     31  main  deployed  contracts/Counter.h", tone: "dim" },
  { text: "[deployed ✓]", tone: "ok" },
  { prompt: true, text: "qinit call --proc Counter Inc" },
  { text: "✓ Counter.Inc   processed", tone: "ok" },
  { prompt: true, text: "qinit call --fn Counter Get" },
  { text: "✓ Counter.Get", tone: "ok" },
  { text: "  out 1", tone: "dim" },
];

const toneClass = (t?: Line["tone"]) => (t === "ok" ? "text-green" : t === "dim" ? "text-mist" : "text-bone");

function Row({ line, partial, cursor }: { line: Line; partial?: string; cursor?: boolean }) {
  return (
    <div className="whitespace-pre-wrap break-words">
      {line.prompt && <span className="select-none text-grape">$ </span>}
      <span className={toneClass(line.tone)}>{partial ?? line.text}</span>
      {cursor && <span className="ml-0.5 inline-block h-[14px] w-[7px] translate-y-[2px] animate-blink bg-grape align-middle" aria-hidden />}
    </div>
  );
}

export function Terminal({ className = "" }: { className?: string }) {
  const [done, setDone] = useState(0); // fully rendered line count
  const [partial, setPartial] = useState<string | null>(null); // chars typed for line[done]
  const [reduce, setReduce] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setReduce(true);
      setDone(LINES.length);
      return;
    }

    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const at = (ms: number, fn: () => void) => { timer = setTimeout(() => { if (alive) fn(); }, ms); };

    const run = (i: number) => {
      if (!alive) return;
      if (i >= LINES.length) return;
      const line = LINES[i];
      if (line.prompt) {
        let c = 0;
        const type = () => {
          c++;
          setPartial(line.text.slice(0, c));
          if (c < line.text.length) at(34, type);
          else at(360, () => { setPartial(null); setDone(i + 1); run(i + 1); });
        };
        setDone(i); setPartial("");
        at(120, type);
      } else {
        at(300, () => { setDone(i + 1); setPartial(null); run(i + 1); });
      }
    };

    const seen = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        seen.disconnect();
        run(0);
      }
    }, { threshold: 0.4 });
    seen.observe(body.current!);
    return () => { alive = false; clearTimeout(timer); seen.disconnect(); };
  }, []);

  const typingActive = !reduce && partial !== null && done < LINES.length;
  const idleCursor = !reduce && partial === null && (done === 0 || done >= LINES.length); // before the first command and after the last

  return (
    <Window title="zsh" className={className}>
      <div ref={body} className="min-h-[328px] px-5 py-5 font-mono text-[13px] leading-[1.85] sm:text-sm sm:leading-[1.85]">
        {LINES.slice(0, done).map((line, idx) => <Row key={idx} line={line} />)}
        {typingActive && <Row line={LINES[done]} partial={partial!} cursor />}
        {idleCursor && <Row line={{ prompt: true, text: "" }} cursor />}
      </div>
    </Window>
  );
}
