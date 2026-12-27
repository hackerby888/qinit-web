import { useState } from "react";
import hljs from "highlight.js/lib/core";
import bash from "highlight.js/lib/languages/bash";
import cpp from "highlight.js/lib/languages/cpp";
import json from "highlight.js/lib/languages/json";
import powershell from "highlight.js/lib/languages/powershell";
import typescript from "highlight.js/lib/languages/typescript";
import { Window } from "../ui/site";

// Only the languages the docs use (keeps the bundle small).
hljs.registerLanguage("bash", bash);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("zsh", bash);
hljs.registerLanguage("shell", bash);
hljs.registerLanguage("cpp", cpp);
hljs.registerLanguage("json", json);
hljs.registerLanguage("powershell", powershell);
hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("ts", typescript);

function escapeHtml(s: string) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
export function highlight(code: string, lang?: string): string {
  if (lang && hljs.getLanguage(lang)) {
    try { return hljs.highlight(code, { language: lang }).value; } catch { /* fall through */ }
  }
  return escapeHtml(code);
}

// A code window with a copy button and syntax highlighting; `label` is the language and the title.
export function CodeBlock({ code, label, prompt }: { code: string; label?: string; prompt?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1300); } catch {}
  };
  const html = highlight(code, label);
  return (
    <Window
      title={label}
      right={<button type="button" onClick={copy} className="-mr-2 px-2 py-1 transition-colors hover:text-bone">{copied ? "copied" : "copy"}</button>}
    >
      <pre className="overflow-x-auto px-5 py-4 font-mono text-[13px] leading-relaxed">
        <code className="hljs">
          {prompt && <span className="select-none text-grape">$ </span>}
          <span dangerouslySetInnerHTML={{ __html: html }} />
        </code>
      </pre>
    </Window>
  );
}
