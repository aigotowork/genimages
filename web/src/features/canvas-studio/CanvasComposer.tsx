import { thumbUrl } from '@/shared/api/client';
import { useGenerateMutation, useServerConfigQuery } from '@/shared/api/queries';
import type { CanvasNode, GeneratePayload, GenerationMode, StudioTask } from '@/shared/api/types';
import { usePrefsStore } from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { Sparkles, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useCanvasStore } from './canvasStore';

const COMPOSER_MODES: Array<{ mode: GenerationMode; label: string; placeholder: string }> = [
  {
    mode: 'app-proto',
    label: '沿风格扩页',
    placeholder: '描述要扩展的页面或模块，例如：个人中心与订阅管理页…',
  },
  {
    mode: 'spirits-assets',
    label: '同画风扩素材',
    placeholder: '描述要补充的透明贴纸/图标/道具，例如：药水、宝箱、盾牌…',
  },
  {
    mode: 'spirits-gif',
    label: '循环动效',
    placeholder: '描述角色或元素的循环动作，例如：呼吸待机、跳跃挥手…',
  },
  {
    mode: 'standard',
    label: '自由变体',
    placeholder: '描述想要生成的画面或变体…',
  },
];

const FALLBACK_AESTHETIC_OPTIONS = [
  { value: 'auto', label: '自动 / 跟随参考' },
  { value: 'custom', label: '完全自定义（通用工艺）' },
  { value: 'none', label: '无预设' },
  { value: 'organic-calm', label: '自然疗愈（Organic Calm）' },
  { value: 'apple-craft', label: '苹果原生（Apple Craft）' },
  { value: 'editorial-swiss', label: '瑞士杂志（Editorial Swiss）' },
  { value: 'dark-studio', label: '深色工坊（Dark Studio）' },
  { value: 'bento-vibrant', label: '活力便当（Bento Vibrant）' },
];

const ASPECT_OPTIONS = ['', '1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3'];

const FIELD_CLS =
  'cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[12px] text-[var(--text-2)] outline-none focus:border-[var(--accent)]';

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
  const autoMatchMode = usePrefsStore((s) => s.autoMatchMode);
  const { data: serverConfig } = useServerConfigQuery();

  const [prompt, setPrompt] = useState('');
  const [aesthetic, setAesthetic] = useState('auto');
  const [includeDesignSystem, setIncludeDesignSystem] = useState(false);
  const [spriteCount, setSpriteCount] = useState(9);
  const [gifFrames, setGifFrames] = useState(8);
  const [gifDelay, setGifDelay] = useState('80ms');
  const [aspectRatio, setAspectRatio] = useState('');
  const [defaultsSynced, setDefaultsSynced] = useState(false);

  const aestheticOptions = serverConfig?.schema.aesthetics ?? FALLBACK_AESTHETIC_OPTIONS;

  useEffect(() => {
    if (!serverConfig?.config.defaults || defaultsSynced) return;
    const d = serverConfig.config.defaults;
    setAesthetic(d.app_proto.aesthetic || 'auto');
    setIncludeDesignSystem(Boolean(d.app_proto.design_system));
    setSpriteCount(d.spirits_assets.count || 9);
    setGifFrames(d.spirits_gif.frames || 8);
    setGifDelay(`${d.spirits_gif.delay_ms || 80}ms`);
    setAspectRatio(d.standard.aspect_ratio || '');
    setDefaultsSynced(true);
  }, [serverConfig?.config.defaults, defaultsSynced]);

  const generateMutation = useGenerateMutation();

  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const selectedNodes = useMemo(
    () => selectedIds.map((id) => nodeMap.get(id)).filter((n): n is CanvasNode => Boolean(n)),
    [selectedIds, nodeMap],
  );
  const subRefList = useMemo(() => Object.values(subRefs), [subRefs]);
  const totalRefs = selectedNodes.length + subRefList.length;

  useEffect(() => {
    if (composerModeLocked || !autoMatchMode) return;
    const first = selectedNodes[0];
    if (first && isValidMode(first.mode)) {
      setComposerMode(first.mode, false);
    }
  }, [selectedNodes, composerModeLocked, autoMatchMode, setComposerMode]);

  const currentModeMeta = COMPOSER_MODES.find((m) => m.mode === composerMode) ?? COMPOSER_MODES[0];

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
      options.design_system = includeDesignSystem;
    } else if (composerMode === 'spirits-assets') {
      options.count = spriteCount;
    } else if (composerMode === 'spirits-gif') {
      options.frames = gifFrames;
      options.delay = gifDelay;
    }

    const targetPos = computeTargetPos(selectedNodes, nodes, viewportCenter);
    const resolvedGroup = activeGroup || selectedNodes[0]?.group || subRefList[0]?.group || '';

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
      data-composer
      className="pointer-events-auto absolute bottom-4 left-1/2 z-30 w-[min(820px,calc(100%-24px))] -translate-x-1/2 rounded-2xl border border-[var(--border)] bg-[var(--panel)]/96 p-3 shadow-[var(--shadow-lg)] backdrop-blur-xl max-sm:bottom-2.5 max-sm:w-[calc(100%-16px)] max-sm:p-2.5"
    >
      {/* Selected refs row */}
      <div
        className={`mb-2 flex min-h-[28px] items-center gap-1.5 overflow-x-auto whitespace-nowrap [&>*]:shrink-0 ${
          totalRefs === 0 ? 'max-sm:hidden' : ''
        }`}
      >
        {totalRefs > 0 ? (
          <>
            <span className="text-[11px] font-semibold text-[var(--muted)]">参考 ({totalRefs})</span>
            {selectedNodes.map((n) => (
              <span
                key={n.id}
                className="inline-flex max-w-[190px] items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] py-0.5 pr-1 pl-1.5 text-[11px] text-[var(--accent)]"
              >
                {n.path && (
                  <img
                    alt=""
                    className="size-[22px] flex-none rounded-md border border-[var(--border)] bg-[var(--panel-2)] object-contain"
                    src={thumbUrl(n.run_id, n.path, 96, n.version)}
                  />
                )}
                {n.item_count && <span title="仅使用包内首张图片作为参考">包·{n.item_count} 首图</span>}
                <span className="truncate">{n.title}</span>
                <button
                  type="button"
                  onClick={() => toggleSelectId(n.id)}
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-full text-[var(--accent)]/70 transition hover:bg-[var(--panel)] hover:text-[var(--accent)]"
                  title="移除参考"
                  aria-label="移除参考"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            {subRefList.map((r) => (
              <span
                key={r.node_id}
                className="inline-flex max-w-[190px] items-center gap-1.5 rounded-full border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] py-0.5 pr-1 pl-1.5 text-[11px] text-[var(--tone-emerald-text)]"
              >
                <img
                  alt=""
                  className="size-[22px] flex-none rounded-md border border-[var(--border)] bg-[var(--panel-2)] object-contain"
                  src={thumbUrl(r.run_id, r.path, 96, r.version)}
                />
                <span className="truncate">{r.title}</span>
                <button
                  type="button"
                  onClick={() => removeSubRef(r.node_id)}
                  className="flex h-4 w-4 cursor-pointer items-center justify-center rounded-full text-[var(--tone-emerald-text)]/70 transition hover:bg-[var(--panel)] hover:text-[var(--tone-emerald-text)]"
                  title="移除子画布参考"
                  aria-label="移除子画布参考"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <button
              type="button"
              onClick={clearAllRefs}
              className="ml-auto cursor-pointer rounded-lg px-2 py-1 text-[11px] text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
            >
              清空
            </button>
          </>
        ) : (
          <span className="text-[11px] text-[var(--muted)]">点选节点作为风格参考，或直接输入描述</span>
        )}
      </div>

      {/* Mode tabs + inline options */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex max-w-full items-center overflow-x-auto rounded-[10px] bg-[var(--panel-3)] p-0.5">
          {COMPOSER_MODES.map((m) => {
            const active = composerMode === m.mode;
            return (
              <button
                key={m.mode}
                type="button"
                onClick={() => setComposerMode(m.mode, true)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-[12px] font-medium whitespace-nowrap transition-colors ${
                  active
                    ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-2)]">
          {composerMode === 'app-proto' && (
            <>
              <select value={aesthetic} onChange={(e) => setAesthetic(e.target.value)} className={FIELD_CLS}>
                {aestheticOptions.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
              <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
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
              <span className="text-[var(--muted)]">数量</span>
              <select
                value={spriteCount}
                onChange={(e) => setSpriteCount(Number(e.target.value))}
                className={FIELD_CLS}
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
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[var(--muted)]">帧数</span>
                <select
                  value={gifFrames}
                  onChange={(e) => setGifFrames(Number(e.target.value))}
                  className={FIELD_CLS}
                >
                  {[4, 6, 8, 12].map((f) => (
                    <option key={f} value={f}>
                      {f} 帧
                    </option>
                  ))}
                </select>
              </label>
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[var(--muted)]">间隔</span>
                <select value={gifDelay} onChange={(e) => setGifDelay(e.target.value)} className={FIELD_CLS}>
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
              <span className="text-[var(--muted)]">画幅</span>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value)}
                className={FIELD_CLS}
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
      <div className="flex items-end gap-2">
        <textarea
          rows={1}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void handleSubmit();
            }
          }}
          placeholder={currentModeMeta.placeholder}
          className="max-h-24 min-w-0 flex-1 resize-none [field-sizing:content] rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-[13px] text-[var(--text)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:bg-[var(--panel)]"
        />
        <Button
          variant="primary"
          disabled={generateMutation.isPending || !prompt.trim()}
          onClick={() => void handleSubmit()}
          title={!prompt.trim() ? '请先输入生成描述' : '生成'}
          className="h-9 flex-none px-4"
        >
          <Sparkles className="h-3.5 w-3.5" />
          {generateMutation.isPending ? '提交中…' : '生成'}
        </Button>
      </div>
    </div>
  );
}
