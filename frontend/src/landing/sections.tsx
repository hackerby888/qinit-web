import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { CodeBlock } from "../docs/CodeBlock";
import { ThemeToggle } from "../docs/ThemeToggle";
import { GitHubLink, Go, REPO, SiteHeader } from "../ui/site";
import { ContractDrawing } from "./ContractDrawing";
import { IdeWindow } from "./IdeWindow";
import { Terminal } from "./Terminal";
import { CLI, FEATURES, FOOTER_LINKS, IDE, IDE_URL, INSTALL, NAV, PATH, osOf, type Os } from "./content";

function Section({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-16 border-t border-ink/20">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">{children}</div>
    </section>
  );
}

function Heading({ children }: { children: ReactNode }) {
  return <h2 className="text-balance font-display text-4xl font-semibold leading-[1.05] text-ink sm:text-5xl">{children}</h2>;
}

function Points({ items }: { items: string[] }) {
  return (
    <ul className="divide-y divide-ink/15 border-y border-ink/15 text-[17px] text-ink">
      {items.map((item) => <li key={item} className="py-2.5">{item}</li>)}
    </ul>
  );
}

export function Nav() {
  return (
    <SiteHeader links={NAV}>
      <ThemeToggle />
      <GitHubLink />
      <Link to="/docs" className="btn-primary px-4 py-1.5">Install</Link>
    </SiteHeader>
  );
}

export function Hero() {
  return (
    <section className="mx-auto max-w-7xl px-4 pb-16 pt-10 sm:px-6 lg:pb-24">
      <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,1fr)_430px] lg:items-end">
        <h1 className="text-balance font-display text-[2.75rem] font-semibold leading-none text-ink sm:text-6xl lg:text-[4.5rem]">
          A framework and an IDE for Qubic smart contracts.
        </h1>
        <div>
          <p className="text-lg leading-relaxed text-slate">
            Build, test and deploy Qubic contracts with a CLI in your terminal, or do the same in your browser.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <Link to="/docs" className="btn-primary">Install qinit</Link>
            <Link to={IDE_URL} className="btn-ghost">Open the IDE</Link>
          </div>
        </div>
      </div>
      <div className="mt-10"><ContractDrawing /></div>
    </section>
  );
}

export function CliSection() {
  return (
    <Section id="cli">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
        <div>
          <Heading>{CLI.title}</Heading>
          <p className="mb-7 mt-5 text-lg leading-relaxed text-slate">{CLI.body}</p>
          <Points items={CLI.points} />
        </div>
        <Terminal />
      </div>
    </Section>
  );
}

export function IdeSection() {
  return (
    <Section id="ide">
      <div className="grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:items-end">
        <div>
          <Heading>{IDE.title}</Heading>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-slate">{IDE.body}</p>
          <Link to={IDE_URL} className="btn-ghost mt-7">Open the IDE</Link>
        </div>
        <Points items={IDE.points} />
      </div>
      <IdeWindow className="mt-12" />
    </Section>
  );
}

export function Features() {
  return (
    <Section id="features">
      <div className="grid gap-10 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] lg:gap-16">
        <div>
          <Heading>Everything in the box.</Heading>
          <p className="mt-5 text-lg leading-relaxed text-slate">
            On mainnet, 676 computors run every contract as native code, and a tick is final once a quorum of 451 agrees. qinit gives you that chain on your laptop, one tick at a time.
          </p>
        </div>
        <dl className="border-b border-ink/20">
          {FEATURES.map((feature) => (
            <div key={feature.title} className="grid gap-x-8 gap-y-1 border-t border-ink/20 py-5 sm:grid-cols-[230px_minmax(0,1fr)]">
              <dt className="font-display text-xl font-semibold leading-snug text-ink">{feature.title}</dt>
              <dd className="text-[17px] leading-relaxed text-slate">{feature.body}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );
}

// Four steps on one line; the line turns vertical on a phone.
export function Path() {
  return (
    <Section>
      <Heading>From first line to mainnet.</Heading>
      <ol className="mt-12 grid border-l-2 border-ink md:grid-cols-4 md:border-l-0 md:border-t-2">
        {PATH.map((step) => (
          <li key={step.title} className="relative pb-10 pl-7 last:pb-0 md:pb-0 md:pl-0 md:pr-8 md:pt-8">
            <span aria-hidden="true" className="absolute -left-[7px] top-2 h-3 w-3 border-2 border-ink bg-paper md:-top-[7px] md:left-0" />
            <Link to={step.href} className="group block">
              <h3 className="font-display text-2xl font-semibold text-ink transition-colors group-hover:text-accent">{step.step}. {step.title}</h3>
              <div className="mt-2 font-mono text-[13px] text-accent">{step.cmd}</div>
              <p className="mt-3 text-[17px] leading-relaxed text-slate">{step.body}</p>
            </Link>
          </li>
        ))}
      </ol>
    </Section>
  );
}

// Opens on the visitor's own system.
function InstallCommand() {
  const [os, setOs] = useState<Os>(() => osOf(navigator.userAgent));
  const { shell, command } = INSTALL[os];
  return (
    <>
      <div role="group" aria-label="Operating system" className="mb-4 mt-5 flex gap-6">
        {(Object.keys(INSTALL) as Os[]).map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={name === os}
            onClick={() => setOs(name)}
            className={`border-b-2 py-1 text-lg transition-colors ${name === os ? "border-accent text-ink" : "border-transparent text-slate hover:text-ink"}`}
          >
            {name}
          </button>
        ))}
      </div>
      <CodeBlock key={os} code={command} label={shell} prompt={os !== "Windows"} />
    </>
  );
}

// The drawing's title block: what it is, how to get it, where the rest lives.
export function Footer() {
  return (
    <footer className="border-t border-ink/20">
      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:py-24">
        <div className="sheet grid lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 p-6 sm:p-10">
            <Heading>Install qinit.</Heading>
            <InstallCommand />
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 border-t-2 border-line lg:grid-cols-1 lg:border-l-2 lg:border-t-0">
            {FOOTER_LINKS.map((link) => (
              <Go key={link.label} href={link.href} className="flex items-center border-b border-ink/20 px-6 py-4 font-display text-xl text-ink transition-colors hover:bg-snow hover:text-accent">{link.label}</Go>
            ))}
            <p className="col-span-2 self-center px-6 py-4 text-[15px] lg:col-span-1">
              Open source under the <a href={`${REPO}/blob/main/LICENSE`} className="link">MIT License</a>. Made for Qubic builders.
            </p>
          </nav>
        </div>
      </div>
    </footer>
  );
}
