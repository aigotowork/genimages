import type { ReactNode } from 'react';
import {
  Archive,
  CheckCircle2,
  Circle,
  Film,
  Folder,
  Image,
  Layers,
  LayoutGrid,
  Plus,
  Smartphone,
  Sparkles,
  Star,
  X,
} from 'lucide-react';
import type { OverviewResponse } from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';

interface NavItemProps {
  active: boolean;
  icon: ReactNode;
  label: string;
  count?: number;
  onClick: () => void;
}

function NavItem({ active, icon, label, count, onClick }: NavItemProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] transition ${
        active
          ? 'bg-indigo-500/18 font-medium text-indigo-200'
          : 'text-[var(--text)]/85 hover:bg-white/5 hover:text-white'
      }`}
    >
      <span className="flex min-w-0 items-center gap-2">
        <span className="flex-none text-[var(--muted)]">{icon}</span>
        <span className="truncate">{label}</span>
      </span>
      {typeof count === 'number' && (
        <span
          className={`flex-none rounded-full px-1.5 py-0.5 text-[11px] tabular-nums ${
            active ? 'bg-indigo-500/25 text-indigo-100' : 'bg-white/5 text-[var(--muted)]'
          }`}
        >
          {count}
        </span>
      )}
    </button>
  );
}

export function Sidebar({ overview }: { overview?: OverviewResponse }) {
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  const openEntityModal = useUiStore((s) => s.openEntityModal);
  const mobileSidebarOpen = useUiStore((s) => s.mobileSidebarOpen);
  const setMobileSidebarOpen = useUiStore((s) => s.setMobileSidebarOpen);

  const stats = overview?.stats;
  const groups = overview?.groups ?? [];
  const boards = overview?.boards ?? [];

  const folderName = overview?.root_dir
    ? overview.root_dir.replace(/\/+$/, '').split('/').pop() || overview.root_dir
    : 'Studio';

  return (
    <>
      {mobileSidebarOpen && (
        <div
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-50 flex h-screen w-[248px] flex-col border-r border-[var(--border)] bg-[var(--panel)] transition-transform duration-200 md:static md:z-auto md:translate-x-0 ${
          mobileSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex flex-none items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="flex h-6 w-6 flex-none items-center justify-center rounded-md bg-[var(--accent)] text-white">
                <Layers className="h-3.5 w-3.5" />
              </span>
              <span className="truncate text-[15px] font-bold tracking-tight text-white">
                genimages
              </span>
            </div>
            <div
              className="mt-1 flex items-center gap-1.5 truncate text-[11px] text-[var(--muted)]"
              title={overview?.root_dir || ''}
            >
              <Folder className="h-3 w-3 flex-none" />
              <span className="truncate">{folderName}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(false)}
            aria-label="关闭侧边栏"
            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-white/5 hover:text-white md:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-3.5">
          <section>
            <div className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
              视图
            </div>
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
                icon={<Star className="h-3.5 w-3.5 text-amber-400" />}
                label="已星标"
                count={stats?.starred ?? 0}
                onClick={() => setView('starred')}
              />
              <NavItem
                active={view === 'status:approved'}
                icon={<CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />}
                label="已通过"
                count={stats?.by_status?.approved ?? 0}
                onClick={() => setView('status:approved')}
              />
              <NavItem
                active={view === 'status:pending'}
                icon={<Circle className="h-3.5 w-3.5 text-slate-400" />}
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
            </div>
          </section>

          <section>
            <div className="mb-1.5 px-2.5 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
              按模式
            </div>
            <div className="space-y-0.5">
              <NavItem
                active={view === 'mode:app-proto'}
                icon={<Smartphone className="h-3.5 w-3.5 text-blue-300" />}
                label="App 原型"
                count={stats?.by_mode?.['app-proto'] ?? 0}
                onClick={() => setView('mode:app-proto')}
              />
              <NavItem
                active={view === 'mode:spirits-assets'}
                icon={<Sparkles className="h-3.5 w-3.5 text-emerald-300" />}
                label="精灵素材"
                count={stats?.by_mode?.['spirits-assets'] ?? 0}
                onClick={() => setView('mode:spirits-assets')}
              />
              <NavItem
                active={view === 'mode:spirits-gif'}
                icon={<Film className="h-3.5 w-3.5 text-pink-300" />}
                label="GIF 动效"
                count={stats?.by_mode?.['spirits-gif'] ?? 0}
                onClick={() => setView('mode:spirits-gif')}
              />
              <NavItem
                active={view === 'mode:standard'}
                icon={<Image className="h-3.5 w-3.5 text-amber-200" />}
                label="标准生图"
                count={stats?.by_mode?.standard ?? 0}
                onClick={() => setView('mode:standard')}
              />
            </div>
          </section>

          <section>
            <div className="mb-1.5 flex items-center justify-between px-2.5">
              <span className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                项目分组
              </span>
              <button
                type="button"
                onClick={() => openEntityModal('group')}
                title="新建项目分组"
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--muted)] transition hover:bg-white/10 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-0.5">
              {groups.length === 0 ? (
                <div className="px-2.5 py-1 text-xs text-[var(--muted)]/75">暂无分组</div>
              ) : (
                groups.map((g) => (
                  <NavItem
                    key={g.id}
                    active={view === `group:${g.name}`}
                    icon={
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: g.color || '#6366f1' }}
                      />
                    }
                    label={g.name}
                    count={stats?.by_group?.[g.name] ?? 0}
                    onClick={() => setView(`group:${g.name}`)}
                  />
                ))
              )}
            </div>
          </section>

          <section>
            <div className="mb-1.5 flex items-center justify-between px-2.5">
              <span className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                精选集 Boards
              </span>
              <button
                type="button"
                onClick={() => openEntityModal('board')}
                title="新建精选集"
                className="flex h-5 w-5 cursor-pointer items-center justify-center rounded text-[var(--muted)] transition hover:bg-white/10 hover:text-white"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="space-y-0.5">
              {boards.length === 0 ? (
                <div className="px-2.5 py-1 text-xs text-[var(--muted)]/75">暂无精选集</div>
              ) : (
                boards.map((b) => (
                  <NavItem
                    key={b.id}
                    active={view === `board:${b.id}`}
                    icon={
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-sm"
                        style={{ backgroundColor: b.color || '#10b981' }}
                      />
                    }
                    label={b.name}
                    count={b.items?.length ?? 0}
                    onClick={() => setView(`board:${b.id}`)}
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
