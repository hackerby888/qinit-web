import { Children, isValidElement, useEffect, type ReactNode } from "react";
import { Link, Navigate, useLocation, useNavigate, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Components } from "react-markdown";
import { CodeBlock } from "./CodeBlock";
import { ThemeToggle } from "./ThemeToggle";
import { GitHubLink, SiteHeader } from "../ui/site";
import { pageHeadings, slugifyHeading } from "./headings";
import { SITE_TITLE, pageTitle } from "./seo";

const GROUPS = ["Getting Started", "Guides", "Tutorial", "Reference", "Concepts"];
const DOC_ALIASES = new Map([
  ["installation", "overview"],
  ["templates", "writing-a-contract"],
]);

// Load every doc as raw markdown at build time (Vite glob).
const files = import.meta.glob("./content/*.md", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

function parseFm(raw: string): { meta: Record<string, string>; body: string } {
  const m = raw.match(/^---\s*\n([\s\S]*?)\n---\s*\n?([\s\S]*)$/);
  if (!m) return { meta: {}, body: raw };
  const meta: Record<string, string> = {};
  for (const line of m[1].split("\n")) { const i = line.indexOf(":"); if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim(); }
  return { meta, body: m[2] };
}

interface Doc { slug: string; title: string; description: string; group: string; order: number; body: string }
export const DOCS: Doc[] = Object.entries(files)
  .map(([path, raw]) => {
    const slug = path.split("/").pop()!.replace(/\.md$/, "");
    const { meta, body } = parseFm(raw);
    return { slug, title: meta.title ?? slug, description: meta.description ?? "", group: meta.group ?? "Docs", order: Number(meta.order ?? 99), body };
  })
  .filter((doc) => !DOC_ALIASES.has(doc.slug))
  .sort((a, b) => GROUPS.indexOf(a.group) - GROUPS.indexOf(b.group) || a.order - b.order);
const bySlug = Object.fromEntries(DOCS.map((d) => [d.slug, d]));

// The plain text of a rendered heading, for its anchor id.
const textOf = (node: ReactNode): string =>
  Children.toArray(node).map((child) => (isValidElement<{ children?: ReactNode }>(child) ? textOf(child.props.children) : String(child))).join("");

// Markdown -> styled React. Fenced code -> terminal CodeBlock; inline -> chip; links -> Router for internal.
const md: Components = {
  h2: ({ children }) => <h2 id={slugifyHeading(textOf(children))} className="mb-3 mt-12 scroll-mt-24 border-t border-ink/20 pt-8 font-display text-[28px] font-semibold leading-tight text-ink">{children}</h2>,
  h3: ({ children }) => <h3 id={slugifyHeading(textOf(children))} className="mb-2 mt-8 scroll-mt-24 font-display text-xl font-semibold text-ink">{children}</h3>,
  p: ({ children }) => <p className="mb-4 text-[17px] leading-relaxed text-slate">{children}</p>,
  ul: ({ children }) => <ul className="mb-4 list-disc space-y-1.5 pl-6 text-[17px] text-slate marker:text-faint">{children}</ul>,
  ol: ({ children }) => <ol className="mb-4 list-decimal space-y-1.5 pl-6 text-[17px] text-slate marker:text-faint">{children}</ol>,
  li: ({ children }) => <li>{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
  a: ({ href, children }) =>
    href?.startsWith("/")
      ? <Link to={href} className="link">{children}</Link>
      : href?.startsWith("#")
        ? <a href={href} className="link">{children}</a>
        : <a href={href} target="_blank" rel="noreferrer" className="link">{children}</a>,
  blockquote: ({ children }) => <div className="my-5 border-l-2 border-accent bg-card px-4 py-3 text-ink [&_p]:my-0 [&_p]:text-base">{children}</div>,
  code: ({ className, children, node }) => {
    const lang = /language-(\w+)/.exec(className ?? "")?.[1];
    if (lang) {
      const code = String(children).replace(/\n$/, "");
      const block = <CodeBlock code={code} label={lang} prompt={["bash", "sh", "zsh", "shell"].includes(lang) && !code.includes("\n")} />;
      // a fence opened as ```cpp fold <label> stays closed under its label until the reader opens it
      const fold = /^fold +(.+)$/.exec(node?.data?.meta ?? "")?.[1];
      if (fold) return <details className="my-5"><summary className="cursor-pointer font-medium text-ink transition hover:text-accent">{fold}</summary><div className="mt-3">{block}</div></details>;
      return <div className="my-5">{block}</div>;
    }
    return <code className="bg-snow px-1.5 py-0.5 font-mono text-[13px] text-ink">{children}</code>;
  },
  pre: ({ children }) => <>{children}</>, // code component renders the block; don't double-wrap
  // GFM tables: scroll the table itself rather than the page when a row is too wide for the column.
  table: ({ children }) => (
    <div className="my-5 overflow-x-auto border border-ink/20 bg-card">
      <table className="w-full border-collapse text-[15px]">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-snow">{children}</thead>,
  tr: ({ children }) => <tr className="border-b border-ink/15 last:border-0">{children}</tr>,
  th: ({ children }) => <th className="px-4 py-2.5 text-left font-semibold text-ink">{children}</th>,
  // a flag such as `--in "<values>"` stays on one line; the cell still wraps between chips
  td: ({ children }) => <td className="px-4 py-2.5 align-top text-slate [&_code]:whitespace-nowrap">{children}</td>,
};

const HEADER_LINKS = [
  { href: "/docs", label: "Docs" },
  { href: "/ide", label: "IDE" },
];

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <SiteHeader section="docs" links={HEADER_LINKS}>
        <ThemeToggle />
        <GitHubLink />
      </SiteHeader>
      {children}
    </div>
  );
}

export function Docs() {
  const { slug } = useParams();
  const { hash } = useLocation();
  const navigate = useNavigate();
  const fallback = DOCS[0]?.slug ?? "overview";
  const requested = slug ?? fallback;
  const active = DOC_ALIASES.get(requested) ?? requested;

  // a link to a section lands on its heading; a plain page change starts at the top
  useEffect(() => {
    const target = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
    if (target) target.scrollIntoView({ behavior: "instant" });
    else window.scrollTo(0, 0);
  }, [slug, hash]);

  // the tab title follows the page; leaving the docs gives the site its own title back
  const title = bySlug[active]?.title;
  useEffect(() => {
    if (title) document.title = pageTitle(title);
    return () => { document.title = SITE_TITLE; };
  }, [title]);

  // one address per page: a bare /docs and an alias both move to the page's own
  if (active !== slug) return <Navigate to={`/docs/${active}`} replace />;
  if (!bySlug[active]) return <Navigate to={`/docs/${fallback}`} replace />;
  const page = bySlug[active];
  const idx = DOCS.findIndex((d) => d.slug === active);
  const prev = DOCS[idx - 1], next = DOCS[idx + 1];
  const toc = pageHeadings(page.body);

  return (
    <Shell>
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-6 sm:px-6 md:flex-row md:gap-10 md:py-10">
        <label className="md:hidden">
          <span className="mb-1.5 block font-medium text-ink">Page</span>
          <select
            value={active}
            onChange={(event) => navigate(`/docs/${event.target.value}`)}
            className="w-full border border-ink/30 bg-card px-3 py-2.5 text-ink"
          >
            {GROUPS.filter((group) => DOCS.some((doc) => doc.group === group)).map((group) => (
              <optgroup key={group} label={group}>
                {DOCS.filter((doc) => doc.group === group).map((doc) => (
                  <option key={doc.slug} value={doc.slug}>{doc.title}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>

        <aside className="hidden md:block md:w-60 md:shrink-0">
          <nav aria-label="Documentation" className="space-y-6 md:sticky md:top-24 md:max-h-[calc(100vh-8rem)] md:overflow-y-auto md:pr-2">
            {GROUPS.filter((g) => DOCS.some((d) => d.group === g)).map((g) => (
              <div key={g}>
                <div className="mb-2 font-display text-lg font-semibold leading-none text-ink">{g}</div>
                <ul className="border-l border-ink/20">
                  {DOCS.filter((d) => d.group === g).map((d) => (
                    <li key={d.slug}>
                      <Link to={`/docs/${d.slug}`}
                        className={`-ml-px block border-l-2 py-1.5 pl-4 pr-2 text-[15px] leading-snug transition-colors ${d.slug === active ? "border-accent font-medium text-ink" : "border-transparent text-slate hover:border-ink/40 hover:text-ink"}`}>
                        {d.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </aside>

        <main className="min-w-0 max-w-3xl flex-1">
          <div className="text-slate">{page.group}</div>
          <h1 className="mt-1 text-balance font-display text-5xl font-semibold leading-[1.05] text-ink">{page.title}</h1>
          <article className="mt-6">
            <ReactMarkdown remarkPlugins={[remarkGfm]} components={md}>{page.body}</ReactMarkdown>
          </article>

          <div className="mt-16 flex justify-between gap-4 border-t border-ink/20 pt-6">
            {prev ? <Link to={`/docs/${prev.slug}`} className="border border-ink/30 px-5 py-3 transition-colors hover:border-ink hover:bg-snow"><div className="text-[15px] text-slate">Previous</div><div className="font-medium text-ink">{prev.title}</div></Link> : <span />}
            {next ? <Link to={`/docs/${next.slug}`} className="border border-ink/30 px-5 py-3 text-right transition-colors hover:border-ink hover:bg-snow"><div className="text-[15px] text-slate">Next</div><div className="font-medium text-ink">{next.title}</div></Link> : <span />}
          </div>
        </main>

        {toc.length > 1 && (
          <aside className="hidden xl:block xl:w-52 xl:shrink-0">
            <nav aria-label="On this page" className="sticky top-24 max-h-[calc(100vh-8rem)] overflow-y-auto pr-2">
              <div className="mb-2 font-display text-lg font-semibold leading-none text-ink">On this page</div>
              <ul className="space-y-1.5 text-[15px] leading-snug">
                {toc.map((h) => (
                  <li key={h.id} className={h.level === 3 ? "pl-3" : ""}>
                    <a href={`#${h.id}`} className="block text-slate transition hover:text-ink">{h.text}</a>
                  </li>
                ))}
              </ul>
            </nav>
          </aside>
        )}
      </div>
    </Shell>
  );
}
