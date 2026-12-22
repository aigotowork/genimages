import { safeHref } from '@/shared/utils/safeHref';
import type { ReactNode } from 'react';
import Markdown, { type Components } from 'react-markdown';
import remarkGfm from 'remark-gfm';

const REMARK_PLUGINS = [remarkGfm];

const MARKDOWN_COMPONENTS: Components = {
  h1: ({ children }) => (
    <h2 className="m-0 mt-2 text-[15.5px] font-semibold tracking-tight text-[var(--text)]">{children}</h2>
  ),
  h2: ({ children }) => (
    <h3 className="m-0 mt-2.5 text-[14px] font-semibold tracking-tight text-[var(--text)]">{children}</h3>
  ),
  h3: ({ children }) => <h4 className="m-0 mt-2 text-[13px] font-semibold text-[var(--text)]">{children}</h4>,
  h4: ({ children }) => (
    <h5 className="m-0 mt-1.5 text-[12.5px] font-semibold text-[var(--text)]">{children}</h5>
  ),
  p: ({ children }) => <p className="m-0 text-[13px] leading-relaxed text-[var(--text-2)]">{children}</p>,
  strong: ({ children }) => <strong className="font-semibold text-[var(--text)]">{children}</strong>,
  em: ({ children }) => <em className="italic text-[var(--text)]">{children}</em>,
  ul: ({ children }) => (
    <ul className="m-0 flex list-disc flex-col gap-1.5 pl-4 text-[13px] leading-relaxed text-[var(--text-2)] marker:text-[var(--accent)]">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="m-0 flex list-decimal flex-col gap-1.5 pl-4 text-[13px] leading-relaxed text-[var(--text-2)] marker:font-medium marker:text-[var(--accent)]">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-0.5">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="m-0 border-l-2 border-[var(--accent)] bg-[var(--bg)]/70 py-1.5 pr-3 pl-3 text-[12.5px] italic leading-relaxed text-[var(--text-2)]">
      {children}
    </blockquote>
  ),
  hr: () => <hr className="my-2 border-0 border-t border-[var(--border)]" />,
  pre: ({ children }) => (
    <pre className="my-1.5 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-3 font-mono text-[12px] leading-relaxed text-[var(--text)] [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-[inherit]">
      {children}
    </pre>
  ),
  code: ({ children }) => (
    <code className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]">
      {children}
    </code>
  ),
  a: ({ href, children }) => {
    const safe = safeHref(href);
    if (!safe) {
      return <span className="text-[var(--text-2)] underline decoration-dotted">{children}</span>;
    }
    return (
      <a
        href={safe}
        target="_blank"
        rel="noopener noreferrer"
        className="text-[var(--accent)] underline decoration-[var(--accent)]/40 underline-offset-2 transition-colors hover:decoration-[var(--accent)]"
      >
        {children}
      </a>
    );
  },
  table: ({ children }) => (
    <div className="my-1.5 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--panel)]">
      <table className="w-full border-collapse text-[12.5px] leading-relaxed">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead>{children}</thead>,
  tbody: ({ children }) => <tbody className="divide-y divide-[var(--border)]/70">{children}</tbody>,
  tr: ({ children }) => (
    <tr className="border-b border-[var(--border)]/70 transition-colors last:border-b-0 hover:bg-[var(--panel-2)]/40">
      {children}
    </tr>
  ),
  th: ({ children, style }) => (
    <th style={style} className="bg-[var(--panel-2)]/80 px-3 py-2 text-left font-semibold text-[var(--text)]">
      {children}
    </th>
  ),
  td: ({ children, style }) => (
    <td style={style} className="px-3 py-2 text-[var(--text-2)]">
      {children}
    </td>
  ),
};

/**
 * Render inline Markdown tokens (`**bold**` and `` `code` ``) safely as React nodes.
 */
export function renderInlineMarkdown(text: string): ReactNode[] {
  if (!text) return [''];
  const parts: ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  let idx = 0;
  for (const match of text.matchAll(re)) {
    const mIdx = match.index ?? 0;
    if (mIdx > last) parts.push(text.slice(last, mIdx));
    const token = match[0];
    idx += 1;
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(
        <strong key={`b-${idx}`} className="font-semibold text-[var(--text)]">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(
        <code
          key={`c-${idx}`}
          className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text)]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    last = mIdx + token.length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return parts.length > 0 ? parts : [text];
}

/**
 * Render full GitHub-Flavored Markdown (headings, lists, blockquotes, fenced code,
 * sanitized links, and GFM tables) using react-markdown + remark-gfm.
 */
export function renderSimpleMarkdown(md: string): ReactNode {
  if (!md || !md.trim()) return null;
  return (
    <div className="flex flex-col gap-2 text-[13px] leading-relaxed text-[var(--text-2)]">
      <Markdown remarkPlugins={REMARK_PLUGINS} components={MARKDOWN_COMPONENTS}>
        {md}
      </Markdown>
    </div>
  );
}
