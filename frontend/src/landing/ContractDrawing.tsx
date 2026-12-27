import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { highlight } from "../docs/CodeBlock";
import { COUNTER_H, IDE_URL, blockLines } from "./content";

type Entry = "Inc" | "Get";
interface View { count: number; read: number | null; processed: boolean; call: { entry: Entry; landed: boolean } | null }

const ROW = 26; // px per code line; every bracket and plate is placed on these rows
const TITLE_ROW = 44;
const TRAVEL_MS = 420; // a call crossing the drawing
const HOLD_MS = 900; // how long its path stays lit

const STATE = blockLines(COUNTER_H, "struct StateData");
const ENTRIES = { Inc: blockLines(COUNTER_H, "PUBLIC_PROCEDURE(Inc)"), Get: blockLines(COUNTER_H, "PUBLIC_FUNCTION(Get)") };
const FIRST = blockLines(COUNTER_H, "struct Counter :").first;
const LAST = ENTRIES.Get.last;
const LINES = COUNTER_H.split("\n").slice(FIRST - 1, LAST).map((text, index) => ({ number: FIRST + index, html: highlight(text, "cpp") }));

// The one statement each entry runs, and the field it touches.
const FIELD_LINE = STATE.first + 2;
const BODY_LINE = { Inc: ENTRIES.Inc.first + 2, Get: ENTRIES.Get.first + 2 };

// grid row of a source line: row 1 is the title
const row = (line: number) => line - FIRST + 2;
const rows = (block: { first: number; last: number }): CSSProperties => ({ gridRow: `${row(block.first)} / ${row(block.last) + 1}` });

// uint64 as the contract stores it: eight bytes, lowest first. 300 -> ["2c", "01", "00", ...]
const stateBytes = (value: number) => Array.from({ length: 8 }, (_, i) => (Math.floor(value / 256 ** i) % 256).toString(16).padStart(2, "0"));

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Counter.h with leader lines to its state and entries. A call lights its path and changes the drawing's own
// counter: it shows how the contract behaves, it does not run the engine.
export function ContractDrawing() {
  const [view, setView] = useState<View>({ count: 0, read: null, processed: false, call: null });
  const [announcement, setAnnouncement] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const pending = useRef<(() => void) | null>(null);

  const land = (entry: Entry) => {
    pending.current = null;
    setView((v) => entry === "Inc"
      ? { ...v, count: v.count + 1, processed: true, call: { entry, landed: true } }
      : { ...v, read: v.count, call: { entry, landed: true } });
    timer.current = setTimeout(() => setView((v) => ({ ...v, call: null })), HOLD_MS);
  };

  const call = (entry: Entry) => {
    clearTimeout(timer.current);
    // a second press while a call is still travelling lands the first one now, so no press is lost
    pending.current?.();
    clearTimeout(timer.current);
    if (reducedMotion()) {
      land(entry);
      return;
    }
    pending.current = () => land(entry);
    setView((v) => ({ ...v, call: { entry, landed: false } }));
    timer.current = setTimeout(() => land(entry), TRAVEL_MS);
  };

  // one Inc after load shows that the drawing moves; after that it waits for the reader
  useEffect(() => {
    if (!reducedMotion()) {
      timer.current = setTimeout(() => call("Inc"), 900);
    }
    return () => clearTimeout(timer.current);
  }, []);

  // the spoken result follows the view, and only for calls the reader made
  const announce = useRef(false);
  const press = (entry: Entry) => {
    announce.current = true;
    call(entry);
  };
  useEffect(() => {
    if (announce.current && view.call?.landed) {
      setAnnouncement(view.call.entry === "Inc" ? `Inc processed, counter is ${view.count}` : `Get returned ${view.read}`);
    }
  }, [view]);

  const active = view.call?.entry;
  // Inc reaches the state when it lands; Get starts from it
  const stateLit = active === "Get" || (active === "Inc" && view.call!.landed);
  const lineLit = (line: number) => (active !== undefined && line === BODY_LINE[active]) || (stateLit && line === FIELD_LINE);

  return (
    <div>
      <div
        className="flex flex-col gap-4 lg:grid lg:grid-cols-[minmax(0,1fr)_88px_minmax(0,430px)] lg:gap-0"
        style={{ gridTemplateRows: `${TITLE_ROW}px repeat(${LINES.length}, ${ROW}px) 14px` }}
      >
        <figure className="sheet min-w-0 lg:col-start-1" style={{ gridRow: "1 / -1" }}>
          <figcaption className="flex items-center border-b border-ink/20 px-4 font-mono text-[13px] text-ink" style={{ height: TITLE_ROW - 2 }}>
            contracts/Counter.h
          </figcaption>
          <pre className="drawing-code overflow-x-auto pb-3 font-mono text-xs sm:text-[13.5px]">
            <code className="hljs block w-max min-w-full">
              {LINES.map((line) => (
                <span key={line.number} className={`flex transition-colors duration-200 ${lineLit(line.number) ? "bg-signal/15" : ""}`} style={{ height: ROW, lineHeight: `${ROW}px` }}>
                  <span aria-hidden="true" className="w-11 shrink-0 select-none pr-4 text-right text-faint sm:w-14">{line.number}</span>
                  <span className="pr-4" dangerouslySetInnerHTML={{ __html: line.html }} />
                </span>
              ))}
            </code>
          </pre>
        </figure>

        <Leader block={STATE} lit={stateLit} />
        <Leader block={ENTRIES.Inc} lit={active === "Inc"} made />
        <Leader block={ENTRIES.Get} lit={active === "Get"} made />
        <CallPath from={ENTRIES.Inc} lit={active === "Inc"} up />
        <CallPath from={ENTRIES.Get} lit={active === "Get"} />

        <section aria-label="State" className={`sheet lg:self-center p-4 transition-colors duration-200 lg:col-start-3 ${stateLit ? "border-signal" : ""}`} style={rows(STATE)}>
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="font-display text-xl font-semibold text-ink">State</h3>
            <span className="font-mono text-[13px] text-slate">uint64 counter</span>
          </div>
          <div className="mt-2 flex items-end justify-between gap-5">
            <span className={`font-display text-6xl font-semibold leading-none tabular-nums transition-colors duration-200 ${stateLit ? "text-signal" : "text-ink"}`}>{view.count}</span>
            <div className="w-56">
              <div className="grid grid-cols-8 font-mono text-[13px] text-ink">
                {stateBytes(view.count).map((byte, index) => <span key={index} className={`text-center ${byte === "00" ? "text-faint" : ""}`}>{byte}</span>)}
              </div>
              <Dimension>8 bytes</Dimension>
            </div>
          </div>
        </section>

        <Plate name="Inc" kind="procedure 1" code="await counter.Inc()" block={ENTRIES.Inc} lit={active === "Inc"} onCall={() => press("Inc")}>
          {view.processed ? "processed" : "A signed transaction."}
        </Plate>
        <Plate name="Get" kind="function 1" code="await counter.Get()" block={ENTRIES.Get} lit={active === "Get"} onCall={() => press("Get")}>
          {view.read === null ? "Read only, answers at once." : `{ value: ${view.read}n }`}
        </Plate>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-x-7 gap-y-2 text-[15px] text-slate">
        <span className="flex items-center gap-2.5"><span aria-hidden="true" className="w-7 border-t-2 border-ink" />You write it</span>
        <span className="flex items-center gap-2.5"><span aria-hidden="true" className="w-7 border-t border-dashed border-accent" />qinit generates it</span>
        <Link to={IDE_URL} className="link lg:ml-auto">Run this contract for real in the IDE</Link>
      </div>
      <p aria-live="polite" className="sr-only">{announcement}</p>
    </div>
  );
}

// a dimension line: |<-- 8 bytes -->|
function Dimension({ children }: { children: ReactNode }) {
  return (
    <div className="mt-1.5 flex items-center gap-2 border-x border-accent text-[13px] text-slate">
      <span className="h-px flex-1 bg-accent" />
      {children}
      <span className="h-px flex-1 bg-accent" />
    </div>
  );
}

// the bracket around a block of code and the line from its middle to the plate
function Leader({ block, lit, made }: { block: { first: number; last: number }; lit: boolean; made?: boolean }) {
  const tone = `transition-colors duration-200 ${lit ? "border-signal" : "border-accent"}`;
  return (
    <div aria-hidden="true" className="relative hidden lg:col-start-2 lg:block" style={rows(block)}>
      <span className={`absolute inset-y-1 left-2 w-2.5 border-y border-r ${tone}`} />
      <span className={`absolute left-[18px] right-0 top-1/2 border-t ${made ? "border-dashed" : ""} ${tone}`} />
    </div>
  );
}

// the way a call takes between an entry's leader and the state's: drawn only while the call runs
function CallPath({ from, lit, up }: { from: { first: number; last: number }; lit: boolean; up?: boolean }) {
  // both leaders sit mid-block, so the run between them spans whole rows shifted by half a block
  const half = ((STATE.last - STATE.first + 1) / 2) * ROW;
  return (
    <div aria-hidden="true" className="relative hidden lg:col-start-2 lg:block" style={{ gridRow: `${row(STATE.first)} / ${row(from.first)}` }}>
      <span
        className={`absolute left-1/2 h-full w-0.5 bg-signal ${up ? "origin-bottom" : "origin-top"} ${lit ? "scale-y-100 transition-transform ease-out" : "scale-y-0"}`}
        style={{ top: half, transitionDuration: lit ? `${TRAVEL_MS}ms` : "0s" }}
      />
    </div>
  );
}

function Plate({ name, kind, code, block, lit, onCall, children }: {
  name: Entry;
  kind: string;
  code: string;
  block: { first: number; last: number };
  lit: boolean;
  onCall: () => void;
  children: ReactNode;
}) {
  return (
    <section aria-label={name} className={`sheet-made lg:self-center px-4 py-3 transition-colors duration-200 lg:col-start-3 ${lit ? "border-signal" : ""}`} style={rows(block)}>
      <div className="flex items-center justify-between gap-4">
        <h3 className="font-display text-xl font-semibold leading-none text-ink">{name} <span className="font-normal text-slate">{kind}</span></h3>
        <button type="button" onClick={onCall} className="btn-primary px-3.5 py-1">Call {name}</button>
      </div>
      <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-4 font-mono text-[13px]">
        <span className="text-ink">{code}</span>
        <span className="text-slate">{children}</span>
      </div>
    </section>
  );
}
