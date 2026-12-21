import { STATUS_LABEL } from '@/entities/artifact/model';
import { ArtifactRoleMenu } from '@/features/design-system/ArtifactRoleMenu';
import { copyToClipboard, fileUrl } from '@/shared/api/client';
import {
  useAddBoardItemMutation,
  useCreateBoardMutation,
  usePatchArtifactMutation,
} from '@/shared/api/queries';
import type { ArtifactRecord, BoardRecord, ReviewStatus } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Check, ClipboardCopy, Download, FolderCheck, FolderPlus, X } from 'lucide-react';

interface ArtifactActionsProps {
  runId: string;
  runDir?: string;
  group?: string;
  version?: string;
  artifact: ArtifactRecord;
  boards: BoardRecord[];
  className?: string;
  mode?: 'all' | 'review' | 'secondary';
}

const BTN =
  'inline-flex h-7 w-7 flex-none items-center justify-center rounded-[9px] border transition-colors cursor-pointer';
const IDLE =
  'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]';

export function ArtifactActions({
  runId,
  runDir,
  group,
  version = '',
  artifact,
  boards,
  className = '',
  mode = 'all',
}: ArtifactActionsProps) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openBoardPicker = useUiStore((s) => s.openBoardPicker);
  const showToast = useToastStore((s) => s.showToast);
  const patchArtifact = usePatchArtifactMutation();
  const createBoard = useCreateBoardMutation();
  const addBoardItem = useAddBoardItemMutation();

  const st = artifact.review_status || 'pending';
  const absPath = runDir ? `${runDir}/${artifact.path}` : artifact.abs_path || '';
  const boardCount = boards.filter((b) =>
    b.items?.some((i) => i.run_id === runId && i.artifact_id === artifact.id),
  ).length;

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
    if (boards.length >= 1) {
      openBoardPicker({ runId, artifactId: artifact.id });
      return;
    }
    try {
      const target = await createBoard.mutateAsync({ name: '默认精选集' });
      await addBoardItem.mutateAsync({ boardId: target.id, runId, artifactId: artifact.id });
      showToast(`已加入精选集「${target.name}」`);
    } catch (err) {
      showToast(`加入失败：${(err as Error).message}`);
    }
  };

  const showReview = mode === 'all' || mode === 'review';
  const showSecondary = mode === 'all' || mode === 'secondary';

  return (
    <span
      className={`inline-flex flex-wrap items-center gap-1 ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      {showReview && (
        <>
          <button
            type="button"
            title={st === 'approved' ? '取消通过' : '审核通过'}
            aria-label={st === 'approved' ? '取消通过' : '审核通过'}
            aria-pressed={st === 'approved'}
            onClick={() => handleReview('approved')}
            className={`${BTN} ${
              st === 'approved'
                ? 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success)] hover:brightness-110'
                : IDLE
            }`}
          >
            <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
          </button>
          <button
            type="button"
            title={st === 'rejected' ? '取消驳回' : '驳回'}
            aria-label={st === 'rejected' ? '取消驳回' : '驳回'}
            aria-pressed={st === 'rejected'}
            onClick={() => handleReview('rejected')}
            className={`${BTN} ${
              st === 'rejected'
                ? 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)] hover:brightness-110'
                : IDLE
            }`}
          >
            <X className="h-3.5 w-3.5" strokeWidth={2.4} />
          </button>
        </>
      )}
      {showSecondary && (
        <>
          <button
            type="button"
            title={boardCount > 0 ? `已加入 ${boardCount} 个精选集，点击管理` : '加入精选集'}
            aria-label={boardCount > 0 ? `已加入 ${boardCount} 个精选集` : '加入精选集'}
            onClick={handleAddBoard}
            className={`${BTN} relative ${
              boardCount > 0
                ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)] hover:border-[var(--accent)]'
                : IDLE
            }`}
          >
            {boardCount > 0 ? (
              <FolderCheck className="h-3.5 w-3.5" />
            ) : (
              <FolderPlus className="h-3.5 w-3.5" />
            )}
            {boardCount > 0 && (
              <span className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-[var(--accent)] px-1 text-[9px] font-bold text-white">
                {boardCount}
              </span>
            )}
          </button>
          <ArtifactRoleMenu
            compact
            runId={runId}
            artifactId={artifact.id}
            path={artifact.path}
            label={artifact.label || artifact.id}
            group={group}
            width={artifact.width}
            height={artifact.height}
          />
          {absPath && (
            <button
              type="button"
              title="复制本地绝对路径供 Agent 引用"
              aria-label="复制本地绝对路径"
              onClick={() => copyToClipboard(absPath, '已复制本地绝对路径')}
              className={`${BTN} ${IDLE}`}
            >
              <ClipboardCopy className="h-3.5 w-3.5" />
            </button>
          )}
          <a
            href={fileUrl(runId, artifact.path, version, cacheBust)}
            download
            title="下载原图"
            aria-label="下载原图"
            className={`${BTN} ${IDLE} no-underline`}
          >
            <Download className="h-3.5 w-3.5" />
          </a>
        </>
      )}
    </span>
  );
}
