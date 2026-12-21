import { groupZipUrl } from '@/shared/api/client';
import type { GroupByMode, OverviewResponse } from '@/shared/api/types';
import { type GridDensity, usePrefsStore } from '@/shared/store/prefsStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button, LinkButton } from '@/shared/ui/Button';
import {
  Boxes,
  Compass,
  Download,
  Grid2x2,
  Grid3x3,
  LayoutGrid,
  Menu,
  Palette,
  RefreshCw,
  Search,
  Square,
  Workflow,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const GROUP_BY_OPTIONS: Array<{ value: GroupByMode; label: string }> = [
  { value: 'none', label: '不聚合' },
  { value: 'group', label: '按项目分组' },
  { value: 'mode', label: '按模式' },
  { value: 'status', label: '按审阅状态' },
  { value: 'date', label: '按日期' },
];

export function Topbar({
  overview,
  onRefresh,
}: {
  overview?: OverviewResponse;
  onRefresh: () => void;
}) {
  const view = useUiStore((s) => s.view);
  const layoutMode = useUiStore((s) => s.layoutMode);
  const groupBy = useUiStore((s) => s.groupBy);
  const search = useUiStore((s) => s.search);
  const setLayoutMode = useUiStore((s) => s.setLayoutMode);
  const setGroupBy = useUiStore((s) => s.setGroupBy);
  const setSearch = useUiStore((s) => s.setSearch);
  const setMobileSidebarOpen = useUiStore((s) => s.setMobileSidebarOpen);
  const openDesignDrawer = useUiStore((s) => s.openDesignDrawer);
  const gridDensity = usePrefsStore((s) => s.gridDensity);
  const setPref = usePrefsStore((s) => s.setPref);

  const [inputValue, setInputValue] = useState(search);
  const [mobileSearchOpen, setMobileSearchOpen] = useState(false);
  const mobileSearchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setInputValue(search);
  }, [search]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (inputValue !== search) {
        setSearch(inputValue);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [inputValue, search, setSearch]);

  useEffect(() => {
    if (mobileSearchOpen) {
      mobileSearchRef.current?.focus();
    }
  }, [mobileSearchOpen]);

  const isGroupView = view.startsWith('group:');
  const isStyleAtlas = view === 'style-atlas';
  const isProductWorkspace = view === 'product-workspace';
  const isDedicatedView = isStyleAtlas || isProductWorkspace;
  const activeGroupName = isGroupView ? view.slice(6) : '';
  const groupCount = activeGroupName ? (overview?.stats?.by_group?.[activeGroupName] ?? 0) : 0;
  const isCanvasMode = layoutMode === 'canvas';

  return (
    <header className="flex flex-none flex-col border-b border-[var(--border)] bg-[var(--bg)]/92 backdrop-blur-md">
      <div className="flex items-center justify-between gap-2 px-3 py-2.5 sm:px-5">
        <div className="flex min-w-0 items-center gap-2 sm:flex-1">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="打开侧边栏"
            className="flex h-9 w-9 flex-none cursor-pointer items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] shadow-[var(--shadow-sm)] hover:border-[var(--border-strong)] md:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          {isStyleAtlas ? (
            <div className="flex min-w-0 items-center gap-2">
              <Compass className="h-4 w-4 flex-none text-[var(--accent)]" />
              <h1 className="m-0 truncate text-[14px] font-semibold tracking-tight text-[var(--text)]">
                美学图谱
              </h1>
            </div>
          ) : isProductWorkspace ? (
            <div className="flex min-w-0 items-center gap-2">
              <Boxes className="h-4 w-4 flex-none text-[var(--accent)]" />
              <h1 className="m-0 truncate text-[14px] font-semibold tracking-tight text-[var(--text)]">
                产品工作台
              </h1>
            </div>
          ) : (
            <>
              <h1 className="sr-only">genimages Visual Studio</h1>
              {/* Desktop search input */}
              <div className="relative hidden w-full max-w-[380px] sm:block">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder="搜索标题、提示词、标签 (如 element:wax-seal / scene:wedding)…"
                  className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--panel)] py-2 pr-8 pl-8.5 text-[13px] text-[var(--text)] shadow-[var(--shadow-sm)] transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                {inputValue && (
                  <button
                    type="button"
                    onClick={() => {
                      setInputValue('');
                      setSearch('');
                    }}
                    aria-label="清空搜索"
                    className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {/* Mobile search toggle icon */}
              <button
                type="button"
                onClick={() => setMobileSearchOpen((v) => !v)}
                aria-label="搜索"
                title="搜索"
                className={`flex h-9 w-9 flex-none cursor-pointer items-center justify-center rounded-[10px] border transition-colors sm:hidden ${
                  mobileSearchOpen || inputValue
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] shadow-[var(--shadow-sm)]'
                }`}
              >
                <Search className="h-4 w-4" />
              </button>
            </>
          )}
        </div>

        <div className="flex flex-none items-center gap-1.5 sm:gap-2">
          {!isDedicatedView && (
            <div className="inline-flex flex-none rounded-[11px] bg-[var(--panel-3)] p-1">
              <button
                type="button"
                onClick={() => setLayoutMode('grid')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors sm:px-2.5 ${
                  !isCanvasMode
                    ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <LayoutGrid className={`h-3.5 w-3.5 ${!isCanvasMode ? 'text-[var(--accent)]' : ''}`} />
                <span>网格</span>
              </button>
              <button
                type="button"
                onClick={() => setLayoutMode('canvas')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2 py-1.5 text-xs font-medium whitespace-nowrap transition-colors sm:px-2.5 ${
                  isCanvasMode
                    ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Workflow className={`h-3.5 w-3.5 ${isCanvasMode ? 'text-[var(--accent)]' : ''}`} />
                <span className="hidden sm:inline">无限画布</span>
                <span className="sm:hidden">画布</span>
              </button>
            </div>
          )}

          {!isCanvasMode && !view.startsWith('board:') && !isDedicatedView && (
            <>
              <fieldset
                aria-label="网格缩放密度"
                className="m-0 inline-flex flex-none items-center rounded-[10px] border border-[var(--border)] bg-[var(--panel)] p-0.5 shadow-[var(--shadow-sm)]"
              >
                {(
                  [
                    ['compact', '紧凑', Grid3x3],
                    ['standard', '标准', Grid2x2],
                    ['large', '大图', Square],
                  ] as Array<[GridDensity, string, typeof Grid3x3]>
                ).map(([val, label, Icon]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setPref('gridDensity', val)}
                    title={`${label}视图`}
                    aria-label={`${label}视图`}
                    aria-pressed={gridDensity === val}
                    className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-[7px] transition-colors ${
                      gridDensity === val
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </fieldset>
              <label className="hidden flex-none items-center gap-1.5 text-xs text-[var(--muted)] md:inline-flex">
                <span>聚合</span>
                <select
                  aria-label="聚合维度"
                  value={groupBy}
                  onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
                  className="cursor-pointer rounded-[10px] border border-[var(--border)] bg-[var(--panel)] px-2.5 py-[7px] text-[12px] text-[var(--text-2)] shadow-[var(--shadow-sm)] focus:border-[var(--accent)] focus:outline-none"
                >
                  {GROUP_BY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          {isGroupView && activeGroupName && (
            <Button
              variant="ghost"
              onClick={() => openDesignDrawer(activeGroupName)}
              title={`打开「${activeGroupName}」设计规范`}
              className="px-2.5 text-xs"
            >
              <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="hidden sm:inline">设计规范</span>
            </Button>
          )}

          {isGroupView && groupCount > 0 && (
            <LinkButton
              variant="ghost"
              href={groupZipUrl(activeGroupName)}
              download
              title="下载整组 ZIP"
              className="px-2.5 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">下载整组 ZIP</span>
            </LinkButton>
          )}

          <Button variant="ghost" onClick={onRefresh} title="刷新" className="px-2.5 text-xs">
            <RefreshCw className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">刷新</span>
          </Button>
        </div>
      </div>

      {/* Expandable full-width mobile search bar */}
      {!isDedicatedView && (mobileSearchOpen || Boolean(inputValue)) && (
        <div className="border-t border-[var(--border)] px-3 py-2 sm:hidden">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
            <input
              ref={mobileSearchRef}
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.currentTarget.blur();
                  if (!inputValue) setMobileSearchOpen(false);
                }
              }}
              placeholder="搜索标题、标签 (如 element:wax-seal)…"
              className="w-full rounded-[10px] border border-[var(--border)] bg-[var(--panel)] py-2 pr-8 pl-8.5 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setInputValue('');
                setSearch('');
                setMobileSearchOpen(false);
              }}
              aria-label="关闭搜索"
              className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded p-0.5 text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
