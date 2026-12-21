import { StatusDot } from '@/entities/artifact/StatusDot';
import { isTransparentMode } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { boardZipUrl, copyToClipboard, fileUrl, thumbUrl } from '@/shared/api/client';
import {
  useBoardDetailQuery,
  useDeleteBoardMutation,
  useRemoveBoardItemMutation,
} from '@/shared/api/queries';
import type { ViewerSlide } from '@/shared/api/types';
import { confirmAction } from '@/shared/store/confirmStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button, LinkButton } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import {
  ClipboardCopy,
  Download,
  ExternalLink,
  FolderOpen,
  LayoutGrid,
  Loader2,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useMemo } from 'react';

export function BoardView({ boardId }: { boardId: string }) {
  const { data: board, isLoading, isError } = useBoardDetailQuery(boardId);
  const deleteBoard = useDeleteBoardMutation();
  const removeBoardItem = useRemoveBoardItemMutation();

  const cacheBust = useUiStore((s) => s.cacheBust);
  const setView = useUiStore((s) => s.setView);
  const openDetail = useUiStore((s) => s.openDetail);
  const openEntityModal = useUiStore((s) => s.openEntityModal);
  const showToast = useToastStore((s) => s.showToast);

  const resolvedItems = board?.resolved_items ?? [];

  const slides = useMemo<ViewerSlide[]>(() => {
    return resolvedItems.map((it) => {
      const isAnim = it.artifact.kind === 'animation_webp' || it.artifact.kind === 'animation_gif';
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

  const handleDeleteBoard = async () => {
    if (!board) return;
    const ok = await confirmAction({
      title: `删除精选集「${board.name}」？`,
      description: '仅删除精选集本身，不会删除任何原始 Run 或素材文件。',
      confirmText: '删除精选集',
      variant: 'danger',
    });
    if (!ok) return;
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
        <span>正在加载精选集…</span>
      </div>
    );
  }

  if (isError || !board) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 text-sm text-[var(--muted)]">
        <span>无法加载该精选集</span>
        <Button variant="ghost" onClick={() => setView('all')}>
          返回全部资源
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      <div className="flex flex-none flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)]/70 px-4 py-4 sm:px-5">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <span
              className="inline-block h-3 w-3 flex-none rounded-[4px]"
              style={{ backgroundColor: board.color || '#10b981' }}
            />
            <h1 className="m-0 truncate text-[16px] font-semibold tracking-tight text-[var(--text)]">
              {board.name}
            </h1>
            <span className="rounded-full bg-[var(--panel-3)] px-2 py-[1px] text-[11px] tabular-nums text-[var(--muted)]">
              {resolvedItems.length} 项
            </span>
          </div>
          {board.description && (
            <p className="mt-1 mb-0 text-[12.5px] text-[var(--text-2)]">{board.description}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            onClick={() => openEntityModal({ kind: 'board', mode: 'edit', entity: board })}
            className="text-xs"
          >
            <Pencil className="h-3.5 w-3.5" />
            <span>编辑</span>
          </Button>
          {resolvedItems.length > 0 && (
            <LinkButton variant="primary" href={boardZipUrl(board.id)} download className="text-xs">
              <Download className="h-3.5 w-3.5" />
              <span>打包交付 ZIP</span>
            </LinkButton>
          )}
          <Button
            variant="danger"
            onClick={() => void handleDeleteBoard()}
            disabled={deleteBoard.isPending}
            className="text-xs"
          >
            <Trash2 className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">删除精选集</span>
          </Button>
        </div>
      </div>

      {resolvedItems.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--panel-3)] text-[var(--muted)]">
            <FolderOpen className="h-6 w-6" />
          </div>
          <div className="text-[15px] font-semibold text-[var(--text)]">精选集为空</div>
          <p className="m-0 max-w-md text-[12.5px] text-[var(--text-2)]">
            可在 Run 详情或画布中将满意的素材加入此精选集。
          </p>
          <Button variant="primary" onClick={() => setView('all')} className="mt-1 text-xs">
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>浏览全部资源</span>
          </Button>
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-5 sm:py-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
            {resolvedItems.map((it, idx) => {
              const isAnim = it.artifact.kind === 'animation_webp' || it.artifact.kind === 'animation_gif';
              const imgSrc = isAnim
                ? fileUrl(it.run_id, it.artifact.path, '', cacheBust)
                : thumbUrl(it.run_id, it.artifact.path, 480, '', cacheBust);
              const title = it.artifact.label || it.artifact.id;
              return (
                <article
                  key={`${it.run_id}:${it.artifact.id}`}
                  className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] transition duration-200 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-md)]"
                >
                  <div
                    onClick={() => useViewerStore.getState().open(slides, idx, { source: 'board' })}
                    title="点击查看大图"
                    className="bg-checker relative flex h-[188px] cursor-zoom-in items-center justify-center overflow-hidden p-3.5"
                  >
                    <SmartImage
                      src={imgSrc}
                      alt={title}
                      wrapperClassName="rounded-md"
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

                    <div className="truncate text-[12px] text-[var(--muted)]" title={it.run_title}>
                      {it.run_title}
                    </div>

                    {it.note && (
                      <div className="truncate text-[11px] text-[var(--accent)]" title={it.note}>
                        {it.note}
                      </div>
                    )}

                    <div className="mt-1.5 flex items-center gap-1.5 border-t border-[var(--border)] pt-2.5">
                      {it.abs_path && (
                        <Button
                          variant="mini"
                          onClick={() => void copyToClipboard(it.abs_path, '已复制路径')}
                          title="复制绝对路径"
                          aria-label="复制绝对路径"
                        >
                          <ClipboardCopy className="h-3 w-3" />
                        </Button>
                      )}
                      <Button
                        variant="mini"
                        onClick={() => openDetail(it.run_id)}
                        title="查看来源 Run"
                        aria-label="查看来源 Run"
                      >
                        <ExternalLink className="h-3 w-3" />
                      </Button>
                      <Button
                        variant="mini"
                        onClick={() => handleRemoveItem(it.run_id, it.artifact.id)}
                        title="从精选集移除"
                        aria-label="从精选集移除"
                        className="ml-auto hover:border-red-200 hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3 w-3" />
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
