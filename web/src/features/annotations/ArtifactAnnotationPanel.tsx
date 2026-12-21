import { copyToClipboard } from '@/shared/api/client';
import { usePatchArtifactAnnotationMutation, useTriggerRunAnnotateMutation } from '@/shared/api/queries';
import type { ArtifactRecord, ReuseHint } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { Bookmark, Check, Eye, Pencil, Plus, RefreshCw, Sparkles, Tag, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

const PROVENANCE_META: Record<string, { label: string; className: string }> = {
  'auto-pixel': {
    label: 'auto-pixel',
    className: 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]',
  },
  'vision-llm': {
    label: 'vision-llm',
    className: 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]',
  },
  'agent-reviewed': {
    label: 'agent-reviewed',
    className:
      'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  },
  'human-edited': {
    label: 'human-edited',
    className: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  },
};

const REUSE_HINT_OPTIONS: Array<{ value: ReuseHint; label: string }> = [
  { value: 'baseline', label: '基线 baseline' },
  { value: 'inspiration', label: '灵感 inspiration' },
  { value: 'element', label: '元素 element' },
  { value: 'plate', label: '底板 plate' },
  { value: 'palette', label: '色板 palette' },
  { value: 'layout', label: '布局 layout' },
];

const NAMESPACE_ORDER = [
  'style',
  'element',
  'structure',
  'scene',
  'material',
  'mood',
  'palette',
  'subject',
  'layout',
  'general',
];

const NAMESPACE_LABEL: Record<string, string> = {
  style: 'style · 风格',
  element: 'element · 元素',
  structure: 'structure · 结构',
  scene: 'scene · 场景',
  material: 'material · 材质',
  mood: 'mood · 氛围',
  palette: 'palette · 色板',
  subject: 'subject · 主体',
  layout: 'layout · 布局',
  general: 'general · 通用',
};

const NAMESPACE_TONE: Record<string, string> = {
  style: 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]',
  element: 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  structure: 'border-[var(--tone-blue-border)] bg-[var(--tone-blue-bg)] text-[var(--tone-blue-text)]',
  scene: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  material: 'border-[var(--tone-cyan-border)] bg-[var(--tone-cyan-bg)] text-[var(--tone-cyan-text)]',
  mood: 'border-[var(--tone-pink-border)] bg-[var(--tone-pink-bg)] text-[var(--tone-pink-text)]',
  palette: 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]',
};

function groupTagsByNamespace(
  tags: string[],
): Array<{ namespace: string; items: Array<{ full: string; value: string }> }> {
  const buckets = new Map<string, Array<{ full: string; value: string }>>();
  for (const raw of tags) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const colonIdx = trimmed.indexOf(':');
    const ns = colonIdx > 0 ? trimmed.slice(0, colonIdx).toLowerCase() : 'general';
    const val = colonIdx > 0 ? trimmed.slice(colonIdx + 1) : trimmed;
    const list = buckets.get(ns) ?? [];
    list.push({ full: trimmed, value: val || trimmed });
    buckets.set(ns, list);
  }
  return Array.from(buckets.entries())
    .sort(([a], [b]) => {
      const ia = NAMESPACE_ORDER.indexOf(a);
      const ib = NAMESPACE_ORDER.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    })
    .map(([namespace, items]) => ({ namespace, items }));
}

export interface ArtifactAnnotationPanelProps {
  runId: string;
  artifact: ArtifactRecord;
  onNavigateTag?: (tag: string) => void;
  onBindVisualRole?: () => void;
  compact?: boolean;
}

export function ArtifactAnnotationPanel({
  runId,
  artifact,
  onNavigateTag,
  onBindVisualRole,
  compact = false,
}: ArtifactAnnotationPanelProps) {
  const showToast = useToastStore((s) => s.showToast);
  const patchAnnotation = usePatchArtifactAnnotationMutation();
  const triggerAnnotate = useTriggerRunAnnotateMutation();

  const annotation = artifact.annotation;
  const savedSummary = annotation?.visual_summary ?? '';
  const tags = annotation?.tags ?? [];
  const reuseHints = annotation?.reuse_hints ?? [];
  const palette = annotation?.palette;
  const provenance = annotation?.provenance;

  const [editingSummary, setEditingSummary] = useState(false);
  const [summaryDraft, setSummaryDraft] = useState(savedSummary);
  const [newTagInput, setNewTagInput] = useState('');

  useEffect(() => {
    setSummaryDraft(savedSummary);
    setEditingSummary(false);
  }, [savedSummary]);

  const groupedTags = useMemo(() => groupTagsByNamespace(tags), [tags]);

  const provenanceMeta = provenance?.source
    ? (PROVENANCE_META[provenance.source] ?? {
        label: provenance.source,
        className: 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)]',
      })
    : null;

  const handleRescan = async () => {
    try {
      const res = await triggerAnnotate.mutateAsync({ runId, force: true });
      showToast(`已重扫视觉标注（更新 ${res.updated_count} 项）`);
    } catch (err) {
      showToast(`自动重扫失败：${(err as Error).message}`);
    }
  };

  const handleSaveSummary = async () => {
    const trimmed = summaryDraft.trim();
    if (trimmed === savedSummary.trim()) {
      setEditingSummary(false);
      return;
    }
    try {
      await patchAnnotation.mutateAsync({
        runId,
        artifactId: artifact.id,
        patch: { visual_summary: trimmed, source: 'human-edited' },
      });
      setEditingSummary(false);
      showToast('已保存视觉解读');
    } catch (err) {
      showToast(`保存失败：${(err as Error).message}`);
    }
  };

  const handleToggleReuseHint = async (hint: ReuseHint) => {
    const nextHints = reuseHints.includes(hint)
      ? reuseHints.filter((h) => h !== hint)
      : [...reuseHints, hint];
    try {
      await patchAnnotation.mutateAsync({
        runId,
        artifactId: artifact.id,
        patch: { reuse_hints: nextHints, source: 'human-edited' },
      });
    } catch (err) {
      showToast(`更新复用建议失败：${(err as Error).message}`);
    }
  };

  const handleAddTag = async () => {
    const raw = newTagInput.trim();
    if (!raw) return;
    const toAdd = raw
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    if (!toAdd.length) return;
    try {
      await patchAnnotation.mutateAsync({
        runId,
        artifactId: artifact.id,
        patch: { add_tags: toAdd, source: 'human-edited' },
      });
      setNewTagInput('');
      showToast(`已添加标签 ${toAdd.join(', ')}`);
    } catch (err) {
      showToast(`添加标签失败：${(err as Error).message}`);
    }
  };

  const handleRemoveTag = async (tag: string) => {
    try {
      await patchAnnotation.mutateAsync({
        runId,
        artifactId: artifact.id,
        patch: { remove_tags: [tag], source: 'human-edited' },
      });
    } catch (err) {
      showToast(`移除标签失败：${(err as Error).message}`);
    }
  };

  const handleClickTag = (tag: string) => {
    const ui = useUiStore.getState();
    ui.setSearch(tag);
    ui.setView('all');
    onNavigateTag?.(tag);
  };

  const busy = patchAnnotation.isPending || triggerAnnotate.isPending;

  return (
    <section
      aria-label="成图视觉解读与标签"
      className={`flex flex-col gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      {/* Header: Observed Reality vs Input Intent distinction + Provenance + Rescan */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h3 className="m-0 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[var(--text)]">
            <Eye className="h-3.5 w-3.5 text-[var(--accent)]" />
            成图视觉解读
          </h3>
          <span
            title="基于实际成图像素与视觉审核沉淀，独立于输入 Prompt（Input Intent）"
            className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10px] font-medium text-[var(--muted)]"
          >
            Observed Reality
          </span>
          {provenanceMeta ? (
            <span
              title={
                provenance
                  ? `来源：${provenance.source} · ${provenance.model_or_actor || 'unknown'} · ${provenance.annotated_at || ''}`
                  : undefined
              }
              className={`rounded-full border px-2 py-0.5 font-mono text-[10.5px] font-medium ${provenanceMeta.className}`}
            >
              {provenanceMeta.label}
            </span>
          ) : (
            <span className="rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--panel)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--muted)]">
              未标注
            </span>
          )}
        </div>

        <Button
          variant="mini"
          onClick={() => void handleRescan()}
          disabled={triggerAnnotate.isPending}
          title="重新扫描当前 Run 所有产物的像素色板与基础标注"
          className="min-h-7 px-2.5 text-[11.5px]"
        >
          <RefreshCw className={`h-3 w-3 ${triggerAnnotate.isPending ? 'animate-spin' : ''}`} />
          自动重扫
        </Button>
      </div>

      {/* Editable visual_summary */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--muted)]">
            画面客观摘要（区别于输入 Prompt）
          </span>
          {!editingSummary && (
            <button
              type="button"
              onClick={() => setEditingSummary(true)}
              className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
            >
              <Pencil className="h-3 w-3" />
              编辑
            </button>
          )}
        </div>

        {editingSummary ? (
          <div className="flex flex-col gap-2">
            <textarea
              aria-label="编辑成图视觉解读"
              rows={compact ? 3 : 2}
              value={summaryDraft}
              onChange={(e) => setSummaryDraft(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  void handleSaveSummary();
                } else if (e.key === 'Escape') {
                  e.stopPropagation();
                  setSummaryDraft(savedSummary);
                  setEditingSummary(false);
                }
              }}
              placeholder="描述这张成图实际呈现的主体、材质、构图与可用元素…"
              className="w-full resize-y rounded-lg border border-[var(--accent)] bg-[var(--panel)] px-2.5 py-2 text-[12.5px] leading-relaxed text-[var(--text)] outline-none placeholder:text-[var(--muted)]"
            />
            <div className="flex items-center justify-end gap-1.5">
              <Button
                variant="mini"
                onClick={() => {
                  setSummaryDraft(savedSummary);
                  setEditingSummary(false);
                }}
                disabled={patchAnnotation.isPending}
                className="min-h-7 px-2.5"
              >
                取消
              </Button>
              <Button
                variant="mini-accent"
                onClick={() => void handleSaveSummary()}
                disabled={patchAnnotation.isPending}
                className="min-h-7 px-2.5 font-semibold"
              >
                <Check className="h-3 w-3" />
                保存
              </Button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setEditingSummary(true)}
            title="点击编辑视觉解读"
            className="min-h-7 w-full cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-left text-[12.5px] leading-relaxed text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            {savedSummary ? (
              savedSummary
            ) : (
              <span className="text-[var(--muted)]">
                暂无成图视觉解读，点击此处补充或点右上角「自动重扫」…
              </span>
            )}
          </button>
        )}
      </div>

      {/* Objective Pixel Palette Strip */}
      {palette && palette.dominant_hex?.length > 0 && (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-medium text-[var(--muted)]">实测像素色板</span>
            <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] tabular-nums text-[var(--muted)]">
              {palette.observed_polarity && (
                <span className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--text-2)]">
                  {palette.observed_polarity}
                </span>
              )}
              <span title="平均亮度 (0-1)">亮 {(palette.mean_luminance * 100).toFixed(0)}%</span>
              <span title="饱和度 (0-1)">饱 {(palette.saturation * 100).toFixed(0)}%</span>
            </div>
          </div>
          <div className="flex overflow-hidden rounded-lg border border-[var(--border)]">
            {Array.from(new Set(palette.dominant_hex))
              .slice(0, 8)
              .map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => void copyToClipboard(hex, `已复制色值 ${hex}`)}
                  title={`${hex}（点击复制）`}
                  aria-label={`复制色值 ${hex}`}
                  className="min-h-7 flex-1 cursor-pointer transition-transform hover:z-10 hover:scale-y-105"
                  style={{ backgroundColor: hex }}
                />
              ))}
          </div>
        </div>
      )}

      {/* Reuse Hint Chips */}
      <div className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--muted)]">
            <Sparkles className="h-3 w-3" />
            复用定位 (Reuse Hints)
          </span>
          {onBindVisualRole && (
            <Button
              variant="mini-accent"
              onClick={onBindVisualRole}
              title="将当前产物绑定为分组视觉契约（基线 / 灵感 / 资产）"
              className="min-h-7 px-2.5 text-[11.5px] font-semibold"
            >
              <Bookmark className="h-3 w-3" />
              绑定视觉契约
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {REUSE_HINT_OPTIONS.map((opt) => {
            const active = reuseHints.includes(opt.value);
            return (
              <button
                key={opt.value}
                type="button"
                disabled={busy}
                aria-pressed={active}
                onClick={() => void handleToggleReuseHint(opt.value)}
                className={`inline-flex min-h-7 cursor-pointer items-center rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                  active
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Namespaced Tag Chips */}
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[var(--muted)]">
            <Tag className="h-3 w-3" />
            命名空间标签（点击跨任务检索）
          </span>
          <span className="font-mono text-[10.5px] tabular-nums text-[var(--muted)]">{tags.length} 项</span>
        </div>

        {groupedTags.length > 0 ? (
          <div className="flex flex-col gap-2">
            {groupedTags.map(({ namespace, items }) => {
              const tone =
                NAMESPACE_TONE[namespace] ?? 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)]';
              return (
                <div key={namespace} className="flex flex-wrap items-center gap-1.5">
                  <span className="min-w-[84px] flex-none font-mono text-[10.5px] text-[var(--muted)]">
                    {NAMESPACE_LABEL[namespace] ?? namespace}
                  </span>
                  <div className="flex flex-wrap items-center gap-1">
                    {items.map((item) => (
                      <span
                        key={item.full}
                        className={`inline-flex items-center overflow-hidden rounded-lg border text-[11px] font-medium ${tone}`}
                      >
                        <button
                          type="button"
                          onClick={() => handleClickTag(item.full)}
                          title={`点击检索所有含「${item.full}」的素材`}
                          className="inline-flex min-h-7 cursor-pointer items-center px-2 font-mono text-[11px] transition-opacity hover:opacity-80"
                        >
                          {item.value}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleRemoveTag(item.full)}
                          title={`移除标签 ${item.full}`}
                          aria-label={`移除标签 ${item.full}`}
                          className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center border-l border-current/15 transition-colors hover:bg-black/10 dark:hover:bg-white/10"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="m-0 text-[11.5px] text-[var(--muted)]">
            暂无命名空间标签，可在下方添加如 <code className="font-mono">element:wax-seal</code>。
          </p>
        )}

        {/* Inline add tag input */}
        <div className="flex items-center gap-1.5 pt-0.5">
          <input
            type="text"
            aria-label="添加命名空间标签"
            value={newTagInput}
            onChange={(e) => setNewTagInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAddTag();
              }
            }}
            placeholder="+ 添加标签 (如 element:wax-seal)"
            className="min-h-7 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 font-mono text-[11.5px] text-[var(--text)] outline-none placeholder:font-sans placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
          />
          <Button
            variant="mini"
            onClick={() => void handleAddTag()}
            disabled={busy || !newTagInput.trim()}
            className="min-h-7 flex-none px-2.5 text-[11.5px]"
          >
            <Plus className="h-3 w-3" />
            添加
          </Button>
        </div>
      </div>
    </section>
  );
}
