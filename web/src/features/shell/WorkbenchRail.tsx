import { useAgentUiStore } from '@/features/agent-hub/agentStore';
import { useAgentStatusQuery } from '@/shared/api/agentQueries';
import {
  buildLibraryPath,
  buildProductPath,
  buildVisualPath,
  buildWalkthroughPath,
} from '@/shared/routing/routes';
import { type ThemeMode, usePrefsStore } from '@/shared/store/prefsStore';
import { type WorkbenchId, useUiStore } from '@/shared/store/uiStore';
import {
  Bookmark,
  Bot,
  Frame,
  Layers,
  Monitor,
  Moon,
  Palette,
  Search,
  Settings,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

interface WorkbenchNavItem {
  id: WorkbenchId;
  label: string;
  shortLabel: string;
  description: string;
  icon: ReactNode;
}

const WORKBENCHES: WorkbenchNavItem[] = [
  {
    id: 'product',
    label: '产品设计',
    shortLabel: '产品',
    description: '概念、用户旅程、真比例画板与设计决策',
    icon: <Frame className="h-[18px] w-[18px]" />,
  },
  {
    id: 'visual',
    label: '视觉素材',
    shortLabel: '视觉',
    description: '4K 风格探索、画廊、无限画布与美学图谱',
    icon: <Palette className="h-[18px] w-[18px]" />,
  },
  {
    id: 'library',
    label: '参考组件',
    shortLabel: '参考',
    description: '外部网站/图片灵感库与已验证组件配方',
    icon: <Bookmark className="h-[18px] w-[18px]" />,
  },
  {
    id: 'walkthrough',
    label: '体验走查',
    shortLabel: '走查',
    description: '探针体检、边界压力测试与视觉还原对比',
    icon: <ShieldCheck className="h-[18px] w-[18px]" />,
  },
];

const THEME_CYCLE: ThemeMode[] = ['light', 'dark', 'system'];

export interface WorkbenchRailProps {
  activeProductId?: string;
  activeProductTitle?: string;
  activeProductVisualGroup?: string;
}

export function WorkbenchRail({
  activeProductId,
  activeProductTitle,
  activeProductVisualGroup,
}: WorkbenchRailProps) {
  const workbench = useUiStore((s) => s.workbench);
  const openSettings = useUiStore((s) => s.openSettings);
  const openAgentDrawer = useAgentUiStore((s) => s.openAgentDrawer);
  const setCommandPaletteOpen = useAgentUiStore((s) => s.setCommandPaletteOpen);
  const agentStatus = useAgentStatusQuery();
  const agentConnected = Boolean(agentStatus.data?.connected);
  const theme = usePrefsStore((s) => s.theme);
  const setPref = usePrefsStore((s) => s.setPref);

  const cycleTheme = () => {
    const next = THEME_CYCLE[(THEME_CYCLE.indexOf(theme) + 1) % THEME_CYCLE.length];
    setPref('theme', next);
  };

  const productHref = activeProductId ? buildProductPath(activeProductId) : '/products';
  const getWorkbenchHref = (id: WorkbenchId): string => {
    if (id === 'product') return productHref;
    if (id === 'visual') {
      return activeProductVisualGroup
        ? buildVisualPath(`group:${activeProductVisualGroup}`, 'grid')
        : '/visual/runs';
    }
    if (id === 'library') {
      return buildLibraryPath(
        'references',
        activeProductId ? { product: activeProductId, scope: 'product' } : undefined,
      );
    }
    return buildWalkthroughPath();
  };

  const themeIcon =
    theme === 'dark' ? (
      <Moon className="h-4 w-4" />
    ) : theme === 'light' ? (
      <Sun className="h-4 w-4" />
    ) : (
      <Monitor className="h-4 w-4" />
    );

  return (
    <>
      {/* Desktop Left Primary Rail */}
      <nav
        aria-label="顶层工作台切换"
        className="hidden h-dvh w-[68px] flex-none flex-col items-center justify-between border-r border-[var(--border)] bg-[var(--panel)] py-3.5 md:flex"
      >
        <div className="flex flex-col items-center gap-3">
          <Link
            to={productHref}
            title="Product Design Studio"
            aria-label="回到产品设计工作台"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[11px] bg-gradient-to-br from-[#5b54e8] to-[#4338ca] text-white shadow-[0_4px_12px_-2px_rgba(79,70,229,0.45)] transition-transform hover:scale-[1.03]"
          >
            <Layers className="h-4 w-4" />
          </Link>

          <div className="h-px w-7 bg-[var(--border)]" />

          <div className="flex flex-col items-center gap-1.5">
            {WORKBENCHES.map((item) => {
              const active = workbench === item.id;
              const scopedHint =
                activeProductTitle && (item.id === 'visual' || item.id === 'library')
                  ? `（当前产品上下文：${activeProductTitle}${activeProductVisualGroup ? ` · ${activeProductVisualGroup}` : ''}）`
                  : '';
              return (
                <Link
                  key={item.id}
                  to={getWorkbenchHref(item.id)}
                  aria-current={active ? 'page' : undefined}
                  title={`${item.label} — ${item.description}${scopedHint}`}
                  className={`group relative flex w-[54px] cursor-pointer flex-col items-center gap-1 rounded-[12px] px-1 py-2 no-underline transition-colors ${
                    active
                      ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'
                  }`}
                >
                  {active && (
                    <span className="absolute top-2.5 bottom-2.5 left-0 w-[3px] rounded-r-full bg-[var(--accent)]" />
                  )}
                  {!active && activeProductVisualGroup && item.id === 'visual' && (
                    <span
                      aria-hidden="true"
                      className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-[var(--accent)]"
                    />
                  )}
                  {item.icon}
                  <span className="text-[10px] leading-none font-semibold tracking-tight">
                    {item.shortLabel}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <button
            type="button"
            onClick={() => setCommandPaletteOpen(true)}
            title="全局命令面板 (⌘K)"
            aria-label="打开全局命令面板"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
          >
            <Search className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() =>
              openAgentDrawer({
                productId: activeProductId || undefined,
                productTitle: activeProductTitle || undefined,
              })
            }
            title={agentConnected ? 'OpenCode 专用 Agent（已连接）' : 'OpenCode 专用 Agent'}
            aria-label="打开 OpenCode Agent 任务台"
            className="relative flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
          >
            <Bot className="h-4 w-4" />
            <span
              aria-hidden="true"
              className={`absolute top-1.5 right-1.5 h-2 w-2 rounded-full ring-2 ring-[var(--panel)] ${
                agentConnected ? 'bg-[var(--success)]' : 'bg-[var(--muted)]/50'
              }`}
            />
          </button>
          <button
            type="button"
            onClick={cycleTheme}
            title={`切换外观主题（当前：${theme}）`}
            aria-label="切换外观主题"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
          >
            {themeIcon}
          </button>
          <button
            type="button"
            onClick={() => openSettings()}
            title="设置 (⌘,)"
            aria-label="打开设置"
            className="flex h-9 w-9 cursor-pointer items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
          >
            <Settings className="h-4 w-4" />
          </button>
        </div>
      </nav>

      {/* Mobile Top Workbench Switcher */}
      <nav
        aria-label="移动端顶层工作台切换"
        className="flex flex-none items-center justify-between gap-1 border-b border-[var(--border)] bg-[var(--panel)] px-2.5 py-2 md:hidden"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
          {WORKBENCHES.map((item) => {
            const active = workbench === item.id;
            return (
              <Link
                key={item.id}
                to={getWorkbenchHref(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`flex min-h-8 flex-1 cursor-pointer items-center justify-center gap-1 rounded-[9px] px-1.5 text-[11.5px] font-semibold no-underline transition-colors ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'
                }`}
              >
                <span className="flex-none">{item.icon}</span>
                <span className="truncate">{item.shortLabel}</span>
              </Link>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() =>
            openAgentDrawer({
              productId: activeProductId || undefined,
              productTitle: activeProductTitle || undefined,
            })
          }
          aria-label="打开 OpenCode Agent 任务台"
          className="relative flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-[9px] text-[var(--muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
        >
          <Bot className="h-4 w-4" />
          <span
            aria-hidden="true"
            className={`absolute top-1 right-1 h-1.5 w-1.5 rounded-full ${
              agentConnected ? 'bg-[var(--success)]' : 'bg-[var(--muted)]/50'
            }`}
          />
        </button>
        <button
          type="button"
          onClick={() => openSettings()}
          aria-label="打开设置"
          className="flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-[9px] text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
        >
          <Settings className="h-4 w-4" />
        </button>
      </nav>
    </>
  );
}
