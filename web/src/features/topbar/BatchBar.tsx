import { useBatchGroupMutation } from '@/shared/api/queries';
import type { OverviewResponse } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { CheckSquare2, Columns2, FolderInput, X } from 'lucide-react';
import { useState } from 'react';

export function BatchBar({ overview }: { overview?: OverviewResponse }) {
  const layoutMode = useUiStore((s) => s.layoutMode);
  const selectedRunIds = useUiStore((s) => s.selectedRunIds);
  const clearSelectedRuns = useUiStore((s) => s.clearSelectedRuns);
  const openCompare = useUiStore((s) => s.openCompare);
  const setSearch = useUiStore((s) => s.setSearch);
  const loadMore = useUiStore((s) => s.loadMore);
  const search = useUiStore((s) => s.search);
  const showToast = useToastStore((s) => s.showToast);
  const batchGroup = useBatchGroupMutation();

  const [targetGroup, setTargetGroup] = useState('');

  if (layoutMode !== 'grid' || selectedRunIds.length === 0) return null;
  const visible = new Set(overview?.runs.map((run) => run.run_id));
  const hidden = selectedRunIds.filter((id) => !visible.has(id)).length;

  const handleMoveGroup = () => {
    batchGroup.mutate(
      { runIds: selectedRunIds, group: targetGroup },
      {
        onSuccess: () => {
          showToast(targetGroup ? `已将 ${selectedRunIds.length} 项移入「${targetGroup}」` : '已移出分组');
          clearSelectedRuns();
        },
        onError: (err) => {
          showToast(err instanceof Error ? err.message : '批量移动分组失败');
        },
      },
    );
  };

  return (
    <div className="flex flex-none items-center justify-between gap-2 border-b border-[var(--accent-border)] bg-[var(--accent-soft)]/75 px-3 py-2 text-xs sm:px-5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span className="inline-flex flex-none items-center gap-1.5 font-semibold text-[var(--accent)]">
          <CheckSquare2 className="h-3.5 w-3.5" />
          已选 {selectedRunIds.length} 项
        </span>
        {overview && hidden > 0 && (
          <button
            type="button"
            className="min-h-6 cursor-pointer text-[11px] font-medium text-amber-700 underline underline-offset-2"
            title={search ? '清空搜索查看已选' : '加载更多已选任务'}
            onClick={() => (search ? setSearch('') : loadMore())}
          >
            其中 {hidden} 项未显示，点击{search ? '清空搜索' : '加载更多'}
          </button>
        )}

        <select
          aria-label="目标分组"
          value={targetGroup}
          onChange={(e) => setTargetGroup(e.target.value)}
          className="max-w-[140px] cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 text-xs text-[var(--text)] shadow-[var(--shadow-sm)] focus:border-[var(--accent)] focus:outline-none sm:max-w-none"
        >
          <option value="">未分组</option>
          {overview?.groups.map((g) => (
            <option key={g.id} value={g.name}>
              {g.name}
            </option>
          ))}
        </select>

        <Button
          variant="primary"
          onClick={handleMoveGroup}
          disabled={batchGroup.isPending || hidden > 0}
          className="px-2.5 py-1 text-xs"
        >
          <FolderInput className="h-3.5 w-3.5" />
          <span>移入</span>
          <span className="hidden sm:inline">分组</span>
        </Button>

        {selectedRunIds.length === 2 && (
          <Button
            variant="ghost"
            onClick={() => openCompare([selectedRunIds[0], selectedRunIds[1]])}
            className="px-2.5 py-1 text-xs"
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>对比</span>
            <span className="hidden sm:inline">(2)</span>
          </Button>
        )}
      </div>

      <Button
        variant="subtle"
        onClick={clearSelectedRuns}
        title="取消选择"
        aria-label="取消选择"
        className="flex-none px-2 py-1 text-xs"
      >
        <X className="h-3.5 w-3.5" />
        <span className="hidden sm:inline">取消选择</span>
      </Button>
    </div>
  );
}
