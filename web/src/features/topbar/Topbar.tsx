import { useEffect, useState } from 'react';
import { Download, LayoutGrid, Menu, RefreshCw, Search, Workflow, X } from 'lucide-react';
import { groupZipUrl } from '@/shared/api/client';
import type { GroupByMode, OverviewResponse } from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';
import { Button, LinkButton } from '@/shared/ui/Button';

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

  const [inputValue, setInputValue] = useState(search);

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

  const isGroupView = view.startsWith('group:');
  const activeGroupName = isGroupView ? view.slice(6) : '';
  const groupCount = activeGroupName ? overview?.stats?.by_group?.[activeGroupName] ?? 0 : 0;
  const isCanvasMode = layoutMode === 'canvas';

  return (
    <header className="flex flex-none flex-wrap items-center justify-between gap-2.5 border-b border-[var(--border)] bg-[var(--panel)] px-4 py-2.5">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(true)}
          aria-label="打开侧边栏"
          className="flex h-8 w-8 flex-none cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel-2)] text-[var(--text)] hover:border-slate-500 md:hidden"
        >
          <Menu className="h-4 w-4" />
        </button>

        <div className="relative w-full max-w-[360px]">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="text"
            value={inputValue}
            onChange={(e) => setInputValue(e.target.value)}
            placeholder="搜索标题、提示词、标签、Run ID..."
            className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] py-1.5 pr-7 pl-8 text-[13px] text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
          />
          {inputValue && (
            <button
              type="button"
              onClick={() => {
                setInputValue('');
                setSearch('');
              }}
              aria-label="清空搜索"
              className="absolute top-1/2 right-2 -translate-y-1/2 cursor-pointer text-[var(--muted)] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg)] p-0.5">
          <button
            type="button"
            onClick={() => setLayoutMode('grid')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              !isCanvasMode
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            <span>网格</span>
          </button>
          <button
            type="button"
            onClick={() => setLayoutMode('canvas')}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
              isCanvasMode
                ? 'bg-[var(--accent)] text-white'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Workflow className="h-3.5 w-3.5" />
            <span>无限画布</span>
          </button>
        </div>

        {!isCanvasMode && !view.startsWith('board:') && (
          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)]">
            <span className="hidden sm:inline">聚合</span>
            <select
              value={groupBy}
              onChange={(e) => setGroupBy(e.target.value as GroupByMode)}
              className="cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5 text-xs text-[var(--text)] focus:border-[var(--accent)] focus:outline-none"
            >
              {GROUP_BY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        )}

        {isGroupView && groupCount > 0 && (
          <LinkButton
            variant="ghost"
            href={groupZipUrl(activeGroupName)}
            download
            className="text-xs"
          >
            <Download className="h-3.5 w-3.5" />
            <span>下载整组 ZIP</span>
          </LinkButton>
        )}

        <Button variant="ghost" onClick={onRefresh} className="text-xs">
          <RefreshCw className="h-3.5 w-3.5" />
          <span>刷新</span>
        </Button>
      </div>
    </header>
  );
}
