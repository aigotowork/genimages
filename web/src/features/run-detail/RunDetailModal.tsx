import { useEffect, useMemo, useState } from 'react';
import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { AppProtoStudio } from '@/features/run-detail/AppProtoStudio';
import { GifStudio } from '@/features/run-detail/GifStudio';
import { SpritesStudio } from '@/features/run-detail/SpritesStudio';
import { StandardStudio } from '@/features/run-detail/StandardStudio';
import { copyToClipboard, runZipUrl } from '@/shared/api/client';
import {
  useDeleteRunMutation,
  usePatchRunMutation,
  useRunDetailQuery,
} from '@/shared/api/queries';
import type { BoardRecord, GroupRecord, ReviewStatus } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button, LinkButton } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';

export function RunDetailModal({ groups, boards }: { groups: GroupRecord[]; boards: BoardRecord[] }) {
  const detailRunId = useUiStore((s) => s.detailRunId);
  const closeDetail = useUiStore((s) => s.closeDetail);
  const showToast = useToastStore((s) => s.showToast);

  const { data: run, isLoading, isError, error } = useRunDetailQuery(detailRunId);
  const patchRun = usePatchRunMutation();
  const deleteRun = useDeleteRunMutation();

  const [titleDraft, setTitleDraft] = useState('');
  const [tagsDraft, setTagsDraft] = useState('');

  useEffect(() => {
    if (run) {
      setTitleDraft(run.title || '');
      setTagsDraft((run.tags || []).join(', '));
    }
  }, [run?.run_id, run?.title, run?.tags]);

  const groupNames = useMemo(() => {
    const names = new Set<string>(groups.map((g) => g.name));
    if (run?.group) names.add(run.group);
    return Array.from(names);
  }, [groups, run?.group]);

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
    if (!window.confirm(`确定删除「${run.title || run.run_id}」吗？此操作不可撤销。`)) return;
    try {
      await deleteRun.mutateAsync(run.run_id);
      showToast('已删除任务');
      closeDetail();
    } catch (err) {
      showToast(`删除失败：${(err as Error).message}`);
    }
  };

  const renderStudio = () => {
    if (!run) return null;
    switch (run.mode) {
      case 'app-proto':
        return <AppProtoStudio run={run} boards={boards} />;
      case 'spirits-assets':
        return <SpritesStudio run={run} boards={boards} />;
      case 'spirits-gif':
        return <GifStudio run={run} />;
      default:
        return <StandardStudio run={run} boards={boards} />;
    }
  };

  return (
    <ModalShell
      open={Boolean(detailRunId)}
      onOpenChange={(open) => {
        if (!open) closeDetail();
      }}
      title={run?.title || detailRunId || '任务详情'}
    >
      <header className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-3">
        {run && <ModeBadge mode={run.mode} />}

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
          className="min-w-[160px] flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-[var(--text)] outline-none transition hover:border-[var(--border)] focus:border-[var(--accent)] focus:bg-[var(--bg)]"
        />

        {run && (
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="审核状态"
              value={run.review_status || 'pending'}
              onChange={(e) => void applyPatch({ review_status: e.target.value as ReviewStatus }, '已更新状态')}
              className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="pending">待审阅</option>
              <option value="approved">已通过</option>
              <option value="rejected">已驳回</option>
            </select>

            <select
              aria-label="所属分组"
              value={run.group || ''}
              onChange={(e) => void applyPatch({ group: e.target.value }, '已更新分组')}
              className="max-w-[140px] rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="">未分组</option>
              {groupNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>

            <Button
              variant="ghost"
              onClick={() => void applyPatch({ starred: !run.starred }, run.starred ? '已取消星标' : '已加星标')}
              title={run.starred ? '取消星标' : '加星标'}
              className={`px-2.5 py-1.5 text-xs ${run.starred ? '!border-amber-400/50 !text-amber-300' : ''}`}
            >
              {run.starred ? '★' : '☆'}
            </Button>

            {run.cli_command && (
              <Button
                variant="ghost"
                onClick={() => copyToClipboard(run.cli_command!, '已复制 CLI 命令')}
                className="px-2.5 py-1.5 text-xs"
              >
                CLI
              </Button>
            )}

            <LinkButton variant="ghost" href={runZipUrl(run.run_id)} download className="px-2.5 py-1.5 text-xs">
              打包 ZIP
            </LinkButton>

            <Button
              variant="ghost"
              onClick={() =>
                void applyPatch({ archived: !run.archived }, run.archived ? '已恢复任务' : '已归档任务')
              }
              className="px-2.5 py-1.5 text-xs"
            >
              {run.archived ? '恢复' : '归档'}
            </Button>

            <Button
              variant="danger"
              onClick={handleDelete}
              disabled={deleteRun.isPending}
              className="px-2.5 py-1.5 text-xs"
            >
              删除
            </Button>
          </div>
        )}

        <Button variant="icon" onClick={closeDetail} title="关闭" aria-label="关闭">
          ✕
        </Button>
      </header>

      <div className="flex-1 overflow-y-auto p-4">
        {isLoading && (
          <div className="py-20 text-center text-sm text-[var(--muted)]">加载任务详情中…</div>
        )}

        {isError && (
          <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-4 text-sm text-red-300">
            加载失败：{(error as Error)?.message || '未知错误'}
          </div>
        )}

        {run && (
          <div className="flex flex-col gap-5">
            {renderStudio()}

            <details className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3.5 text-xs">
              <summary className="cursor-pointer select-none font-medium text-[var(--text)]">
                元数据与运行配置（{run.run_id}）
              </summary>

              <div className="mt-3 flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="w-20 flex-none text-[var(--muted)]">标签</span>
                  <input
                    type="text"
                    value={tagsDraft}
                    onChange={(e) => setTagsDraft(e.target.value)}
                    placeholder="逗号分隔多个标签"
                    className="min-w-[200px] flex-1 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <Button variant="ghost" onClick={handleSaveTags} className="px-2.5 py-1 text-xs">
                    保存标签
                  </Button>
                </div>

                {run.context && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[var(--muted)]">Context</span>
                    <pre className="m-0 whitespace-pre-wrap break-words rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] text-[var(--text)]">
                      {run.context}
                    </pre>
                  </div>
                )}

                {run.prompt && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[var(--muted)]">Prompt</span>
                    <pre className="m-0 whitespace-pre-wrap break-words rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] text-[var(--text)]">
                      {run.prompt}
                    </pre>
                  </div>
                )}

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <span className="text-[var(--muted)]">mode_config</span>
                    <pre className="m-0 max-h-56 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] text-[var(--text)]">
                      {JSON.stringify(run.mode_config ?? {}, null, 2)}
                    </pre>
                  </div>
                  <div className="flex flex-col gap-1">
                    <span className="text-[var(--muted)]">processing_policy</span>
                    <pre className="m-0 max-h-56 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] text-[var(--text)]">
                      {JSON.stringify(run.processing_policy ?? {}, null, 2)}
                    </pre>
                  </div>
                </div>

                {run.cli_command && (
                  <div className="flex flex-col gap-1">
                    <span className="text-[var(--muted)]">cli_command</span>
                    <pre className="m-0 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-[11px] text-[var(--text)]">
                      {run.cli_command}
                    </pre>
                  </div>
                )}
              </div>
            </details>
          </div>
        )}
      </div>
    </ModalShell>
  );
}
