import type { ReactNode } from 'react';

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
 * Render simple block-level Markdown (headings, bullets, blockquotes, paragraphs)
 * with inline `**bold**` and `` `code` `` support.
 */
export function renderSimpleMarkdown(md: string): ReactNode[] {
  const lines = md.replace(/\r\n/g, '\n').split('\n');
  const nodes: ReactNode[] = [];
  let bulletBuf: Array<{ id: string; text: string }> = [];
  let seq = 0;

  const nextKey = (prefix: string) => {
    seq += 1;
    return `${prefix}-${seq}`;
  };

  const flushBullets = () => {
    if (bulletBuf.length === 0) return;
    const items = bulletBuf;
    bulletBuf = [];
    nodes.push(
      <ul
        key={nextKey('ul')}
        className="m-0 flex list-none flex-col gap-1.5 pl-0 text-[13px] leading-relaxed text-[var(--text-2)]"
      >
        {items.map((item) => (
          <li key={item.id} className="flex items-start gap-2">
            <span className="mt-2 h-1.5 w-1.5 flex-none rounded-full bg-[var(--accent)]" />
            <span>{renderInlineMarkdown(item.text)}</span>
          </li>
        ))}
      </ul>,
    );
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushBullets();
      continue;
    }
    if (/^[-*•]\s+/.test(line)) {
      bulletBuf.push({ id: nextKey('li'), text: line.replace(/^[-*•]\s+/, '') });
      continue;
    }
    flushBullets();
    if (line.startsWith('### ')) {
      nodes.push(
        <h4 key={nextKey('h3')} className="m-0 mt-2 text-[13px] font-semibold text-[var(--text)]">
          {renderInlineMarkdown(line.slice(4))}
        </h4>,
      );
    } else if (line.startsWith('## ')) {
      nodes.push(
        <h3
          key={nextKey('h2')}
          className="m-0 mt-2.5 text-[14px] font-semibold tracking-tight text-[var(--text)]"
        >
          {renderInlineMarkdown(line.slice(3))}
        </h3>,
      );
    } else if (line.startsWith('# ')) {
      nodes.push(
        <h2
          key={nextKey('h1')}
          className="m-0 mt-2 text-[15.5px] font-semibold tracking-tight text-[var(--text)]"
        >
          {renderInlineMarkdown(line.slice(2))}
        </h2>,
      );
    } else if (line.startsWith('> ')) {
      nodes.push(
        <blockquote
          key={nextKey('q')}
          className="m-0 border-l-2 border-[var(--accent)] bg-[var(--bg)]/70 py-1.5 pr-3 pl-3 text-[12.5px] italic leading-relaxed text-[var(--text-2)]"
        >
          {renderInlineMarkdown(line.slice(2))}
        </blockquote>,
      );
    } else {
      nodes.push(
        <p key={nextKey('p')} className="m-0 text-[13px] leading-relaxed text-[var(--text-2)]">
          {renderInlineMarkdown(line)}
        </p>,
      );
    }
  }
  flushBullets();
  return nodes;
}
