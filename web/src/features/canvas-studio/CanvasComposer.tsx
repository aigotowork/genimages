import { useEffect, useMemo, useState } from 'react';
import { useGenerateMutation } from '@/shared/api/queries';
import type { CanvasNode, GeneratePayload, GenerationMode, StudioTask } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { useCanvasStore } from './canvasStore';

const COMPOSER_MODES: Array<{ mode: GenerationMode; label: string; placeholder: string }> = [
  {
    mode: 'app-proto',
    label: '沿风格扩页',
    placeholder: '描述要扩展的页面或模块，例如：个人中心与订阅管理页...',
  },
  {
    mode: 'spirits-assets',
    label: '同画风扩素材',
    placeholder: '描述要补充的透明贴纸/图标/道具，例如：药水、宝箱、盾牌...',
  },
  {
    mode: 'spirits-gif',
    label: '循环动效',
    placeholder: '描述角色或元素的循环动作，例如：呼吸待机、跳跃挥手...',
  },
  {
    mode: 'standard',
    label: '自由变体',
    placeholder: '描述想要生成的画面或变体...',
  },
];

const AESTHETIC_OPTIONS = [
  { value: '', label: '风格：自动/跟随参考' },
  { value: 'minimal-light', label: '极简浅色' },
  { value: 'dark-neon', label: '暗黑霓虹' },
  { value: 'warm-editorial', label: '暖调杂志' },
  { value: 'glass-soft', label: '轻拟态玻璃' },
  { value: 'pixel-retro', label: '像素复古' },
];

const ASPECT_OPTIONS = ['', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];

function isValidMode(mode: string): mode is GenerationMode {
  return mode === 'app-proto' || mode === 'spirits-assets' || mode === 'spirits-gif' || mode === 'standard';
}

function computeTargetPos(
  selectedNodes: CanvasNode[],
  allNodes: CanvasNode[],
  viewportCenter?: { x: number; y: number },
): { x: number; y: number } {
  const estW = 260;
  const estH = 260;
  const pad = 36;

  let baseX: number;
  let baseY: number;
  if (selectedNodes.length > 0) {
    const maxRight = Math.max(...selectedNodes.map((n) => n.x + n.width));
    const avgY = selectedNodes.reduce((acc, n) => acc + n.y, 0) / selectedNodes.length;
    baseX = Math.round(maxRight + 72);
    baseY = Math.round(avgY);
  } else if (viewportCenter) {
    baseX = Math.round(viewportCenter.x - estW / 2);
    baseY = Math.round(viewportCenter.y - estH / 2);
  } else if (allNodes.length > 0) {
    const maxRight = Math.max(...allNodes.map((n) => n.x + n.width));
    const minY = Math.min(...allNodes.map((n) => n.y));
    baseX = Math.round(maxRight + 72);
    baseY = Math.round(minY);
  } else {
    return { x: 120, y: 120 };
  }

  const overlaps = (cx: number, cy: number) =>
    allNodes.some(
      (n) =>
        cx < n.x + n.width + pad &&
        cx + estW + pad > n.x &&
        cy < n.y + n.height + pad &&
        cy + estH + pad > n.y,
    );

  let x = baseX;
  let y = baseY;
  for (let attempt = 0; attempt < 18; attempt++) {
    if (!overlaps(x, y)) return { x, y };
    y += estH + 40;
    if (attempt % 5 === 4) {
      y = baseY;
      x += estW + 64;
    }
  }
  return { x, y };
}

export interface CanvasComposerProps {
  scope: string;
  nodes: CanvasNode[];
  activeGroup: string;
  viewportCenter?: { x: number; y: number };
  onSubmitted: (task: StudioTask) => void;
}

export function CanvasComposer({
  scope,
  nodes,
  activeGroup,
  viewportCenter,
  onSubmitted,
}: CanvasComposerProps) {
  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const subRefs = useCanvasStore((s) => s.subRefs);
  const composerMode = useCanvasStore((s) => s.composerMode);
  const composerModeLocked = useCanvasStore((s) => s.composerModeLocked);
  const toggleSelectId = useCanvasStore((s) => s.toggleSelectId);
  const removeSubRef = useCanvasStore((s) => s.removeSubRef);
  const clearAllRefs = useCanvasStore((s) => s.clearAllRefs);
  const setComposerMode = useCanvasStore((s) => s.setComposerMode);
  const showToast = useToastStore((s) => s.showToast);

  const [prompt, setPrompt] = useState('');
  const [aesthetic, setAesthetic] = useState('');
  const [includeDesignSystem, setIncludeDesignSystem] = useState(false);
  const [spriteCount, setSpriteCount] = useState(9);
  const [gifFrames, setGifFrames] = useState(6);
  const [gifDelay, setGifDelay] = useState('100ms');
  const [aspectRatio, setAspectRatio] = useState('');

  const generateMutation = useGenerateMutation();

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selectedNodes = useMemo(
    () => selectedIds.map((id) => nodeMap.get(id)).filter((n): n is CanvasNode => Boolean(n)),
    [selectedIds, nodeMap],
  );
  const subRefList = useMemo(() => Object.values(subRefs), [subRefs]);
  const totalRefs = selectedNodes.length + subRefList.length;

  useEffect(() => {
    if (composerModeLocked) return;
    const first = selectedNodes[0];
    if (first && isValidMode(first.mode)) {
      setComposerMode(first.mode, false);
    }
  }, [selectedNodes, composerModeLocked, setComposerMode]);

  const currentModeMeta =
    COMPOSER_MODES.find((m) => m.mode === composerMode) ?? COMPOSER_MODES[0];

  const handleSubmit = async () => {
    const trimmed = prompt.trim();
    if (!trimmed) {
      showToast('请输入生成提示词');
      return;
    }
    if (generateMutation.isPending) return;

    const refNodes: NonNullable<GeneratePayload['ref_nodes']> = [];
    const seen = new Set<string>();

    for (const n of selectedNodes) {
      if (seen.has(n.id)) continue;
      seen.add(n.id);
      const fallbackItem = n.previews?.[0] ?? n.items?.[0];
      refNodes.push({
        node_id: n.id,
        run_id: n.run_id,
        artifact_id: n.artifact_id || fallbackItem?.artifact_id,
        path: n.path || fallbackItem?.path,
      });
    }
    for (const r of subRefList) {
      if (seen.has(r.node_id)) continue;
      seen.add(r.node_id);
      refNodes.push({
        node_id: r.node_id,
        run_id: r.run_id,
        artifact_id: r.artifact_id,
        path: r.path,
      });
    }

    const options: Record<string, unknown> = {};
    if (composerMode === 'app-proto') {
      if (aesthetic) options.aesthetic = aesthetic;
      if (includeDesignSystem) options.include_design_system = true;
    } else if (composerMode === 'spirits-assets') {
      options.count = spriteCount;
    } else if (composerMode === 'spirits-gif') {
      options.frames = gifFrames;
      options.delay = gifDelay;
    }

    const targetPos = computeTargetPos(selectedNodes, nodes, viewportCenter);
    const resolvedGroup =
      activeGroup || selectedNodes[0]?.group || subRefList[0]?.group || '';

    const payload: GeneratePayload = {
      mode: composerMode,
      prompt: trimmed,
      group: resolvedGroup,
      scope,
      target_pos: targetPos,
      aspect_ratio: composerMode === 'standard' && aspectRatio ? aspectRatio : null,
      ref_nodes: refNodes,
      options,
    };

    try {
      const task = await generateMutation.mutateAsync(payload);
      setPrompt('');
      onSubmitted(task);
      showToast('已提交生成任务');
    } catch (err) {
      const msg = err instanceof Error ? err.message : '提交生成失败';
      showToast(msg);
    }
  };

  return (
    <div
      onPointerDown={(e) => e.stopPropagation()}
      className="pointer-events-auto absolute bottom-4 left-1/2 z-30 w-[min(800px,calc(100%-24px))] -translate-x-1/2 rounded-2xl border border-[var(--border)] bg-[var(--panel)]/94 p-3 shadow-[0_18px_48px_rgba(0,0,0,0.55)] backdrop-blur-xl"
    >
      {/* Selected refs row */}
      <div className="mb-2 flex min-h-[26px] flex-wrap items-center gap-1.5">
        {totalRefs > 0 ? (
          <>
            <span className="text-[11px] font-medium text-[var(--muted)]">参考 ({totalRefs})</span>
            {selectedNodes.map((n) => (
              <span
                key={n.id}
                className="inline-flex max-w-[180px] items-center gap-1 rounded-full border border-indigo-400/45 bg-indigo-500/18 px-2 py-0.5 text-[11px] text-indigo-100"
              >
                <span className="truncate">{n.title}</span>
                <button
                  type="button"
                  onClick={() => toggleSelectId(n.id)}
                  className="cursor-pointer text-indigo-200/80 hover:text-white"
                  title="移除参考"
                >
                  ×
                </button>
              </span>
            ))}
            {subRefList.map((r) => (
              <span
                key={r.node_id}
                className="inline-flex max-w-[180px] items-center gap-1 rounded-full border border-emerald-400/45 bg-emerald-500/18 px-2 py-0.5 text-[11px] text-emerald-100"
              >
                <span className="truncate">{r.title}</span>
                <button
                  type="button"
                  onClick={() => removeSubRef(r.node_id)}
                  className="cursor-pointer text-emerald-200/80 hover:text-white"
                  title="移除子画布参考"
                >
                  ×
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={clearAllRefs}
              className="ml-auto cursor-pointer rounded px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition hover:bg-white/5 hover:text-[var(--text)]"
            >
              清空
            </button>
          </>
        ) : (
          <span className="text-[11px] text-[var(--muted)]">
            点选画布节点或子画布素材作为风格参考，也可直接输入提示词在画布中生成
          </span>
        )}
      </div>

      {/* Mode tabs + inline options */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 rounded-lg bg-[var(--bg)] p-0.5">
          {COMPOSER_MODES.map((m) => {
            const active = composerMode === m.mode;
            return (
              <button
                key={m.mode}
                type="button"
                onClick={() => setComposerMode(m.mode, true)}
                className={`cursor-pointer rounded-md px-2.5 py-1 text-[12px] font-medium transition ${
                  active
                    ? 'bg-[var(--accent)] text-white shadow-sm'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--muted)]">
          {composerMode === 'app-proto' && (
            <>
              <select
                value={aesthetic}
                onChange={(e) => setAesthetic(e.target.value)}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                {AESTHETIC_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <label className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={includeDesignSystem}
                  onChange={(e) => setIncludeDesignSystem(e.target.checked)}
                />
                附设计系统
              </label>
            </>
          )}

          {composerMode === 'spirits-assets' && (
            <label className="inline-flex items-center gap-1.5">
              <span>数量</span>
              <select
                value={spriteCount}
                onChange={(e) => setSpriteCount(Number(e.target.value))}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                {[4, 6, 9, 12, 16].map((c) => (
                  <option key={c} value={c}>
                    {c} 个
                  </option>
                ))}
              </select>
            </label>
          )}

          {composerMode === 'spirits-gif' && (
            <>
              <label className="inline-flex items-center gap-1">
                <span>帧数</span>
                <select
                  value={gifFrames}
                  onChange={(e) => setGifFrames(Number(e.target.value))}
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  {[4, 6, 8, 12].map((f) => (
                    <option key={f} value={f}>
                      {f} 帧
                    </option>
                  ))}
                </select>
              </label>
              <label className="inline-flex items-center gap-1">
                <span>间隔</span>
                <select
                  value={gifDelay}
                  onChange={(e) => setGifDelay(e.target.value)}
                  className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  {['50ms', '80ms', '100ms', '150ms', '200ms'].map((d) => (
                    <option key={d} value={d}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {composerMode === 'standard' && (
            <label className="inline-flex items-center gap-1.5">
              <span>画幅</span>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value)}
                className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                {ASPECT_OPTIONS.map((ar) => (
                  <option key={ar || 'auto'} value={ar}>
                    {ar || '默认画幅'}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      </div>

      {/* Prompt input + submit */}
      <div className="flex items-center gap-2">
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder={currentModeMeta.placeholder}
          className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)]/75 outline-none transition focus:border-[var(--accent)]"
        />
        <Button
          variant="primary"
          disabled={generateMutation.isPending || !prompt.trim()}
          onClick={() => void handleSubmit()}
          className="h-[36px] px-4"
        >
          {generateMutation.isPending ? '提交中…' : '生成'}
        </Button>
      </div>
    </div>
  );
}
