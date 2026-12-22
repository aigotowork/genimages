import type { ActiveProductContextInfo } from '@/features/product-workbench/ProductWorkbenchShell';
import { copyToClipboard, groupZipUrl } from '@/shared/api/client';
import type { GroupByMode, OverviewResponse } from '@/shared/api/types';
import { type GridDensity, usePrefsStore } from '@/shared/store/prefsStore';
import { useUiStore } from '@/shared/store/uiStore';
import {
  ArrowLeft,
  Check,
  Compass,
  Download,
  Grid2x2,
  Grid3x3,
  LayoutGrid,
  Link2,
  Menu,
  Palette,
  RefreshCw,
  Search,
  Sparkles,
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

export interface TopbarProps {
  overview?: OverviewResponse;
  onRefresh: () => void;
  activeProduct?: ActiveProductContextInfo;
  onReturnToProduct?: () => void;
}

export function Topbar({ overview, onRefresh, activeProduct, onReturnToProduct }: TopbarProps) {
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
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
  const [linkCopied, setLinkCopied] = useState(false);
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
  const activeGroupName = isGroupView ? view.slice(6) : '';
  const groupCount = activeGroupName ? (overview?.stats?.by_group?.[activeGroupName] ?? 0) : 0;
  const isCanvasMode = !isStyleAtlas && layoutMode === 'canvas';
  const isGridMode = !isStyleAtlas && layoutMode === 'grid';

  const productVisualGroup = activeProduct?.visualGroup?.trim() || '';
  const productLabel = activeProduct?.title || activeProduct?.id || productVisualGroup;
  const isScopedToProduct = Boolean(productVisualGroup) && view === `group:${productVisualGroup}`;

  const handleSelectGrid = () => {
    if (isStyleAtlas) {
      setView(productVisualGroup ? `group:${productVisualGroup}` : 'all');
    }
    setLayoutMode('grid');
  };

  const handleSelectCanvas = () => {
    if (isStyleAtlas && productVisualGroup) {
      setView(`group:${productVisualGroup}`);
    }
    setLayoutMode('canvas');
  };

  const handleSelectStyleAtlas = () => {
    setView('style-atlas');
  };

  return (
    <header className="flex flex-none flex-col border-b border-[var(--border)] bg-[var(--panel)]/90 backdrop-blur-md">
      <div className="flex h-11 items-center justify-between gap-2 px-3">
        <h1 className="sr-only">{isStyleAtlas ? '美学图谱' : 'genimages Visual Studio'}</h1>

        {/* Left: Mobile Menu + Compact Product Context Pill + Search */}
        <div className="flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setMobileSidebarOpen(true)}
            aria-label="打开侧边栏"
            className="flex h-7.5 w-7.5 flex-none cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)] md:hidden"
          >
            <Menu className="h-3.5 w-3.5" />
          </button>

          {productVisualGroup && (
            <div className="inline-flex h-7.5 min-w-0 flex-none items-center gap-1 rounded-lg border border-[var(--accent-border)]/70 bg-[var(--accent-soft)]/45 px-1.5 text-[11px]">
              <Sparkles className="h-3 w-3 flex-none text-[var(--accent)]" />
              <span
                className="hidden max-w-[100px] truncate font-medium text-[var(--text)] xl:inline"
                title={`${productLabel} · ${productVisualGroup}`}
              >
                {productLabel}
              </span>
              <span
                className="hidden max-w-[84px] truncate font-mono text-[10.5px] font-semibold text-[var(--accent)] sm:inline"
                title={`视觉分组：${productVisualGroup}`}
              >
                {productVisualGroup}
              </span>
              <fieldset
                aria-label="产品范围切换"
                className="m-0 inline-flex items-center rounded-md border-0 bg-[var(--panel)]/70 p-0.5"
              >
                <button
                  type="button"
                  onClick={() => setView(`group:${productVisualGroup}`)}
                  aria-pressed={isScopedToProduct}
                  className={`cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                    isScopedToProduct
                      ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  仅看本产品
                </button>
                <button
                  type="button"
                  onClick={() => setView('all')}
                  aria-pressed={view === 'all'}
                  className={`cursor-pointer rounded px-1.5 py-0.5 text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                    view === 'all'
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  全部
                </button>
              </fieldset>
              {onReturnToProduct && (
                <button
                  type="button"
                  onClick={onReturnToProduct}
                  title="返回产品设计工作台"
                  className="inline-flex h-5.5 flex-none cursor-pointer items-center gap-0.5 rounded-md px-1.5 text-[10.5px] font-medium whitespace-nowrap text-[var(--muted)] transition-colors hover:bg-[var(--panel)] hover:text-[var(--text)]"
                >
                  <ArrowLeft className="h-3 w-3" />
                  <span>产品</span>
                </button>
              )}
            </div>
          )}

          {!isStyleAtlas && (
            <>
              {/* Desktop search input */}
              <div className="relative hidden min-w-[140px] max-w-[300px] flex-1 sm:block">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="text"
                  value={inputValue}
                  onChange={(e) => setInputValue(e.target.value)}
                  placeholder="搜索标题、提示词、标签…"
                  className="h-7.5 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] pr-7 pl-7.5 text-[12px] text-[var(--text)] transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                />
                {inputValue && (
                  <button
                    type="button"
                    onClick={() => {
                      setInputValue('');
                      setSearch('');
                    }}
                    aria-label="清空搜索"
                    className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-[var(--muted)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>

              {/* Mobile search toggle icon */}
              <button
                type="button"
                onClick={() => setMobileSearchOpen((v) => !v)}
                aria-label="搜索"
                title="搜索"
                className={`flex h-7.5 w-7.5 flex-none cursor-pointer items-center justify-center rounded-lg border transition-colors sm:hidden ${
                  mobileSearchOpen || inputValue
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-2)]'
                }`}
              >
                <Search className="h-3.5 w-3.5" />
              </button>
            </>
          )}
        </div>

        {/* Right: Unified 3-way Mode Switch + Grid Controls + Group Actions + Refresh */}
        <div className="flex flex-none items-center gap-1.5">
          <div
            role="tablist"
            aria-label="视觉视图模式"
            className="inline-flex h-8 flex-none items-center rounded-lg bg-[var(--panel-3)] p-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={isGridMode}
              onClick={handleSelectGrid}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                isGridMode
                  ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <LayoutGrid className={`h-3.5 w-3.5 ${isGridMode ? 'text-[var(--accent)]' : ''}`} />
              <span>网格</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isCanvasMode}
              onClick={handleSelectCanvas}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                isCanvasMode
                  ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Workflow className={`h-3.5 w-3.5 ${isCanvasMode ? 'text-[var(--accent)]' : ''}`} />
              <span>画布</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isStyleAtlas}
              onClick={handleSelectStyleAtlas}
              className={`inline-flex h-7 cursor-pointer items-center gap-1 rounded-[6px] px-2 text-[11.5px] font-medium whitespace-nowrap transition-colors ${
                isStyleAtlas
                  ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Compass className={`h-3.5 w-3.5 ${isStyleAtlas ? 'text-[var(--accent)]' : ''}`} />
              <span className="hidden sm:inline">美学图谱</span>
              <span className="sm:hidden">图谱</span>
            </button>
          </div>

          {isGridMode && !view.startsWith('board:') && (
            <>
              <fieldset
                aria-label="网格缩放密度"
                className="m-0 hidden h-7.5 flex-none items-center rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5 lg:inline-flex"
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
                    className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-[5px] transition-colors ${
                      gridDensity === val
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </button>
                ))}
              </fieldset>
              <select
                aria-label="聚合维度"
                value={groupBy}
                onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
                className="hidden h-7.5 cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[11.5px] text-[var(--text-2)] outline-none hover:border-[var(--border-strong)] focus:border-[var(--accent)] md:block"
              >
                {GROUP_BY_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </>
          )}

          {isGroupView && activeGroupName && (
            <button
              type="button"
              onClick={() => openDesignDrawer(activeGroupName)}
              title={`打开「${activeGroupName}」设计规范`}
              className="inline-flex h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[11.5px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
            >
              <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="hidden sm:inline">设计规范</span>
            </button>
          )}

          {isGroupView && groupCount > 0 && (
            <a
              href={groupZipUrl(activeGroupName)}
              download
              title="下载整组 ZIP"
              aria-label="下载整组 ZIP"
              className="inline-flex h-7.5 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[11.5px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
            >
              <Download className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">ZIP</span>
            </a>
          )}

          <button
            type="button"
            onClick={() => {
              void copyToClipboard(window.location.href, '已复制当前页面链接');
              setLinkCopied(true);
              window.setTimeout(() => setLinkCopied(false), 1400);
            }}
            title="复制当前页面链接"
            aria-label="复制当前页面链接"
            className="inline-flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            {linkCopied ? (
              <Check className="h-3.5 w-3.5 text-[var(--tone-emerald-text)]" />
            ) : (
              <Link2 className="h-3.5 w-3.5" />
            )}
          </button>

          <button
            type="button"
            onClick={onRefresh}
            title="刷新"
            aria-label="刷新"
            className="inline-flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Expandable full-width mobile search bar */}
      {!isStyleAtlas && (mobileSearchOpen || Boolean(inputValue)) && (
        <div className="border-t border-[var(--border)] px-3 py-2 sm:hidden">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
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
              className="h-8 w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] pr-8 pl-8 text-[12.5px] text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setInputValue('');
                setSearch('');
                setMobileSearchOpen(false);
              }}
              aria-label="关闭搜索"
              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </header>
  );
}
