import { useState } from 'react';
import { Columns2, FolderInput, X } from 'lucide-react';
import { useBatchGroupMutation } from '@/shared/api/queries';
import type { GroupRecord } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';

export function BatchBar({ groups }: { groups: GroupRecord[] }) {
  const layoutMode = useUiStore((s) => s.layoutMode);
  const selectedRunIds = useUiStore((s) => s.selectedRunIds);
  const clearSelectedRuns = useUiStore((s) => s.clearSelectedRuns);
  const openCompare = useUiStore((s) => s.openCompare);
  const showToast = useToastStore((s) => s.showToast);
  const batchGroup = useBatchGroupMutation();

  const [targetGroup, setTargetGroup] = useState('');

  if (layoutMode !== 'grid' || selectedRunIds.length === 0) return null;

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
    <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-indigo-500/30 bg-indigo-500/12 px-4 py-2 text-xs">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className="font-semibold text-indigo-200">已选 {selectedRunIds.length} 项</span>

        <select
          value={targetGroup}
          onChange={(e) => setTargetGroup(e.target.value)}
          className="cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
        >
          <option value="">未分组</option>
          {groups.map((g) => (
            <option key={g.id} value={g.name}>
              {g.name}
            </option>
          ))}
        </select>

        <Button
          variant="primary"
          onClick={handleMoveGroup}
          disabled={batchGroup.isPending}
          className="py-1 text-xs"
        >
          <FolderInput className="h-3.5 w-3.5" />
          <span>移入分组</span>
        </Button>

        {selectedRunIds.length === 2 && (
          <Button
            variant="ghost"
            onClick={() => openCompare([selectedRunIds[0], selectedRunIds[1]])}
            className="py-1 text-xs"
          >
            <Columns2 className="h-3.5 w-3.5" />
            <span>并排对比 (2)</span>
          </Button>
        )}
      </div>

      <Button variant="ghost" onClick={clearSelectedRuns} className="py-1 text-xs">
        <X className="h-3.5 w-3.5" />
        <span>取消选择</span>
      </Button>
    </div>
  );
}
