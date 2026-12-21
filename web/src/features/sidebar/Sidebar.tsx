import { useDeleteBoardMutation, useDeleteGroupMutation, useServerConfigQuery } from '@/shared/api/queries';
import type { BoardRecord, GroupRecord, OverviewResponse } from '@/shared/api/types';
import { confirmAction } from '@/shared/store/confirmStore';
import { type ThemeMode, usePrefsStore } from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Menu, MenuDivider, MenuItem } from '@/shared/ui/Menu';
import {
  Archive,
  Boxes,
  CheckCircle2,
  Circle,
  Compass,
  Film,
  Folder,
  Image,
  Layers,
  LayoutGrid,
  Monitor,
  Moon,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Settings,
  Smartphone,
  Sparkles,
  Star,
  Sun,
  Trash2,
  X,
} from 'lucide-react';
import { type ReactNode, type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';

interface NavItemProps {
  active: boolean;
  icon: ReactNode;
  label: string;
  count?: number;
  onClick: () => void;
  actions?: ReactNode;
}

function NavItem({ active, icon, label, count, onClick, actions }: NavItemProps) {
  return (
    <div
      className={`group flex w-full items-center gap-1 rounded-[10px] transition-colors ${
        active
          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
          : 'text-[var(--text-2)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'
      }`}
    >
      <button
        type="button"
        onClick={onClick}
        className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 px-2.5 py-[7px] text-left text-[13px]"
      >
        <span className="flex min-w-0 items-center gap-2.5">
          <span
            className={`flex h-4 w-4 flex-none items-center justify-center ${
              active ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
            }`}
          >
            {icon}
          </span>
          <span className="truncate" title={label}>
            {label}
          </span>
        </span>
        {typeof count === 'number' && (
          <span
            className={`flex-none rounded-full px-1.5 py-[1px] text-[11px] tabular-nums ${
              active
                ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                : 'bg-[var(--panel-3)] text-[var(--muted)]'
            }`}
          >
            {count}
          </span>
        )}
      </button>
      {actions && <div className="flex flex-none items-center pr-1">{actions}</div>}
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
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] transition-colors hover:bg-[var(--panel)] hover:text-[var(--accent)]"
        >
          <Palette className="h-3.5 w-3.5" />
        </button>
      )}
      <Menu
        title={`管理${label}`}
        widthClass="w-40"
        triggerClassName="!h-7 !w-7 !border-transparent !bg-transparent !shadow-none hover:!bg-[var(--panel)]"
        trigger={<MoreHorizontal className="h-3.5 w-3.5" />}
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

export function Sidebar({ overview }: { overview?: OverviewResponse }) {
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  const openEntityModal = useUiStore((s) => s.openEntityModal);
  const openSettings = useUiStore((s) => s.openSettings);
  const openDesignDrawer = useUiStore((s) => s.openDesignDrawer);
  const mobileSidebarOpen = useUiStore((s) => s.mobileSidebarOpen);
  const setMobileSidebarOpen = useUiStore((s) => s.setMobileSidebarOpen);
  const showToast = useToastStore((s) => s.showToast);
  const theme = usePrefsStore((s) => s.theme);
  const setPref = usePrefsStore((s) => s.setPref);
  const { data: serverConfig } = useServerConfigQuery();
  const missingApiKey = Boolean(serverConfig && !serverConfig.config.provider.has_api_key);

  const deleteGroup = useDeleteGroupMutation();
  const deleteBoard = useDeleteBoardMutation();

  const stats = overview?.stats;
  const groups = overview?.groups ?? [];
  const boards = overview?.boards ?? [];

  const folderName = overview?.root_dir
    ? overview.root_dir.split('/').filter(Boolean).pop() || overview.root_dir
    : 'Studio';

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

  const sectionTitle = 'text-[10.5px] font-semibold tracking-[0.08em] text-[var(--muted)] uppercase';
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
        onPointerDown={handleAsidePointerDown}
        className={`fixed inset-y-0 left-0 z-50 flex h-dvh w-[256px] touch-pan-y flex-col border-r border-[var(--border)] bg-[var(--panel)] transition-[transform,visibility] duration-200 md:static md:z-auto md:translate-x-0 ${
          mobileSidebarOpen ? 'translate-x-0 visible' : '-translate-x-full max-md:invisible'
        }`}
      >
        <div className="flex flex-none items-center justify-between gap-2 px-4 pt-4 pb-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 flex-none items-center justify-center rounded-[10px] bg-gradient-to-br from-[#5b54e8] to-[#4338ca] text-white shadow-[0_4px_10px_-2px_rgba(79,70,229,0.45)]">
                <Layers className="h-4 w-4" />
              </span>
              <div className="min-w-0 leading-tight">
                <div className="truncate text-[15px] font-bold tracking-tight text-[var(--text)]">
                  genimages
                </div>
                <div className="text-[10.5px] font-medium tracking-wide text-[var(--muted)]">
                  VISUAL STUDIO
                </div>
              </div>
            </div>
            <div
              className="mt-2.5 flex items-center gap-1.5 rounded-lg bg-[var(--panel-3)] px-2 py-1 text-[11px] text-[var(--text-2)]"
              title={overview?.root_dir || ''}
            >
              <Folder className="h-3 w-3 flex-none text-[var(--muted)]" />
              <span className="truncate">{folderName}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="关闭侧边栏"
            className="flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)] md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3">
          <section>
            <div className={`${sectionTitle} mb-1.5 px-2.5`}>视图</div>
            <div className="space-y-0.5">
              <NavItem
                active={view === 'all'}
                icon={<LayoutGrid className="h-3.5 w-3.5" />}
                label="全部资源"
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
              <NavItem
                active={view === 'product-workspace'}
                icon={<Boxes className="h-3.5 w-3.5 text-[var(--accent)]" />}
                label="产品工作台"
                onClick={() => setView('product-workspace')}
              />
            </div>
          </section>

          <section>
            <div className={`${sectionTitle} mb-1.5 px-2.5`}>按模式</div>
            <div className="space-y-0.5">
              <NavItem
                active={view === 'mode:app-proto'}
                icon={<Smartphone className="h-3.5 w-3.5 text-blue-600" />}
                label="App 原型"
                count={stats?.by_mode?.['app-proto'] ?? 0}
                onClick={() => setView('mode:app-proto')}
              />
              <NavItem
                active={view === 'mode:spirits-assets'}
                icon={<Sparkles className="h-3.5 w-3.5 text-emerald-600" />}
                label="精灵素材"
                count={stats?.by_mode?.['spirits-assets'] ?? 0}
                onClick={() => setView('mode:spirits-assets')}
              />
              <NavItem
                active={view === 'mode:spirits-gif'}
                icon={<Film className="h-3.5 w-3.5 text-pink-600" />}
                label="GIF 动效"
                count={stats?.by_mode?.['spirits-gif'] ?? 0}
                onClick={() => setView('mode:spirits-gif')}
              />
              <NavItem
                active={view === 'mode:standard'}
                icon={<Image className="h-3.5 w-3.5 text-amber-600" />}
                label="标准生图"
                count={stats?.by_mode?.standard ?? 0}
                onClick={() => setView('mode:standard')}
              />
            </div>
          </section>

          <section>
            <div className="mb-1.5 flex items-center justify-between px-2.5">
              <span className={sectionTitle}>项目分组</span>
              <button
                type="button"
                onClick={() => openEntityModal({ kind: 'group', mode: 'create' })}
                title="新建项目分组"
                aria-label="新建项目分组"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-0.5">
              {groups.length === 0 ? (
                <div className="px-2.5 py-1 text-xs text-[var(--muted)]">暂无分组</div>
              ) : (
                groups.map((g) => {
                  const count = stats?.by_group?.[g.name] ?? 0;
                  return (
                    <NavItem
                      key={g.id}
                      active={view === `group:${g.name}`}
                      icon={
                        <span
                          className="inline-block h-2.5 w-2.5 rounded-full ring-2 ring-[var(--panel)]"
                          style={{ backgroundColor: g.color || '#6366f1' }}
                        />
                      }
                      label={g.name}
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
            <div className="mb-1.5 flex items-center justify-between px-2.5">
              <span className={sectionTitle}>精选集</span>
              <button
                type="button"
                onClick={() => openEntityModal({ kind: 'board', mode: 'create' })}
                title="新建精选集"
                aria-label="新建精选集"
                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] transition hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-0.5">
              {boards.length === 0 ? (
                <div className="px-2.5 py-1 text-xs text-[var(--muted)]">暂无精选集</div>
              ) : (
                boards.map((b) => (
                  <NavItem
                    key={b.id}
                    active={view === `board:${b.id}`}
                    icon={
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-[3px] ring-2 ring-[var(--panel)]"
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

        <div className="flex flex-none items-center justify-between gap-2 border-t border-[var(--border)] px-3 py-2.5">
          <fieldset
            className="m-0 inline-flex items-center rounded-[9px] border-0 bg-[var(--panel-3)] p-0.5"
            aria-label="主题切换"
          >
            {(
              [
                { mode: 'light', label: '浅色主题', icon: <Sun className="h-3.5 w-3.5" /> },
                { mode: 'dark', label: '暗色主题', icon: <Moon className="h-3.5 w-3.5" /> },
                { mode: 'system', label: '跟随系统', icon: <Monitor className="h-3.5 w-3.5" /> },
              ] as Array<{ mode: ThemeMode; label: string; icon: ReactNode }>
            ).map((opt) => {
              const active = theme === opt.mode;
              return (
                <button
                  key={opt.mode}
                  type="button"
                  onClick={() => setPref('theme', opt.mode)}
                  title={opt.label}
                  aria-label={opt.label}
                  aria-pressed={active}
                  className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] transition-colors ${
                    active
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {opt.icon}
                </button>
              );
            })}
          </fieldset>

          <button
            type="button"
            onClick={() => openSettings(missingApiKey ? 'provider' : undefined)}
            title="设置 (⌘,)"
            className="relative inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[12px] font-medium text-[var(--text-2)] shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <Settings className="h-3.5 w-3.5 text-[var(--muted)]" />
            <span>设置</span>
            {missingApiKey && (
              <span
                className="absolute -top-0.5 -right-0.5 h-2 w-2 rounded-full bg-[var(--warning)] ring-2 ring-[var(--panel)]"
                title="尚未配置生图服务 API Key"
              />
            )}
          </button>
        </div>
      </aside>
    </>
  );
}
