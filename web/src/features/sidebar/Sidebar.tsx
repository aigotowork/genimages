import { useDeleteBoardMutation, useDeleteGroupMutation } from '@/shared/api/queries';
import type { BoardRecord, GroupRecord, OverviewResponse } from '@/shared/api/types';
import { confirmAction } from '@/shared/store/confirmStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Menu, MenuDivider, MenuItem } from '@/shared/ui/Menu';
import {
  Archive,
  CheckCircle2,
  Circle,
  Compass,
  LayoutGrid,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { type ReactNode, type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';

interface NavItemProps {
  active: boolean;
  highlighted?: boolean;
  icon: ReactNode;
  label: string;
  badge?: ReactNode;
  count?: number;
  onClick: () => void;
  actions?: ReactNode;
}

function NavItem({ active, highlighted, icon, label, badge, count, onClick, actions }: NavItemProps) {
  return (
    <div
      className={`group relative flex w-full items-center gap-1 rounded-lg transition-colors ${
        active
          ? 'bg-[var(--panel)] font-semibold text-[var(--text)] shadow-[var(--shadow-sm)] ring-1 ring-[var(--accent-border)]'
          : highlighted
            ? 'bg-[var(--accent-soft)]/40 text-[var(--text)] hover:bg-[var(--accent-soft)]/65'
            : 'text-[var(--text-2)] hover:bg-[var(--panel)]/70 hover:text-[var(--text)]'
      }`}
    >
      {highlighted && (
        <span
          aria-hidden="true"
          className="absolute top-1.5 bottom-1.5 left-0.5 w-[2.5px] rounded-full bg-[var(--accent)]"
        />
      )}
      <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-1.5 px-2 py-1.5 text-left text-[12.5px]"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span
            className={`flex h-3.5 w-3.5 flex-none items-center justify-center ${
              active || highlighted ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
            }`}
          >
            {icon}
          </span>
          <span className="truncate" title={label}>
            {label}
          </span>
          {badge}
        </span>
        {typeof count === 'number' && (
          <span
            className={`flex-none font-mono text-[10px] tabular-nums ${
              active ? 'font-semibold text-[var(--accent)]' : 'text-[var(--muted)]'
            }`}
          >
            {count}
          </span>
        )}
      </button>
      {actions && <div className="flex flex-none items-center pr-0.5">{actions}</div>}
    </div>
  );
}

function RowMenu({
  label,
  onDesign,
  onEdit,
  onDelete,
}: {
  label: string;
  onDesign?: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="flex items-center gap-0.5 opacity-100 transition md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
      {onDesign && (
        <button
          type="button"
          onClick={onDesign}
          title="设计规范"
          aria-label={`打开${label}设计规范`}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--accent)]"
        >
          <Palette className="h-3 w-3" />
        </button>
      )}
      <Menu
        title={`管理${label}`}
        widthClass="w-40"
        triggerClassName="!h-7 !w-7 !border-transparent !bg-transparent !shadow-none hover:!bg-[var(--panel-3)]"
        trigger={<MoreHorizontal className="h-3 w-3" />}
      >
        {onDesign && (
          <>
            <MenuItem onClick={onDesign}>
              <Palette className="h-3.5 w-3.5" />
              设计规范
            </MenuItem>
            <MenuDivider />
          </>
        )}
        <MenuItem onClick={onEdit}>
          <Pencil className="h-3.5 w-3.5" />
          重命名 / 编辑
        </MenuItem>
        <MenuDivider />
        <MenuItem danger onClick={onDelete}>
          <Trash2 className="h-3.5 w-3.5" />
          删除
        </MenuItem>
      </Menu>
    </div>
  );
}

export interface SidebarProps {
  overview?: OverviewResponse;
  activeProductVisualGroup?: string;
}

export function Sidebar({ overview, activeProductVisualGroup }: SidebarProps) {
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  const openEntityModal = useUiStore((s) => s.openEntityModal);
  const openDesignDrawer = useUiStore((s) => s.openDesignDrawer);
  const mobileSidebarOpen = useUiStore((s) => s.mobileSidebarOpen);
  const setMobileSidebarOpen = useUiStore((s) => s.setMobileSidebarOpen);
  const showToast = useToastStore((s) => s.showToast);

  const deleteGroup = useDeleteGroupMutation();
  const deleteBoard = useDeleteBoardMutation();

  const stats = overview?.stats;
  const groups = overview?.groups ?? [];
  const boards = overview?.boards ?? [];
  const activeVisualGroup = activeProductVisualGroup?.trim() || '';

  const handleDeleteGroup = async (g: GroupRecord, count: number) => {
    const ok = await confirmAction({
      title: `删除项目分组「${g.name}」？`,
      description:
        count > 0
          ? `该分组内有 ${count} 个任务，删除分组后这些任务将保留并转为「未分组」。`
          : '这是一个空分组，删除后不会影响任何已有素材。',
      confirmText: '删除分组',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteGroup.mutateAsync({ groupId: g.id, groupName: g.name });
      showToast(`已删除分组「${g.name}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除分组失败');
    }
  };

  const handleDeleteBoard = async (b: BoardRecord) => {
    const ok = await confirmAction({
      title: `删除精选集「${b.name}」？`,
      description: '仅删除精选集本身，不会删除任何原始 Run 或素材文件。',
      confirmText: '删除精选集',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteBoard.mutateAsync(b.id);
      if (view === `board:${b.id}`) setView('all');
      showToast(`已删除精选集「${b.name}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除精选集失败');
    }
  };

  const sectionTitle = 'font-mono text-[10px] font-semibold tracking-[0.08em] text-[var(--muted)] uppercase';
  const swipeRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);

  const handleAsidePointerDown = (e: ReactPointerEvent<HTMLElement>) => {
    if (!mobileSidebarOpen || e.pointerType !== 'touch' || swipeRef.current) return;
    swipeRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
  };

  useEffect(() => {
    if (!mobileSidebarOpen) {
      swipeRef.current = null;
      return;
    }
    const onPointerUp = (e: PointerEvent) => {
      const start = swipeRef.current;
      if (!start || e.pointerId !== start.pointerId) return;
      swipeRef.current = null;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (dx < -56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
        setMobileSidebarOpen(false);
      }
    };
    const onPointerCancel = (e: PointerEvent) => {
      if (swipeRef.current?.pointerId === e.pointerId) {
        swipeRef.current = null;
      }
    };
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    return () => {
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [mobileSidebarOpen, setMobileSidebarOpen]);

  return (
    <>
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-[#2a2620]/35 backdrop-blur-[2px] md:hidden"
        />
      )}

      <aside
        aria-label="视觉工作台导航"
        onPointerDown={handleAsidePointerDown}
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-[224px] touch-pan-y flex-col border-r border-[var(--border)] bg-[var(--panel)] transition-[transform,visibility] duration-200 select-none md:static md:z-auto md:translate-x-0 md:bg-[var(--panel-2)]/75 ${
          mobileSidebarOpen ? 'translate-x-0 visible' : '-translate-x-full max-md:invisible'
        }`}
      >
        {/* Mobile-only compact close row */}
        <div className="flex h-11 flex-none items-center justify-between border-b border-[var(--border)] px-3 md:hidden">
          <span className={sectionTitle}>视觉导航</span>
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="关闭侧边栏"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-3">
          <section>
            <div className={`${sectionTitle} mb-1.5 px-2`}>视图</div>
            <div className="space-y-0.5">
              <NavItem
                active={view === 'all'}
                icon={<LayoutGrid className="h-3.5 w-3.5" />}
                label="全部任务"
                count={stats?.total_runs ?? 0}
                onClick={() => setView('all')}
              />
              <NavItem
                active={view === 'starred'}
                icon={<Star className="h-3.5 w-3.5 text-amber-500" />}
                label="已星标"
                count={stats?.starred ?? 0}
                onClick={() => setView('starred')}
              />
              <NavItem
                active={view === 'status:approved'}
                icon={<CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />}
                label="已通过"
                count={stats?.by_status?.approved ?? 0}
                onClick={() => setView('status:approved')}
              />
              <NavItem
                active={view === 'status:pending'}
                icon={<Circle className="h-3.5 w-3.5 text-[#b3ac9f]" />}
                label="待审阅"
                count={stats?.by_status?.pending ?? 0}
                onClick={() => setView('status:pending')}
              />
              <NavItem
                active={view === 'archived'}
                icon={<Archive className="h-3.5 w-3.5" />}
                label="已归档"
                count={stats?.archived ?? 0}
                onClick={() => setView('archived')}
              />
              <NavItem
                active={view === 'style-atlas'}
                icon={<Compass className="h-3.5 w-3.5 text-[var(--accent)]" />}
                label="美学图谱"
                onClick={() => setView('style-atlas')}
              />
            </div>
          </section>

          <section>
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className={sectionTitle}>项目分组</span>
              <button
                type="button"
                onClick={() => openEntityModal({ kind: 'group', mode: 'create' })}
                title="新建项目分组"
                aria-label="新建项目分组"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-0.5">
              {groups.length === 0 ? (
                <div className="px-2 py-1 text-[11.5px] text-[var(--muted)]">暂无分组</div>
              ) : (
                groups.map((g) => {
                  const count = stats?.by_group?.[g.name] ?? 0;
                  const isProductGroup = Boolean(activeVisualGroup) && g.name === activeVisualGroup;
                  return (
                    <NavItem
                      key={g.id}
                      active={view === `group:${g.name}`}
                      highlighted={isProductGroup}
                      icon={
                        <span
                          className={`inline-block h-2 w-2 rounded-full ${
                            isProductGroup ? 'ring-2 ring-[var(--accent)]/40' : 'ring-1 ring-[var(--border)]'
                          }`}
                          style={{ backgroundColor: isProductGroup ? 'var(--accent)' : g.color || '#6366f1' }}
                        />
                      }
                      label={g.name}
                      badge={
                        isProductGroup ? (
                          <span className="flex-none rounded-full bg-[var(--accent-soft)] px-1.5 py-[0.5px] text-[9.5px] font-semibold text-[var(--accent)]">
                            当前产品
                          </span>
                        ) : undefined
                      }
                      count={count}
                      onClick={() => setView(`group:${g.name}`)}
                      actions={
                        <RowMenu
                          label={`分组 ${g.name}`}
                          onDesign={() => openDesignDrawer(g.name)}
                          onEdit={() => openEntityModal({ kind: 'group', mode: 'edit', entity: g })}
                          onDelete={() => void handleDeleteGroup(g, count)}
                        />
                      }
                    />
                  );
                })
              )}
            </div>
          </section>

          <section>
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className={sectionTitle}>精选集</span>
              <button
                type="button"
                onClick={() => openEntityModal({ kind: 'board', mode: 'create' })}
                title="新建精选集"
                aria-label="新建精选集"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-0.5">
              {boards.length === 0 ? (
                <div className="px-2 py-1 text-[11.5px] text-[var(--muted)]">暂无精选集</div>
              ) : (
                boards.map((b) => (
                  <NavItem
                    key={b.id}
                    active={view === `board:${b.id}`}
                    icon={
                      <span
                        className="inline-block h-2 w-2 rounded-[2px] ring-1 ring-[var(--border)]"
                        style={{ backgroundColor: b.color || '#10b981' }}
                      />
                    }
                    label={b.name}
                    count={b.items?.length ?? 0}
                    onClick={() => setView(`board:${b.id}`)}
                    actions={
                      <RowMenu
                        label={`精选集 ${b.name}`}
                        onEdit={() => openEntityModal({ kind: 'board', mode: 'edit', entity: b })}
                        onDelete={() => void handleDeleteBoard(b)}
                      />
                    }
                  />
                ))
              )}
            </div>
          </section>
        </nav>
      </aside>
    </>
  );
}
