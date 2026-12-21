import { VISUAL_ROLE_META, buildVisualBindingId } from '@/features/design-system/model';
import { useUpsertGroupBindingMutation } from '@/shared/api/queries';
import type { VisualRole } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Menu, MenuDivider, MenuItem, MenuLabel } from '@/shared/ui/Menu';
import { Bookmark, Layers, ShieldCheck, Sparkles } from 'lucide-react';

interface ArtifactRoleMenuProps {
  runId: string;
  artifactId: string;
  path?: string;
  label?: string;
  group?: string;
  width?: number;
  height?: number;
  triggerClassName?: string;
  compact?: boolean;
}

export function ArtifactRoleMenu({
  runId,
  artifactId,
  path,
  label,
  group,
  width,
  height,
  triggerClassName = '',
  compact = false,
}: ArtifactRoleMenuProps) {
  const openVisualRoleModal = useUiStore((s) => s.openVisualRoleModal);
  const showToast = useToastStore((s) => s.showToast);
  const upsertBinding = useUpsertGroupBindingMutation();

  const handleQuickBind = async (role: Extract<VisualRole, 'inspiration' | 'asset'>) => {
    const targetGroup = group?.trim();
    if (!targetGroup) {
      openVisualRoleModal({
        runId,
        artifactId,
        path,
        label,
        group: '',
        initialRole: role,
        width,
        height,
      });
      return;
    }
    try {
      await upsertBinding.mutateAsync({
        group: targetGroup,
        payload: {
          binding_id: buildVisualBindingId(role, runId, artifactId),
          role,
          run_id: runId,
          artifact_id: artifactId,
          path,
          label: label || artifactId,
        },
      });
      showToast(`已标记为「${VISUAL_ROLE_META[role].shortLabel}」(${targetGroup})`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '标记视觉角色失败');
    }
  };

  const handleBaseline = () => {
    openVisualRoleModal({
      runId,
      artifactId,
      path,
      label,
      group: group?.trim() || '',
      initialRole: 'baseline',
      width,
      height,
    });
  };

  return (
    <Menu
      title="标记视觉契约角色"
      widthClass="w-48"
      triggerClassName={
        triggerClassName ||
        (compact ? '!h-7 !w-7 !rounded-[9px] !shadow-none' : 'h-8 px-2 py-1 text-xs !shadow-none')
      }
      trigger={
        compact ? (
          <Bookmark className="h-3.5 w-3.5" />
        ) : (
          <>
            <Bookmark className="h-3.5 w-3.5" />
            <span className="hidden lg:inline">角色</span>
          </>
        )
      }
    >
      <MenuLabel>视觉契约角色</MenuLabel>
      <MenuItem onClick={() => void handleQuickBind('inspiration')}>
        <Sparkles className="h-3.5 w-3.5 text-amber-500" />
        设为灵感 (inspiration)
      </MenuItem>
      <MenuItem onClick={() => void handleQuickBind('asset')}>
        <Layers className="h-3.5 w-3.5 text-blue-500" />
        设为生产素材 (asset)
      </MenuItem>
      <MenuDivider />
      <MenuItem onClick={handleBaseline}>
        <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
        设为视觉基准 (baseline)…
      </MenuItem>
    </Menu>
  );
}
