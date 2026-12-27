// The projects home screen shown at /ide. Lists the user's contract projects as a ruled index (open, rename,
// duplicate, export, delete) plus create-new and import. Opening one routes to the editor at /ide/p/:id.
// All storage goes through the async ProjectStore. The page is always dark, like the editor and the modals.
import { useCallback, useEffect, useRef, useState, type ChangeEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Copy, Download, Pencil, Plus, Trash2, type LucideIcon } from "lucide-react";
import { color, font } from "../../ui/tokens";
import { useEscape } from "../../ui/use-escape";
import { SiteHeader } from "../../ui/site";
import { Card, ConfirmModal, NeoBtn } from "../../ui/modals";
import { SplashScreen, type SplashStep } from "../../ui/Splash";
import { isIdeModuleLoaded, loadIdeModule } from "../load";
import { getStore, getLocalStore } from "./store";
import { captureAuthRedirect, fetchMe, login, logout, onAuthExpired, type Me } from "../cloud/auth";
import { BACKEND_ENABLED } from "../cloud/backend";
import { exportProject, importProjectFile } from "./io";
import type { ProjectMeta } from "./types";
import { decodeSharedWorkspace, sharedLinkPresent } from "../workspace/workspace";
import { STARTER } from "../workspace/examples";
import { Toasts } from "../../ui/Toasts";
import { OfflineBanner } from "../cloud/OfflineBanner";
import { notify, errorMessage } from "../../ui/notify";
import "../../ui/ide.css";

function rel(ms: number): string {
  const d = Date.now() - ms;
  const m = Math.floor(d / 60000);
  if (m < 1) {
    return "just now";
  }
  if (m < 60) {
    return `${m}m ago`;
  }
  const h = Math.floor(m / 60);
  if (h < 24) {
    return `${h}h ago`;
  }
  const days = Math.floor(h / 24);
  if (days < 30) {
    return `${days}d ago`;
  }
  return new Date(ms).toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function Projects() {
  const navigate = useNavigate();
  const [metas, setMetas] = useState<ProjectMeta[] | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [authErr, setAuthErr] = useState<string>("");
  const [loadErr, setLoadErr] = useState<string>("");
  const [expired, setExpired] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);
  const [importPrompt, setImportPrompt] = useState<ProjectMeta[] | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ message: string; onYes: () => void } | null>(null);
  const [draft, setDraft] = useState("");
  const [splash, setSplash] = useState<{ label: string; steps: SplashStep[] } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const wasAuthed = useRef(false);
  const importUser = useRef<Me | null>(null);

  const reload = useCallback(async () => {
    try {
      setMetas(await getStore().list());
      setLoadErr("");
    } catch (e) {
      setLoadErr((e as Error).message);
      setMetas((prev) => prev ?? []);
    }
  }, []);

  // On first login, offer to copy local projects into the cloud account (once per account). Opens a modal
  // rather than a native confirm; the actual copy runs in runImport once the user chooses.
  const offerImport = useCallback(async (user: Me) => {
    const flag = `qinit.import.${user.id}`;
    if (localStorage.getItem(flag)) {
      return;
    }
    const [cloud, local] = await Promise.all([getStore().list(), getLocalStore().list()]);
    if (cloud.length === 0 && local.length > 0) {
      importUser.current = user;
      setImportPrompt(local);
    } else {
      localStorage.setItem(flag, "done");
    }
  }, []);

  const runImport = async () => {
    const user = importUser.current;
    const local = importPrompt;
    setImportPrompt(null);
    if (!user || !local) {
      return;
    }
    try {
      for (const m of local) {
        const p = await getLocalStore().load(m.id);
        if (p) {
          const cp = await getStore().create(p.name, p.files);
          cp.active = p.active;
          cp.openTabs = p.openTabs;
          cp.scenarios = p.scenarios;
          await getStore().save(cp);
        }
      }
      localStorage.setItem(`qinit.import.${user.id}`, "done");
    } catch (e) {
      setLoadErr(`import failed: ${(e as Error).message}`);
    }
    await reload();
  };

  const skipImport = () => {
    const user = importUser.current;
    if (user) {
      localStorage.setItem(`qinit.import.${user.id}`, "done");
    }
    setImportPrompt(null);
  };

  useEffect(() => {
    void (async () => {
      const redir = captureAuthRedirect();
      if (redir.error) {
        setAuthErr(redir.error);
      }
      const user = await fetchMe();
      setMe(user);
      if (user) {
        wasAuthed.current = true;
        await offerImport(user);
      }

      // A `#p=` share URL lands here — import it as a new project and open it.
      const linked = sharedLinkPresent();
      const shared = decodeSharedWorkspace();
      if (!shared && linked) {
        notify.error("That share link is damaged or cut short — nothing was imported. Ask for the link again.");
      }
      if (shared) {
        const p = await getStore().create("Shared project", shared.files);
        if (shared.active && shared.files.some((f) => f.name === shared.active)) {
          p.active = shared.active;
          p.openTabs = [shared.active];
          await getStore().save(p);
        }
        await getStore().setCurrentId(p.id);
        navigate(`/ide/p/${p.id}`);
        return;
      }
      await reload();
    })();
  }, [reload, navigate, offerImport]);

  // A cloud request rejected the token mid-session — drop to the local store and warn (only if we were
  // actually signed in, so a stale token on first load just quietly reverts to local).
  useEffect(() => {
    const off = onAuthExpired(() => {
      setMe(null);
      if (wasAuthed.current) {
        wasAuthed.current = false;
        setExpired(true);
      }
      void reload();
    });
    return off;
  }, [reload]);

  const signOut = () => {
    logout();
    setMe(null);
    wasAuthed.current = false;
    void reload();
  };

  // Fetch the heavy IDE/Monaco route while the selected project operation runs. There is no minimum splash
  // duration: warm imports and fast storage proceed immediately; cold work remains visible until it is real.
  const enterProject = async (label: string, projectTask: string, selectProject: () => Promise<string>) => {
    const editorReady = isIdeModuleLoaded();
    setSplash({
      label,
      steps: [
        { label: projectTask, status: "loading" },
        { label: "editor bundle", status: editorReady ? "done" : "loading" },
      ],
    });

    try {
      const editor = loadIdeModule();
      const id = await selectProject();
      setSplash((current) => current && {
        ...current,
        steps: current.steps.map((step) => step.label === projectTask ? { ...step, status: "done" } : step),
      });
      await editor;
      navigate(`/ide/p/${id}`);
    } catch (e) {
      setSplash(null);
      throw e;
    }
  };

  const open = async (id: string) => {
    try {
      await enterProject("Opening workspace", "selecting project", async () => {
        await getStore().setCurrentId(id);
        return id;
      });
    } catch (e) {
      notify.error(errorMessage(e, "Couldn't open the project"));
    }
  };

  // "standard" (the default click) seeds a Counter contract + its TS test; "dev" (the
  // bottom-right region) seeds the full example playground (all the starter contracts).
  const create = async (mode: "standard" | "dev" = "standard") => {
    try {
      await enterProject("Creating workspace", "creating project files", async () => {
        const n = (metas?.length ?? 0) + 1;
        const seed = mode === "standard" ? STARTER.map((e) => ({ name: e.file, source: e.source })) : undefined;
        const p = await getStore().create(`Project ${n}`, seed);
        await getStore().setCurrentId(p.id);
        return p.id;
      });
    } catch (e) {
      notify.error(errorMessage(e, "Couldn't create the project"));
    }
  };

  const duplicate = async (id: string) => {
    try {
      await getStore().duplicate(id);
      await reload();
    } catch (e) {
      notify.error(errorMessage(e, "Couldn't duplicate the project"));
    }
  };

  const del = (id: string, name: string) => {
    setConfirm({
      message: `Delete "${name}"? This can't be undone.`,
      onYes: async () => {
        try {
          await getStore().remove(id);
          await reload();
        } catch (e) {
          notify.error(errorMessage(e, "Couldn't delete the project"));
        }
      },
    });
  };

  const startRename = (m: ProjectMeta) => {
    setRenaming(m.id);
    setDraft(m.name);
  };

  const commitRename = async (id: string) => {
    const name = draft.trim();
    if (name) {
      try {
        await getStore().rename(id, name);
        await reload();
      } catch (e) {
        notify.error(errorMessage(e, "Couldn't rename the project"));
      }
    }
    setRenaming(null);
  };

  const exportOne = async (id: string) => {
    try {
      const p = await getStore().load(id);
      if (p) {
        exportProject(p);
      }
    } catch (e) {
      notify.error(errorMessage(e, "Couldn't export the project"));
    }
  };

  const onImport = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) {
      return;
    }
    try {
      await importProjectFile(file);
      await reload();
    } catch (err) {
      notify.error(errorMessage(err, "Import failed"));
    }
  };

  const count = metas ? `${metas.length} ${metas.length === 1 ? "project" : "projects"}` : "Loading projects";
  const whereStored = me ? "synced to your account" : BACKEND_ENABLED ? "local, sign in to sync" : "stored in this browser";

  return (
    <div className="dark min-h-screen bg-paper text-slate">
      <style dangerouslySetInnerHTML={{ __html: `*{scrollbar-width:thin;scrollbar-color:${color.hair2} #121030}` }} />
      <Toasts />
      {confirm && <ConfirmModal message={confirm.message} onYes={() => { setConfirm(null); confirm.onYes(); }} onCancel={() => setConfirm(null)} />}
      <OfflineBanner />
      {splash && <SplashScreen label={splash.label} steps={splash.steps} />}
      {loginOpen && <LoginModal onClose={() => setLoginOpen(false)} />}
      {importPrompt && <ImportModal count={importPrompt.length} onImport={() => void runImport()} onSkip={skipImport} />}
      {expired && (
        <ExpiredToast
          onSignIn={() => {
            setExpired(false);
            setLoginOpen(true);
          }}
          onDismiss={() => setExpired(false)}
        />
      )}

      <SiteHeader section="ide">
        <Link to="/docs" className="mr-2 font-medium transition-colors hover:text-ink">Docs</Link>
        <input ref={fileRef} type="file" accept=".json,application/json" onChange={onImport} className="hidden" />
        <button type="button" onClick={() => fileRef.current?.click()} title="Import a .qinit.json project" className="btn-ghost px-4 py-1.5">Import</button>
        {me ? (
          <>
            {me.avatar && <img src={me.avatar} alt="" referrerPolicy="no-referrer" className="h-6 w-6 rounded-full" />}
            <span className="hidden max-w-[140px] truncate text-ink sm:inline" title={me.email ?? me.name}>{me.name}</span>
            <button type="button" onClick={signOut} className="btn-ghost px-4 py-1.5">Sign out</button>
          </>
        ) : BACKEND_ENABLED ? (
          <button type="button" onClick={() => setLoginOpen(true)} title="Sign in to sync your projects" className="btn-primary px-4 py-1.5">Sign in</button>
        ) : null}
      </SiteHeader>

      <main className="mx-auto max-w-7xl px-4 pb-20 pt-10 sm:px-6 lg:pt-14">
        <div className="mb-8 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h1 className="font-display text-5xl font-semibold leading-none text-ink">Projects</h1>
          <span>{metas ? `${count}, ${whereStored}` : count}</span>
        </div>

        {authErr && <div role="alert" className="mb-5 border border-[#f85149] px-4 py-2.5 text-[#ff8a84]">Sign-in failed: {authErr}</div>}

        {loadErr && (
          <div role="alert" className="mb-5 flex items-center gap-4 border border-[#f85149] px-4 py-2.5 text-[#ff8a84]">
            <span className="flex-1">Couldn't load your projects: {loadErr}</span>
            <button type="button" onClick={() => void reload()} className="btn-ghost px-4 py-1.5">Try again</button>
          </div>
        )}

        <NewProjectRow onStandard={() => void create("standard")} onDev={() => void create("dev")} />

        {metas && metas.length > 0 && (
          <div className="sheet mt-5">
            <div aria-hidden="true" className={`hidden gap-x-5 border-b border-ink/20 px-5 py-2.5 text-[15px] md:grid ${PROJECT_COLUMNS}`}>
              <span>Name</span>
              <span>Files</span>
              <span>Last edited</span>
            </div>
            <ul className="divide-y divide-ink/20">
              {metas.map((m) => (
                <li key={m.id} className={`grid gap-x-5 gap-y-3 px-5 py-3.5 md:items-center ${PROJECT_COLUMNS}`}>
                  {renaming === m.id ? (
                    <input
                      autoFocus
                      aria-label="Project name"
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onBlur={() => commitRename(m.id)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          void commitRename(m.id);
                        }
                        if (e.key === "Escape") {
                          setRenaming(null);
                        }
                      }}
                      className="-ml-2 min-w-0 border border-accent bg-paper px-2 py-0.5 font-display text-xl font-semibold text-ink outline-none"
                    />
                  ) : (
                    <span onDoubleClick={() => startRename(m)} title={m.name} className="truncate font-display text-xl font-semibold text-ink">{m.name}</span>
                  )}
                  <span className="hidden tabular-nums md:block">{m.fileCount}</span>
                  <span className="hidden md:block">{rel(m.updatedAt)}</span>
                  <span className="-mt-2 text-[15px] md:hidden">{m.fileCount} {m.fileCount === 1 ? "file" : "files"}, edited {rel(m.updatedAt)}</span>
                  <div className="flex items-center gap-1.5 md:justify-end">
                    <button type="button" onClick={() => void open(m.id)} title="Open in the editor" className="btn-ghost mr-1.5 px-5 py-1.5">Open</button>
                    <IconButton icon={Pencil} label="Rename" onClick={() => startRename(m)} />
                    <IconButton icon={Copy} label="Duplicate" onClick={() => void duplicate(m.id)} />
                    <IconButton icon={Download} label="Export to .json" onClick={() => void exportOne(m.id)} />
                    <IconButton icon={Trash2} label="Delete" danger onClick={() => del(m.id, m.name)} />
                  </div>
                </li>
              ))}
            </ul>
          </div>
        )}

        {metas && metas.length === 0 && (
          <p className="mt-6 text-lg">No projects yet. Start with <span className="text-ink">New project</span>, or <span className="text-ink">Import</span> a .qinit.json file.</p>
        )}
      </main>
    </div>
  );
}

const PROJECT_COLUMNS = "md:grid-cols-[minmax(0,1fr)_90px_130px_260px]";

function IconButton({ icon: Icon, label, danger, onClick }: { icon: LucideIcon; label: string; danger?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`grid h-9 w-9 place-items-center border border-transparent transition-colors ${danger ? "hover:border-[#f85149] hover:text-[#ff8a84]" : "hover:border-ink/40 hover:text-ink"}`}
    >
      <Icon className="h-[18px] w-[18px]" strokeWidth={1.7} />
    </button>
  );
}

// The row that starts a project; dashed, because qinit writes the files. The main face creates the standard
// project (Counter + TS test); the "dev" region at its right end seeds the full example playground.
function NewProjectRow({ onStandard, onDev }: { onStandard: () => void; onDev: () => void }) {
  return (
    <div className="relative">
      <button
        type="button"
        onClick={onStandard}
        title="New project — Counter contract + TS test"
        className="sheet-made flex w-full items-center gap-4 px-5 py-5 text-left transition-colors hover:bg-snow"
      >
        <Plus className="h-6 w-6 shrink-0 text-accent" strokeWidth={1.7} />
        <span className="font-display text-xl font-semibold text-ink">New project</span>
        <span className="hidden sm:inline">Counter contract and a TypeScript test</span>
      </button>
      {/* hidden until its corner is hovered: opacity keeps it hoverable and clickable */}
      <div
        onClick={onDev}
        title="Dev playground — seed every example contract (Adder, Bank, Token, Proxy, Shares, Equity…)"
        className="absolute bottom-1.5 right-1.5 cursor-pointer bg-accent px-3 py-1 text-[15px] font-medium text-paper opacity-0 transition-opacity hover:opacity-100"
      >
        dev
      </div>
    </div>
  );
}

// Sign-in modal — one entry point that fans out to the OAuth providers. Backdrop / Escape close it.
function LoginModal({ onClose }: { onClose: () => void }) {
  useEscape(onClose);

  return (
    <div
      onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "#000000B0", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 20 }}
    >
      <div onClick={(e) => e.stopPropagation()} style={{ width: 340, maxWidth: "100%" }}>
        <Card frame={color.accentDeep} shadow={6}>
          <div style={{ padding: 22, display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ width: 11, height: 11, flex: "none", background: color.accent }} />
              <span style={{ fontFamily: font.display, fontSize: 18, color: color.textLightHi }}>Sign in</span>
              <div style={{ flex: 1 }} />
              <button onClick={onClose} title="Close" style={{ all: "unset", cursor: "pointer", fontFamily: font.mono, fontSize: 14, color: color.textGhostDk, padding: "2px 4px" }}>✕</button>
            </div>

            <div style={{ fontFamily: font.mono, fontSize: 12, color: color.textGhostDk, lineHeight: 1.5 }}>
              Sync your projects to your account and access them anywhere.
            </div>

            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <ProviderBtn onClick={() => login("google")} icon={<GoogleIcon />} label="Continue with Google" />
              <ProviderBtn onClick={() => login("github")} icon={<GitHubIcon />} label="Continue with GitHub" />
            </div>

            <div style={{ fontFamily: font.mono, fontSize: 10, color: color.textFaintDk }}>
              We only read your name, email, and avatar.
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

// Full-width provider button — accent border on hover, brand glyph on the left.
function ProviderBtn({ onClick, icon, label }: { onClick: () => void; icon: ReactNode; label: string }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 12,
        width: "100%",
        padding: "11px 14px",
        border: `1px solid ${hover ? color.action : color.hair2}`,
        background: hover ? color.panel : color.void,
        color: color.textLightHi,
        fontFamily: font.mono,
        fontSize: 13,
        cursor: "pointer",
        textAlign: "left",
        transition: "border-color .1s, background .1s",
      }}
    >
      <span style={{ flex: "none", display: "flex", width: 18, height: 18 }}>{icon}</span>
      {label}
    </button>
  );
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
      <path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" />
      <path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332A8.997 8.997 0 0 0 9 18z" />
      <path fill="#FBBC05" d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.997 8.997 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" />
      <path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" fill={color.textLightHi} aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}

// First-login prompt — copy the local projects into the freshly signed-in account, or keep them local.
function ImportModal({ count, onImport, onSkip }: { count: number; onImport: () => void; onSkip: () => void }) {
  return (
    <div style={{ position: "fixed", inset: 0, background: "#000000B0", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200, padding: 20 }}>
      <div style={{ width: 360, maxWidth: "100%" }}>
        <Card frame={color.accentDeep} shadow={6}>
          <div style={{ padding: 22, display: "flex", flexDirection: "column", gap: 16 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <span style={{ width: 11, height: 11, flex: "none", background: color.accent }} />
              <span style={{ fontFamily: font.display, fontSize: 18, color: color.textLightHi }}>Import local projects?</span>
            </div>

            <div style={{ fontFamily: font.mono, fontSize: 12, color: color.textGhostDk, lineHeight: 1.5 }}>
              You have {count} project{count === 1 ? "" : "s"} stored in this browser. Copy {count === 1 ? "it" : "them"} into your account so {count === 1 ? "it syncs" : "they sync"} across devices?
            </div>

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
              <NeoBtn onClick={onSkip} title="Keep them in this browser only">keep local</NeoBtn>
              <NeoBtn onClick={onImport} active title="Copy them into your account">import {count}</NeoBtn>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}

// Mid-session 401 — a fixed top banner letting the user re-authenticate. Already reverted to the local store.
function ExpiredToast({ onSignIn, onDismiss }: { onSignIn: () => void; onDismiss: () => void }) {
  return (
    <div style={{ position: "fixed", top: 14, left: 0, right: 0, display: "flex", justifyContent: "center", zIndex: 250, pointerEvents: "none" }}>
      <div style={{ pointerEvents: "auto" }}>
        <Card frame="#FFC857" shadow={5}>
          <div style={{ padding: "10px 14px", display: "flex", alignItems: "center", gap: 14 }}>
            <span style={{ fontFamily: font.mono, fontSize: 12, color: color.textLightHi }}>Session expired — your projects reverted to local.</span>
            <NeoBtn onClick={onSignIn} active title="Sign in again">sign in</NeoBtn>
            <button onClick={onDismiss} title="Dismiss" style={{ all: "unset", cursor: "pointer", fontFamily: font.mono, fontSize: 13, color: color.textGhostDk, padding: "2px 4px" }}>✕</button>
          </div>
        </Card>
      </div>
    </div>
  );
}
