// Shared by the landing, the docs and the IDE home: the page header and the dark code window.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export const REPO = "https://github.com/hackerby888/qinit";

// Router links for app routes, plain anchors for in-page hashes and external URLs.
export function Go({ href, className, children }: { href: string; className?: string; children: ReactNode }) {
  return href.startsWith("/") ? <Link to={href} className={className}>{children}</Link> : <a href={href} className={className}>{children}</a>;
}

function Wordmark({ section }: { section?: string }) {
  return (
    <Link to="/" className="flex shrink-0 items-center gap-2.5">
      <span aria-hidden="true" className="grid h-7 w-7 place-items-center bg-ink font-mono text-sm font-bold text-paper">q</span>
      <span className="font-display text-[22px] font-semibold leading-none text-ink">qinit</span>
      {section && <span className="font-display text-[22px] leading-none text-slate">{section}</span>}
    </Link>
  );
}

export function SiteHeader({ section, links = [], children }: { section?: string; links?: { href: string; label: string }[]; children: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 border-b border-ink/20 bg-paper">
      <nav aria-label="Primary" className="mx-auto flex h-16 max-w-7xl items-center gap-8 px-4 sm:px-6">
        <Wordmark section={section} />
        <div className="hidden items-center gap-6 font-medium text-slate md:flex">
          {links.map((link) => <Go key={link.label} href={link.href} className="transition-colors hover:text-ink">{link.label}</Go>)}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">{children}</div>
      </nav>
    </header>
  );
}

export function GitHubLink() {
  return <a href={REPO} aria-label="qinit on GitHub" className="btn-ghost px-3 py-1.5 sm:px-4">GitHub</a>;
}

// A dark code surface with a title row: terminals, the docs' code blocks, the IDE window.
export function Window({ title, right, className = "", children }: { title?: string; right?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <div className={`screen overflow-hidden ${className}`}>
      <div className="flex h-10 items-center gap-3 border-b border-white/10 px-4 font-mono text-xs text-mist">
        <span className="truncate">{title}</span>
        {right && <span className="ml-auto shrink-0">{right}</span>}
      </div>
      {children}
    </div>
  );
}
