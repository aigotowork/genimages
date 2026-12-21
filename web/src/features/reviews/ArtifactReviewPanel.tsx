import { PinnedCommentCanvas } from '@/features/reviews/PinnedCommentCanvas';
import {
  DEFAULT_REASON_OPTIONS,
  buildLocalAgentMarkdown,
  formatPinLocation,
  normalizeReasonSlug,
} from '@/features/reviews/feedbackFormat';
import { copyToClipboard } from '@/shared/api/client';
import { fetchRunFeedback, usePatchArtifactReviewMutation } from '@/shared/api/queries';
import type {
  ArtifactRecord,
  ArtifactReviewPatchPayload,
  CommentSeverity,
  ReviewDecision,
  ReviewScores,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import {
  Check,
  CheckCircle2,
  ClipboardCopy,
  Crosshair,
  MessageSquarePlus,
  Plus,
  Star,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

const DECISION_OPTIONS: Array<{
  value: ReviewDecision;
  label: string;
  shortLabel: string;
  activeClass: string;
}> = [
  {
    value: 'adopt',
    label: '采纳 adopt',
    shortLabel: '采纳',
    activeClass: 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success)]',
  },
  {
    value: 'revise',
    label: '需修改 revise',
    shortLabel: '需修改',
    activeClass: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  },
  {
    value: 'reject',
    label: '驳回 reject',
    shortLabel: '驳回',
    activeClass: 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]',
  },
];

const SUBSCORE_DIMENSIONS: Array<{ key: keyof ReviewScores; label: string }> = [
  { key: 'aesthetics', label: '审美' },
  { key: 'creativity', label: '创意' },
  { key: 'usability', label: '可用性' },
  { key: 'fidelity', label: '还原度' },
];

const SEVERITY_BADGE: Record<CommentSeverity, { label: string; className: string }> = {
  issue: {
    label: '问题',
    className: 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]',
  },
  suggestion: {
    label: '建议',
    className: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  },
  praise: {
    label: '亮点',
    className:
      'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  },
};

export interface ArtifactReviewPanelProps {
  runId: string;
  runTitle?: string;
  group?: string;
  artifact: ArtifactRecord;
  compact?: boolean;
}

export function ArtifactReviewPanel({
  runId,
  runTitle = '',
  group = '',
  artifact,
  compact = false,
}: ArtifactReviewPanelProps) {
  const showToast = useToastStore((s) => s.showToast);
  const patchReview = usePatchArtifactReviewMutation();

  const review = artifact.review ?? null;
  const currentScore = review?.score ?? null;
  const currentDecision = review?.decision ?? null;
  const reasonTags = review?.reason_tags ?? [];
  const savedSummary = review?.summary ?? '';
  const dimensions = review?.dimensions ?? {};
  const comments = review?.comments ?? [];

  const [summaryDraft, setSummaryDraft] = useState(savedSummary);
  const [customReason, setCustomReason] = useState('');
  const [canvasOpen, setCanvasOpen] = useState(false);
  const [activeCommentId, setActiveCommentId] = useState<string | null>(null);
  const [quickCommentText, setQuickCommentText] = useState('');
  const [quickSeverity, setQuickSeverity] = useState<CommentSeverity>('issue');
  const [copiedAgent, setCopiedAgent] = useState(false);
  const [copyingAgent, setCopyingAgent] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setSummaryDraft(savedSummary);
  }, [savedSummary]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const defaultSlugSet = useMemo(() => new Set(DEFAULT_REASON_OPTIONS.map((o) => o.slug)), []);
  const customTags = useMemo(
    () => reasonTags.filter((slug) => !defaultSlugSet.has(slug)),
    [reasonTags, defaultSlugSet],
  );
  const subscoreCount = useMemo(
    () => SUBSCORE_DIMENSIONS.filter((d) => dimensions[d.key] != null).length,
    [dimensions],
  );

  const mutateReview = async (patch: ArtifactReviewPatchPayload, okMsg?: string) => {
    try {
      await patchReview.mutateAsync({ runId, artifactId: artifact.id, patch });
      if (okMsg) showToast(okMsg);
    } catch (err) {
      showToast(`保存评审失败：${(err as Error).message}`);
    }
  };

  const handleScoreClick = (star: number) => {
    if (currentScore === star) {
      void mutateReview({ clear_score: true });
    } else {
      void mutateReview({ score: star });
    }
  };

  const handleDecisionClick = (decision: ReviewDecision) => {
    if (currentDecision === decision) {
      void mutateReview({ clear_decision: true });
    } else {
      void mutateReview({ decision });
    }
  };

  const handleToggleReason = (slug: string) => {
    const next = reasonTags.includes(slug) ? reasonTags.filter((t) => t !== slug) : [...reasonTags, slug];
    void mutateReview({ reason_tags: next });
  };

  const handleAddCustomReason = () => {
    const slug = normalizeReasonSlug(customReason);
    if (!slug) return;
    if (reasonTags.includes(slug)) {
      setCustomReason('');
      return;
    }
    setCustomReason('');
    void mutateReview({ add_reasons: [slug] });
  };

  const handleSaveSummary = () => {
    const trimmed = summaryDraft.trim();
    if (trimmed === savedSummary.trim()) return;
    void mutateReview({ summary: trimmed }, '已保存总评');
  };

  const handleSubscoreClick = (key: keyof ReviewScores, value: number) => {
    const nextVal = dimensions[key] === value ? null : value;
    void mutateReview({ dimensions: { [key]: nextVal } });
  };

  const handleAddComment = async (payload: {
    text: string;
    bbox?: [number, number, number, number];
    point?: [number, number];
    severity: CommentSeverity;
  }) => {
    await mutateReview({ add_comment: payload }, '已添加批注');
  };

  const handleAddQuickComment = async () => {
    const trimmed = quickCommentText.trim();
    if (!trimmed) return;
    setQuickCommentText('');
    await mutateReview({ add_comment: { text: trimmed, severity: quickSeverity } }, '已添加整图批注');
  };

  const handleCopyForAgent = async () => {
    if (copyingAgent) return;
    setCopyingAgent(true);
    try {
      const trimmedSummary = summaryDraft.trim();
      let effectiveReview = review;
      if (trimmedSummary !== savedSummary.trim()) {
        try {
          await patchReview.mutateAsync({
            runId,
            artifactId: artifact.id,
            patch: { summary: trimmedSummary },
          });
          effectiveReview = {
            ...(review ?? { updated_at: new Date().toISOString() }),
            summary: trimmedSummary,
          };
        } catch {
          // Continue copying with local summary fallback
        }
      }
      let markdown = '';
      try {
        const packet = await fetchRunFeedback(runId, artifact.id);
        markdown = packet.markdown;
      } catch {
        markdown = buildLocalAgentMarkdown({
          runId,
          title: runTitle,
          group,
          artifactId: artifact.id,
          artifactLabel: artifact.label || artifact.id,
          absPath: artifact.abs_path,
          width: artifact.width,
          height: artifact.height,
          review: effectiveReview,
          annotationSummary: artifact.annotation?.visual_summary,
        });
      }
      await copyToClipboard(markdown, '已复制 Agent 反馈包');
      setCopiedAgent(true);
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedAgent(false);
      }, 1800);
    } finally {
      setCopyingAgent(false);
    }
  };

  const busy = patchReview.isPending;

  return (
    <section
      aria-label="人工评审打分与定点反馈"
      className={`flex flex-col gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] ${
        compact ? 'p-3' : 'p-4'
      }`}
    >
      {/* Top action bar: 1-5 stars + Decision segmented pills + Copy for Agent */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {/* 1-5 Star rating */}
          <fieldset className="m-0 inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--panel)] px-1 py-0.5">
            <legend className="sr-only">综合星级评分</legend>
            {[1, 2, 3, 4, 5].map((star) => {
              const filled = currentScore !== null && star <= currentScore;
              return (
                <button
                  key={star}
                  type="button"
                  disabled={busy}
                  onClick={() => handleScoreClick(star)}
                  aria-label={`评分 ${star} 星`}
                  aria-pressed={currentScore === star}
                  title={currentScore === star ? `点击清除 ${star} 星评分` : `评 ${star} 星`}
                  className="inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-[var(--panel-3)]"
                >
                  <Star
                    className={`h-4 w-4 transition-colors ${
                      filled ? 'text-amber-500' : 'text-[var(--muted)]/55'
                    }`}
                    fill={filled ? 'currentColor' : 'none'}
                  />
                </button>
              );
            })}
            {currentScore !== null && (
              <span className="pr-1.5 pl-0.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--text-2)]">
                {currentScore}/5
              </span>
            )}
          </fieldset>

          {/* Decision segmented pills */}
          <fieldset className="m-0 inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-0.5">
            <legend className="sr-only">评审结论</legend>
            {DECISION_OPTIONS.map((opt) => {
              const active = currentDecision === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={busy}
                  aria-pressed={active}
                  onClick={() => handleDecisionClick(opt.value)}
                  className={`inline-flex min-h-7 cursor-pointer items-center rounded-md border px-2 text-[11.5px] font-medium transition-colors ${
                    active
                      ? opt.activeClass
                      : 'border-transparent bg-transparent text-[var(--text-2)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'
                  }`}
                >
                  {compact ? opt.shortLabel : opt.label}
                </button>
              );
            })}
          </fieldset>
        </div>

        {/* Prominent Copy for Agent button */}
        <Button
          variant={copiedAgent ? 'mini' : 'mini-accent'}
          onClick={() => void handleCopyForAgent()}
          disabled={copyingAgent}
          title="复制包含精准路径、评分、原因与定点坐标的 Markdown 反馈包"
          className={`min-h-8 px-3 text-[12px] font-semibold ${
            copiedAgent ? 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success)]' : ''
          }`}
        >
          {copiedAgent ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
          {copiedAgent ? '已复制' : '复制给 Agent'}
        </Button>
      </div>

      {/* Reason tags */}
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--muted)]">原因标签 (Reason Tags)</span>
          <span className="font-mono text-[10.5px] tabular-nums text-[var(--muted)]">
            已选 {reasonTags.length} 项
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DEFAULT_REASON_OPTIONS.map((opt) => {
            const active = reasonTags.includes(opt.slug);
            const activeTone =
              opt.sentiment === 'positive'
                ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                : 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]';
            return (
              <button
                key={opt.slug}
                type="button"
                disabled={busy}
                aria-pressed={active}
                title={opt.slug}
                onClick={() => handleToggleReason(opt.slug)}
                className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                  active
                    ? activeTone
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                }`}
              >
                <span>{opt.label}</span>
                {!compact && (
                  <span className="hidden font-mono text-[10px] opacity-65 sm:inline">{opt.slug}</span>
                )}
              </button>
            );
          })}
          {customTags.map((slug) => (
            <button
              key={slug}
              type="button"
              disabled={busy}
              aria-pressed
              onClick={() => handleToggleReason(slug)}
              className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 font-mono text-[11px] font-medium text-[var(--accent)] transition-opacity hover:opacity-80"
            >
              {slug}
            </button>
          ))}
        </div>

        {/* Optional custom reason input */}
        <div className="flex items-center gap-1.5 pt-0.5">
          <input
            type="text"
            aria-label="添加自定义原因标签"
            value={customReason}
            onChange={(e) => setCustomReason(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                handleAddCustomReason();
              }
            }}
            placeholder="+ 自定义原因标签（如 nav-overlap）"
            className="min-h-7 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 font-mono text-[11.5px] text-[var(--text)] outline-none placeholder:font-sans placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
          />
          <Button
            variant="mini"
            onClick={handleAddCustomReason}
            disabled={busy || !customReason.trim()}
            className="min-h-7 flex-none px-2.5 text-[11.5px]"
          >
            <Plus className="h-3 w-3" />
            添加
          </Button>
        </div>
      </div>

      {/* Verdict summary */}
      <div className="flex flex-col gap-1.5">
        <label
          htmlFor={`review-summary-${artifact.id}`}
          className="text-[11px] font-medium text-[var(--muted)]"
        >
          一句话总评 / 给 Agent 的修改方向
        </label>
        <div className="flex items-center gap-1.5">
          <input
            id={`review-summary-${artifact.id}`}
            type="text"
            value={summaryDraft}
            onChange={(e) => setSummaryDraft(e.target.value)}
            onBlur={handleSaveSummary}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.currentTarget.blur();
              }
            }}
            placeholder="例如：整体布局稳健，但左上角标题对比度偏弱、右侧列表略拥挤…"
            className="min-h-8 min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
          />
          {summaryDraft.trim() !== savedSummary.trim() && (
            <Button
              variant="mini-accent"
              onClick={handleSaveSummary}
              disabled={busy}
              className="min-h-8 flex-none px-2.5 text-[11.5px] font-semibold"
            >
              保存
            </Button>
          )}
        </div>
      </div>

      {/* Optional sub-scores disclosure */}
      <details className="group rounded-lg border border-[var(--border)] bg-[var(--panel)]">
        <summary className="flex min-h-8 cursor-pointer list-none items-center justify-between gap-2 px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-2)] select-none [&::-webkit-details-marker]:hidden">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block text-[var(--muted)] transition-transform group-open:rotate-90">
              ▸
            </span>
            细分维度评分（审美 / 创意 / 可用性 / 还原度）
          </span>
          <span className="font-mono text-[10.5px] tabular-nums text-[var(--muted)]">{subscoreCount}/4</span>
        </summary>
        <div className="grid grid-cols-1 gap-2 border-t border-[var(--border)] p-3 sm:grid-cols-2">
          {SUBSCORE_DIMENSIONS.map((dim) => {
            const val = dimensions[dim.key] ?? null;
            return (
              <div key={dim.key} className="flex items-center justify-between gap-2">
                <span className="text-[11.5px] font-medium text-[var(--text-2)]">{dim.label}</span>
                <div className="inline-flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => {
                    const active = val === n;
                    return (
                      <button
                        key={n}
                        type="button"
                        disabled={busy}
                        aria-label={`${dim.label} ${n} 分`}
                        aria-pressed={active}
                        onClick={() => handleSubscoreClick(dim.key, n)}
                        className={`inline-flex min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md border font-mono text-[11px] font-medium tabular-nums transition-colors ${
                          active
                            ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                        }`}
                      >
                        {n}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </details>

      {/* Pinned comments section */}
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-medium text-[var(--muted)]">
            局部定点批注 ({comments.length})
          </span>
          <Button
            variant={canvasOpen ? 'mini-accent' : 'mini'}
            onClick={() => setCanvasOpen((v) => !v)}
            aria-expanded={canvasOpen}
            className="min-h-7 px-2.5 text-[11.5px]"
          >
            <Crosshair className="h-3.5 w-3.5" />
            {canvasOpen ? '收起定点画布' : '在图上定点批注'}
          </Button>
        </div>

        {canvasOpen && (
          <PinnedCommentCanvas
            runId={runId}
            artifactPath={artifact.path}
            artifactLabel={artifact.label || artifact.id}
            width={artifact.width}
            height={artifact.height}
            comments={comments}
            busy={busy}
            activeCommentId={activeCommentId}
            onSelectComment={setActiveCommentId}
            onAddComment={handleAddComment}
            maxImageHeightClass={compact ? 'max-h-[240px]' : 'max-h-[360px]'}
          />
        )}

        {/* Quick whole-image comment input */}
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label="整图批注类型"
            value={quickSeverity}
            onChange={(e) => setQuickSeverity(e.target.value as CommentSeverity)}
            className="min-h-7 cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] text-[var(--text-2)] outline-none focus:border-[var(--accent)]"
          >
            <option value="issue">问题</option>
            <option value="suggestion">建议</option>
            <option value="praise">亮点</option>
          </select>
          <input
            type="text"
            aria-label="添加整图批注"
            value={quickCommentText}
            onChange={(e) => setQuickCommentText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                void handleAddQuickComment();
              }
            }}
            placeholder="快速添加整图批注（或点右上角在图上定点）…"
            className="min-h-7 min-w-[140px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11.5px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
          />
          <Button
            variant="mini"
            onClick={() => void handleAddQuickComment()}
            disabled={busy || !quickCommentText.trim()}
            className="min-h-7 flex-none px-2.5 text-[11.5px]"
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            添加
          </Button>
        </div>

        {/* Numbered comment list */}
        {comments.length > 0 ? (
          <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
            {comments.map((c, idx) => {
              const sevMeta = SEVERITY_BADGE[c.severity] ?? SEVERITY_BADGE.issue;
              const loc = c.location_text || formatPinLocation(c, artifact.width, artifact.height);
              const isSelected = activeCommentId === c.id;
              return (
                <li
                  key={c.id}
                  onMouseEnter={() => setActiveCommentId(c.id)}
                  onMouseLeave={() => setActiveCommentId((prev) => (prev === c.id ? null : prev))}
                  className={`flex items-start justify-between gap-2 rounded-lg border px-2.5 py-2 transition-colors ${
                    isSelected
                      ? 'border-[var(--accent-border)] bg-[var(--panel)]'
                      : 'border-[var(--border)] bg-[var(--panel)]'
                  } ${c.resolved ? 'opacity-65' : ''}`}
                >
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono text-[10.5px] font-bold tabular-nums text-[var(--text-2)]">
                        #{idx + 1}
                      </span>
                      <span
                        className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${sevMeta.className}`}
                      >
                        {sevMeta.label}
                      </span>
                      <span
                        title={loc}
                        className="max-w-full truncate rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]"
                      >
                        {loc}
                      </span>
                    </div>
                    <p
                      className={`m-0 text-[12px] leading-snug text-[var(--text)] ${
                        c.resolved ? 'line-through text-[var(--muted)]' : ''
                      }`}
                    >
                      {c.text}
                    </p>
                  </div>

                  <div className="flex flex-none items-center gap-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void mutateReview({ toggle_comment_id: c.id })}
                      title={c.resolved ? '标记为未解决' : '标记为已解决'}
                      aria-label={c.resolved ? `取消解决批注 #${idx + 1}` : `解决批注 #${idx + 1}`}
                      className={`inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border transition-colors ${
                        c.resolved
                          ? 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success)]'
                          : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--muted)] hover:border-[var(--success-border)] hover:text-[var(--success)]'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void mutateReview({ delete_comment_id: c.id })}
                      title="删除批注"
                      aria-label={`删除批注 #${idx + 1}`}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border)] bg-[var(--panel-2)] text-[var(--muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="m-0 text-[11.5px] text-[var(--muted)]">
            暂无批注。点击「在图上定点批注」可在图片上直接落点或框选问题区域。
          </p>
        )}
      </div>
    </section>
  );
}
