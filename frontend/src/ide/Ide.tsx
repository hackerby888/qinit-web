// The qinit browser IDE — a Remix-style editor for Qubic contracts. Write qpi.h C++, get live QPI
// diagnostics + IDL hover (./qpi), compile in a worker (./compile), and deploy + test the wasm on a chain
// inside this page (./engine). This file is the shell: state, the main flows and the layout. The panels it
// composes live in the subsystem folders next to it.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import type { OnMount } from "@monaco-editor/react";
import type * as Monaco from "monaco-editor";
import type { EntryView as IdlEntry } from "./calls/idl-view";
import { bytesToIdentity } from "@qinit/core";
import { color, font } from "../ui/tokens";
import { QMark, KEYFRAMES } from "../ui/primitives";
import { NeoBtn, Section } from "../ui/modals";
import { CodeEditor } from "./editor/editor";
import { disposeStaleModels, fileOfModel } from "./editor/models";
import { resolveMonacoTheme, EDITOR_THEMES, type EditorThemeId } from "./editor/themes";
import { FileExplorer } from "./workspace/FileExplorer";
import { shareUrl, baseName, contractFile, fileKind, newFileSource, type Workspace, type WorkspaceFile } from "./workspace/workspace";
import { fileLabel, dirOf, freeFilePath, freeName, occupiedNames, KEEP_FILE } from "./workspace/filetree";
import { stateCarryoverRejection } from "@qinit/proto/state-carryover";
import { AnalysisPanel } from "./AnalysisPanel";
import { analyzeWorkspace, severityCounts } from "./qpi/analyze";
import { Toasts } from "../ui/Toasts";
import { copyText } from "../ui/clipboard";
import { OfflineBanner } from "./cloud/OfflineBanner";
import { notify, errorMessage } from "../ui/notify";
import { registerDiagnostic } from "../crash/crash";
import { useCollab, type CollabCtx, type Peer } from "./cloud/use-collab";
import { colorFor, type CollabStatus } from "./cloud/collab";
import { ShareDialog } from "./cloud/ShareDialog";
import { getToken, fetchMe, login, type Me } from "./cloud/auth";
import { BACKEND_ENABLED } from "./cloud/backend";
import { GitHubDialog } from "./cloud/GitHubDialog";
import type { RepoFile } from "./cloud/github-api";
import { setupQpi } from "./qpi";
import { definitionOffset } from "./qpi/definition";
import { fetchSystemCatalog, fetchSystemSource, fetchSystemSources, type SystemContractEntry } from "./cloud/system-api";
import { base64ToBytes, type CompileResult } from "./compile/result";
import { compileInBrowser, getCompilerInfo } from "./compile/local";
import type { CompilerInfo } from "@qinit/compiler/browser";
import type { IdeEngine, Account, TxDetail, DeployImage, ReplayStep, DebugStep, AssetView, EngineFaultInfo, EngineLogEvent, EngineTickInfo } from "./engine/proxy";
import { Debugger } from "./engine/Debugger";
import { SystemSourceView } from "./cloud/SystemSourceView";
import { TxExplorer, type TxRow } from "./engine/TxExplorer";
import { EngineLog } from "./engine/EngineLog";
import { runTests, importedContracts, type TestContract } from "./test-runner/runner";
import { TestPanel } from "./test-runner/TestPanel";
import { useIdeLayout } from "./use-ide-layout";
import { useIdeTheme } from "./use-ide-theme";
import { useWorkspaceSearch } from "./use-workspace-search";
import { useProblemsPanel, type ProblemItem } from "./use-problems-panel";
import { useOverlays } from "./use-overlays";
import { useTestRunner, type TestRun } from "./use-test-runner";
import { genQinitDts } from "./test-runner/dts";
import { crossContractDefinitionAt, setQpiWorkspaceFiles } from "./qpi/cross-contract";
import { SplashScreen } from "../ui/Splash";
import { ideStartupPending, ideStartupSteps, type StartupTaskStatus } from "./startup";
import { CommandPalette, type PaletteItem } from "./CommandPalette";
import { SearchPanel } from "./workspace/SearchPanel";
import { ScenarioPanel, compare, uid, type Scenario, type AssertStep, type AssertResult, type CallStep } from "./calls/scenarios";
import { buildInput, inputToDraft, parseQu, type InputDraft } from "./calls/input-values";
import { nameOutput, outputText } from "./calls/output-values";
import { failureLine, faultLine } from "./engine/fault";
import { getStore, projectStorageKey, StaleProjectError } from "./projects/store";
import type { Project } from "./projects/types";
import type { DecodedState as StateDump } from "@qinit/inspector/state-read";
import "../ui/ide.css";
import { frame, hair, selectStyle, shortId } from "./chrome";
import { EditorTabs } from "./EditorTabs";
import { CallRow } from "./calls/CallRow";
import { CompilerStrip } from "./compile/CompilerStrip";
import { SystemPicker } from "./cloud/SystemPicker";
import { AccountsBar } from "./engine/AccountsBar";
import { AssetsPanel } from "./engine/AssetsPanel";
import { DeployedList } from "./engine/DeployedList";
import { EngineControls } from "./engine/EngineControls";
import { EngineStrip, memorySnapshot, type IdeMemoryUsage } from "./engine/EngineStrip";
import { hasState, StatePanel } from "./engine/StatePanel";
import { assignSlot, contractSlotOf, hexToBytes, resolveCallees, scanCallees, slotAtOrAbove, SLOT_BASE, type DeployedContract } from "./engine/slots";

const RAIL = 22;      // collapsed-panel rail width (px) — a thin clickable spine at the screen edge
const EDITOR_MIN_WIDTH = 320; // below this the body scrolls sideways; a narrow window once squeezed the editor to nothing
const MOD = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform) ? "⌘" : "Ctrl"; // shortcut hint

// the part of a project two tabs can disagree about. The active file and open tabs are each tab's own view.
const contentOf = (p: { name: string; files: WorkspaceFile[]; scenarios?: unknown[]; systemContracts?: string[] }): string =>
  JSON.stringify([p.name, p.files, p.scenarios ?? [], p.systemContracts ?? []]);

// A collapsed panel's rail — a thin vertical spine at the screen edge with the panel's name + an expand
// chevron. Click anywhere on it (or the keyboard shortcut) to restore the panel to its remembered width.
function PanelRail({ side, label, onExpand }: { side: "left" | "right"; label: string; onExpand: () => void }) {
  const key = side === "left" ? `${MOD}+B` : `${MOD}+Shift+B`;
  return (
    <button
      onClick={onExpand}
      title={`Show ${label.toLowerCase()} panel (${key})`}
      className="pix-rail"
      style={{
        width: "100%", height: "100%", flex: 1,
        border: "none",
        borderRight: side === "left" ? hair() : "none",
        borderLeft: side === "right" ? hair() : "none",
        background: color.panelDeep, color: color.textGhostDk, cursor: "pointer",
        display: "flex", flexDirection: "column", alignItems: "center", gap: 9, paddingTop: 11,
      }}
    >
      <span style={{ fontSize: 12, lineHeight: 1 }}>{side === "left" ? "›" : "‹"}</span>
      <span style={{ writingMode: "vertical-rl", transform: side === "right" ? "rotate(180deg)" : "none", fontFamily: font.mono, fontSize: 10.5, letterSpacing: ".18em", textTransform: "uppercase" }}>{label}</span>
    </button>
  );
}

// The collapse chevron that appears on a column divider on hover — the in-place control to fold the panel the
// divider borders. onMouseDown stops the resize drag from starting when the chevron itself is clicked.
function DividerCollapse({ side, onCollapse }: { side: "left" | "right"; onCollapse: () => void }) {
  return (
    <button
      className="pix-collapse"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={onCollapse}
      title={`Collapse ${side === "left" ? "file explorer" : "engine panel"} (${side === "left" ? `${MOD}+B` : `${MOD}+Shift+B`})`}
      style={{ position: "absolute", top: "50%", [side === "left" ? "left" : "right"]: -8, transform: "translateY(-50%)", width: 17, height: 30, border: `1px solid ${color.hair2}`, background: color.panelDeep, color: color.textMutedDk, cursor: "pointer", fontSize: 11, display: "flex", alignItems: "center", justifyContent: "center", padding: 0, zIndex: 3 }}
    >
      {side === "left" ? "‹" : "›"}
    </button>
  );
}

// The collab presence strip — stacked peer avatars + a connection/live status pill in the editor toolbar.
function CollabBar({ status, peers, mode, selfName, selfColor }: { status: CollabStatus; peers: Peer[]; mode: "view" | "edit"; selfName: string; selfColor: string }) {
  const dot = status === "connected" ? color.ok : status === "connecting" ? color.yellow : "#f85149";
  const label = status === "connected" ? (mode === "view" ? "viewing" : "live") : status === "connecting" ? "connecting…" : "reconnecting…";
  const all = [{ name: `${selfName} (you)`, color: selfColor }, ...peers];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      <div style={{ display: "flex" }}>
        {all.slice(0, 6).map((u, i) => (
          <span key={i} title={u.name} style={{ width: 22, height: 22, marginLeft: i ? -6 : 0, borderRadius: "50%", background: u.color, color: "#0B0B0B", border: `2px solid ${color.panel}`, fontFamily: font.mono, fontSize: 10, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>
            {u.name.trim().charAt(0).toUpperCase() || "?"}
          </span>
        ))}
      </div>
      <span style={{ display: "flex", alignItems: "center", gap: 6, fontFamily: font.mono, fontSize: 11, color: color.textGhostDk }}>
        <span style={{ width: 8, height: 8, borderRadius: "50%", background: dot }} />
        {label}{peers.length ? ` · ${peers.length + 1} editing` : ""}
      </span>
    </div>
  );
}

// the recovery a refused layout change names in the IDE, where there is no node to restart.
const LAYOUT_RECOVERY = "or reset the chain to deploy it on a clean slot";

const KIND_LABEL: Record<ReturnType<typeof fileKind>, string> = {
  contract: "C++ · qpi.h",
  test: "TypeScript · bun:test",
  gtest: "C++ · gtest",
  other: "plain text",
};

type Phase = "idle" | "compiling" | "ready" | "error";
type MonacoNS = Parameters<OnMount>[1];
type EditorRef = Parameters<OnMount>[0];

// One row of the Problems panel — a marker (qpi lexical/context, or clang) on the active model.
function TrafficLights() {
  return (
    <div style={{ display: "flex", gap: 7 }}>
      <span style={{ width: 11, height: 11, background: color.accent }} />
      <span style={{ width: 11, height: 11, background: color.swatchOff }} />
      <span style={{ width: 11, height: 11, background: color.swatchOff }} />
    </div>
  );
}

type ToolButtonProps = {
  children: ReactNode;
  onClick?: () => void;
  variant?: "accent" | "ghost";
  disabled?: boolean;
};

function ToolButton({ children, onClick, variant = "ghost", disabled = false }: ToolButtonProps) {
  const [hover, setHover] = useState(false);
  const accent = variant === "accent";
  const bg = disabled ? color.swatchOff : accent ? color.action : color.panel;
  const fg = disabled ? color.textFaintDk : accent ? color.void : hover ? color.textLightHi : color.textLight;
  const edge = disabled ? color.ink : accent ? color.action : hover ? color.action : color.ink;

  return (
    <button
      onClick={disabled ? undefined : onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      disabled={disabled}
      style={{ border: `1px solid ${edge}`, background: bg, color: fg, fontFamily: font.display, fontSize: 14, fontWeight: 600, padding: "6px 16px", cursor: disabled ? "default" : "pointer", flex: "none", opacity: accent && hover && !disabled ? 0.9 : 1 }}
    >
      {children}
    </button>
  );
}

// Editor syntax-theme dropdown. A compact toolbar button (active label + 3-dot swatch) opening a popover of
// presets; picking one persists + live-applies via the editor's theme prop.
function ThemePicker({ value, onPick }: { value: EditorThemeId; onPick: (id: EditorThemeId) => void }) {
  // Where the open popover sits, or null when closed. It is fixed to the viewport because the top bar
  // scrolls sideways and so clips anything that hangs below it.
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const current = EDITOR_THEMES.find((t) => t.id === value) ?? EDITOR_THEMES[0];

  const Dots = ({ colors }: { colors: [string, string, string] }) => (
    <span style={{ display: "inline-flex", gap: 2, flex: "none" }}>
      {colors.map((c, i) => (
        <span key={i} style={{ width: 7, height: 7, background: c }} />
      ))}
    </span>
  );

  const row = (t: (typeof EDITOR_THEMES)[number]) => (
    <button
      key={t.id}
      onClick={() => {
        onPick(t.id);
        setPos(null);
      }}
      style={{ display: "flex", alignItems: "center", gap: 9, width: "100%", border: "none", background: t.id === value ? "#ffffff10" : "transparent", color: t.id === value ? color.textLightHi : color.textLight, fontFamily: font.mono, fontSize: 11.5, padding: "6px 9px", cursor: "pointer", textAlign: "left" }}
    >
      <Dots colors={t.swatch} />
      <span style={{ flex: 1 }}>{t.label}</span>
      {t.id === value && <span style={{ color: color.accent }}>✓</span>}
    </button>
  );

  const heading = (label: string) => (
    <div style={{ fontFamily: font.mono, fontSize: 9.5, letterSpacing: ".12em", textTransform: "uppercase", color: color.textGhostDk, padding: "8px 9px 3px" }}>
      {label}
    </div>
  );

  const section = (label: string, group: "light" | "dark") => (
    <>
      {heading(label)}
      {EDITOR_THEMES.filter((t) => t.group === group).map(row)}
    </>
  );

  return (
    <div style={{ flex: "none" }}>
      <button
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPos({ top: r.bottom + 4, right: Math.max(4, window.innerWidth - r.right) });
        }}
        title="Editor syntax theme"
        style={{ display: "flex", alignItems: "center", gap: 7, border: `1px solid ${color.hair2}`, background: color.panel, color: color.textMutedDk, fontFamily: font.mono, fontSize: 11, padding: "5px 9px", cursor: "pointer" }}
      >
        <Dots colors={current.swatch} />
        <span>{current.label}</span>
        <span style={{ color: color.textGhostDk }}>▾</span>
      </button>

      {pos && (
        <>
          <div onClick={() => setPos(null)} style={{ position: "fixed", inset: 0, zIndex: 40 }} />
          <div style={{ position: "fixed", top: pos.top, right: pos.right, zIndex: 41, minWidth: 184, background: color.panelDeep, border: `1px solid ${color.hair2}`, boxShadow: "4px 4px 0 #000", padding: 4 }}>
            {EDITOR_THEMES.filter((t) => t.group === "auto").map(row)}
            {section("Light", "light")}
            {section("Dark", "dark")}
          </div>
        </>
      )}
    </div>
  );
}

// What the background build last said about the open contract. "failed" is a build that gave no verdict (the
// compiler crashed, timed out or never loaded), which is not the same as a clean one.
interface BuildDiag {
  state: "idle" | "checking" | "ok" | "error" | "failed";
  count: number;
  note?: string;
}

function diagLabel(diag: BuildDiag): string {
  switch (diag.state) {
    case "checking":
      return "◌ checking…";
    case "ok":
      return "✓ compiles";
    case "failed":
      return "✕ couldn't compile";
    case "error":
      return `✕ ${diag.count} compile error${diag.count === 1 ? "" : "s"}`;
    default:
      return "";
  }
}

function PanelHint() {
  return (
    <div style={{ fontFamily: font.body, fontSize: 13, lineHeight: 1.6, color: color.textMutedDk }}>
      The Qubic contract engine runs in this page. Hit <span style={{ color: color.accent }}>▶ Compile &amp; Run</span> to build your
      contract to Wasm and deploy it on a chain inside this tab.
    </div>
  );
}

export default function Ide({ collab: initialCollab }: { collab?: CollabCtx } = {}) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  // Collaboration: null for plain local/owner editing; set when opened via a share link or when the owner
  // goes live (Share → edit). `editorReady` lets the collab binding wait for Monaco to mount.
  const [collab, setCollab] = useState<CollabCtx | null>(initialCollab ?? null);
  const [editorReady, setEditorReady] = useState(false);
  const [me, setMe] = useState<Me | null>(null);

  // editor syntax theme (persisted)
  const { editorTheme, pickEditorTheme } = useIdeTheme();

  const [ws, setWs] = useState<Workspace>({ files: [], active: "" });
  const [projectName, setProjectName] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saved, setSaved] = useState(false); // brief "✓ saved" flash after Ctrl+S
  const { debug, setDebug, palette, setPalette, github, setGithub, showTxs, setShowTxs, shareOpen, setShareOpen } = useOverlays();
  const { searchOpen, setSearchOpen, searchQuery, setSearchQuery, searchCase, setSearchCase, searchRegex, setSearchRegex } = useWorkspaceSearch();
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<CompileResult | null>(null);
  const [outputs, setOutputs] = useState<Record<string, string>>({});
  const [log, setLog] = useState<string[]>([]);
  const [pendingCall, setPendingCall] = useState<string | null>(null);
  const [engineInfo, setEngineInfo] = useState<EngineTickInfo | null>(null);
  const [fault, setFault] = useState<EngineFaultInfo | null>(null); // set while the chain is halted by a contract fault
  const [layoutRefusal, setLayoutRefusal] = useState<string | null>(null); // the contract whose changed StateData a build refused to deploy over live state
  const [newFileSignal, setNewFileSignal] = useState(0); // bumped to open the explorer's new-file input
  const [conflict, setConflict] = useState<Project | null>(null); // another tab's newer version of this project, while this tab has edits of its own
  const [builtName, setBuiltName] = useState(""); // the contract the footer's build phase is about
  const [engineMemory, setEngineMemory] = useState<IdeMemoryUsage | null>(null);
  const [compiler, setCompiler] = useState<CompilerInfo | null>(null); // in-browser compiler identity (worker hello)
  const [compilerStartup, setCompilerStartup] = useState<StartupTaskStatus>("loading");
  const [engineStartup, setEngineStartup] = useState<StartupTaskStatus>("loading");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [caller, setCaller] = useState<string>("");
  const [balances, setBalances] = useState<Record<string, string>>({});
  const [deployed, setDeployed] = useState<Record<string, DeployedContract>>({});
  const [selected, setSelected] = useState<string | null>(null);
  const [callSelection, setCallSelection] = useState<Record<string, { procedure?: string; function?: string }>>({});
  const [sysCatalog, setSysCatalog] = useState<SystemContractEntry[]>([]); // built-in system contracts (QX, …)
  const [sysSel, setSysSel] = useState<string[]>([]); // names the user chose to host on the in-browser node
  const [sysView, setSysView] = useState<{ name: string; index: number; source: string } | null>(null); // Ctrl+click source popup
  const [stateView, setStateView] = useState<Record<string, StateDump>>({});
  const [assetsView, setAssetsView] = useState<AssetView[]>([]); // the engine's asset universe (issued assets + shares)
  const [idNames, setIdNames] = useState<Record<string, string>>({}); // hex id → Qubic identity, resolved async for the assets panel
  const [txDetail, setTxDetail] = useState<Record<string, TxDetail>>({});
  const [txLog, setTxLog] = useState<TxRow[]>([]); // every processed tx this session, for the tx/tick explorer
  const [engineLog, setEngineLog] = useState<EngineLogEvent[]>([]); // the virtual engine's diagnostic stream, for the ENGINE-log popup
  const [engineLogOpen, setEngineLogOpen] = useState(false);
  const { testRun, setTestRun, scenarios, setScenarios, scenResults, setScenResults, runningScen, setRunningScen } = useTestRunner();
  const [diag, setDiag] = useState<BuildDiag>({ state: "idle", count: 0 });
  const [paused, setPaused] = useState(false);
  const [epochJumping, setEpochJumping] = useState(false); // ⤓ epoch in flight: the button shows the tick progress and refuses a second jump
  const epochJumpRef = useRef(false);
  const [speed, setSpeed] = useState(1); // auto-ticks per second
  const [epochLen, setEpochLen] = useState(0); // ticks per epoch the running chain uses, read from the node
  const [pendingEpochLen, setPendingEpochLen] = useState(0); // what the next reset will build with
  const { problems, setProblems, problemsOpen, setProblemsOpen, bottomTab, setBottomTab } = useProblemsPanel();
  const { explorerW, setExplorerW, engineW, setEngineW, consoleH, setConsoleH, leftHidden, rightHidden, setLeftHidden, setRightHidden, toggleLeft, toggleRight, collapsed, toggleSection } = useIdeLayout();
  const [openTabs, setOpenTabs] = useState<string[]>([]);
  const [built, setBuilt] = useState<Record<string, string>>({}); // last source per file that compiled clean — drives the dirty dot

  const editorRef = useRef<EditorRef | null>(null);
  const monacoRef = useRef<MonacoNS | null>(null);
  const pendingJumpRef = useRef<{ file: string; offset: number } | null>(null); // goto-source target awaiting its file's model swap
  const editorOpenerRef = useRef<{ dispose(): void } | null>(null);
  const definitionActionRef = useRef<{ dispose(): void } | null>(null);
  const qinitLibRef = useRef<{ dispose(): void } | null>(null); // the ./.qinit ambient types extralib (regenerated on deploy)
  const engineRef = useRef<IdeEngine | null>(null);
  const engineInitRef = useRef<Promise<IdeEngine> | null>(null); // dedupe concurrent starts (StrictMode / fast compile)
  const engineGenerationRef = useRef(0); // invalidates an async start when StrictMode/HMR retires its worker
  const consoleRef = useRef<HTMLDivElement | null>(null);
  const deployedRef = useRef<Record<string, DeployedContract>>({});
  const stateRef = useRef<Record<string, StateDump>>({});
  const faultRef = useRef<EngineFaultInfo | null>(null);
  const testStopRef = useRef<AbortController | null>(null); // stops the test run in flight
  const projectRef = useRef<Project | null>(null); // the loaded project doc (carries id/createdAt for save)

  // Auto-compile coordination (Remix-style background diagnostics). Refs so the debounce reads fresh
  // values without re-creating the callback.
  const sourceRef = useRef("");
  const contractNameRef = useRef("");
  const activeNameRef = useRef(""); // active file name (with extension) — keys the dirty-tracking `built` map
  const filesRef = useRef<{ name: string; source: string }[]>([]); // live workspace files, for resolving callees off the render path
  const autoSeqRef = useRef(0);
  const autoSentRef = useRef<string>("");   // last file + source we POSTed — dedupe undo/redo/whitespace churn
  const checkedFileRef = useRef("");         // file the background compile last ran for — a newly opened one is checked at once
  const autoBusyRef = useRef(false);        // single in-flight
  const autoDirtyRef = useRef(false);       // an edit landed mid-compile -> trailing re-run
  const warmRef = useRef<{ source: string; name: string; res: CompileResult } | null>(null); // warm deploy artifact

  const appendLog = (line: string) => setLog((l) => [...l.slice(-200), line]);

  useEffect(() => {
    let alive = true;
    setCompilerStartup("loading");

    void getCompilerInfo()
      .then((info) => {
        if (!alive) return;
        if (info) {
          setCompiler(info);
          setCompilerStartup("done");
        } else {
          setCompilerStartup("error");
        }
      })
      .catch(() => {
        if (alive) setCompilerStartup("error");
      });

    return () => {
      alive = false;
    };
  }, []);

  // Context for the crash reporter. Registered once; the providers read through a ref so typing never
  // re-registers them. crash.ts knows nothing about the IDE — everything it reports is pushed in here.
  const DIAGNOSTIC_TAIL = 15; // trailing log lines carried into a report
  const diagnosticsRef = useRef({ ws, projectName, compiler, engineLog, log });
  diagnosticsRef.current = { ws, projectName, compiler, engineLog, log };

  useEffect(() => {
    const unregister = [
      registerDiagnostic("compiler", () => {
        const info = diagnosticsRef.current.compiler;
        if (!info) {
          return "unavailable";
        }
        return [
          `qinitVersion=${info.qinitVersion}`,
          `coreCommit=${info.coreCommit}`,
          `snapshotHash=${info.snapshotHash}`,
          `generatorVersion=${info.generatorVersion}`,
          `protocolVersion=${info.protocolVersion}`,
        ].join(" ");
      }),

      registerDiagnostic("workspace", () => {
        const { ws: workspace, projectName: name } = diagnosticsRef.current;
        const files = workspace.files.map((file) => `${file.name} ${file.source.length}b`).join(", ");
        return `project=${name || "(unnamed)"} active=${workspace.active || "(none)"} files=${files || "(none)"}`;
      }),

      registerDiagnostic("engine log", () => {
        const lines = diagnosticsRef.current.engineLog.slice(-DIAGNOSTIC_TAIL);
        return lines.map((event) => `${event.level} tick=${event.tick} [${event.cat}] ${event.msg}`).join("\n") || null;
      }),

      registerDiagnostic("console", () => diagnosticsRef.current.log.slice(-DIAGNOSTIC_TAIL).join("\n") || null),

      // The one opt-in provider — its presence is what puts the checkbox on the dialog.
      registerDiagnostic(
        "contract source",
        () => diagnosticsRef.current.ws.files.map((file) => `--- ${file.name} ---\n${file.source}`).join("\n\n") || null,
        { sensitive: true },
      ),
    ];
    return () => unregister.forEach((remove) => remove());
  }, []);

  const activeFile = ws.files.find((f) => f.name === ws.active) ?? ws.files[0];
  const source = activeFile?.source ?? "";
  const activeKind = fileKind(ws.active);

  // the contract the engine panel is about: the open one, or the last one opened while a test or a plain file has the editor.
  const lastContractRef = useRef("");
  if (activeKind === "contract") {
    lastContractRef.current = baseName(ws.active);
  }
  const contractName = lastContractRef.current;

  sourceRef.current = source;
  contractNameRef.current = contractName;
  activeNameRef.current = ws.active;
  filesRef.current = ws.files;

  useEffect(() => {
    setQpiWorkspaceFiles(ws.files);
  }, [ws.files]);

  // Monaco keeps a model per file path and the editor reuses the one it finds. Drop a model once its file is
  // gone, and all of them when the project changes, so a file never opens on the text an earlier file of
  // that name left behind.
  const fileNames = ws.files.map((f) => f.name).join("\n");
  useEffect(() => {
    const monaco = monacoRef.current;
    if (monaco) {
      disposeStaleModels(monaco, new Set(fileNames.split("\n")));
    }
  }, [fileNames]);

  useEffect(() => () => {
    const monaco = monacoRef.current;
    if (monaco) {
      disposeStaleModels(monaco, new Set());
    }
  }, [id]);

  useEffect(() => () => {
    editorOpenerRef.current?.dispose();
    definitionActionRef.current?.dispose();
    setQpiWorkspaceFiles([]);
  }, []);

  // Collab identity for the awareness name (the signed-in user, else "You").
  useEffect(() => {
    void fetchMe().then(setMe);
  }, []);

  // The collaborative session (no-op when `collab` is null). It seeds the file list from the shared doc on
  // sync (onInit) and keeps it live (onFiles), so the explorer / tabs / auto-compile run against live content.
  const collabApi = useCollab({
    ctx: collab,
    token: collab?.projectId ? getToken() ?? undefined : undefined,
    editorRef,
    monacoRef,
    editorReady,
    active: ws.active,
    onInit: (files) => {
      setWs((w) => ({ files, active: w.active || files[0]?.name || "" }));
      setOpenTabs((t) => (t.length ? t : files.slice(0, 1).map((f) => f.name)));
      setLoaded(true);
    },
    onFiles: (files) => {
      setWs((w) => ({ files, active: files.some((f) => f.name === w.active) ? w.active : files[0]?.name ?? "" }));
    },
  });

  // Load the project for this route. Seeds the editor (files/active), open tabs and saved scenarios; an
  // unknown id bounces back to the gallery. Async by design — the same call shape a cloud store would use.
  useEffect(() => {
    if (collab) {
      return; // collab seeds the workspace from the shared doc (useCollab onInit), not the local store
    }
    let cancelled = false;
    void (async () => {
      if (!id) {
        navigate("/ide");
        return;
      }
      let p: Project | null;
      try {
        p = await getStore().load(id);
      } catch (e) {
        if (!cancelled) {
          notify.error(errorMessage(e, "Couldn't load the project"));
          navigate("/ide");
        }
        return;
      }
      if (cancelled) {
        return;
      }
      if (!p) {
        notify.error("That project couldn't be found — it may have been deleted.");
        navigate("/ide");
        return;
      }
      projectRef.current = p;
      savedRef.current = { content: contentOf(p), ui: JSON.stringify([p.active, p.openTabs ?? []]) };
      setWs({ files: p.files, active: p.active });
      setScenarios(p.scenarios ?? []);
      setSysSel(p.systemContracts ?? []);
      setOpenTabs(p.openTabs ?? []);
      setProjectName(p.name);
      void getStore().setCurrentId(p.id);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [id, navigate, collab]);

  // what this tab last read from or wrote to storage: the project's content, and this tab's own view of it (active file, tabs).
  // Content is what two tabs can disagree about; the view is per tab and never a reason to take or refuse the other's work.
  const savedRef = useRef({ content: "", ui: "" });
  const conflictRef = useRef<Project | null>(null);
  conflictRef.current = conflict;

  // take another tab's version of the project into this one, keeping this tab's own open file where it still exists.
  const adoptProject = (theirs: Project) => {
    projectRef.current = { ...theirs };
    savedRef.current = { ...savedRef.current, content: contentOf(theirs) };
    setWs((w) => ({ files: theirs.files, active: theirs.files.some((f) => f.name === w.active) ? w.active : theirs.active }));
    setScenarios(theirs.scenarios ?? []);
    setSysSel(theirs.systemContracts ?? []);
    setProjectName(theirs.name);
    appendLog("this project was changed in another tab — loaded that version");
  };

  // Write the current editor state into the loaded project document and persist it. Shared by the debounced
  // auto-save, the Ctrl+S handler and the flush when the tab is hidden. Nothing changed means nothing written,
  // so opening a project does not touch it. Resolves true when the project is stored as it now stands, so
  // "saved" is only said when it is.
  const persistProject = useCallback((): Promise<boolean> => {
    if (collab) {
      return Promise.resolve(true); // in collab the server is the sole cloud writer (avoids double-write clobber)
    }
    const p = projectRef.current;
    if (!p || conflictRef.current) {
      return Promise.resolve(false); // a conflict waits for the developer's choice; saving now would pick for them
    }
    const content = contentOf({ name: projectName, files: ws.files, scenarios, systemContracts: sysSel });
    const ui = JSON.stringify([ws.active, openTabs]);
    if (content === savedRef.current.content && ui === savedRef.current.ui) {
      return Promise.resolve(true);
    }
    p.files = ws.files;
    p.active = ws.active;
    p.openTabs = openTabs;
    p.scenarios = scenarios;
    p.systemContracts = sysSel;
    p.name = projectName;
    return getStore().save(p).then(
      () => {
        savedRef.current = { content, ui };
        return true;
      },
      (e) => {
        if (!(e instanceof StaleProjectError)) {
          notify.error(errorMessage(e, "Auto-save failed — your latest changes aren't saved"));
          return false;
        }
        // another tab saved first. The same content means only its view differs: take its timestamp and save ours.
        if (contentOf(e.stored) === content || content === savedRef.current.content) {
          p.updatedAt = e.stored.updatedAt;
          if (contentOf(e.stored) !== content) adoptProject(e.stored);
          return false;
        }
        setConflict(e.stored);
        return false;
      },
    );
  }, [ws, openTabs, scenarios, sysSel, projectName, collab]);

  // Persist the whole project document (debounced) whenever its contents change.
  useEffect(() => {
    if (!loaded) {
      return;
    }
    const t = setTimeout(() => void persistProject(), 400);
    return () => clearTimeout(t);
  }, [persistProject, loaded]);

  // Ctrl/Cmd+S — save now (flush the debounce) and swallow the browser's save dialog. Works IDE-wide, not
  // just when the editor is focused. A ref keeps the listener registered once while always running the
  // latest closure.
  const persistRef = useRef(persistProject);
  persistRef.current = persistProject;

  // the debounce leaves a 400 ms window in which a reload, a closed tab or a link out of the IDE lost the last
  // keystrokes: save when the page goes away, and when the IDE itself is left.
  useEffect(() => {
    const flush = () => void persistRef.current();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, []);

  // Save now and flash "✓ saved" once it is stored. A save that is paused by a conflict or that failed says nothing
  // here. Reads only a ref and a setter, so the copy the Ctrl+S listener holds never goes stale.
  const saveNow = () => {
    void persistRef.current().then((stored) => {
      if (stored) {
        setSaved(true);
      }
    });
  };

  // the same project open in another tab: when that tab saves, take its version if this tab has nothing unsaved,
  // and ask when both have changes. Before this the last tab to save silently overwrote the other.
  const latestContentRef = useRef("");
  latestContentRef.current = contentOf({ name: projectName, files: ws.files, scenarios, systemContracts: sysSel });
  useEffect(() => {
    if (collab || !id) {
      return;
    }
    const onStorage = (event: StorageEvent) => {
      const mine = projectRef.current;
      if (event.key !== projectStorageKey(id) || !event.newValue || !mine) {
        return;
      }
      let theirs: Project;
      try {
        theirs = JSON.parse(event.newValue) as Project;
      } catch {
        return;
      }
      if (contentOf(theirs) === latestContentRef.current) {
        mine.updatedAt = theirs.updatedAt; // only the other tab's view changed; stay in step so the next save is not refused
      } else if (latestContentRef.current === savedRef.current.content) {
        adoptProject(theirs);
      } else {
        setConflict(theirs);
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads refs; adoptProject only calls stable setters
  }, [id, collab]);

  const resolveConflict = (choice: "theirs" | "mine") => {
    const theirs = conflictRef.current;
    const mine = projectRef.current;
    if (!theirs || !mine) {
      return;
    }
    conflictRef.current = null;
    setConflict(null);
    if (choice === "theirs") {
      adoptProject(theirs);
    } else {
      mine.updatedAt = theirs.updatedAt; // this copy now knowingly replaces theirs
      void persistRef.current();
    }
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        saveNow();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Clear the "saved" flash shortly after it shows.
  useEffect(() => {
    if (!saved) {
      return;
    }
    const t = setTimeout(() => setSaved(false), 1300);
    return () => clearTimeout(t);
  }, [saved]);

  // Keep the console pinned to the newest line.
  useEffect(() => {
    const el = consoleRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [log]);

  // Stop the engine worker and its auto-ticker when leaving the IDE.
  useEffect(() => {
    // Fast Refresh preserves refs but runs the previous cleanup first. Retire any stale disposed instance before
    // the later ensureEngine effect starts the replacement; otherwise calls reuse it and fail "virtual node disposed".
    if (engineRef.current || engineInitRef.current) {
      engineGenerationRef.current++;
      engineRef.current?.dispose();
      engineRef.current = null;
      engineInitRef.current = null;
    }
    return () => {
      engineGenerationRef.current++;
      testStopRef.current?.abort();
      const engine = engineRef.current;
      engineRef.current = null;
      engineInitRef.current = null;
      engine?.dispose();
    };
  }, []);

  // Panel shortcuts — Mod+B toggles the file explorer, Mod+Shift+B the engine panel (VS Code parity for the
  // left; the right mirrors it with Shift). Not Monaco bindings, so no editor conflict.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && (e.key === "b" || e.key === "B")) {
        e.preventDefault();
        if (e.shiftKey) {
          toggleRight();
        } else {
          toggleLeft();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleLeft, toggleRight]);

  // Resolve the asset universe's wallet ids (hex) to Qubic identities for display — async (the identity
  // checksum needs crypto), cached in idNames so each id resolves once. Contract ids are skipped (the panel
  // shows the managing contract's name instead).
  useEffect(() => {
    let cancelled = false;
    const pending = new Set<string>();
    for (const a of assetsView) {
      for (const hex of [a.issuer, ...a.holdings.map((h) => h.owner)]) {
        if (hex && !idNames[hex] && contractSlotOf(hex) === null) {
          pending.add(hex);
        }
      }
    }
    if (pending.size === 0) {
      return;
    }
    void (async () => {
      const resolved: Record<string, string> = {};
      for (const hex of pending) {
        try {
          resolved[hex] = await bytesToIdentity(hexToBytes(hex));
        } catch {}
      }
      if (!cancelled && Object.keys(resolved).length > 0) {
        setIdNames((prev) => ({ ...prev, ...resolved }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [assetsView, idNames]);

  // Format an asset holder id: a contract → its name; a wallet → its Qubic identity (short), pending resolve.
  const fmtHolder = useCallback(
    (hex: string): string => {
      const slot = contractSlotOf(hex);
      if (slot !== null) {
        return Object.values(deployed).find((d) => d.slot === slot)?.name ?? `slot ${slot}`;
      }
      return idNames[hex] ? shortId(idNames[hex]) : shortId(hex);
    },
    [idNames, deployed],
  );

  const selectFile = (name: string) => {
    setOpenTabs((prev) => (prev.includes(name) ? prev : [...prev, name]));
    setWs((w) => ({ ...w, active: name }));
  };

  // Picking a contract in the deployed list opens its source tab; the sync effect then points the panel
  // at it. Falls back to a bare select if no open file matches (e.g. the source was renamed/closed).
  const selectDeployed = (cn: string) => {
    // Always select the clicked contract — `sel` (the CALLS form + the deployed highlight) is derived from
    // `selected`, so this must run even when a matching editor file is already active (selectFile would no-op
    // and leave the previous selection, e.g. a system contract, stuck).
    setSelected(deployed[cn] ? cn : null);
    const file = contractFile(ws.files, cn);
    if (file) {
      selectFile(file.name); // a user contract: also focus its editor tab
    }
  };

  const editSource = (src: string) => {
    if (collab) {
      return; // collab: the shared doc (observeDeep → onFiles) is the source of truth, not this handler
    }
    setWs((w) => ({ ...w, files: w.files.map((f) => (f.name === w.active ? { ...f, source: src } : f)) }));
  };

  const createFile = (name: string) => {
    setOpenTabs((prev) => (prev.includes(name) ? prev : [...prev, name]));
    if (collab) {
      collabApi.ops.create(name, newFileSource(name)); // files come back via onFiles; active is local
      setWs((w) => ({ ...w, active: name }));
      return;
    }
    setWs((w) => ({ files: [...w.files, { name, source: newFileSource(name) }], active: name }));
  };

  // Merge files imported from GitHub into the workspace: existing names are overwritten, new ones appended,
  // and the first import becomes the active tab. Works in both the local and collab modes.
  const importFiles = (incoming: RepoFile[]) => {
    if (incoming.length === 0) {
      return;
    }

    const first = incoming[0].name;
    setOpenTabs((prev) => (prev.includes(first) ? prev : [...prev, first]));

    if (collab) {
      for (const f of incoming) {
        if (ws.files.some((x) => x.name === f.name)) {
          collabApi.ops.remove(f.name);
        }
        collabApi.ops.create(f.name, f.source);
      }
      setWs((w) => ({ ...w, active: first }));
    } else {
      setWs((w) => {
        const byName = new Map(w.files.map((f) => [f.name, f]));
        for (const f of incoming) {
          byName.set(f.name, { name: f.name, source: f.source });
        }
        return { files: [...byName.values()], active: first };
      });
    }

    appendLog(`Imported ${incoming.length} file${incoming.length === 1 ? "" : "s"} from GitHub`);
  };

  // Create an empty folder by writing a hidden `.keep` placeholder (folders are virtual — a folder with no
  // files wouldn't render). Doesn't change the active file or open a tab.
  const createFolder = (dir: string) => {
    const placeholder = `${dir}/${KEEP_FILE}`;
    if (ws.files.some((f) => f.name === placeholder)) {
      return;
    }

    if (collab) {
      collabApi.ops.create(placeholder, "");
      return;
    }

    setWs((w) => ({ ...w, files: [...w.files, { name: placeholder, source: "" }] }));
  };

  // Delete a folder and everything under it. Refuses to empty the workspace; moves focus off a deleted file.
  const deleteFolder = (dir: string) => {
    const prefix = `${dir}/`;
    const victims = ws.files.filter((f) => f.name.startsWith(prefix));
    const remaining = ws.files.filter((f) => !f.name.startsWith(prefix));
    if (victims.length === 0 || remaining.length === 0) {
      return;
    }

    if (collab) {
      for (const f of victims) {
        collabApi.ops.remove(f.name);
      }
      setWs((w) => ({ ...w, active: w.active.startsWith(prefix) ? remaining[0].name : w.active }));
    } else {
      setWs((w) => {
        const files = w.files.filter((f) => !f.name.startsWith(prefix));
        const active = w.active.startsWith(prefix) ? files[0].name : w.active;
        return { files, active };
      });
    }

    setOpenTabs((prev) => prev.filter((n) => !n.startsWith(prefix)));
  };

  const renameFile = (oldName: string, newName: string) => {
    if (collab) {
      collabApi.ops.rename(oldName, newName);
      setWs((w) => ({ ...w, active: w.active === oldName ? newName : w.active }));
    } else {
      setWs((w) => ({
        files: w.files.map((f) => (f.name === oldName ? { ...f, name: newName } : f)),
        active: w.active === oldName ? newName : w.active,
      }));
    }
    setBuilt((b) => {
      if (!(oldName in b)) {
        return b;
      }
      const { [oldName]: src, ...rest } = b;
      return { ...rest, [newName]: src };
    });
    renameDeployed(baseName(oldName), baseName(newName), fileKind(newName) === "contract");
  };

  // a renamed contract file is the same deployment under a new name: its slot, state and saved scenarios go with it.
  // Without this the old name stayed in DEPLOYED and the new one deployed beside it.
  const renameDeployed = (from: string, to: string, stillContract: boolean) => {
    const moved = deployedRef.current[from];
    if (!moved || from === to || !stillContract || deployedRef.current[to]) {
      return;
    }
    const rest = { ...deployedRef.current };
    delete rest[from];
    deployedRef.current = { ...rest, [to]: { ...moved, name: to, idl: { ...moved.idl, name: to } } };
    setDeployed(deployedRef.current);
    engineRef.current?.registerSource(moved.slot, moved.source, to);
    setScenarios((all) => all.map((scenario) => (scenario.contract === from ? { ...scenario, contract: to } : scenario)));
    if (lastContractRef.current === from) {
      lastContractRef.current = to;
    }
    updateQinitTypes();
  };

  const deleteFile = (name: string) => {
    if (collab) {
      collabApi.ops.remove(name);
      setWs((w) => ({ ...w, active: w.active === name ? "" : w.active }));
      return;
    }
    setWs((w) => {
      const files = w.files.filter((f) => f.name !== name);
      const active = w.active === name ? (files[0]?.name ?? "") : w.active;
      return { files, active };
    });
  };

  // Copy a file to a fresh "<stem>_copy.<ext>" name (next free suffix) in the same folder, and open it. An
  // underscore, so the copy of a contract still has a name the compiler takes.
  const duplicateFile = (path: string) => {
    const f = ws.files.find((x) => x.name === path);
    if (!f) {
      return;
    }

    const dir = dirOf(path);
    const label = fileLabel(path);
    const dot = label.lastIndexOf(".");
    const stem = dot > 0 ? label.slice(0, dot) : label;
    const ext = dot > 0 ? label.slice(dot) : "";

    const names = ws.files.map((x) => x.name);
    const name = freeFilePath(occupiedNames(names), names, `${dir ? `${dir}/` : ""}${stem}_copy${ext}`);

    setOpenTabs((prev) => (prev.includes(name) ? prev : [...prev, name]));
    if (collab) {
      collabApi.ops.create(name, f.source);
      setWs((w) => ({ ...w, active: name }));
    } else {
      setWs((w) => ({ files: [...w.files, { name, source: f.source }], active: name }));
    }
  };

  // Rename a folder by moving every file under its prefix (folders are virtual). Keeps the active file, open
  // tabs, and dirty-tracking pointed at the moved paths.
  const renameFolder = (oldDir: string, newDir: string) => {
    const op = `${oldDir}/`;
    const np = `${newDir}/`;
    const move = (n: string): string => (n.startsWith(op) ? np + n.slice(op.length) : n);
    if (!ws.files.some((f) => f.name.startsWith(op))) {
      return;
    }

    if (collab) {
      for (const f of ws.files.filter((x) => x.name.startsWith(op))) {
        collabApi.ops.rename(f.name, move(f.name));
      }
      setWs((w) => ({ ...w, active: move(w.active) }));
    } else {
      setWs((w) => ({ files: w.files.map((f) => ({ ...f, name: move(f.name) })), active: move(w.active) }));
    }

    setOpenTabs((prev) => prev.map(move));
    setBuilt((b) => {
      const out: Record<string, string> = {};
      for (const k of Object.keys(b)) {
        out[move(k)] = b[k];
      }
      return out;
    });
  };

  // ---- batch ops (multi-select, drag-many, cut/copy/paste) ----
  const pathFiles = (p: string): WorkspaceFile[] => ws.files.filter((f) => f.name === p || f.name.startsWith(`${p}/`));

  const isFolder = (p: string): boolean => ws.files.some((f) => f.name.startsWith(`${p}/`)) && !ws.files.some((f) => f.name === p);

  // Drop any selected path that lives inside another selected folder — the folder already covers it.
  const topLevel = (paths: string[]): string[] => [...new Set(paths)].filter((p, _i, arr) => !arr.some((q) => q !== p && p.startsWith(`${q}/`)));

  const addOccupied = (taken: Set<string>, path: string): void => {
    taken.add(path);
    const parts = path.split("/");
    for (let i = 1; i < parts.length; i++) {
      taken.add(parts.slice(0, i).join("/"));
    }
  };

  const applyRenames = (renames: [string, string][]) => {
    if (renames.length === 0) {
      return;
    }

    const map = new Map(renames);
    const mv = (n: string): string => map.get(n) ?? n;
    if (collab) {
      for (const [o, n] of renames) {
        collabApi.ops.rename(o, n);
      }
      setWs((w) => ({ ...w, active: mv(w.active) }));
    } else {
      setWs((w) => ({ files: w.files.map((f) => ({ ...f, name: mv(f.name) })), active: mv(w.active) }));
    }

    setOpenTabs((prev) => prev.map(mv));
    setBuilt((b) => {
      const out: Record<string, string> = {};
      for (const k of Object.keys(b)) {
        out[mv(k)] = b[k];
      }
      return out;
    });
  };

  const applyCreates = (creates: WorkspaceFile[]) => {
    if (creates.length === 0) {
      return;
    }

    const first = creates.find((f) => fileLabel(f.name) !== KEEP_FILE)?.name ?? creates[0].name;
    setOpenTabs((prev) => (prev.includes(first) ? prev : [...prev, first]));
    if (collab) {
      for (const f of creates) {
        collabApi.ops.create(f.name, f.source);
      }
      setWs((w) => ({ ...w, active: first }));
    } else {
      setWs((w) => ({ files: [...w.files, ...creates], active: first }));
    }
  };

  // Move files/folders into targetDir ("" = root). Auto-suffixes on a clash; skips a folder dropped into
  // itself or a descendant.
  const movePaths = (paths: string[], targetDir: string) => {
    const items = topLevel(paths);
    const movingNames = new Set(items.flatMap((p) => pathFiles(p).map((f) => f.name)));
    const taken = occupiedNames(ws.files.filter((f) => !movingNames.has(f.name)).map((f) => f.name));
    const renames: [string, string][] = [];

    for (const p of items) {
      const folder = isFolder(p);
      if (folder && (targetDir === p || targetDir.startsWith(`${p}/`))) {
        continue;
      }
      const wanted = targetDir ? `${targetDir}/${fileLabel(p)}` : fileLabel(p);
      if (wanted === p) {
        continue;
      }
      const dest = freeName(taken, wanted, folder);
      addOccupied(taken, dest);
      if (folder) {
        for (const f of pathFiles(p)) {
          renames.push([f.name, dest + f.name.slice(p.length)]);
        }
      } else {
        renames.push([p, dest]);
      }
    }

    applyRenames(renames);
  };

  // Copy files/folders into targetDir ("" = root), de-duplicating names.
  const copyPaths = (paths: string[], targetDir: string) => {
    const items = topLevel(paths);
    const taken = occupiedNames(ws.files.map((f) => f.name));
    const creates: WorkspaceFile[] = [];

    for (const p of items) {
      const folder = isFolder(p);
      const wanted = targetDir ? `${targetDir}/${fileLabel(p)}` : fileLabel(p);
      const dest = freeName(taken, wanted, folder);
      addOccupied(taken, dest);
      if (folder) {
        for (const f of pathFiles(p)) {
          creates.push({ name: dest + f.name.slice(p.length), source: f.source });
        }
      } else {
        const src = ws.files.find((f) => f.name === p);
        // a pasted contract needs a free stem too: two files of one stem are one contract.
        const names = [...ws.files, ...creates].map((f) => f.name);
        const free = freeFilePath(taken, names, wanted);
        addOccupied(taken, free);
        creates.push({ name: free, source: src?.source ?? "" });
      }
    }

    applyCreates(creates);
  };

  // Delete files/folders. Refuses to empty the workspace.
  const deletePaths = (paths: string[]) => {
    const victims = new Set(topLevel(paths).flatMap((p) => pathFiles(p).map((f) => f.name)));
    const remaining = ws.files.filter((f) => !victims.has(f.name));
    if (victims.size === 0 || remaining.length === 0) {
      return;
    }

    if (collab) {
      for (const n of victims) {
        collabApi.ops.remove(n);
      }
      setWs((w) => ({ ...w, active: victims.has(w.active) ? remaining[0].name : w.active }));
    } else {
      setWs((w) => {
        const files = w.files.filter((f) => !victims.has(f.name));
        const active = victims.has(w.active) ? files[0].name : w.active;
        return { files, active };
      });
    }

    setOpenTabs((prev) => prev.filter((n) => !victims.has(n)));
  };

  const copyLink = async (url: string, note: string) => {
    const copied = await copyText(url);
    appendLog(copied ? `${note}: ${url}` : `share link (not copied — copy it from here): ${url}`);
  };

  // Owner of a signed-in cloud project opens the share dialog (view/edit links, expiry, revoke, go live).
  // Anonymous / local projects fall back to the legacy self-contained link.
  const share = async () => {
    if (getToken() && id) {
      setShareOpen(true);
      return;
    }
    await copyLink(shareUrl(ws), "share link copied to clipboard");
  };

  // Flush the latest edits so the server seeds the collab room from current content, then join the room live.
  const goLive = async () => {
    if (!id) {
      return;
    }
    try {
      if (projectRef.current) {
        await getStore().save(projectRef.current);
      }
    } catch {
      // best-effort flush; the server falls back to the last saved snapshot
    }
    setCollab({ projectId: id, mode: "edit", displayName: me?.name ?? "You", color: colorFor(id) });
  };

  const callerSeed = (): string => accounts.find((a) => a.id === caller)?.seed ?? "";

  const refreshBalances = async (accs: Account[]) => {
    const eng = engineRef.current;
    if (!eng) {
      return;
    }
    const next: Record<string, string> = {};
    for (const id of [...accs.map((a) => a.id), ...Object.values(deployedRef.current).map((d) => d.address)]) {
      next[id] = (await eng.balanceOf(id)).toString();
    }
    setBalances(next);
  };

  // who a fault belongs to, from what is deployed: the contract at the faulted slot, its entry's name, its file.
  const describeFault = (halted: EngineFaultInfo): string => {
    const d = Object.values(deployedRef.current).find((x) => x.slot === halted.slot);
    const entries = halted.kind === 1 ? d?.idl.procedures : halted.kind === 0 ? d?.idl.functions : undefined;
    const file = d && filesRef.current.find((f) => baseName(f.name) === d.name);
    return faultLine(halted, { contract: d?.name, entry: entries?.[String(halted.entry)]?.name, file: file && fileLabel(file.name) });
  };

  const markFault = (halted: EngineFaultInfo | null) => {
    faultRef.current = halted;
    setFault(halted);
  };

  // an engine action that fails must say why in the console, never throw into the page: on a halted chain that is every button.
  const guarded = async (label: string, run: () => Promise<void>): Promise<void> => {
    try {
      await run();
    } catch (e) {
      appendLog(failureLine(label, e, !!faultRef.current));
    }
  };

  // results on screen belong to the chain that produced them; a rebuilt chain starts with none.
  const clearSession = () => {
    setTxLog([]);
    setTxDetail({});
    setOutputs({});
  };

  // a test or scenario run replaces the developer's chain with its own. Say so, and drop the calls that no longer exist.
  const chainReplaced = (by: string) => {
    clearSession();
    appendLog(`chain reset to genesis for ${by} — earlier calls and state are gone; it now holds what the run left`);
  };

  const refreshState = async (name: string) => {
    const eng = engineRef.current;
    const d = deployedRef.current[name];
    if (!eng || !d) {
      return;
    }
    try {
      const dump = await eng.stateOf(d.slot, d.source, d.name);
      stateRef.current[name] = dump;
      setStateView((s) => ({ ...s, [name]: dump }));
    } catch {
      // best-effort decode
    }
  };

  const deployImages = (): DeployImage[] =>
    Object.values(deployedRef.current).map((d) => ({ slot: d.slot, wasm: d.wasm, name: d.name }));

  // Re-pull everything the engine panel shows after a manual time change (step/epoch/reset/replay) — the
  // auto-ticker's onTick/onTxProcessed callbacks don't fire for these.
  const refreshEngineViews = async () => {
    const eng = engineRef.current;
    if (!eng) {
      return;
    }
    const info = await eng.info();
    setEngineInfo(info);
    markFault(info.fault ?? null);
    setEpochLen(eng.epochLength());
    setPendingEpochLen(eng.pendingEpochLength());
    setPaused(!eng.isRunning() && !info.fault);
    if (info.fault) {
      return; // a halted chain answers nothing else
    }
    await refreshBalances(await eng.ensureAccounts());
    for (const name of Object.keys(deployedRef.current)) {
      await refreshState(name);
    }
    setAssetsView(eng.assets());
  };

  const togglePause = () => {
    const eng = engineRef.current;
    if (!eng) {
      return;
    }
    if (eng.isRunning()) {
      eng.pause();
      setPaused(true);
      appendLog("engine paused — drive time with +1 / +10 / epoch");
    } else {
      eng.resume();
      setPaused(false);
      appendLog("engine resumed");
    }
  };

  const stepTicks = (n: number) => guarded(`+${n} tick${n === 1 ? "" : "s"}`, async () => {
    const eng = engineRef.current;
    if (!eng) {
      return;
    }
    await eng.step(n);
    await refreshEngineViews();
  });

  const advanceEpoch = () => guarded("epoch advance", async () => {
    const eng = engineRef.current;
    if (!eng || epochJumpRef.current) {
      return;
    }
    epochJumpRef.current = true;
    setEpochJumping(true);
    try {
      const info = await eng.advanceEpoch();
      appendLog(`advanced to epoch ${info.epoch} at tick ${info.tick} — fired END_EPOCH → BEGIN_EPOCH`);
      await refreshEngineViews();
    } finally {
      epochJumpRef.current = false;
      setEpochJumping(false);
    }
  });

  // Staged rather than live: the chain rebuilds from genesis with the new length, so epoch 0 still starts
  // at tick 0 and the engine's epoch arithmetic stays true.
  const changeEpochLength = (typed: string) => {
    const eng = engineRef.current;
    if (!eng) {
      return;
    }
    if (!/^[1-9]\d*$/.test(typed.trim())) {
      appendLog(`ticks/epoch must be a whole number of at least 1 (got '${typed}') — still ${eng.pendingEpochLength()}`);
      return;
    }
    eng.setEpochLength(Number(typed));
    setPendingEpochLen(eng.pendingEpochLength());
  };

  const resetChain = () => guarded("reset", async () => {
    const eng = engineRef.current;
    if (!eng) {
      return;
    }
    await eng.reset(deployImages());
    clearSession();
    appendLog("chain reset to genesis — contracts re-deployed, INITIALIZE re-run");
    await refreshEngineViews();
  });

  const replayChain = () => guarded("replay", async () => {
    const eng = engineRef.current;
    if (!eng) {
      return;
    }
    appendLog("replaying the session from genesis…");
    clearSession();
    await eng.replay(deployImages());
    appendLog("replay complete");
    await refreshEngineViews();
  });

  const changeSpeed = (ticksPerSec: number) => {
    setSpeed(ticksPerSec);
    engineRef.current?.setSpeed(Math.round(1000 / ticksPerSec));
  };

  const fundFromFaucet = (id: string, typed: string) => guarded("faucet", async () => {
    const eng = engineRef.current;
    if (!eng) {
      return;
    }
    const qus = parseQu(typed, "faucet amount");
    if (qus === 0n) {
      throw new Error("faucet amount must be above 0");
    }
    eng.fundAccount(id, qus);
    appendLog(`faucet → ${shortId(id)} +${qus.toLocaleString("en-US")} qus`);
    await refreshBalances(await eng.ensureAccounts());
  });

  // ---- scenario runner (saved contract tests built on reset/replay) ----

  const acctLabel = (seed: string): string => {
    const i = accounts.findIndex((a) => a.seed === seed);
    return i >= 0 ? `acct ${i}` : "acct";
  };

  // Snapshot the writes you ran on the selected contract into a new saved scenario.
  const captureScenario = () => {
    const d = sel;
    if (!d) {
      return;
    }
    const mine = (engineRef.current?.exportHistory() ?? []).filter((h) => h.contract.name === d.name);
    if (!mine.length) {
      appendLog("nothing to capture — run a procedure on this contract first");
      return;
    }
    const calls: CallStep[] = mine.map((h) => ({
      procId: h.procId,
      procName: h.entry.name,
      input: inputToDraft(h.entry.inFields, h.input),
      callerSeed: h.caller.seed,
      callerLabel: acctLabel(h.caller.seed),
      value: h.caller.amount.toString(),
    }));
    const n = scenarios.filter((x) => x.contract === d.name).length + 1;
    const s: Scenario = { id: uid(), name: `${d.name} test ${n}`, contract: d.name, calls, asserts: [] };
    setScenarios((xs) => [...xs, s]);
    appendLog(`captured ${calls.length} call(s) into "${s.name}" — add assertions, then run`);
  };

  // Reset the chain, replay the scenario's calls, then evaluate its assertions against the result.
  const runScenario = async (s: Scenario) => {
    const eng = engineRef.current;
    const d = deployedRef.current[s.contract];
    if (!eng) {
      return;
    }
    if (!d) {
      setScenResults((r) => ({ ...r, [s.id]: { results: [], error: `${s.contract} not deployed` } }));
      return;
    }
    if (s.calls.some((c) => !d.idl.procedures[c.procId])) {
      setScenResults((r) => ({ ...r, [s.id]: { results: [], error: "contract changed — a captured procedure is gone" } }));
      return;
    }

    setRunningScen(s.id);
    try {
      const steps: ReplayStep[] = s.calls.map((c) => {
        const entry = d.idl.procedures[c.procId];
        return {
          slot: d.slot,
          procId: c.procId,
          entry,
          input: buildInput(entry.inFields, c.input),
          key: `${d.name}:scenario:${c.procId}`,
          caller: { seed: c.callerSeed, amount: BigInt(c.value) },
          contract: { name: d.name, source: d.source },
        };
      });
      chainReplaced(`scenario "${s.name}"`);
      await eng.runSteps(deployImages(), steps);

      const out: AssertResult[] = [];
      for (const a of s.asserts) {
        const entry = d.idl.functions[a.fnId];
        if (!entry) {
          out.push({ ok: false, actual: "(no such function)" });
          continue;
        }
        const res = nameOutput(entry, await eng.callFunction(d.slot, a.fnId, entry, buildInput(entry.inFields, a.input)));
        if (!(a.field in res)) {
          out.push({ ok: false, actual: `(no output field '${a.field}')` });
          continue;
        }
        const actual = res[a.field];
        out.push({ ok: compare(a.op, actual, a.expected), actual: outputText(actual) });
      }
      setScenResults((r) => ({ ...r, [s.id]: { results: out } }));
      appendLog(`scenario "${s.name}": ${out.filter((x) => x.ok).length}/${out.length} assertions passed`);
    } catch (e) {
      setScenResults((r) => ({ ...r, [s.id]: { results: [], error: failureLine("run", e, !!faultRef.current) } }));
    } finally {
      setRunningScen(null);
      await guarded("refresh", refreshEngineViews);
    }
  };

  const deleteScenario = (id: string) => {
    setScenarios((xs) => xs.filter((x) => x.id !== id));
    setScenResults((r) => {
      const next = { ...r };
      delete next[id];
      return next;
    });
  };

  const addAssert = (id: string, a: AssertStep) => {
    setScenarios((xs) => xs.map((s) => (s.id === id ? { ...s, asserts: [...s.asserts, a] } : s)));
  };

  const deleteAssert = (id: string, idx: number) => {
    setScenarios((xs) => xs.map((s) => (s.id === id ? { ...s, asserts: s.asserts.filter((_, i) => i !== idx) } : s)));
  };

  // Feed Monaco the ./.qinit client types (built from the deployed IDLs) so `c.` completes in .ts tests. The
  // test model is file:///<name>.test.ts, so "./.qinit" resolves to file:///.qinit.d.ts.
  const updateQinitTypes = () => {
    const monaco = monacoRef.current;
    if (!monaco) {
      return;
    }
    qinitLibRef.current?.dispose();
    const idls = Object.values(deployedRef.current).map((d) => d.idl);
    qinitLibRef.current = monaco.languages.typescript.typescriptDefaults.addExtraLib(genQinitDts(idls), "file:///.qinit.d.ts");
  };

  const onEditorMount: OnMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;
    setupQpi(monaco, editor);
    import("./qpi/hover").then((m) => m.registerQpiHover(monaco)).catch(() => undefined);
    editorOpenerRef.current?.dispose();
    definitionActionRef.current?.dispose();
    const workspaceOpener = {
      openCodeEditor(_source: Monaco.editor.ICodeEditor, resource: Monaco.Uri, selection?: Monaco.IRange | Monaco.IPosition) {
        const fileName = resource.path.replace(/^\/+/, "");
        const file = filesRef.current.find((candidate) => candidate.name === fileName);
        if (!file) {
          return false;
        }
        const line = selection && "startLineNumber" in selection ? selection.startLineNumber : selection?.lineNumber ?? 1;
        const column = selection && "startColumn" in selection ? selection.startColumn : selection?.column ?? 1;
        const lines = file.source.split("\n");
        let offset = 0;
        for (let index = 0; index < line - 1 && index < lines.length; index++) {
          offset += lines[index].length + 1;
        }
        offset += column - 1;
        if (activeNameRef.current === file.name) {
          requestAnimationFrame(() => applyJump(offset));
        } else {
          pendingJumpRef.current = { file: file.name, offset };
          selectFile(file.name);
        }
        return true;
      },
    };
    editorOpenerRef.current = monaco.editor.registerEditorOpener(workspaceOpener);
    definitionActionRef.current = editor.addAction({
      id: "qinit.goToCrossContractDefinition",
      label: "Go to cross-contract definition",
      keybindings: [monaco.KeyCode.F12],
      precondition: "editorLangId == cpp",
      contextMenuGroupId: "navigation",
      contextMenuOrder: 1.1,
      run(current) {
        const model = current.getModel();
        const position = current.getPosition();
        if (!model || !position) {
          return;
        }
        const target = crossContractDefinitionAt(model.getValue(), model.getOffsetAt(position));
        if (!target) {
          return;
        }
        const before = target.source.slice(0, target.offset).split("\n");
        workspaceOpener.openCodeEditor(
          current,
          monaco.Uri.from({ scheme: "file", path: `/${target.file}` }),
          { lineNumber: before.length, column: before[before.length - 1].length + 1 },
        );
      },
    });

    // Type the bun:test surface for .ts test files (the same module the qinit CLI tests import). The
    // per-project "./.qinit" client module can't be typed here — its module-not-found is ignored below.
    monaco.languages.typescript.typescriptDefaults.addExtraLib(
      `declare module "bun:test" {
  type Fn = () => any;
  interface Matchers {
    toBe(v: any): void; toEqual(v: any): void;
    toBeGreaterThan(v: number | bigint): void; toBeGreaterThanOrEqual(v: number | bigint): void;
    toBeLessThan(v: number | bigint): void; toBeLessThanOrEqual(v: number | bigint): void;
    toBeTruthy(): void; toBeFalsy(): void; toBeUndefined(): void; toBeDefined(): void;
    toContain(v: any): void; toThrow(message?: string): void;
  }
  export function test(name: string, fn: Fn): void;
  export function it(name: string, fn: Fn): void;
  export function expect(actual: any): Matchers & { not: Matchers; rejects: { toThrow(message?: string): Promise<void> } };
  export function beforeAll(fn: Fn): void;
  export function afterAll(fn: Fn): void;
  export function beforeEach(fn: Fn): void;
  export function afterEach(fn: Fn): void;
  export function describe(name: string, fn: Fn): void;
}`,
      "qinit-bun-test.d.ts",
    );
    monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
      target: monaco.languages.typescript.ScriptTarget.ES2020,
      allowNonTsExtensions: true,
      moduleResolution: monaco.languages.typescript.ModuleResolutionKind.NodeJs,
      lib: ["es2020", "dom"],
    });
    // 2307 / 2792 = "cannot find module" (the second is the nodenext-suggestion variant) — the generated
    // "./.qinit" client only exists in a qinit project, not here.
    monaco.languages.typescript.typescriptDefaults.setDiagnosticsOptions({ diagnosticCodesToIgnore: [2307, 2792] });

    // Aggregate all markers on the active model (qpi lexical + context, and clang) into the Problems panel.
    const refreshProblems = () => {
      const model = editor.getModel();
      if (!model) {
        return;
      }
      type Marker = { severity: number; message: string; startLineNumber: number; startColumn: number; source?: string; code?: unknown };
      const ms = monaco.editor.getModelMarkers({ resource: model.uri }) as Marker[];
      setProblems(ms.map((m): ProblemItem => ({ severity: m.severity, message: m.message, line: m.startLineNumber, col: m.startColumn, source: String(m.source ?? ""), code: String((m.code as { value?: unknown })?.value ?? m.code ?? "") })));
    };
    monaco.editor.onDidChangeMarkers(refreshProblems);
    editor.onDidChangeModel(refreshProblems);

    updateQinitTypes();
    setEditorReady(true);
  };

  // Jump the editor to a problem's location.
  const goToProblem = (p: ProblemItem) => {
    const editor = editorRef.current;
    if (!editor) {
      return;
    }
    editor.setPosition({ lineNumber: p.line, column: p.col });
    editor.revealLineInCenter(p.line);
    editor.focus();
  };

  // Move the cursor to a source offset in the active model and center it.
  const applyJump = (offset: number) => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    if (!editor || !model) {
      return;
    }
    const pos = model.getPositionAt(offset);
    editor.setPosition(pos);
    editor.revealLineInCenter(pos.lineNumber);
    editor.focus();
  };

  // Workspace-search result click: jump to file:line:col (switching tabs via the pending-jump path if needed).
  const jumpToMatch = (name: string, line: number, col: number) => {
    const file = ws.files.find((f) => f.name === name);
    if (!file) {
      return;
    }
    const lines = file.source.split("\n");
    let off = 0;
    for (let i = 0; i < line - 1 && i < lines.length; i++) {
      off += lines[i].length + 1;
    }
    off += col - 1;

    setSearchOpen(false);
    if (ws.active === name) {
      applyJump(off);
    } else {
      pendingJumpRef.current = { file: name, offset: off };
      selectFile(name);
    }
  };

  // Outline click: jump to a symbol's declaration in the active file (StateData field, function, procedure).
  const jumpToSymbol = (name: string) => {
    const off = definitionOffset(source, name);
    if (off !== null) {
      applyJump(off);
    }
  };

  // Debugger goto-source: a step -> its PUBLIC_*/PRIVATE_* declaration in the editor. The entry name comes
  // from the deployed contract's IDL (keyed by entry-point id); the offset is located in the LIVE file
  // source so it tracks edits made since deploy. System procedures (kind 2) have no user declaration to jump
  // to. If the contract lives in another tab, defer the cursor move until that file's model has swapped in.
  const jumpToStep = (step: DebugStep) => {
    const d = deployedRef.current[step.contract];
    if (!d) {
      return;
    }
    const entry = step.kind === 1 ? d.idl.procedures[String(step.entry)] : step.kind === 0 ? d.idl.functions[String(step.entry)] : undefined;
    const name = entry?.name;
    const file = contractFile(ws.files, step.contract);
    if (!name || !file) {
      return;
    }
    const off = definitionOffset(file.source, name);
    if (off === null) {
      return;
    }
    setDebug(null);
    if (ws.active === file.name) {
      applyJump(off);
    } else {
      pendingJumpRef.current = { file: file.name, offset: off };
      selectFile(file.name);
    }
  };

  // A goto-source jump that had to switch tabs fires once the target file's model is live.
  useEffect(() => {
    const pend = pendingJumpRef.current;
    if (!pend || pend.file !== ws.active) {
      return;
    }
    pendingJumpRef.current = null;
    const id = requestAnimationFrame(() => applyJump(pend.offset));
    return () => cancelAnimationFrame(id);
  }, [ws.active]);

  const errorCount = problems.filter((p) => p.severity === 8).length;
  const warnCount = problems.filter((p) => p.severity === 4).length;

  // Static analysis of the OTHER contract files — the active file is already covered live by the Problems
  // panel + in-editor squiggles, so excluding it keeps the two panels disjoint (no duplicated rows).
  const analysis = useMemo(() => analyzeWorkspace(ws.files.filter((f) => f.name !== ws.active)), [ws.files, ws.active]);
  const analysisCounts = severityCounts(analysis);

  // Open the bottom panel on a given tab (used by the toolbar / command palette).
  const openBottom = (tab: "problems" | "analysis") => {
    setBottomTab(tab);
    setProblemsOpen(true);
  };

  // Keep the open-tabs list self-consistent with the workspace: drop tabs whose file is gone, and make
  // sure the active file is always an open tab. This lets the file handlers stay simple — selecting,
  // creating or deleting a file just updates `ws`, and the right tabs follow.
  useEffect(() => {
    if (!loaded) {
      return;
    }
    setOpenTabs((prev) => {
      const valid = prev.filter((n) => ws.files.some((f) => f.name === n));
      const next = valid.includes(ws.active) ? valid : [...valid, ws.active];
      const same = next.length === prev.length && next.every((v, i) => v === prev[i]);
      return same ? prev : next;
    });
  }, [ws.files, ws.active, loaded]);

  // The right-hand ENGINE panel mirrors the file you're editing: switching tab/file points it at that
  // contract's deployment (state + call forms), or clears it when the active contract isn't deployed yet.
  useEffect(() => {
    setSelected(deployed[contractName] ? contractName : null);
  }, [contractName, deployed]);

  // Close a tab. The last tab can't be closed (the editor always needs an active file); closing the
  // active tab moves focus to the nearest surviving neighbour.
  const closeTab = (name: string, e: { stopPropagation(): void }) => {
    e.stopPropagation();
    if (openTabs.length <= 1) {
      return;
    }
    const idx = openTabs.indexOf(name);
    const remaining = openTabs.filter((n) => n !== name);
    setOpenTabs(remaining);
    if (name === ws.active) {
      const fallback = remaining[Math.min(idx, remaining.length - 1)];
      setWs((w) => ({ ...w, active: fallback }));
    }
  };

  // Latest "close the active tab" closure, read by the once-registered keybind listener below.
  const closeActiveTabRef = useRef<() => void>(() => undefined);
  closeActiveTabRef.current = () => closeTab(ws.active, { stopPropagation() {} });

  // IDE-wide keybinds. Capture phase so these beat Monaco's own Ctrl+P / Ctrl+Shift+P when the editor is
  // focused. Ctrl+P = quick-open files; Ctrl+Shift+P = command palette; Ctrl+W = close the active tab.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) {
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "p") {
        e.preventDefault();
        e.stopPropagation();
        setPalette(e.shiftKey ? "command" : "file");
      } else if (k === "f" && e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        setSearchOpen(true);
      } else if (k === "w" && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        closeActiveTabRef.current();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);

  // A tab is dirty when its source has unbuilt edits — i.e. it compiled clean once, then changed.
  const isDirty = (name: string): boolean =>
    name in built && built[name] !== (ws.files.find((f) => f.name === name)?.source ?? "");

  // Drag a column splitter. The explorer grows with the cursor; the engine (right) grows as it moves left.
  const startResize = (which: "explorer" | "engine", e: { clientX: number; preventDefault(): void }) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = which === "explorer" ? explorerW : engineW;

    const onMove = (ev: MouseEvent) => {
      const dx = ev.clientX - startX;
      // Drag-to-collapse: dragging a panel below its min width past a snap threshold folds it to the rail
      // (its width is kept, so re-expanding restores it). Otherwise clamp within the panel's size range.
      if (which === "explorer") {
        const intended = startW + dx;
        if (intended < 110) {
          setLeftHidden(true);
          onUp();
          return;
        }
        setExplorerW(Math.max(160, Math.min(380, intended)));
      } else {
        const intended = startW - dx;
        if (intended < 200) {
          setRightHidden(true);
          onUp();
          return;
        }
        setEngineW(Math.max(280, Math.min(560, intended)));
      }
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  };

  // Drag the console's top edge — moving up grows the console (and shrinks the engine views above it).
  const startResizeConsole = (e: { clientY: number; preventDefault(): void }) => {
    e.preventDefault();
    const startY = e.clientY;
    const startH = consoleH;

    const onMove = (ev: MouseEvent) => {
      const dy = startY - ev.clientY;
      setConsoleH(Math.max(120, Math.min(window.innerHeight - 220, startH + dy)));
    };
    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    document.body.style.cursor = "row-resize";
    document.body.style.userSelect = "none";
  };

  // put a build's problems on the files they are in, as "qinit" markers. `builtFile` is the file that was built; a
  // callee's problem names its own file. A file with no open model gets no marker — the console names it instead.
  const applyBuildMarkers = (builtFile: string, diagnostics: CompileResult["diagnostics"]) => {
    const monaco = monacoRef.current;
    if (!monaco) {
      return;
    }
    const byFile = new Map<string, CompileResult["diagnostics"]>([[builtFile, []]]);
    for (const d of diagnostics) {
      const file = d.file ?? builtFile;
      byFile.set(file, [...(byFile.get(file) ?? []), d]);
    }

    for (const [file, found] of byFile) {
      const model = monaco.editor.getModels().find((m: Monaco.editor.ITextModel) => fileOfModel(m) === file);
      if (!model) {
        continue;
      }
      // the editor's own lint already marks a verifier rule on this line, with its quick fix; a second marker would only repeat it.
      const linted = new Set(monaco.editor.getModelMarkers({ resource: model.uri, owner: "qpi" }).map((m: Monaco.editor.IMarker) => `${String((m.code as { value?: unknown })?.value ?? m.code)}:${m.startLineNumber}`));
      const lineCount = model.getLineCount();
      monaco.editor.setModelMarkers(model, "qinit", found.filter((d) => !linted.has(`${d.code}:${d.line}`)).map((d) => {
        const line = Math.min(Math.max(d.line, 1), lineCount);
        // a located problem covers the word it points at; one that names only a line covers the line's text.
        const word = d.column > 1 ? model.getWordAtPosition({ lineNumber: line, column: d.column }) : null;
        const startColumn = word ? word.startColumn : d.column > 1 ? d.column : model.getLineFirstNonWhitespaceColumn(line) || 1;
        const endColumn = word ? word.endColumn : d.column > 1 ? d.column + 1 : model.getLineMaxColumn(line);
        return {
          severity: d.severity === "error" ? monaco.MarkerSeverity.Error : monaco.MarkerSeverity.Warning,
          message: d.message,
          startLineNumber: line,
          startColumn,
          endLineNumber: line,
          endColumn,
          source: "qinit",
          code: d.code,
        };
      }));
    }
  };

  // Remix's loop, compiler out-of-band: on an idle pause the editor source is compiled in the background
  // (non-blocking — typing is fed by the instant local QPI layer) and the compiler's diagnostics
  // land as "qinit" markers. Coalesced (single in-flight + trailing re-run), deduped (skip unchanged
  // buffers), and the wasm/idl is kept warm so ▶ Deploy & Run needs no extra compile.
  const runAutoCompile = useCallback(async () => {
    const src = sourceRef.current;
    const name = contractNameRef.current;
    const fileName = activeNameRef.current;
    // only a header is a contract. A test, a gtest or a plain file gets no background build: clear any stale markers and stay idle.
    if (fileKind(fileName) !== "contract") {
      applyBuildMarkers(fileName, []);
      setDiag({ state: "idle", count: 0 });
      return;
    }

    // keyed on the file as well: a copy of a contract has the same source but is a different build.
    const sent = `${fileName}\n${src}`;
    if (!src.trim() || sent === autoSentRef.current) {
      return;
    }
    if (autoBusyRef.current) {
      autoDirtyRef.current = true; // an edit is mid-flight; re-run once the current pass finishes
      return;
    }

    autoBusyRef.current = true;
    autoSentRef.current = sent;
    const seq = ++autoSeqRef.current;
    setDiag((d) => ({ ...d, state: "checking" }));

    let res: CompileResult | null = null;
    try {
      const slot = assignSlot(deployedRef.current, name);
      const callees = resolveCallees(filesRef.current, deployedRef.current, src);
      res = await compileInBrowser({ source: src, name, slot, callees });
    } catch {
      res = null;
    }
    autoBusyRef.current = false;

    if (autoDirtyRef.current) {
      autoDirtyRef.current = false;
      void runAutoCompile(); // pick up the newest buffer
    }
    if (seq !== autoSeqRef.current) {
      return; // superseded by a newer run
    }

    const errs = res ? res.diagnostics.filter((d) => d.severity === "error").length : 0;
    if (!res || (!res.ok && errs === 0)) {
      // no verdict on this source: keep the markers it had, say so, and let the next pause try it again.
      autoSentRef.current = "";
      setDiag({ state: "failed", count: 0, note: res?.error ?? "the in-browser compiler did not answer" });
      return;
    }

    applyBuildMarkers(fileName, res.diagnostics);
    setDiag({ state: errs ? "error" : "ok", count: errs });

    if (res.ok && res.wasm && res.idl) {
      warmRef.current = { source: src, name, res }; // warm artifact for an instant deploy
      setBuilt((b) => ({ ...b, [fileName]: src })); // clears this file's dirty dot
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads only refs; intentionally stable
  }, []);

  // Debounce: re-arm on each edit, fire the background compile after an idle pause.
  // A file that just opened has no typing pause to wait for, so it is checked at once.
  useEffect(() => {
    const opened = checkedFileRef.current !== activeNameRef.current;
    const t = setTimeout(() => {
      checkedFileRef.current = activeNameRef.current;
      void runAutoCompile();
    }, opened ? 0 : 800);
    return () => clearTimeout(t);
  }, [source, contractName, runAutoCompile]);

  // Spin up the in-process engine: create it, start the auto-ticker, fund the dev accounts, publish the
  // first tick. Idempotent — returns the running engine if already up. Called on mount (so the testnet
  // panel is live from the start) and before the first deploy.
  // Fetch a built-in system contract's source (QX, …), compile it in the browser, and deploy it into the
  // in-browser virtual node at its canonical index, then register it like any deployed contract so the call
  // forms + inspector work. A contract that invokes lower-index siblings (QSWAP → QX) fails standalone with
  // "no callee IDL" — the retry compiles it with every lower-index system contract as a callee.
  const deploySystem = useCallback(async (eng: IdeEngine, name: string): Promise<boolean> => {
    appendLog(`compiling system contract ${name}…`);
    const src = await fetchSystemSource(name);
    if ("error" in src) {
      appendLog(`✗ ${name}: ${src.error}`);
      notify.error(errorMessage(src.error, `Deploy of system contract ${name} failed`));
      return false;
    }
    const cname = src.stateType ?? src.name;

    let res = await compileInBrowser({ source: src.source, name: cname, slot: src.index, system: true });
    if (!res.ok) {
      const all = await fetchSystemSources();
      const callees = "error" in all
        ? []
        : all.filter((o) => o.index < src.index).map((o) => ({ name: o.stateType ?? o.name, source: o.source, slot: o.index }));
      if (callees.length) {
        appendLog(`  retrying with ${callees.length} lower-index system contracts as callees…`);
        const retry = await compileInBrowser({ source: src.source, name: cname, slot: src.index, callees, system: true });
        if (retry.ok) {
          res = retry;
        }
      }
    }
    if (!res.ok || !res.wasm || !res.idl) {
      const why = res.error ?? (res.diagnostics.length ? `${res.diagnostics.length} compile problem(s)` : "compile failed");
      appendLog(`✗ ${name}: ${why}`);
      res.diagnostics.slice(0, 8).forEach((d) => appendLog(`  ${d.severity} ${name}.h:${d.line}:${d.column} — ${d.message}`));
      notify.error(errorMessage(why, `Deploy of system contract ${name} failed`));
      return false;
    }
    appendLog(`  compiled in browser (${Math.round(res.ms ?? 0)} ms)`);

    // Wrap the in-engine deploy: a throw here (e.g. wasm instantiation) must not leave the UI stuck on
    // "compiling…" with no feedback — surface it as an error like a compile failure.
    try {
      const wasm = base64ToBytes(res.wasm);
      await eng.deploy(src.index, wasm, res.idl);
      eng.registerSource(src.index, src.source, cname);
      const address = await eng.addressOf(src.index);
      deployedRef.current = { ...deployedRef.current, [name]: { name, slot: src.index, address, idl: res.idl, source: src.source, wasm, calls: [] } };
      setDeployed({ ...deployedRef.current });
      appendLog(`deployed system ${name} → slot ${src.index}`);
      return true;
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e);
      appendLog(`✗ ${name}: deploy failed — ${why}`);
      notify.error(errorMessage(why, `Deploy of system contract ${name} failed`));
      return false;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads only refs / stable setters
  }, []);

  // Ctrl+click on a system-contract chip: fetch its source and show it in the read-only popup.
  const viewSystem = async (name: string): Promise<void> => {
    const src = await fetchSystemSource(name);
    if ("error" in src) {
      appendLog(`✗ ${name}: ${src.error}`);
      notify.error(errorMessage(src.error, `Couldn't load the ${name} source`));
      return;
    }
    setSysView(src);
  };

  // Toggle a system contract on the in-browser node (deploy + persist when adding; remove + undeploy when off).
  const toggleSystem = async (name: string): Promise<void> => {
    if (sysSel.includes(name) || name in deployedRef.current) {
      // Drop it from the selection + the deployed view; it stays armed in the engine until the next reload (the
      // in-browser node has no live undeploy), and re-adding redeploys over the same slot.
      setSysSel((s) => s.filter((n) => n !== name));
      setDeployed((d) => { const next = { ...d }; delete next[name]; return next; });
      delete deployedRef.current[name];
    } else if (await deploySystem(await ensureEngine(), name)) {
      setSysSel((s) => [...new Set([...s, name])]);
    }
  };

  const ensureEngine = useCallback((): Promise<IdeEngine> => {
    if (engineRef.current) {
      return Promise.resolve(engineRef.current);
    }
    if (engineInitRef.current) {
      return engineInitRef.current; // a start is already in flight — share it
    }
    const generation = engineGenerationRef.current;
    let created: IdeEngine | null = null;
    const pending = (async () => {
      const { IdeEngine } = await import("./engine/proxy");
      if (generation !== engineGenerationRef.current) throw new Error("virtual node initialization superseded");
      const eng = new IdeEngine();
      created = eng;
      const active = () => generation === engineGenerationRef.current;
      const requireActive = () => {
        if (active()) return;
        eng.dispose();
        throw new Error("virtual node initialization superseded");
      };
      eng.onTick = (info) => { if (active()) setEngineInfo(info); };
      eng.onMemory = (usage) => { if (active()) setEngineMemory(memorySnapshot(usage)); };
      eng.onLog = (e) => { if (active()) setEngineLog((l) => [...l.slice(-999), e]); }; // buffer the engine's diagnostic stream for the popup
      // the node was rebuilt after a stopped or timed-out call. When its earlier calls could not be replayed the chain is
      // at genesis again, so what the page shows of them goes too.
      eng.onRestart = (historyKept) => {
        if (!active()) return;
        if (!historyKept) {
          clearSession();
          appendLog("the earlier calls could not be replayed after the restart — the chain is back at genesis, contracts deployed");
        }
        void guarded("refresh", refreshEngineViews);
      };
      // A fault is terminal — the chain stops. Usually the contract trapping rather than a Qinit bug, so
      // this is a toast, not a crash report; the engine log carries it into one if a real crash follows.
      eng.onFault = (f) => {
        if (!active()) return;
        markFault(f);
        const line = describeFault(f);
        appendLog(line);
        notify.error(line);
      };

      eng.onTxProcessed = ({ key, name, contract, tick, moneyFlew, executed, detail }) => {
        if (!active()) return;
        // "not executed": the tick took the transaction but the procedure never ran, e.g. a transfer above the signer's balance.
        setOutputs((o) => ({ ...o, [key]: executed ? `applied ✓ @ tick ${tick}${moneyFlew ? " · qu moved" : ""}` : `not executed @ tick ${tick} — the procedure did not run` }));
        appendLog(executed ? `${name}() processed @ tick ${tick}` : `${name}() was included @ tick ${tick} but not executed`);
        setTxLog((l) => [{ key, name, tick, moneyFlew, executed, contract, detail }, ...l].slice(0, 300));
        // always replace: a call with no trace of its own must not keep showing the one before it.
        setTxDetail((t) => {
          const next = { ...t };
          if (detail) next[key] = detail;
          else delete next[key];
          return next;
        });
        if (detail) {
          if (detail.caller !== "(none)") appendLog(`  caller ${shortId(detail.caller)}`);
          if (detail.in !== "(none)") appendLog(`  in ${detail.in}`);
          detail.diff.forEach((d) => appendLog(`  Δ ${d.label}: ${d.text}`));
          detail.hostCalls.forEach((h) => appendLog(`  host ${h}`));
          detail.logs.forEach((l) => appendLog(`  log ${l}`));
          detail.callees.forEach((callee) => {
            appendLog(`  ↳ ${callee.contract}.${callee.label}`);
            callee.diff.forEach((d) => appendLog(`    Δ ${d.label}: ${d.text}`));
            callee.logs.forEach((l) => appendLog(`    log ${l}`));
          });
          detail.prints.forEach((line) => appendLog(`  print ${line}`));
        }
        eng.ensureAccounts().then((a) => refreshBalances(a)).catch(() => undefined);
        void refreshState(contract);
        setAssetsView(eng.assets());
      };
      eng.start();
      requireActive();
      engineRef.current = eng;
      const accs = await eng.ensureAccounts();
      requireActive();
      setAccounts(accs);
      setCaller(accs[0]?.id ?? "");
      void refreshBalances(accs);
      const info = await eng.info();
      requireActive();
      setEngineInfo(info);
      setEpochLen(eng.epochLength());
      setPendingEpochLen(eng.pendingEpochLength());
      // Re-seed the project's chosen system contracts onto the fresh node (compiled by the backend, cached).
      for (const name of BACKEND_ENABLED ? projectRef.current?.systemContracts ?? [] : []) {
        requireActive();
        await deploySystem(eng, name).catch(() => false);
      }
      requireActive();
      setEngineStartup("done");
      return eng;
    })();
    engineInitRef.current = pending;
    void pending.catch(() => {
      // a start that failed part-way left an engine with no accounts behind. Reusing it kept the accounts panel
      // empty until a reload: drop it, so the next call starts a whole one.
      if (created && engineRef.current === created) {
        engineRef.current = null;
      }
      created?.dispose();
      if (engineInitRef.current === pending) {
        engineInitRef.current = null;
        setEngineStartup("error");
      }
    });
    return pending;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads only refs / stable setters; intentionally stable
  }, []);

  // Bring the testnet panel up on load — accounts funded, clock ticking, controls usable before any deploy. Also
  // what "retry" runs after a start that failed. ensureEngine itself records how the start went.
  const startEngine = useCallback(() => {
    setEngineStartup("loading");
    void ensureEngine().catch(() => undefined);
  }, [ensureEngine]);

  useEffect(() => {
    startEngine();
  }, [startEngine]);

  // System-contract catalog for the picker (backend-served; [] if the backend/snapshot isn't available).
  useEffect(() => {
    void fetchSystemCatalog().then(setSysCatalog).catch(() => undefined);
  }, []);

  // Compile + deploy the active contract and the whole graph it calls. Each CALL/INVOKE_OTHER_CONTRACT(<Name>)
  // resolves to the project's <Name>.h, which is deployed FIRST at a lower slot (the qubic lower-index rule),
  // so a single ▶ brings up the whole graph. Post-order DFS: callees land before their callers.
  // `freshSlotFor` names a contract to leave off the rebuilt chain first, so its new build lands on a clean slot
  // (the developer's answer to a refused layout change). `root` is the contract to build: the one the panel is
  // about, unless a test run is bringing another one up to date. Resolves true once it is deployed.
  const runCompile = async (freshSlotFor?: string, root: string = contractName): Promise<boolean> => {
    const target = contractFile(filesRef.current, root);
    if (!target) {
      appendLog("nothing to build — open a contract (.h) file first");
      return false;
    }

    setPhase("compiling");
    setLayoutRefusal(null);
    setBuiltName(root);

    const done = new Map<string, number>(); // name -> slot deployed this pass
    const visiting = new Set<string>(); // cycle guard
    let failed: CompileResult | null = null; // the compile that stopped the build, for the red panel

    // the file behind a contract name. Two files of one stem would make the open file and the code that runs differ.
    const fileOf = (name: string): WorkspaceFile | undefined => {
      const matches = filesRef.current.filter((f) => fileKind(f.name) === "contract" && baseName(f.name) === name);
      if (matches.length > 1) {
        throw new Error(`two files define a contract named ${name}: ${matches.map((f) => f.name).join(" and ")} — a contract is known by its file name, so rename one`);
      }
      return matches[0];
    };

    const deployNode = async (eng: IdeEngine, name: string, src: string, fileName: string): Promise<number> => {
      const seen = done.get(name);
      if (seen !== undefined) {
        return seen;
      }
      if (visiting.has(name)) {
        throw new Error(`circular inter-contract calls involving ${name}`);
      }
      visiting.add(name);

      // Deploy every callee first; the caller must sit above the highest of them.
      const calleeArgs: { name: string; source: string; slot: number; file: string }[] = [];
      let floor = SLOT_BASE;
      for (const cn of scanCallees(src)) {
        const f = fileOf(cn);
        if (!f) {
          throw new Error(`${name} calls '${cn}', but there's no ${cn}.h in this project`);
        }
        const cslot = await deployNode(eng, cn, f.source, f.name);
        calleeArgs.push({ name: cn, source: f.source, slot: cslot, file: f.name });
        floor = Math.max(floor, cslot + 1);
      }

      const slot = slotAtOrAbove(deployedRef.current, name, floor);
      appendLog(calleeArgs.length
        ? `compiling ${name} (slot ${slot}) → calls ${calleeArgs.map((c) => c.name).join(", ")}…`
        : `compiling ${name} (slot ${slot})…`);

      // A leaf contract with a warm background-compiled artifact deploys instantly; everything else builds fresh.
      const warm = warmRef.current;
      const cached = calleeArgs.length === 0 && warm && warm.source === src && warm.name === name ? warm.res : null;
      const fresh = cached ? null : await compileInBrowser({ source: src, name, slot, callees: calleeArgs });
      const res = cached ?? fresh!;
      if (fresh) {
        appendLog(`  compiled in browser (${Math.round(fresh.ms ?? 0)} ms)`);
      }
      if (name === root) {
        setResult(res);
      }
      applyBuildMarkers(fileName, res.diagnostics);
      if (!res.ok || !res.wasm || !res.idl) {
        const errors = res.diagnostics.filter((d) => d.severity === "error");
        // surface the Problems panel automatically when the open contract has compile errors.
        if (name === root && errors.some((d) => !d.file || d.file === fileName)) {
          setProblemsOpen(true);
        }

        const elsewhere = [...new Set(errors.map((d) => d.file ?? fileName))].filter((f) => f !== target.name);
        const why = res.error ?? (errors.length ? `${errors.length} compile problem${errors.length === 1 ? "" : "s"}${elsewhere.length ? ` in ${elsewhere.join(", ")}` : " — see the editor"}` : "compile failed");
        appendLog(`✗ ${name}: ${why}`);

        // A compiler failure (worker crash/timeout) carries an `error` but no located diagnostics —
        // surface it loudly. Real compile errors (with diagnostics) already open the editor.
        if (res.error && res.diagnostics.length === 0) {
          notify.error(errorMessage(res.error, `Build of ${name} failed`));
        }

        res.diagnostics.slice(0, 8).forEach((d) => appendLog(`  ${d.severity} ${d.file ?? fileName}:${d.line}:${d.column} — ${d.message}`));
        failed = res;
        throw new Error(why);
      }

      // the old state bytes stay in the slot. A changed StateData would be read under the new offsets unless a MIGRATE
      // handler that can run rewrites it, so refuse the way `qinit deploy` does.
      const previous = deployedRef.current[name];
      const refusal = previous?.idl.layout && res.idl.layout && previous.slot === slot ? stateCarryoverRejection(name, previous.idl.layout, res.idl.layout, LAYOUT_RECOVERY) : null;
      if (refusal) {
        setLayoutRefusal(name);
        throw new Error(refusal);
      }

      const wasmBytes = base64ToBytes(res.wasm);
      await eng.deploy(slot, wasmBytes, res.idl);
      eng.registerSource(slot, src, name); // so the step debugger decodes this contract's StateData
      const address = await eng.addressOf(slot);
      deployedRef.current = { ...deployedRef.current, [name]: { name, slot, address, idl: res.idl, source: src, wasm: wasmBytes, calls: calleeArgs.map((c) => c.name) } };
      appendLog(`deployed ${res.idl.name} → slot ${slot} · ${res.size} B · ${shortId(address)}`);

      visiting.delete(name);
      done.set(name, slot);
      return slot;
    };

    try {
      const eng = await ensureEngine();

      // a halted chain is rebuilt before the build, so the fixed contract can deploy. The contract that halted it is
      // left out: its old build would halt the chain again, and this build puts it back when it is part of the graph.
      const halted = faultRef.current;
      const culprit = halted && Object.values(deployedRef.current).find((d) => d.slot === halted.slot);
      const leftOut = [culprit?.name, freshSlotFor].filter((name): name is string => !!name && name in deployedRef.current);
      if (halted || leftOut.length) {
        const rest = { ...deployedRef.current };
        for (const name of leftOut) {
          delete rest[name];
        }
        deployedRef.current = rest;
        setDeployed(rest);
        await eng.reset(deployImages());
        markFault(null);
        clearSession();
        appendLog(halted
          ? `chain was halted — reset to genesis before this build${culprit && culprit.name !== root ? `; ${culprit.name} halted it and is no longer deployed` : ""}`
          : `chain reset to genesis — ${freshSlotFor} deploys on a clean slot`);
      }

      fileOf(root); // refuses a stem two files share before anything is built
      await deployNode(eng, root, target.source, target.name);

      setDeployed(deployedRef.current);
      setSelected(root);
      setEngineInfo(await eng.info());
      setPhase("ready");
      setBuilt((b) => {
        const next = { ...b };
        for (const nm of done.keys()) {
          const file = contractFile(ws.files, nm);
          if (file) {
            next[file.name] = deployedRef.current[nm].source; // clear each deployed file's dirty dot
          }
        }
        return next;
      });
      void refreshBalances(await eng.ensureAccounts());
      for (const nm of done.keys()) {
        void refreshState(nm);
      }
      setAssetsView(eng.assets()); // INITIALIZE may have issued assets on deploy
      updateQinitTypes(); // refresh the ./.qinit client types for .ts test completion
      return true;
    } catch (e) {
      setPhase("error");
      const line = failureLine("deploy", e, !!faultRef.current);
      appendLog(line);
      // the red panel repeats the console's reason; "0 compile problem(s)" was all it said for a failure that was not a compile error.
      const stopped = failed as CompileResult | null;
      setResult({ ok: false, diagnostics: stopped?.diagnostics ?? [], error: line.replace(/^deploy failed: /, "") });
      return false;
    }
  };

  // Build entry point. In a collab session, only one build per project may run at a time — claim the shared
  // lock first (deterministic tiebreak for simultaneous clicks) and release it when the build settles.
  const compile = async (freshSlotFor?: string) => {
    if (collab) {
      if (collabApi.building.byOther) {
        appendLog(`${collabApi.building.by} is building — one build per project at a time`);
        return;
      }
      const granted = await collabApi.claimBuild();
      if (!granted) {
        appendLog("another collaborator just started a build — try again in a moment");
        return;
      }
    }
    try {
      await runCompile(freshSlotFor);
    } finally {
      if (collab) {
        collabApi.releaseBuild();
      }
    }
  };

  // Run the active .ts test file in-page against the engine. The runner deploys each contract's built wasm on a
  // fresh chain per test, so a contract edited since its last build is built again first: the tests would
  // otherwise pass or fail on code that is no longer in the editor.
  const runTestFile = async () => {
    const title = ws.active;
    const stop = new AbortController();
    testStopRef.current = stop;
    // closing the panel ends the run (closeTests): whatever it still reports must not bring the panel back.
    const show = (run: TestRun) => {
      if (testStopRef.current === stop) {
        setTestRun(run);
      }
    };
    show({ results: [], running: true, title });
    try {
      for (const name of importedContracts(source)) {
        const file = contractFile(filesRef.current, name);
        if (!file || deployedRef.current[name]?.source === file.source) {
          continue;
        }
        const built = await runCompile(undefined, name);
        if (stop.signal.aborted) {
          return;
        }
        if (!built) {
          show({ results: [{ name: "(runner)", ok: false, ms: 0, error: `${name} did not build — fix it (see Problems and the console), then run the tests again`, logs: [] }], running: false, title });
          return;
        }
      }
      const eng = await ensureEngine();
      const accs = await eng.ensureAccounts();
      const contracts: Record<string, TestContract> = {};
      for (const d of Object.values(deployedRef.current)) {
        contracts[d.name] = { name: d.name, slot: d.slot, idl: d.idl, source: d.source, wasm: d.wasm };
      }
      const results = await runTests(source, { eng, contracts, accounts: accs, onChainReset: () => chainReplaced("the test run") }, {
        signal: stop.signal,
        onProgress: (partial) => show({ results: partial, running: true, title }),
      });
      show({ results, running: false, title });
    } catch (e) {
      show({ results: [{ name: "(runner)", ok: false, ms: 0, error: failureLine("the run", e, !!faultRef.current), logs: [] }], running: false, title });
    } finally {
      void guarded("refresh", refreshEngineViews);
    }
  };

  // Closing the results panel ends the run it shows. Left running, the run reopened the panel with its next
  // result and a second run could be started on the same chain.
  const closeTests = () => {
    testStopRef.current?.abort();
    testStopRef.current = null;
    setTestRun(null);
  };

  const sel = selected ? deployed[selected] : null;

  // the deployed build is older than its file: calls and scenarios still run the older code, and the footer says so.
  const builtFile = contractFile(ws.files, builtName);
  const builtDeploy = deployed[builtName];
  const deployStale = !fault && phase === "ready" && !!builtFile && !!builtDeploy && builtDeploy.source !== builtFile.source;

  const runFunction = async (id: string, entry: IdlEntry, input: InputDraft) => {
    const eng = engineRef.current;
    if (!eng || !sel || pendingCall) {
      return;
    }
    const key = `${sel.name}:f:${id}`;
    setPendingCall(key);
    try {
      setTxDetail((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
      const result = await eng.callFunctionDetailed(sel.slot, id, entry, buildInput(entry.inFields, input));
      const text = outputText(nameOutput(entry, result.output));
      setOutputs((p) => ({ ...p, [key]: text }));
      appendLog(`${sel.name}.${entry.name}() → ${text}`);
      if (result.detail) {
        setTxDetail((current) => ({ ...current, [key]: result.detail! }));
        result.detail.hostCalls.forEach((h) => appendLog(`  host ${h}`));
        result.detail.logs.forEach((l) => appendLog(`  log ${l}`));
        result.detail.prints.forEach((line) => appendLog(`  print ${line}`));
      }
    } catch (e) {
      appendLog(failureLine(entry.name, e, !!faultRef.current));
    } finally {
      setPendingCall((current) => current === key ? null : current);
    }
  };

  const runProcedure = async (id: string, entry: IdlEntry, input: InputDraft, typedValue: string) => {
    const eng = engineRef.current;
    if (!eng || !sel || pendingCall) {
      return;
    }
    const key = `${sel.name}:p:${id}`;
    setPendingCall(key);
    try {
      // the row's result and detail both belong to the previous run of this procedure.
      const drop = <T,>(current: Record<string, T>): Record<string, T> => {
        const next = { ...current };
        delete next[key];
        return next;
      };
      setOutputs(drop);
      setTxDetail(drop);

      const value = parseQu(typedValue, "value");
      // the node takes a transfer the balance cannot cover and drops it at tick assembly, so the procedure would never run.
      const held = await eng.balanceOf(caller);
      if (value > held) {
        throw new Error(`acct ${shortId(caller)} holds ${held.toLocaleString("en-US")} qus, below the ${value.toLocaleString("en-US")} qus value — lower the value or fund the account`);
      }

      const sent = await eng.submitProcedure(sel.slot, id, entry, buildInput(entry.inFields, input), key, { seed: callerSeed(), amount: value }, { name: sel.name, source: sel.source });
      appendLog(`${sel.name}.${entry.name}() from acct ${shortId(caller)}${value ? ` · ${value.toLocaleString("en-US")} qus` : ""} → ${sent.executed ? "applied" : "not executed"} @ tick ${sent.targetTick}`);
    } catch (e) {
      appendLog(failureLine(entry.name, e, !!faultRef.current));
    } finally {
      setPendingCall((current) => current === key ? null : current);
    }
  };

  // give up on a call that will not come back; the engine fails it and rebuilds the node from the session's history.
  const stopCall = () => engineRef.current?.cancelPending("stopped — the virtual node was restarted");

  const idl = sel?.idl ?? null;
  const procedures = idl ? Object.entries(idl.procedures) : [];
  const functions = idl ? Object.entries(idl.functions) : [];
  const pickedCalls = sel ? callSelection[sel.name] : undefined;
  const selectedProcedure = procedures.find(([id]) => id === pickedCalls?.procedure) ?? procedures[0] ?? null;
  const selectedFunction = functions.find(([id]) => id === pickedCalls?.function) ?? functions[0] ?? null;
  const selectCall = (kind: "procedure" | "function", id: string) => {
    if (!sel) return;
    setCallSelection((current) => ({
      ...current,
      [sel.name]: { ...current[sel.name], [kind]: id },
    }));
  };

  // the new-file action: open the explorer's own input, which cleans the name and refuses a duplicate.
  const promptNewFile = () => {
    setLeftHidden(false);
    setNewFileSignal((n) => n + 1);
  };

  // Quick-open lists the workspace files; the command palette lists IDE actions. Built only while open.
  const paletteItems: PaletteItem[] =
    palette === "file"
      ? ws.files.filter((f) => fileLabel(f.name) !== KEEP_FILE).map((f) => ({ id: f.name, label: f.name, hint: f.name === ws.active ? "open" : undefined, run: () => selectFile(f.name) }))
      : palette === "command"
        ? [
            { id: "compile", label: "Compile & Run", run: () => void compile() },
            { id: "pause", label: paused ? "Engine: resume auto-tick" : "Engine: pause auto-tick", run: togglePause },
            { id: "step1", label: "Engine: step +1 tick", run: () => void stepTicks(1) },
            { id: "step10", label: "Engine: step +10 ticks", run: () => void stepTicks(10) },
            { id: "epoch", label: "Engine: advance epoch", run: () => void advanceEpoch() },
            { id: "reset", label: "Engine: reset chain", run: () => void resetChain() },
            { id: "replay", label: "Engine: replay session", run: () => void replayChain() },
            { id: "save", label: "Save project", hint: "Ctrl S", run: saveNow },
            { id: "format", label: "Format document", hint: "Shift Alt F", run: () => void editorRef.current?.getAction("editor.action.formatDocument")?.run() },
            { id: "search", label: "Search in files", hint: "Ctrl Shift F", run: () => setSearchOpen(true) },
            { id: "analysis", label: "Static analysis: scan workspace", run: () => openBottom("analysis") },
            ...(BACKEND_ENABLED ? [
              { id: "gh-import", label: "Import from GitHub…", run: () => setGithub("import") },
              { id: "gh-export", label: "Export as Gist…", run: () => setGithub("export") },
            ] : []),
            { id: "newfile", label: "New file…", run: promptNewFile },
            { id: "close", label: "Close active tab", hint: "Ctrl W", run: () => closeActiveTabRef.current() },
            { id: "share", label: "Share workspace link", run: () => void share() },
            { id: "projects", label: "Go to projects home", run: () => navigate("/ide") },
            ...EDITOR_THEMES.map((t) => ({ id: `etheme-${t.id}`, label: `Editor theme: ${t.label}`, run: () => pickEditorTheme(t.id) })),
          ]
        : [];

  const startup = { projectReady: loaded, editorReady, compiler: compilerStartup, engine: engineStartup };
  const startupSteps = ideStartupSteps(startup);
  const showStartup = ideStartupPending(startup);

  if (!loaded) return <SplashScreen label="Opening workspace" steps={startupSteps} />;

  return (
    <div style={{ height: "100vh", display: "flex", flexDirection: "column", background: color.void, color: color.textLight, fontFamily: font.body, overflow: "hidden" }}>
      {showStartup && <SplashScreen label="Preparing editor" steps={startupSteps} />}
      <style dangerouslySetInnerHTML={{ __html: KEYFRAMES }} />
      <style dangerouslySetInnerHTML={{ __html: `::-webkit-scrollbar{width:11px;height:11px}::-webkit-scrollbar-track{background:${color.void}}::-webkit-scrollbar-thumb{background:${color.hair2};border:3px solid ${color.void}}::-webkit-scrollbar-thumb:hover{background:${color.accent}}::-webkit-scrollbar-corner{background:${color.void}}*{scrollbar-width:thin;scrollbar-color:${color.hair2} ${color.void}}.pix-resizer{transition:background .1s}.pix-resizer:hover{background:${color.accent}66}.pix-rail{transition:background .1s,color .1s}.pix-rail:hover{background:${color.panel};color:${color.textLight}}.pix-collapse{opacity:0;transition:opacity .1s}.pix-resizer:hover .pix-collapse{opacity:1}.pix-collapse:hover{color:${color.accent} !important;border-color:${color.accent} !important}.pix-problem-row:hover{background:#ffffff0a}.pix-tabs::-webkit-scrollbar,.pix-topbar::-webkit-scrollbar{height:0}.pix-tab:hover{background:#ffffff08}.pix-tab-x{opacity:0;transition:opacity .1s}.pix-tab:hover .pix-tab-x{opacity:1}.pix-tab:hover .pix-tab-dot{opacity:0}` }} />
      <Toasts />
      <OfflineBanner />

      <div className="pix-topbar" style={{ display: "flex", alignItems: "center", gap: 14, padding: "0 16px", height: 54, borderBottom: frame(), background: color.panelDeep, flex: "none", overflowX: "auto", overflowY: "hidden", whiteSpace: "nowrap" }}>
        <Link to="/" style={{ display: "flex", alignItems: "center", gap: 9, textDecoration: "none" }}>
          <QMark size={22} />
          <span style={{ fontFamily: font.display, fontSize: 19, color: color.textLightHi }}>qinit <span style={{ color: color.accent }}>ide</span></span>
        </Link>
        <span style={{ width: 1, height: 22, background: color.hair2 }} />
        <Link to="/ide" title="All projects" style={{ fontFamily: font.mono, fontSize: 12, color: color.textGhostDk, textDecoration: "none" }}>← projects</Link>
        <span style={{ width: 8, height: 8, background: color.accent }} />
        <span style={{ fontFamily: font.display, fontSize: 15, color: color.textLightHi }}>{projectName || "…"}</span>
        {saved && <span style={{ fontFamily: font.mono, fontSize: 11, color: color.ok }}>✓ saved</span>}
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flex: "none" }}>
          {activeKind === "test" ? (
            <ToolButton variant="accent" onClick={() => void runTestFile()} disabled={!!testRun?.running}>
              {testRun?.running ? "Running…" : "▶ Run tests"}
            </ToolButton>
          ) : activeKind === "gtest" ? (
            <span style={{ fontFamily: font.mono, fontSize: 11, color: color.textGhostDk }}>C++ test · run it locally with qinit gtest</span>
          ) : activeKind === "other" ? (
            <span style={{ fontFamily: font.mono, fontSize: 11, color: color.textGhostDk }}>plain file · only a .h file builds as a contract</span>
          ) : (
            <ToolButton variant="accent" onClick={() => void compile()} disabled={phase === "compiling" || collabApi.building.byOther}>
              {phase === "compiling" ? "Compiling…" : collabApi.building.byOther ? `${collabApi.building.by} building…` : "▶ Compile & Run"}
            </ToolButton>
          )}
          <ToolButton onClick={share}>Share</ToolButton>
          <ToolButton onClick={() => setShowTxs(true)}>≡ txs{txLog.length ? ` ${txLog.length}` : ""}</ToolButton>
          <ThemePicker value={editorTheme} onPick={pickEditorTheme} />
          <Link to="/docs" target="_blank" rel="noreferrer" title="Docs open in a new tab, so the chain in this one keeps running" style={{ fontFamily: font.mono, fontSize: 12, color: color.textMutedDk, textDecoration: "none", marginLeft: 4 }}>Docs</Link>
        </div>
      </div>

      {conflict && (
        <div role="alert" style={{ display: "flex", alignItems: "center", gap: 12, padding: "7px 16px", borderBottom: hair(), background: "#f8514914", color: "#f85149", fontFamily: font.mono, fontSize: 12, flex: "none" }}>
          <span>This project was changed in another tab, and this tab has changes of its own. Saving is paused until you choose.</span>
          <NeoBtn onClick={() => resolveConflict("theirs")} title="Replace this tab's files with the other tab's version — this tab's unsaved changes are dropped">Load theirs</NeoBtn>
          <NeoBtn onClick={() => resolveConflict("mine")} title="Save this tab's version over the other tab's">Keep mine</NeoBtn>
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 16px", borderBottom: hair(), background: color.panel, flex: "none", position: "relative", zIndex: 5 }}>
        <TrafficLights />
        <span style={{ fontFamily: font.mono, fontSize: 11.5, color: color.textFaintDk, marginLeft: 6, flex: "none" }}>qinit ide — {projectName || "…"}</span>
        <div style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 8 }}>
          <button
            onClick={() => setSearchOpen(true)}
            title="Search files (Ctrl+Shift+F)"
            style={{ display: "flex", alignItems: "center", gap: 6, width: 200, height: 24, flex: "none", border: `1px solid ${color.hair2}`, background: color.void, fontFamily: font.mono, fontSize: 11.5, cursor: "text", padding: "0 8px", textAlign: "left" }}
          >
            <span style={{ color: color.textFaintDk }}>⌕</span>
            <span style={{ flex: 1, color: color.textGhostDk, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Search files…</span>
            <span style={{ color: color.textFaintDk, fontSize: 9.5 }}>⌃⇧F</span>
          </button>
          {BACKEND_ENABLED && (
            <button
              onClick={() => setGithub("import")}
              title="Import from GitHub / export as Gist"
              style={{ display: "flex", alignItems: "center", gap: 6, height: 24, flex: "none", border: `1px solid ${color.hair2}`, background: color.void, color: color.textGhostDk, fontFamily: font.mono, fontSize: 11.5, cursor: "pointer", padding: "0 9px" }}
            >
              <span style={{ color: color.textFaintDk }}>⎇</span>
              GitHub
            </button>
          )}
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 16 }}>
          {collab && <CollabBar status={collabApi.status} peers={collabApi.peers} mode={collab.mode} selfName={collab.displayName} selfColor={collab.color} />}
          {compiler && <CompilerStrip info={compiler} />}
          <EngineStrip info={engineInfo} memory={engineMemory} />
        </div>
      </div>

      <div className="pix-ide-body" style={{ flex: 1, display: "grid", gridTemplateColumns: `${leftHidden ? RAIL : explorerW}px ${leftHidden ? 0 : 5}px minmax(${EDITOR_MIN_WIDTH}px, 1fr) ${rightHidden ? 0 : 5}px ${rightHidden ? RAIL : engineW}px`, minHeight: 0, overflowX: "auto" }}>
        {/* Explorer column: the file tree, or — when collapsed — a thin rail spine to bring it back. Stays a
            grid item either way so the editor keeps its column. */}
        <div style={{ minWidth: 0, overflow: "hidden", display: leftHidden ? "flex" : "grid" }}>
          {leftHidden ? (
            <PanelRail side="left" label="Files" onExpand={toggleLeft} />
          ) : (
            <FileExplorer
              files={ws.files}
              active={ws.active}
              source={source}
              newFileSignal={newFileSignal}
              projectName={projectName}
              onSelect={selectFile}
              onCreate={createFile}
              onRename={renameFile}
              onDelete={deleteFile}
              onCreateFolder={createFolder}
              onDeleteFolder={deleteFolder}
              onRenameFolder={renameFolder}
              onDuplicate={duplicateFile}
              onMovePaths={movePaths}
              onCopyPaths={copyPaths}
              onDeletePaths={deletePaths}
              onJump={jumpToSymbol}
            />
          )}
        </div>

        {/* Resizer stays a grid item even when the panel is collapsed (its column just goes to 0) — display:none
            here would drop it from the grid and shift the editor into the wrong column. */}
        <div className="pix-resizer" onMouseDown={(e) => startResize("explorer", e)} style={{ position: "relative", cursor: "col-resize", pointerEvents: leftHidden ? "none" : "auto" }}>
          {!leftHidden && <DividerCollapse side="left" onCollapse={() => setLeftHidden(true)} />}
        </div>

        <div style={{ display: "flex", flexDirection: "column", minWidth: 0, minHeight: 0, background: color.panel }}>
          <EditorTabs tabs={openTabs} active={ws.active} dirty={isDirty} onSelect={selectFile} onClose={closeTab} />
          <div style={{ flex: 1, minHeight: 120 }}>
            <CodeEditor key={id} value={source} path={ws.active} collab={!!collab} readOnly={collab?.mode === "view"} theme={resolveMonacoTheme(editorTheme)} onChange={editSource} onMount={onEditorMount} />
          </div>

          {/* bottom panel — Problems (active file markers) + Analysis (workspace-wide static analysis) */}
          <div style={{ flex: "none", borderTop: hair(), background: color.panelDeep, display: "flex", flexDirection: "column", height: problemsOpen ? 190 : 30, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "stretch", height: 30, flex: "none", userSelect: "none", fontFamily: font.display, fontSize: 12.5 }}>
              <div onClick={() => { if (problemsOpen && bottomTab === "problems") { setProblemsOpen(false); } else { openBottom("problems"); } }} style={{ display: "flex", alignItems: "center", gap: 7, padding: "0 12px", cursor: "pointer", color: bottomTab === "problems" ? color.textLightHi : color.textMutedDk, borderBottom: `2px solid ${problemsOpen && bottomTab === "problems" ? color.accent : "transparent"}` }}>
                <span style={{ width: 8, height: 8, flex: "none", background: errorCount ? "#f85149" : warnCount ? color.yellow : color.textGhostDk }} />
                <span>PROBLEMS</span>
                <span style={{ fontFamily: font.mono, fontSize: 10.5, color: color.textGhostDk }}>{problems.length || ""}</span>
              </div>
              <div onClick={() => { if (problemsOpen && bottomTab === "analysis") { setProblemsOpen(false); } else { openBottom("analysis"); } }} style={{ display: "flex", alignItems: "center", gap: 7, padding: "0 12px", cursor: "pointer", color: bottomTab === "analysis" ? color.textLightHi : color.textMutedDk, borderBottom: `2px solid ${problemsOpen && bottomTab === "analysis" ? color.accent : "transparent"}` }}>
                <span style={{ width: 8, height: 8, flex: "none", background: analysisCounts.error ? "#f85149" : analysisCounts.warn ? color.yellow : color.textGhostDk }} />
                <span>ANALYSIS</span>
                <span style={{ fontFamily: font.mono, fontSize: 10.5, color: color.textGhostDk }}>{analysis.length || ""}</span>
              </div>
              <div onClick={() => setProblemsOpen((o) => !o)} style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 14, padding: "0 14px", cursor: "pointer", fontFamily: font.mono, fontSize: 11, color: color.textGhostDk }}>
                {bottomTab === "analysis"
                  ? <><span style={{ color: analysisCounts.error ? "#f85149" : color.textGhostDk }}>⊘ {analysisCounts.error}</span><span style={{ color: analysisCounts.warn ? color.yellow : color.textGhostDk }}>⚠ {analysisCounts.warn}</span></>
                  : <><span style={{ color: errorCount ? "#f85149" : color.textGhostDk }}>⊘ {errorCount}</span><span style={{ color: warnCount ? color.yellow : color.textGhostDk }}>⚠ {warnCount}</span></>}
                <span style={{ fontSize: 10 }}>{problemsOpen ? "▾" : "▸"}</span>
              </div>
            </div>
            {problemsOpen && (
              <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 0 8px" }}>
                {bottomTab === "analysis" ? (
                  <AnalysisPanel findings={analysis} onJump={jumpToMatch} />
                ) : problems.length === 0 ? (
                  <div style={{ padding: "4px 14px", fontFamily: font.mono, fontSize: 11, color: color.textGhostDk }}>no problems detected</div>
                ) : (
                  [...problems].sort((a, b) => b.severity - a.severity || a.line - b.line).map((p, i) => (
                    <div key={i} onClick={() => goToProblem(p)} className="pix-problem-row" style={{ display: "flex", gap: 8, alignItems: "baseline", padding: "3px 14px", cursor: "pointer", fontFamily: font.mono, fontSize: 11, lineHeight: 1.5 }}>
                      <span style={{ flex: "none", color: p.severity === 8 ? "#f85149" : p.severity === 4 ? color.yellow : color.textMutedDk }}>{p.severity === 8 ? "⊘" : p.severity === 4 ? "⚠" : "ⓘ"}</span>
                      <span style={{ color: color.textMutedDk, wordBreak: "break-word" }}>{p.message}</span>
                      <span style={{ marginLeft: "auto", flex: "none", color: color.textGhostDk }}>{p.source}{p.code ? ` (${p.code})` : ""} · {p.line}:{p.col}</span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>

        <div className="pix-resizer" onMouseDown={(e) => startResize("engine", e)} style={{ position: "relative", cursor: "col-resize", pointerEvents: rightHidden ? "none" : "auto" }}>
          {!rightHidden && <DividerCollapse side="right" onCollapse={() => setRightHidden(true)} />}
        </div>

        {rightHidden ? (
          <PanelRail side="right" label="Engine" onExpand={toggleRight} />
        ) : (
        <div style={{ borderLeft: hair(), background: color.panelDeep, display: "flex", flexDirection: "column", minHeight: 0 }}>
          <div style={{ padding: "11px 14px 9px", display: "flex", alignItems: "center", gap: 8, borderBottom: hair() }}>
            <span style={{ width: 9, height: 9, flex: "none", background: color.accent }} />
            <span style={{ fontFamily: font.display, fontSize: 14, letterSpacing: ".02em", color: color.textLightHi }}>ENGINE</span>
            {collab && <span title="In collab the engine runs in your browser only — deploys, ticks and accounts aren't shared" style={{ fontFamily: font.mono, fontSize: 10, color: color.textGhostDk }}>· local to you</span>}
            {sel && <span style={{ marginLeft: "auto", fontFamily: font.mono, fontSize: 11, color: color.accent }}>{sel.name} · slot {sel.slot}</span>}
            <button
              onClick={() => setEngineLogOpen(true)}
              title="Virtual-engine log — ticks, epochs, deploys, txs, faults, dormant + digest skips"
              style={{ marginLeft: sel ? 8 : "auto", flex: "none", border: `1px solid ${color.hair2}`, background: color.panel, color: color.textMutedDk, fontFamily: font.mono, fontSize: 10.5, padding: "3px 8px", cursor: "pointer" }}
            >
              ⊟ log{engineLog.length ? ` ${engineLog.length}` : ""}
            </button>
          </div>

          <div style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "8px 12px 14px", display: "flex", flexDirection: "column", gap: 8 }}>
            {engineInfo && (
              <Section label="TESTNET" accent={color.hair2} borderWidth={2} open={!collapsed.testnet} onToggle={() => toggleSection("testnet")}>
                <EngineControls
                  paused={paused}
                  speed={speed}
                  info={engineInfo}
                  epochLen={epochLen}
                  pendingEpochLen={pendingEpochLen}
                  onToggle={togglePause}
                  onStep={(n) => void stepTicks(n)}
                  onEpoch={() => void advanceEpoch()}
                  epochJumping={epochJumping}
                  onEpochLen={changeEpochLength}
                  onReset={() => void resetChain()}
                  onReplay={() => void replayChain()}
                  onSpeed={changeSpeed}
                />
              </Section>
            )}

            {accounts.length > 0 && (
              <Section label="ACCOUNTS" accent={color.hair2} borderWidth={2} open={!collapsed.accounts} onToggle={() => toggleSection("accounts")}>
                <AccountsBar accounts={accounts} caller={caller} onSelect={setCaller} balances={balances} onFund={(id, qus) => void fundFromFaucet(id, qus)} />
              </Section>
            )}

            {engineStartup === "error" && (
              <div role="alert" style={{ border: "1px solid #f85149", background: "#f8514914", padding: "8px 10px", fontFamily: font.mono, fontSize: 11.5, color: "#f85149", lineHeight: 1.6, wordBreak: "break-word", display: "flex", flexDirection: "column", gap: 6 }}>
                <span>● The in-page node did not start, so nothing can be deployed or called yet.</span>
                <span><NeoBtn onClick={startEngine} title="Start the in-page node again">↻ retry</NeoBtn></span>
              </div>
            )}

            {fault && (
              <div role="alert" style={{ border: "1px solid #f85149", background: "#f8514914", padding: "8px 10px", fontFamily: font.mono, fontSize: 11.5, color: "#f85149", lineHeight: 1.6, wordBreak: "break-word", display: "flex", flexDirection: "column", gap: 6 }}>
                <span>● {describeFault(fault)}</span>
                <span><NeoBtn onClick={() => void resetChain()} title="Reset chain to genesis (re-deploy, re-run INITIALIZE)">↺ reset chain</NeoBtn></span>
              </div>
            )}

            {phase === "compiling" && (
              <div style={{ display: "flex", alignItems: "center", gap: 7, fontFamily: font.mono, fontSize: 12, color: color.textMutedDk }}>
                <span style={{ width: 7, height: 7, flex: "none", background: color.ok, animation: "nodePulse 1.4s ease-in-out infinite" }} />
                compiling in the browser…
              </div>
            )}

            {phase === "error" && (
              <div style={{ fontFamily: font.mono, fontSize: 11.5, color: "#f85149", lineHeight: 1.6, whiteSpace: "pre-wrap", wordBreak: "break-word", display: "flex", flexDirection: "column", gap: 6 }}>
                <span>{result?.error ?? "the build failed — see the console."}</span>
                {layoutRefusal && (
                  <span><NeoBtn onClick={() => void compile(layoutRefusal)} title={`Reset the chain to genesis and deploy ${layoutRefusal} with empty state — every contract's state and the session's transactions are lost`}>↺ Reset chain and deploy</NeoBtn></span>
                )}
              </div>
            )}

            {sysCatalog.length > 0 && (
              <div style={{ marginBottom: 8 }}>
                <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginBottom: 5 }}>
                  <span style={{ fontFamily: font.mono, fontSize: 10, letterSpacing: 0.5, color: color.textGhostDk }}>SYSTEM CONTRACTS</span>
                  <span style={{ fontFamily: font.mono, fontSize: 9.5, color: color.textFaintDk }}>ctrl+click = source</span>
                </div>
                <SystemPicker catalog={sysCatalog} selected={sysSel} deployed={deployed} onToggle={(n) => void toggleSystem(n)} onView={(n) => void viewSystem(n)} />
              </div>
            )}

            {Object.keys(deployed).length > 0 ? (
              <>
                <Section label="DEPLOYED" accent={color.hair2} open={!collapsed.deployed} onToggle={() => toggleSection("deployed")}>
                  <DeployedList deployed={deployed} selected={selected} balances={balances} onSelect={selectDeployed} />
                </Section>

                {!sel && contractName && (
                  <div style={{ fontFamily: font.mono, fontSize: 11.5, color: color.textGhostDk, lineHeight: 1.6, padding: "2px 0" }}>
                    {contractName} isn't deployed yet — hit <span style={{ color: color.accent }}>▶ Compile &amp; Run</span> to deploy this contract.
                  </div>
                )}

                {sel && hasState(stateView[sel.name]) && (
                  <Section label="STATE" accent={color.hair2} open={!collapsed.state} onToggle={() => toggleSection("state")}>
                    <StatePanel dump={stateView[sel.name]} />
                  </Section>
                )}

                {assetsView.length > 0 && (
                  <Section label="ASSETS" accent={color.hair2} open={!collapsed.assets} onToggle={() => toggleSection("assets")}>
                    <AssetsPanel assets={assetsView} slotName={(slot) => Object.values(deployed).find((d) => d.slot === slot)?.name ?? `slot ${slot}`} fmtHolder={fmtHolder} />
                  </Section>
                )}

                {sel && (procedures.length > 0 || functions.length > 0) && (
                  <Section label="CALLS" accent={color.hair2} open={!collapsed.calls} onToggle={() => toggleSection("calls")}>
                    <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                      {selectedProcedure && (
                        <>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <span style={{ fontFamily: font.mono, fontSize: 10, letterSpacing: ".1em", color: color.textGhostDk }}>PROCEDURE</span>
                            <select value={selectedProcedure[0]} onChange={(e) => selectCall("procedure", e.target.value)} style={selectStyle()}>
                              {procedures.map(([id, entry]) => <option key={id} value={id}>{entry.name} · #{id}</option>)}
                            </select>
                          </div>
                          <CallRow
                            key={`p${selectedProcedure[0]}`}
                            kind="procedure"
                            id={selectedProcedure[0]}
                            entry={selectedProcedure[1]}
                            busy={pendingCall === `${sel.name}:p:${selectedProcedure[0]}`}
                            disabled={pendingCall !== null}
                            output={outputs[`${sel.name}:p:${selectedProcedure[0]}`]}
                            detail={txDetail[`${sel.name}:p:${selectedProcedure[0]}`]}
                            onRun={(input, value) => runProcedure(selectedProcedure[0], selectedProcedure[1], input, value)}
                            onStop={stopCall}
                            onDebug={(steps, title) => setDebug({ steps, title })}
                          />
                        </>
                      )}

                      {selectedFunction && (
                        <>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: selectedProcedure ? 4 : 0 }}>
                            <span style={{ fontFamily: font.mono, fontSize: 10, letterSpacing: ".1em", color: color.textGhostDk }}>FUNCTION</span>
                            <select value={selectedFunction[0]} onChange={(e) => selectCall("function", e.target.value)} style={selectStyle()}>
                              {functions.map(([id, entry]) => <option key={id} value={id}>{entry.name} · #{id}</option>)}
                            </select>
                          </div>
                          <CallRow
                            key={`f${selectedFunction[0]}`}
                            kind="function"
                            id={selectedFunction[0]}
                            entry={selectedFunction[1]}
                            busy={pendingCall === `${sel.name}:f:${selectedFunction[0]}`}
                            disabled={pendingCall !== null}
                            output={outputs[`${sel.name}:f:${selectedFunction[0]}`]}
                            detail={txDetail[`${sel.name}:f:${selectedFunction[0]}`]}
                            onRun={(input) => runFunction(selectedFunction[0], selectedFunction[1], input)}
                            onStop={stopCall}
                            onDebug={(steps, title) => setDebug({ steps, title })}
                          />
                        </>
                      )}
                    </div>
                  </Section>
                )}
              </>
            ) : (
              phase === "idle" && <PanelHint />
            )}

            {(sel || scenarios.some((s) => s.contract === contractName)) && (
              <Section label="SCENARIOS" accent={color.hair2} open={!collapsed.scenarios} onToggle={() => toggleSection("scenarios")}>
                <ScenarioPanel
                  scenarios={scenarios.filter((s) => s.contract === contractName)}
                  results={scenResults}
                  running={runningScen}
                  idl={sel?.idl ?? null}
                  contractName={contractName}
                  canCapture={!!sel && txLog.some((tx) => tx.contract === sel.name && tx.executed)}
                  onCapture={captureScenario}
                  onRun={(s) => void runScenario(s)}
                  onDelete={deleteScenario}
                  onAddAssert={addAssert}
                  onDeleteAssert={deleteAssert}
                />
              </Section>
            )}
          </div>

          {/* draggable divider — resize the console height */}
          <div onMouseDown={startResizeConsole} title="Drag to resize the console" style={{ height: 7, flex: "none", cursor: "row-resize", borderTop: frame(), background: color.panelDeep, display: "flex", alignItems: "center", justifyContent: "center" }}>
            <span style={{ width: 34, height: 2, background: color.hair2 }} />
          </div>

          {/* console — contract logs / run output, its own region with real room */}
          <div style={{ flex: `0 0 ${consoleH}px`, minHeight: 120, display: "flex", flexDirection: "column", background: color.void }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 14px 7px" }}>
              <span style={{ width: 8, height: 8, flex: "none", background: color.secondary }} />
              <span style={{ fontFamily: font.display, fontSize: 13, letterSpacing: ".02em", color: color.textLightHi }}>CONSOLE</span>
              {log.length > 0 && (
                <button onClick={() => setLog([])} style={{ marginLeft: "auto", border: "none", background: "transparent", color: color.textGhostDk, fontFamily: font.mono, fontSize: 10, letterSpacing: ".1em", cursor: "pointer" }}>
                  CLEAR
                </button>
              )}
            </div>
            <div ref={consoleRef} style={{ flex: 1, minHeight: 0, overflowY: "auto", padding: "0 14px 12px", fontFamily: font.mono, fontSize: 11, color: color.textMutedDk, lineHeight: 1.8 }}>
              {log.length === 0 ? (
                <div style={{ color: color.textGhostDk }}>— compile &amp; run to see output —</div>
              ) : (
                log.map((line, i) => (
                  <div key={i} style={{ wordBreak: "break-word", color: line.includes("failed") || line.includes("error") ? "#f85149" : line.startsWith("deployed") ? color.ok : color.textMutedDk }}>
                    <span style={{ color: color.textGhostDk }}>›</span> {line}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
        )}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 16, padding: "0 16px", height: 30, borderTop: frame(), background: color.panelDeep, fontFamily: font.mono, fontSize: 11, color: color.textFaintDk, flex: "none" }}>
        <span title={deployStale ? "This file changed after the build was deployed. Compile & Run to bring the chain up to date." : undefined} style={{ color: fault ? "#f85149" : deployStale ? color.yellow : phase === "ready" ? color.ok : phase === "error" ? "#f85149" : color.textFaintDk }}>
          ● {fault ? "halted" : phase === "ready" ? `deployed ${builtName}${deployStale ? " · edited since" : ""}` : phase === "compiling" ? `building ${builtName}` : phase === "error" ? `error — ${builtName} not deployed` : "ready"}
        </span>
        <span>{fileLabel(ws.active)}</span>
        <span>{KIND_LABEL[activeKind]}</span>
        {diag.state !== "idle" && activeKind === "contract" && (
          <span title={diag.state === "failed" ? diag.note : undefined} style={{ color: diag.state === "error" || diag.state === "failed" ? "#f85149" : diag.state === "ok" ? color.ok : color.textMutedDk }}>
            {diagLabel(diag)}
          </span>
        )}
        {result?.hash && <span>hash {result.hash.slice(0, 12)}</span>}
        <span style={{ marginLeft: "auto" }}>in-process engine</span>
      </div>

      {debug && <Debugger steps={debug.steps} title={debug.title} onClose={() => setDebug(null)} onJump={jumpToStep} onBack={debug.onBack} />}

      {showTxs && <TxExplorer txs={txLog} onClose={() => setShowTxs(false)} onDebug={(steps, title) => { setShowTxs(false); setDebug({ steps, title, onBack: () => { setDebug(null); setShowTxs(true); } }); }} />}
      {engineLogOpen && <EngineLog log={engineLog} onClose={() => setEngineLogOpen(false)} onClear={() => setEngineLog([])} />}
      {sysView && <SystemSourceView name={sysView.name} index={sysView.index} source={sysView.source} theme={resolveMonacoTheme(editorTheme)} onClose={() => setSysView(null)} />}

      {shareOpen && id && <ShareDialog projectId={id} isLive={!!collab} peerCount={collabApi.peers.length} onGoLive={() => { void goLive(); }} onClose={() => setShareOpen(false)} />}

      {testRun && <TestPanel results={testRun.results} running={testRun.running} title={testRun.title} onClose={closeTests} onRerun={() => void runTestFile()} onStop={() => testStopRef.current?.abort()} />}

      {palette && (
        <CommandPalette
          items={paletteItems}
          placeholder={palette === "file" ? "Go to file…" : "Run a command…"}
          onClose={() => setPalette(null)}
        />
      )}

      {searchOpen && (
        <SearchPanel
          files={ws.files}
          query={searchQuery}
          caseSensitive={searchCase}
          regex={searchRegex}
          onQuery={setSearchQuery}
          onCase={setSearchCase}
          onRegex={setSearchRegex}
          onJump={jumpToMatch}
          onClose={() => setSearchOpen(false)}
        />
      )}

      {github && (
        <GitHubDialog
          files={ws.files}
          signedIn={!!getToken()}
          initialTab={github}
          onImport={importFiles}
          onSignIn={() => login("github")}
          onClose={() => setGithub(null)}
        />
      )}
    </div>
  );
}
