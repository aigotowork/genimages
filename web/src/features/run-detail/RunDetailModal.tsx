import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { STATUS_LABEL } from '@/entities/artifact/model';
import { ArtifactAnnotationPanel } from '@/features/annotations/ArtifactAnnotationPanel';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { ArtifactReviewPanel } from '@/features/reviews/ArtifactReviewPanel';
import { buildLocalAgentMarkdown } from '@/features/reviews/feedbackFormat';
import { AppProtoStudio } from '@/features/run-detail/AppProtoStudio';
import { GifStudio } from '@/features/run-detail/GifStudio';
import { SpritesStudio } from '@/features/run-detail/SpritesStudio';
import { StandardStudio } from '@/features/run-detail/StandardStudio';
import { copyToClipboard, runZipUrl } from '@/shared/api/client';
import {
  fetchRunFeedback,
  useDeleteRunMutation,
  usePatchRunMutation,
  useRunDetailQuery,
} from '@/shared/api/queries';
import type { BoardRecord, GroupRecord, ReviewStatus } from '@/shared/api/types';
import { confirmAction } from '@/shared/store/confirmStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { Menu, MenuDivider, MenuItem, MenuLabel } from '@/shared/ui/Menu';
import { ModalShell } from '@/shared/ui/ModalShell';
import {
  Archive,
  ArrowLeft,
  Check,
  ClipboardCopy,
  Download,
  MoreHorizontal,
  Star,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { RunMetadata } from './RunMetadata';

const REVIEW_OPTIONS: ReviewStatus[] = ['pending', 'approved', 'rejected'];

export function RunDetailModal({ groups, boards }: { groups: GroupRecord[]; boards: BoardRecord[] }) {
  const detailRunId = useUiStore((s) => s.detailRunId);
  const detailInitialArtifactId = useUiStore((s) => s.detailInitialArtifactId);
  const returnToViewer = useUiStore((s) => s.detailReturnToViewer);
  const openVisualRoleModal = useUiStore((s) => s.openVisualRoleModal);
  const suspended = useViewerStore((s) => s.suspended);
  const [dirty, setDirty] = useState(false);
  const [headerCopied, setHeaderCopied] = useState(false);
  const headerCopyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reviewRef = useRef<HTMLDetailsElement>(null);
  const annotationRef = useRef<HTMLDetailsElement>(null);
  const metaRef = useRef<HTMLDetailsElement>(null);

  const closeDetail = () => {
    const ui = useUiStore.getState();
    ui.closeDetail();
    setDirty(false);
    if (returnToViewer) useViewerStore.getState().resume(ui.cacheBust);
  };
  const requestClose = async () => {
    if (
      !dirty ||
      (await confirmAction({
        title: '放弃未合成的帧或参数改动？',
        confirmText: '放弃并关闭',
        cancelText: '继续编辑',
      }))
    )
      closeDetail();
  };
  const showToast = useToastStore((s) => s.showToast);

  const { data: run, isLoading, isError, error } = useRunDetailQuery(detailRunId);
  const patchRun = usePatchRunMutation();
  const deleteRun = useDeleteRunMutation();

  const [titleDraft, setTitleDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');

  const savedTitle = run?.title ?? '';
  const savedTags = run?.tags.join(', ') ?? '';
  useEffect(() => setTitleDraft(savedTitle), [savedTitle]);
  useEffect(() => setTagsDraft(savedTags), [savedTags]);

  const groupNames = useMemo(() => {
    const names = new Set<string>(groups.map((g) => g.name));
    if (run?.group) names.add(run.group);
    return Array.from(names);
  }, [groups, run?.group]);

  // When the detail was opened from the viewer, surface the active item summary in metadata.
  const activeSlide =
    returnToViewer && suspended && run && suspended.items[suspended.index]?.runId === run.run_id
      ? suspended.items[suspended.index]
      : null;
  const activeRunSlides = activeSlide
    ? (suspended?.items.filter((it) => it.runId === activeSlide.runId) ?? [])
    : [];
  const activePosition = activeSlide
    ? activeRunSlides.findIndex((it) => it.artifactId === activeSlide.artifactId) + 1
    : 0;

  const displayArtifacts = useMemo(() => {
    if (!run?.artifacts?.length) return [];
    const nonRaw = run.artifacts.filter((a) => !a.disabled && a.kind !== 'raw');
    if (run.mode === 'app-proto' || run.mode === 'spirits-assets' || run.mode === 'spirits-gif') {
      return nonRaw.length > 0 ? nonRaw : run.artifacts;
    }
    return run.artifacts;
  }, [run]);

  const [selectedArtifactId, setSelectedArtifactId] = useState<string | null>(null);

  useEffect(() => {
    if (!displayArtifacts.length) {
      setSelectedArtifactId(null);
      return;
    }
    const fromInitial = detailInitialArtifactId
      ? displayArtifacts.find((a) => a.id === detailInitialArtifactId)
      : null;
    const fromSlide = activeSlide?.artifactId
      ? displayArtifacts.find((a) => a.id === activeSlide.artifactId)
      : null;
    setSelectedArtifactId(fromInitial?.id ?? fromSlide?.id ?? displayArtifacts[0]?.id ?? null);
  }, [detailInitialArtifactId, activeSlide?.artifactId, displayArtifacts]);

  const selectedArtifact =
    displayArtifacts.find((a) => a.id === selectedArtifactId) ?? displayArtifacts[0] ?? null;

  useEffect(() => {
    if (detailRunId && detailInitialArtifactId && selectedArtifact && annotationRef.current) {
      annotationRef.current.open = true;
    }
  }, [detailRunId, detailInitialArtifactId, selectedArtifact]);

  const hasSelectedReview = Boolean(
    selectedArtifact?.review &&
      (selectedArtifact.review.score != null ||
        selectedArtifact.review.decision != null ||
        (selectedArtifact.review.reason_tags?.length ?? 0) > 0 ||
        Boolean(selectedArtifact.review.summary?.trim()) ||
        (selectedArtifact.review.comments?.length ?? 0) > 0),
  );

  useEffect(() => {
    if (hasSelectedReview && reviewRef.current) {
      reviewRef.current.open = true;
    }
  }, [hasSelectedReview]);

  useEffect(() => {
    return () => {
      if (headerCopyTimerRef.current !== null) clearTimeout(headerCopyTimerRef.current);
    };
  }, []);

  const handleHeaderCopyForAgent = async () => {
    if (!run || !selectedArtifact) return;
    let markdown = '';
    try {
      const packet = await fetchRunFeedback(run.run_id, selectedArtifact.id);
      markdown = packet.markdown;
    } catch {
      markdown = buildLocalAgentMarkdown({
        runId: run.run_id,
        title: run.title,
        group: run.group,
        artifactId: selectedArtifact.id,
        artifactLabel: selectedArtifact.label || selectedArtifact.id,
        absPath: selectedArtifact.abs_path,
        width: selectedArtifact.width,
        height: selectedArtifact.height,
        review: selectedArtifact.review,
        annotationSummary: selectedArtifact.annotation?.visual_summary,
      });
    }
    await copyToClipboard(markdown, '已复制 Agent 反馈包');
    setHeaderCopied(true);
    if (headerCopyTimerRef.current !== null) clearTimeout(headerCopyTimerRef.current);
    headerCopyTimerRef.current = setTimeout(() => {
      headerCopyTimerRef.current = null;
      setHeaderCopied(false);
    }, 1800);
  };

  const handleNavigateFromTag = () => {
    useViewerStore.setState({ suspended: null });
    useUiStore.getState().closeDetail();
    setDirty(false);
  };

  const handleBindVisualRole = () => {
    if (!run || !selectedArtifact) return;
    const hints = selectedArtifact.annotation?.reuse_hints ?? [];
    const initialRole = hints.includes('baseline')
      ? 'baseline'
      : hints.includes('inspiration')
        ? 'inspiration'
        : 'baseline';
    openVisualRoleModal({
      runId: run.run_id,
      artifactId: selectedArtifact.id,
      path: selectedArtifact.path,
      label: selectedArtifact.label || selectedArtifact.id,
      group: run.group || '',
      initialRole,
      width: selectedArtifact.width,
      height: selectedArtifact.height,
    });
  };

  const applyPatch = async (patch: Record<string, unknown>, okMsg?: string) => {
    if (!run) return;
    try {
      await patchRun.mutateAsync({ runId: run.run_id, patch });
      if (okMsg) showToast(okMsg);
    } catch (err) {
      showToast(`更新失败：${(err as Error).message}`);
    }
  };

  const handleSaveTitle = () => {
    if (!run) return;
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === run.title) {
      setTitleDraft(run.title || '');
      return;
    }
    void applyPatch({ title: trimmed }, '已保存标题');
  };

  const handleSaveTags = () => {
    const tags = tagsDraft
      .split(/[,，]/)
      .map((t) => t.trim())
      .filter(Boolean);
    void applyPatch({ tags }, '已保存标签');
  };

  const handleDelete = async () => {
    if (!run) return;
    if (
      !(await confirmAction({
        title: `删除「${run.title || run.run_id}」？`,
        description: '此操作会删除原始文件，不可撤销。',
        confirmText: '删除任务',
      }))
    )
      return;
    try {
      await deleteRun.mutateAsync(run.run_id);
      showToast('已删除任务');
      useViewerStore.setState({ suspended: null });
      closeDetail();
    } catch (err) {
      showToast(`删除失败：${(err as Error).message}`);
    }
  };

  const handleMetaToggle = () => {
    const el = metaRef.current;
    if (!el?.open) return;
    // Keep the disclosure heading and first line readable when expanding near the bottom edge.
    requestAnimationFrame(() => {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  };

  const renderStudio = () => {
    if (!run) return null;
    switch (run.mode) {
      case 'app-proto':
        return <AppProtoStudio run={run} boards={boards} highlightedArtifactId={detailInitialArtifactId} />;
      case 'spirits-assets':
        return <SpritesStudio run={run} boards={boards} />;
      case 'spirits-gif':
        return <GifStudio run={run} onDirtyChange={setDirty} />;
      default:
        return <StandardStudio run={run} boards={boards} />;
    }
  };

  return (
    <ModalShell
      scope="detail"
      zIndexClass="z-[58]"
      open={Boolean(detailRunId)}
      onOpenChange={(open) => {
        if (!open) void requestClose();
      }}
      title={run?.title || detailRunId || '任务详情'}
      contentClassName="w-[min(1320px,96vw)] h-[min(920px,94vh)]"
    >
      <header className="flex flex-none flex-nowrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-2.5 py-2.5 sm:px-4">
        {returnToViewer && (
          <Button
            variant="ghost"
            onClick={() => void requestClose()}
            title="返回看图器 (Esc)"
            className="h-8 flex-none px-2 py-1 text-xs"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">返回看图</span>
          </Button>
        )}
        {run && <ModeBadge mode={run.mode} className="hidden flex-none sm:inline-flex" />}

        <input
          type="text"
          aria-label="任务标题"
          value={titleDraft}
          onChange={(e) => setTitleDraft(e.target.value)}
          onBlur={handleSaveTitle}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.currentTarget.blur();
            }
          }}
          disabled={!run}
          placeholder="输入标题"
          className="h-8 min-w-0 flex-1 truncate rounded-lg border border-transparent bg-transparent px-2 text-[14px] font-semibold text-[var(--text)] outline-none transition-colors placeholder:text-[var(--muted)] hover:border-[var(--border)] focus:border-[var(--accent)] focus:bg-[var(--panel-2)]"
        />

        {run && selectedArtifact && (
          <Button
            variant={headerCopied ? 'ghost' : 'mini-accent'}
            onClick={() => void handleHeaderCopyForAgent()}
            title="一键复制给 Agent（含路径、评分、原因与定点批注）"
            className={`h-8 flex-none px-2.5 text-xs font-medium ${
              headerCopied
                ? 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success)]'
                : ''
            }`}
          >
            {headerCopied ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">{headerCopied ? '已复制' : '复制给 Agent'}</span>
          </Button>
        )}

        {run && (
          <Menu
            title="管理任务"
            widthClass="w-60"
            triggerClassName="h-8 px-2 text-xs"
            trigger={
              <>
                <MoreHorizontal className="h-4 w-4" />
                <span className="hidden sm:inline">管理</span>
              </>
            }
          >
            <MenuLabel>审核状态</MenuLabel>
            <div className="grid grid-cols-3 gap-1 px-1.5 pb-1.5">
              {REVIEW_OPTIONS.map((st) => {
                const active = (run.review_status || 'pending') === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => void applyPatch({ review_status: st as ReviewStatus }, '已更新状态')}
                    className={`cursor-pointer rounded-lg border px-1 py-1.5 text-[11px] font-medium transition-colors ${
                      active
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:bg-[var(--panel-3)]'
                    }`}
                  >
                    {STATUS_LABEL[st]}
                  </button>
                );
              })}
            </div>

            <MenuLabel>所属分组</MenuLabel>
            <div className="px-1.5 pb-1.5">
              <select
                aria-label="所属分组"
                value={run.group || ''}
                onChange={(e) => {
                  e.currentTarget.closest('details')?.removeAttribute('open');
                  void applyPatch({ group: e.target.value }, '已更新分组');
                }}
                className="w-full cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                <option value="">未分组</option>
                {groupNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            <MenuDivider />
            <MenuItem
              onClick={() =>
                void applyPatch({ starred: !run.starred }, run.starred ? '已取消星标' : '已加星标')
              }
            >
              <Star
                className={`h-3.5 w-3.5 ${run.starred ? 'text-amber-500' : ''}`}
                fill={run.starred ? 'currentColor' : 'none'}
              />
              {run.starred ? '取消星标' : '加星标'}
            </MenuItem>
            {run.cli_command && (
              <MenuItem
                onClick={() => run.cli_command && void copyToClipboard(run.cli_command, '已复制 CLI 命令')}
              >
                <Terminal className="h-3.5 w-3.5" />
                复制 CLI 命令
              </MenuItem>
            )}
            <a
              href={runZipUrl(run.run_id)}
              download
              onClick={(e) => e.currentTarget.closest('details')?.removeAttribute('open')}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-[var(--text-2)] no-underline transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
            >
              <Download className="h-3.5 w-3.5" />
              打包 ZIP
            </a>
            <MenuItem
              onClick={() =>
                void applyPatch({ archived: !run.archived }, run.archived ? '已恢复任务' : '已归档任务')
              }
            >
              <Archive className="h-3.5 w-3.5" />
              {run.archived ? '恢复任务' : '归档任务'}
            </MenuItem>
            <MenuDivider />
            <MenuItem danger disabled={deleteRun.isPending} onClick={() => void handleDelete()}>
              <Trash2 className="h-3.5 w-3.5" />
              删除任务
            </MenuItem>
          </Menu>
        )}

        <Button
          variant="icon"
          onClick={() => void requestClose()}
          title="关闭 (Esc)"
          aria-label="关闭"
          className="flex-none"
        >
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="flex-1 overflow-y-auto bg-[var(--bg)] p-3 sm:p-5">
        {isLoading && <div className="py-24 text-center text-sm text-[var(--muted)]">加载任务详情中…</div>}

        {isError && (
          <div className="rounded-xl border border-red-200 bg-[var(--danger-soft)] p-4 text-sm text-red-700">
            加载失败：{(error as Error)?.message || '未知错误'}
          </div>
        )}

        {run && (
          <div className="mx-auto flex max-w-[1240px] flex-col gap-4">
            {renderStudio()}

            {selectedArtifact && (
              <details
                ref={reviewRef}
                open={hasSelectedReview}
                className="group rounded-2xl border border-[var(--border)] bg-[var(--panel)] text-xs shadow-[var(--shadow-sm)]"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3.5 select-none [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
                    <span className="inline-block text-[var(--muted)] transition-transform group-open:rotate-90">
                      ▸
                    </span>
                    评审打分与定点反馈
                  </span>
                  <span className="text-[11.5px] font-normal text-[var(--muted)]">
                    {selectedArtifact.review?.score != null ? `${selectedArtifact.review.score}★ · ` : ''}
                    {selectedArtifact.review?.decision ? `${selectedArtifact.review.decision} · ` : ''}
                    {selectedArtifact.review?.comments?.length ?? 0} 条批注
                  </span>
                </summary>

                <div className="flex flex-col gap-3 border-t border-[var(--border)] p-4">
                  {displayArtifacts.length > 1 && (
                    <div
                      role="tablist"
                      aria-label="选择评审产物"
                      className="flex flex-wrap items-center gap-1.5"
                    >
                      {displayArtifacts.map((art, idx) => {
                        const active = art.id === selectedArtifact.id;
                        return (
                          <button
                            key={art.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setSelectedArtifactId(art.id)}
                            className={`inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors ${
                              active
                                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                            }`}
                          >
                            <span className="tabular-nums opacity-70">#{idx + 1}</span>
                            <span className="max-w-[160px] truncate">{art.label || art.id}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <ArtifactReviewPanel
                    key={selectedArtifact.id}
                    runId={run.run_id}
                    runTitle={run.title}
                    group={run.group}
                    artifact={selectedArtifact}
                  />
                </div>
              </details>
            )}

            {selectedArtifact && (
              <details
                ref={annotationRef}
                open
                className="group rounded-2xl border border-[var(--border)] bg-[var(--panel)] text-xs shadow-[var(--shadow-sm)]"
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3.5 select-none [&::-webkit-details-marker]:hidden">
                  <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
                    <span className="inline-block text-[var(--muted)] transition-transform group-open:rotate-90">
                      ▸
                    </span>
                    成图视觉解读 &amp; 标签
                  </span>
                  <span className="text-[11.5px] font-normal text-[var(--muted)]">
                    Observed Reality · {selectedArtifact.annotation?.tags?.length ?? 0} 个标签
                  </span>
                </summary>

                <div className="flex flex-col gap-3 border-t border-[var(--border)] p-4">
                  {displayArtifacts.length > 1 && (
                    <div role="tablist" aria-label="选择产物" className="flex flex-wrap items-center gap-1.5">
                      {displayArtifacts.map((art, idx) => {
                        const active = art.id === selectedArtifact.id;
                        return (
                          <button
                            key={art.id}
                            type="button"
                            role="tab"
                            aria-selected={active}
                            onClick={() => setSelectedArtifactId(art.id)}
                            className={`inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 text-[11.5px] font-medium transition-colors ${
                              active
                                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                            }`}
                          >
                            <span className="tabular-nums opacity-70">#{idx + 1}</span>
                            <span className="max-w-[160px] truncate">{art.label || art.id}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <ArtifactAnnotationPanel
                    key={selectedArtifact.id}
                    runId={run.run_id}
                    artifact={selectedArtifact}
                    onNavigateTag={handleNavigateFromTag}
                    onBindVisualRole={handleBindVisualRole}
                  />
                </div>
              </details>
            )}

            <details
              ref={metaRef}
              onToggle={handleMetaToggle}
              className="scroll-mt-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] text-xs shadow-[var(--shadow-sm)]"
            >
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3.5 select-none [&::-webkit-details-marker]:hidden">
                <span className="flex items-center gap-2 text-[13px] font-semibold text-[var(--text)]">
                  <span className="text-[var(--muted)]">▸</span>
                  元数据与运行配置
                </span>
                <span className="text-[11.5px] font-normal text-[var(--muted)]">
                  Prompt (Input Intent) / Run 标签 / CLI
                </span>
              </summary>

              <div className="flex flex-col gap-4 border-t border-[var(--border)] p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-16 flex-none text-[12px] text-[var(--muted)]">标签</span>
                  <input
                    type="text"
                    value={tagsDraft}
                    onChange={(e) => setTagsDraft(e.target.value)}
                    placeholder="逗号分隔多个标签"
                    className="min-w-[200px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <Button variant="ghost" onClick={handleSaveTags} className="px-3 py-1.5 text-xs">
                    保存标签
                  </Button>
                </div>

                <RunMetadata
                  run={run}
                  activeSlide={activeSlide}
                  activePosition={activePosition}
                  activeTotal={activeRunSlides.length}
                />
              </div>
            </details>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
