import { useMemo } from 'react';
import { Copy, Download, ExternalLink, FolderOpen, Loader2, Trash2 } from 'lucide-react';
import { isTransparentMode } from '@/entities/artifact/model';
import { StatusDot } from '@/entities/artifact/StatusDot';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { boardZipUrl, copyToClipboard, fileUrl, thumbUrl } from '@/shared/api/client';
import {
  useBoardDetailQuery,
  useDeleteBoardMutation,
  useRemoveBoardItemMutation,
} from '@/shared/api/queries';
import type { ViewerSlide } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button, LinkButton } from '@/shared/ui/Button';

export function BoardView({ boardId }: { boardId: string }) {
  const { data: board, isLoading, isError } = useBoardDetailQuery(boardId);
  const deleteBoard = useDeleteBoardMutation();
  const removeBoardItem = useRemoveBoardItemMutation();

  const cacheBust = useUiStore((s) => s.cacheBust);
  const setView = useUiStore((s) => s.setView);
  const openDetail = useUiStore((s) => s.openDetail);
  const showToast = useToastStore((s) => s.showToast);

  const resolvedItems = board?.resolved_items ?? [];

  const slides = useMemo<ViewerSlide[]>(() => {
    return resolvedItems.map((it) => {
      const isAnim =
        it.artifact.kind === 'animation_webp' || it.artifact.kind === 'animation_gif';
      const src = fileUrl(it.run_id, it.artifact.path, '', cacheBust);
      return {
        src,
        thumbSrc: isAnim ? src : thumbUrl(it.run_id, it.artifact.path, 220, '', cacheBust),
        title: it.artifact.label || it.artifact.id,
        runId: it.run_id,
        runTitle: it.run_title,
        artifactId: it.artifact.id,
        absPath: it.abs_path,
        width: it.artifact.width,
        height: it.artifact.height,
        reviewStatus: it.artifact.review_status || 'pending',
        isTransparent: isTransparentMode(undefined, it.artifact.kind),
        kind: it.artifact.kind,
      };
    });
  }, [resolvedItems, cacheBust]);

  const handleDeleteBoard = () => {
    if (!board) return;
    if (!window.confirm(`确定删除精选集「${board.name}」吗？`)) return;
    deleteBoard.mutate(board.id, {
      onSuccess: () => {
        showToast('已删除精选集');
        setView('all');
      },
      onError: (err) => {
        showToast(err instanceof Error ? err.message : '删除精选集失败');
      },
    });
  };

  const handleRemoveItem = (runId: string, artifactId: string) => {
    if (!board) return;
    removeBoardItem.mutate(
      { boardId: board.id, runId, artifactId },
      {
        onSuccess: () => showToast('已从精选集移除'),
        onError: (err) => showToast(err instanceof Error ? err.message : '移除失败'),
      },
    );
  };

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        <span>正在加载精选集...</span>
      </div>
    );
  }

  if (isError || !board) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-[var(--muted)]">
        <span>无法加载该精选集</span>
        <Button variant="ghost" onClick={() => setView('all')}>
          返回全部资源
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-none flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)]/60 px-5 py-3.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-block h-3 w-3 flex-none rounded-sm"
              style={{ backgroundColor: board.color || '#10b981' }}
            />
            <h1 className="truncate text-base font-semibold text-white">{board.name}</h1>
            <span className="rounded-full bg-white/8 px-2 py-0.5 text-xs tabular-nums text-[var(--muted)]">
              {resolvedItems.length} 项
            </span>
          </div>
          {board.description && (
            <p className="mt-1 text-xs text-[var(--muted)]">{board.description}</p>
          )}
        </div>

        <div className="flex items-center gap-2">
          {resolvedItems.length > 0 && (
            <LinkButton variant="primary" href={boardZipUrl(board.id)} download className="text-xs">
              <Download className="h-3.5 w-3.5" />
              <span>打包交付 ZIP</span>
            </LinkButton>
          )}
          <Button
            variant="danger"
            onClick={handleDeleteBoard}
            disabled={deleteBoard.isPending}
            className="text-xs"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span>删除精选集</span>
          </Button>
        </div>
      </div>

      {resolvedItems.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-[var(--muted)]">
          <FolderOpen className="h-10 w-10 opacity-45" />
          <div className="text-sm font-medium text-[var(--text)]">精选集为空</div>
          <div className="text-xs">可在 Run 详情或画布中将满意的素材加入此精选集</div>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {resolvedItems.map((it, idx) => {
              const isAnim =
                it.artifact.kind === 'animation_webp' || it.artifact.kind === 'animation_gif';
              const imgSrc = isAnim
                ? fileUrl(it.run_id, it.artifact.path, '', cacheBust)
                : thumbUrl(it.run_id, it.artifact.path, 480, '', cacheBust);
              const title = it.artifact.label || it.artifact.id;
              return (
                <article
                  key={`${it.run_id}:${it.artifact.id}`}
                  className="flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] transition hover:border-[#46506b] hover:shadow-[0_10px_28px_rgba(0,0,0,0.4)]"
                >
                  <div
                    onClick={() => useViewerStore.getState().open(slides, idx)}
                    title="点击查看大图"
                    className="bg-checker relative flex h-[190px] cursor-zoom-in items-center justify-center overflow-hidden p-3"
                  >
                    <img
                      src={imgSrc}
                      alt={title}
                      loading="lazy"
                      className="block max-h-full max-w-full object-contain"
                    />
                  </div>

                  <div className="flex flex-1 flex-col gap-1.5 px-3.5 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="inline-flex min-w-0 items-center gap-1.5 truncate text-[13px] font-semibold text-[var(--text)]"
                        title={title}
                      >
                        <StatusDot status={it.artifact.review_status} />
                        <span className="truncate">{title}</span>
                      </span>
                      {it.artifact.width > 0 && it.artifact.height > 0 && (
                        <span className="flex-none text-[11px] tabular-nums text-[var(--muted)]">
                          {it.artifact.width}×{it.artifact.height}
                        </span>
                      )}
                    </div>

                    <div className="truncate text-xs text-[var(--muted)]" title={it.run_title}>
                      {it.run_title}
                    </div>

                    {it.note && (
                      <div className="truncate text-[11px] text-indigo-200/80" title={it.note}>
                        {it.note}
                      </div>
                    )}

                    <div className="mt-1 flex items-center gap-1.5 pt-1">
                      {it.abs_path && (
                        <Button
                          variant="mini"
                          onClick={() => void copyToClipboard(it.abs_path, '已复制路径')}
                          title="复制绝对路径"
                        >
                          <Copy className="h-3 w-3" />
                          <span>路径</span>
                        </Button>
                      )}
                      <Button
                        variant="mini"
                        onClick={() => openDetail(it.run_id)}
                        title="查看来源 Run"
                      >
                        <ExternalLink className="h-3 w-3" />
                        <span>来源</span>
                      </Button>
                      <Button
                        variant="mini"
                        onClick={() => handleRemoveItem(it.run_id, it.artifact.id)}
                        title="从精选集移除"
                        className="ml-auto hover:border-red-500/40 hover:text-red-300"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>移除</span>
                      </Button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
