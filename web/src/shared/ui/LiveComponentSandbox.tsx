import type { ComponentSpec } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { Code2, Moon, Save, Sparkles, Sun, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface LiveComponentSandboxProps {
  component: ComponentSpec;
  compact?: boolean;
  onSavePreviewHtml?: (html: string) => Promise<void> | void;
  isSaving?: boolean;
}

type SandboxBackdrop = 'dark' | 'light';

const STATE_BRIDGE_MARKER = '/* __live_component_state_bridge__ */';

export function normalizeComponentStates(states?: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of states ?? []) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(trimmed);
  }
  if (out.length === 0) {
    out.push('default');
    seen.add('default');
  }
  if (!seen.has('long-text')) {
    out.push('long-text');
  }
  return out;
}

function buildStateBridgeScript(initialState: string, initialBackdrop: SandboxBackdrop): string {
  const safeState = JSON.stringify(initialState);
  const safeBackdrop = JSON.stringify(initialBackdrop);
  return `<script>${STATE_BRIDGE_MARKER}
(function () {
  var root = document.documentElement;
  if (!root.dataset.state) root.dataset.state = ${safeState};
  if (!root.dataset.backdrop) root.dataset.backdrop = ${safeBackdrop};
  window.addEventListener('message', function (ev) {
    var msg = ev && ev.data;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'set-state' && typeof msg.state === 'string') {
      root.dataset.state = msg.state;
      window.dispatchEvent(new CustomEvent('component-state-change', { detail: { state: msg.state } }));
    } else if (msg.type === 'set-backdrop' && (msg.backdrop === 'dark' || msg.backdrop === 'light')) {
      root.dataset.backdrop = msg.backdrop;
    }
  });
})();
</script>`;
}

export function buildSandboxSrcDoc(
  rawHtml: string,
  initialState: string,
  initialBackdrop: SandboxBackdrop = 'dark',
): string {
  const trimmed = rawHtml.trim();
  if (!trimmed) return '';
  const bridge = buildStateBridgeScript(initialState, initialBackdrop);

  const isFullDoc = /<!doctype\s+html/i.test(trimmed) || /<html[\s>]/i.test(trimmed);
  if (isFullDoc) {
    if (trimmed.includes(STATE_BRIDGE_MARKER)) return trimmed;
    if (/<\/body>/i.test(trimmed)) {
      return trimmed.replace(/<\/body>/i, `${bridge}</body>`);
    }
    if (/<\/html>/i.test(trimmed)) {
      return trimmed.replace(/<\/html>/i, `${bridge}</html>`);
    }
    return `${trimmed}\n${bridge}`;
  }

  return `<!doctype html>
<html lang="zh-CN" data-state=${JSON.stringify(initialState)} data-backdrop=${JSON.stringify(initialBackdrop)}>
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<style>
  *, *::before, *::after { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    min-height: 100%;
    background: transparent;
    font-family: -apple-system, BlinkMacSystemFont, 'Inter', 'PingFang SC', 'Segoe UI', sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  body {
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
    overflow: auto;
  }
</style>
</head>
<body>
${trimmed}
${bridge}
</body>
</html>`;
}

function buildStarterHtml(component: ComponentSpec): string {
  const states = normalizeComponentStates(component.states);
  const title = component.name || 'LiveComponent';
  const purpose = component.purpose || '交互组件多态预览';
  return `<style>
  .card {
    width: min(320px, 100%);
    border-radius: 14px;
    padding: 14px 16px;
    border: 1px solid rgba(255, 255, 255, 0.14);
    background: rgba(28, 26, 24, 0.92);
    color: #f4f1ea;
    transition: transform 160ms ease, border-color 160ms ease, opacity 160ms ease;
  }
  html[data-backdrop="light"] .card {
    background: #ffffff;
    color: #181715;
    border-color: rgba(24, 23, 21, 0.12);
    box-shadow: 0 6px 20px rgba(24, 23, 21, 0.06);
  }
  .head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .title { font-size: 13px; font-weight: 600; }
  .pill {
    font-size: 10px;
    font-family: ui-monospace, monospace;
    padding: 2px 7px;
    border-radius: 999px;
    background: rgba(245, 158, 11, 0.16);
    color: #f59e0b;
  }
  .desc { margin: 8px 0 0; font-size: 12px; opacity: 0.78; line-height: 1.5; }
  html[data-state="hover"] .card { transform: translateY(-2px); border-color: #f59e0b; }
  html[data-state="disabled"] .card { opacity: 0.45; pointer-events: none; }
  html[data-state="empty"] .desc { font-style: italic; opacity: 0.55; }
  html[data-state="long-text"] .title::after {
    content: " — 超长文案压力测试校验多行截断与容器弹性布局表现";
  }
</style>
<div class="card">
  <div class="head">
    <span class="title">${title}</span>
    <span class="pill" id="st-badge">${states[0] ?? 'default'}</span>
  </div>
  <p class="desc">${purpose}</p>
</div>
<script>
  const badge = document.getElementById('st-badge');
  const sync = () => { if (badge) badge.textContent = document.documentElement.dataset.state || 'default'; };
  sync();
  window.addEventListener('component-state-change', sync);
</script>`;
}

export function LiveComponentSandbox({
  component,
  compact = false,
  onSavePreviewHtml,
  isSaving = false,
}: LiveComponentSandboxProps) {
  const states = useMemo(() => normalizeComponentStates(component.states), [component.states]);
  const [activeState, setActiveState] = useState<string>(() => states[0] ?? 'default');
  const [backdrop, setBackdrop] = useState<SandboxBackdrop>('dark');
  const [editing, setEditing] = useState(false);
  const [draftHtml, setDraftHtml] = useState(component.preview_html ?? '');

  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialStateRef = useRef<string>(states[0] ?? 'default');
  const initialBackdropRef = useRef<SandboxBackdrop>('dark');

  useEffect(() => {
    setDraftHtml(component.preview_html ?? '');
  }, [component.preview_html]);

  useEffect(() => {
    if (!states.includes(activeState)) {
      setActiveState(states[0] ?? 'default');
    }
  }, [states, activeState]);

  const rawPreviewHtml = component.preview_html?.trim() ?? '';
  const hasPreview = rawPreviewHtml.length > 0;

  // Keep srcDoc independent of activeState and backdrop so toggling states never reloads the iframe.
  const srcDoc = useMemo(() => {
    if (!rawPreviewHtml) return '';
    return buildSandboxSrcDoc(rawPreviewHtml, initialStateRef.current, initialBackdropRef.current);
  }, [rawPreviewHtml]);

  const postSandboxState = useCallback((state: string, nextBackdrop: SandboxBackdrop) => {
    const win = iframeRef.current?.contentWindow;
    if (!win) return;
    win.postMessage({ type: 'set-state', state }, '*');
    win.postMessage({ type: 'set-backdrop', backdrop: nextBackdrop }, '*');
  }, []);

  useEffect(() => {
    if (!srcDoc) return;
    postSandboxState(activeState, backdrop);
  }, [activeState, backdrop, srcDoc, postSandboxState]);

  const handleSave = async () => {
    if (!onSavePreviewHtml) return;
    await onSavePreviewHtml(draftHtml);
    setEditing(false);
  };

  const handleOpenEditor = () => {
    setDraftHtml(component.preview_html ?? '');
    setEditing(true);
  };

  const frameHeightClass = compact ? 'h-[200px]' : 'h-[260px]';

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/70">
      {/* State-Matrix Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 border-b border-[var(--border)] bg-[var(--panel)]/85 px-2.5 py-1.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1">
          {states.map((st) => {
            const isActive = activeState === st;
            const isStress = st.toLowerCase() === 'long-text';
            return (
              <button
                key={st}
                type="button"
                aria-pressed={isActive}
                onClick={() => setActiveState(st)}
                className={`cursor-pointer rounded-full border px-2 py-0.5 font-mono text-[10px] font-medium transition-colors ${
                  isActive
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : isStress
                      ? 'border-dashed border-[var(--border-strong)] bg-transparent text-[var(--muted)] hover:border-[var(--accent-border)] hover:text-[var(--text)]'
                      : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                }`}
              >
                {st}
              </button>
            );
          })}
        </div>

        <div className="flex flex-none items-center gap-1">
          <button
            type="button"
            onClick={() => setBackdrop((b) => (b === 'dark' ? 'light' : 'dark'))}
            title={backdrop === 'dark' ? '切换浅底预览' : '切换暗房预览'}
            className="inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 text-[10px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            {backdrop === 'dark' ? <Moon className="h-3 w-3" /> : <Sun className="h-3 w-3" />}
            <span>{backdrop === 'dark' ? '暗房' : '浅底'}</span>
          </button>

          {onSavePreviewHtml && (
            <button
              type="button"
              onClick={() => (editing ? setEditing(false) : handleOpenEditor())}
              className={`inline-flex h-6 cursor-pointer items-center gap-1 rounded-md border px-1.5 text-[10px] font-medium transition-colors ${
                editing
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--accent-border)] hover:text-[var(--accent)]'
              }`}
            >
              {editing ? <X className="h-3 w-3" /> : <Code2 className="h-3 w-3" />}
              <span>{editing ? '关闭编辑' : '编辑 HTML'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Iframe Stage or Empty Frame */}
      {hasPreview ? (
        <div
          className={`relative w-full overflow-hidden transition-colors ${
            backdrop === 'dark' ? 'bg-[#141311]' : 'bg-[#f6f4ef]'
          }`}
        >
          <iframe
            ref={iframeRef}
            title={`${component.name} 活体组件沙盒`}
            sandbox="allow-scripts"
            srcDoc={srcDoc}
            onLoad={() => postSandboxState(activeState, backdrop)}
            className={`block w-full border-0 ${frameHeightClass}`}
          />
        </div>
      ) : (
        !editing && (
          <div
            className={`flex flex-col items-center justify-center gap-2 border-dashed px-4 text-center ${
              compact ? 'h-[120px]' : 'h-[156px]'
            } ${backdrop === 'dark' ? 'bg-[#141311]/90 text-white/65' : 'bg-[#f6f4ef] text-[var(--muted)]'}`}
          >
            <span className="font-mono text-[11px]">尚未编写活体组件预览 HTML</span>
            {onSavePreviewHtml && (
              <Button
                type="button"
                variant="ghost"
                onClick={handleOpenEditor}
                className="min-h-7 border border-dashed border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 text-[11px] text-[var(--accent)] hover:brightness-95"
              >
                <Code2 className="h-3 w-3" />
                编写活体组件 HTML
              </Button>
            )}
          </div>
        )
      )}

      {/* Inline HTML Editor */}
      {editing && onSavePreviewHtml && (
        <div className="flex flex-col gap-2 border-t border-[var(--border)] bg-[var(--panel)] p-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[10px] text-[var(--muted)]">
              通过 html[data-state=&quot;{activeState}&quot;] 响应状态切换
            </span>
            {!draftHtml.trim() && (
              <button
                type="button"
                onClick={() => setDraftHtml(buildStarterHtml(component))}
                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-medium text-[var(--accent)] hover:brightness-95"
              >
                <Sparkles className="h-3 w-3" />
                插入多态模板
              </button>
            )}
          </div>
          <textarea
            aria-label={`${component.name} 活体组件 HTML`}
            value={draftHtml}
            onChange={(e) => setDraftHtml(e.target.value)}
            rows={compact ? 6 : 8}
            spellCheck={false}
            placeholder="输入自包含 HTML/CSS/JS，使用 html[data-state='...'] 响应状态矩阵…"
            className="w-full resize-y rounded-lg border border-[var(--border-strong)]/70 bg-[#161513] p-2.5 font-mono text-[11px] leading-relaxed text-[#eceae4] outline-none focus:border-[var(--accent)]"
          />
          <div className="flex items-center justify-end gap-1.5">
            <Button
              type="button"
              variant="ghost"
              disabled={isSaving}
              onClick={() => {
                setDraftHtml(component.preview_html ?? '');
                setEditing(false);
              }}
              className="min-h-7 px-2.5 text-[11px]"
            >
              取消
            </Button>
            <Button
              type="button"
              variant="primary"
              disabled={isSaving}
              onClick={() => void handleSave()}
              className="min-h-7 px-3 text-[11px]"
            >
              <Save className="h-3 w-3" />
              {isSaving ? '保存中…' : '保存活体 HTML'}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
