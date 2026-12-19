import { copyToClipboard, fileUrl } from '@/shared/api/client';
import { useAddBoardItemMutation, useCreateBoardMutation, usePatchArtifactMutation } from '@/shared/api/queries';
import type { ArtifactRecord, BoardRecord, ReviewStatus } from '@/shared/api/types';
import { STATUS_LABEL } from '@/entities/artifact/model';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';

interface ArtifactActionsProps {
  runId: string;
  runDir?: string;
  version?: string;
  artifact: ArtifactRecord;
  boards: BoardRecord[];
  className?: string;
}

export function ArtifactActions({
  runId,
  runDir,
  version = '',
  artifact,
  boards,
  className = '',
}: ArtifactActionsProps) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openBoardPicker = useUiStore((s) => s.openBoardPicker);
  const showToast = useToastStore((s) => s.showToast);
  const patchArtifact = usePatchArtifactMutation();
  const createBoard = useCreateBoardMutation();
  const addBoardItem = useAddBoardItemMutation();

  const st = artifact.review_status || 'pending';
  const absPath = runDir ? `${runDir}/${artifact.path}` : artifact.abs_path || '';

  const handleReview = async (target: ReviewStatus) => {
    const next: ReviewStatus = st === target ? 'pending' : target;
    try {
      await patchArtifact.mutateAsync({ runId, artifactId: artifact.id, reviewStatus: next });
      showToast(`已标记：${STATUS_LABEL[next]}`);
    } catch (err) {
      showToast(`更新失败：${(err as Error).message}`);
    }
  };

  const handleAddBoard = async () => {
    if (boards.length > 1) {
      openBoardPicker({ runId, artifactId: artifact.id });
      return;
    }
    try {
      let target = boards[0];
      if (!target) {
        target = await createBoard.mutateAsync({ name: '默认精选集' });
      }
      await addBoardItem.mutateAsync({ boardId: target.id, runId, artifactId: artifact.id });
      showToast(`已加入精选集「${target.name}」`);
    } catch (err) {
      showToast(`加入失败：${(err as Error).message}`);
    }
  };

  return (
    <span className={`inline-flex flex-nowrap items-center gap-1 ${className}`} onClick={(e) => e.stopPropagation()}>
      <button
        type="button"
        title="审核通过"
        onClick={() => handleReview('approved')}
        className={`rounded-[5px] border px-1.5 py-0.5 text-[11px] transition cursor-pointer ${
          st === 'approved'
            ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-400'
            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-slate-500 hover:text-[var(--text)]'
        }`}
      >
        ✓
      </button>
      <button
        type="button"
        title="驳回"
        onClick={() => handleReview('rejected')}
        className={`rounded-[5px] border px-1.5 py-0.5 text-[11px] transition cursor-pointer ${
          st === 'rejected'
            ? 'border-red-500/50 bg-red-500/15 text-red-400'
            : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-slate-500 hover:text-[var(--text)]'
        }`}
      >
        ✕
      </button>
      <button
        type="button"
        title="加入精选集"
        onClick={handleAddBoard}
        className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition hover:border-slate-500 hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
      >
        +集
      </button>
      {absPath && (
        <button
          type="button"
          title="复制本地绝对路径供 Agent 引用"
          onClick={() => copyToClipboard(absPath, '已复制本地绝对路径')}
          className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition hover:border-slate-500 hover:text-[var(--text)] cursor-pointer whitespace-nowrap"
        >
          路径
        </button>
      )}
      <a
        href={fileUrl(runId, artifact.path, version, cacheBust)}
        download
        title="下载原图"
        className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] no-underline transition hover:border-slate-500 hover:text-[var(--text)]"
      >
        ↓
      </a>
    </span>
  );
}
