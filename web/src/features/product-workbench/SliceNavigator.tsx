import type { ProductProjectSnapshot, ScreenNode } from '@/shared/api/types';
import { BookOpen, GitBranch, MessageSquareDot, Plus } from 'lucide-react';
import { useMemo } from 'react';
import type { StudioMode } from './sliceTypes';

export interface SliceNavigatorProps {
  project: ProductProjectSnapshot;
  mode: StudioMode;
  onSelectMode: (mode: StudioMode) => void;
  onAddScreen: () => void;
}

interface SliceDots {
  hasPin: boolean;
  hasBreadboard: boolean;
  hasComp: boolean;
  hasProto: boolean;
}

function computeSliceDots(project: ProductProjectSnapshot, node: ScreenNode): SliceDots {
  const hasPin = (project.concept?.moodboard?.length ?? 0) > 0;
  const blocks = node.wireframe_blocks?.length ? node.wireframe_blocks : (node.wireframe ?? []);
  const hasBreadboard =
    blocks.length > 0 || Boolean(node.wireframe_authored) || Boolean(node.representation_flags?.wireframe);
  const hasComp =
    Boolean(node.representation_flags?.visual_comp) ||
    (node.slots ?? []).some((s) => Boolean(s.active_revision?.file_url || s.active_revision?.thumb_url));
  const hasProto = Boolean(node.has_prototype || node.prototype_html?.trim());
  return { hasPin, hasBreadboard, hasComp, hasProto };
}

function computeOpenDecisionCount(project: ProductProjectSnapshot): number {
  const openFeedbacks =
    project.feedbacks?.filter((f) => !['resolved', 'verified', 'wontfix'].includes(f.status)).length ?? 0;
  const openThreads = project.collab?.threads?.filter((t) => t.status === 'open').length ?? 0;
  const pendingProposals = project.collab?.proposals?.filter((p) => p.status === 'pending').length ?? 0;
  return openFeedbacks + openThreads + pendingProposals;
}

export function SliceNavigator({ project, mode, onSelectMode, onAddScreen }: SliceNavigatorProps) {
  const nodes = project.flow?.nodes ?? [];
  const edgesCount = project.flow?.edges?.length ?? 0;
  const openCount = computeOpenDecisionCount(project);

  const activeIterId = project.active_iteration_id?.trim() || '';
  const activeIteration = useMemo(
    () =>
      activeIterId
        ? ((project.iterations ?? []).find((it) => it.iteration_id === activeIterId) ?? null)
        : null,
    [activeIterId, project.iterations],
  );
  const activeIterScreenIds = useMemo(() => {
    if (!activeIterId) return new Set<string>();
    const featureIds = new Set(
      (project.feature_space?.features ?? [])
        .filter((f) => f.iteration_id === activeIterId)
        .map((f) => f.feature_id),
    );
    if (featureIds.size === 0) return new Set<string>();
    return new Set(
      nodes
        .filter((n) => (n.implements_features ?? []).some((fid) => featureIds.has(fid)))
        .map((n) => n.screen_id),
    );
  }, [activeIterId, project.feature_space?.features, nodes]);
  const activeIterTooltip = activeIteration ? `属于当前迭代：${activeIteration.title}` : '属于当前迭代';

  const isFlow = mode.kind === 'flow';
  const isFoundations = mode.kind === 'foundations';
  const isDecisions = mode.kind === 'decisions';
  const activeScreenId = mode.kind === 'slice' ? mode.screenId : null;

  return (
    <>
      {/* Mobile compact slice bar (< 768px, wraps cleanly without viewport clipping) */}
      <nav
        aria-label="切片导航"
        className="flex flex-none flex-wrap items-center gap-1 border-b border-[var(--border)] bg-[var(--panel-2)]/90 px-2 py-1.5 md:hidden"
      >
        <select
          aria-label="切换垂直切片"
          value={isFlow ? '__flow__' : activeScreenId ? `slice:${activeScreenId}` : '__foundations__'}
          onChange={(e) => {
            const v = e.target.value;
            if (v === '__flow__') onSelectMode({ kind: 'flow' });
            else if (v.startsWith('slice:')) onSelectMode({ kind: 'slice', screenId: v.slice(6) });
          }}
          className="h-7 min-h-7 min-w-[140px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-[11.5px] font-medium text-[var(--text)] outline-none focus:border-[var(--accent)]"
        >
          <option value="__flow__">
            全产品流图 ({nodes.length}·{edgesCount})
          </option>
          {nodes.map((node, idx) => (
            <option key={node.screen_id} value={`slice:${node.screen_id}`}>
              {String(idx + 1).padStart(2, '0')} {node.title}
              {activeIterScreenIds.has(node.screen_id) ? ' · 当前迭代' : ''}
            </option>
          ))}
        </select>

        <button
          type="button"
          onClick={onAddScreen}
          aria-label="新增页面切片"
          className="inline-flex h-7 min-h-7 w-7 min-w-7 flex-none cursor-pointer items-center justify-center rounded-lg border border-dashed border-[var(--border-strong)] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={() => onSelectMode({ kind: 'foundations' })}
          className={`inline-flex h-7 min-h-7 flex-none cursor-pointer items-center gap-1 rounded-lg border px-1.5 text-[11px] font-medium transition-colors ${
            isFoundations
              ? 'border-[var(--border-strong)] bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
              : 'border-transparent text-[var(--text-2)] hover:bg-[var(--panel)]/70'
          }`}
        >
          <BookOpen className="h-3 w-3 text-[var(--muted)]" />
          底座
        </button>

        <button
          type="button"
          onClick={() => onSelectMode({ kind: 'decisions' })}
          className={`inline-flex h-7 min-h-7 flex-none cursor-pointer items-center gap-1 rounded-lg border px-1.5 text-[11px] font-medium transition-colors ${
            isDecisions
              ? 'border-[var(--border-strong)] bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
              : 'border-transparent text-[var(--text-2)] hover:bg-[var(--panel)]/70'
          }`}
        >
          <MessageSquareDot className="h-3 w-3 text-[var(--muted)]" />
          决策
          {openCount > 0 && (
            <span className="rounded-full bg-[var(--accent-soft)] px-1.5 font-mono text-[9.5px] font-semibold text-[var(--accent)] tabular-nums">
              {openCount}
            </span>
          )}
        </button>
      </nav>

      {/* Desktop 224px architectural sidebar (>= 768px) */}
      <aside
        aria-label="切片与底座导航"
        className="hidden w-[224px] flex-none flex-col border-r border-[var(--border)] bg-[var(--panel-2)]/75 select-none md:flex"
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-2.5 py-3">
          {/* Section 1: Vertical Slices */}
          <div className="mb-1.5 flex items-center justify-between px-2">
            <span className="font-mono text-[10px] font-semibold tracking-[0.08em] text-[var(--muted)] uppercase">
              垂直切片 SLICES
            </span>
            <button
              type="button"
              onClick={onAddScreen}
              title="新增页面切片"
              aria-label="新增页面切片"
              className="inline-flex h-7 min-h-7 w-7 min-w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => onSelectMode({ kind: 'flow' })}
            className={`group mb-1 flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors ${
              isFlow
                ? 'bg-[var(--panel)] font-semibold text-[var(--text)] shadow-[var(--shadow-sm)] ring-1 ring-[var(--border-strong)]/80'
                : 'text-[var(--text-2)] hover:bg-[var(--panel)]/65 hover:text-[var(--text)]'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <GitBranch
                className={`h-3.5 w-3.5 flex-none ${isFlow ? 'text-[var(--accent)]' : 'text-[var(--muted)]'}`}
              />
              <span className="truncate">全产品流图</span>
            </span>
            <span className="flex-none font-mono text-[10px] text-[var(--muted)] tabular-nums">
              {nodes.length}·{edgesCount}
            </span>
          </button>

          <div className="mt-0.5 flex flex-col gap-0.5">
            {nodes.map((node, idx) => {
              const active = activeScreenId === node.screen_id;
              const inActiveIter = activeIterScreenIds.has(node.screen_id);
              const dots = computeSliceDots(project, node);
              const num = String(idx + 1).padStart(2, '0');
              return (
                <button
                  key={node.screen_id}
                  type="button"
                  onClick={() => onSelectMode({ kind: 'slice', screenId: node.screen_id })}
                  title={`${num} ${node.title} (${node.route})${inActiveIter ? ` · ${activeIterTooltip}` : ''}`}
                  className={`group relative flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                    active
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)] ring-1 ring-[var(--accent-border)]'
                      : inActiveIter
                        ? 'bg-[var(--accent-soft)]/35 text-[var(--text)] hover:bg-[var(--accent-soft)]/55'
                        : 'text-[var(--text-2)] hover:bg-[var(--panel)]/65 hover:text-[var(--text)]'
                  }`}
                >
                  {inActiveIter && (
                    <span
                      title={activeIterTooltip}
                      aria-label="属于当前迭代"
                      className="absolute top-1.5 bottom-1.5 left-0.5 w-[2.5px] rounded-full bg-[var(--accent)]"
                    />
                  )}
                  <span
                    className={`w-4 flex-none font-mono text-[10px] tabular-nums ${
                      active || inActiveIter ? 'font-semibold text-[var(--accent)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    {num}
                  </span>
                  <span
                    className={`min-w-0 flex-1 truncate text-[12.5px] ${
                      active ? 'font-semibold text-[var(--text)]' : 'font-medium'
                    }`}
                  >
                    {node.title}
                  </span>
                  {/* 4 tiny 6px semantic dots: Pin / Breadboard / 4K / LiveProto */}
                  <span className="flex flex-none items-center gap-[3px]" aria-label="产物就绪状态">
                    <span
                      title={dots.hasPin ? '灵感切片已就绪' : '缺少灵感切片'}
                      className={`h-1.5 w-1.5 rounded-full ${
                        dots.hasPin ? 'bg-[#0ea5e9]' : 'bg-[var(--border-strong)]/45'
                      }`}
                    />
                    <span
                      title={dots.hasBreadboard ? '面包板逻辑已就绪' : '缺少面包板'}
                      className={`h-1.5 w-1.5 rounded-full ${
                        dots.hasBreadboard ? 'bg-[var(--warning)]' : 'bg-[var(--border-strong)]/45'
                      }`}
                    />
                    <span
                      title={dots.hasComp ? '4K 视觉基准已就绪' : '缺少 4K 基准'}
                      className={`h-1.5 w-1.5 rounded-full ${
                        dots.hasComp ? 'bg-[var(--accent)]' : 'bg-[var(--border-strong)]/45'
                      }`}
                    />
                    <span
                      title={dots.hasProto ? '可交互活原型已就绪' : '缺少活原型'}
                      className={`h-1.5 w-1.5 rounded-full ${
                        dots.hasProto ? 'bg-[var(--success)]' : 'bg-[var(--border-strong)]/45'
                      }`}
                    />
                  </span>
                </button>
              );
            })}

            {nodes.length === 0 && (
              <button
                type="button"
                onClick={onAddScreen}
                className="mt-1 flex items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--border-strong)] py-3 text-[11.5px] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <Plus className="h-3.5 w-3.5" />
                创建第一个页面切片
              </button>
            )}
          </div>

          {/* Legend micro-footer for semantic dots */}
          <div className="mt-3 flex items-center justify-between border-t border-[var(--border)]/70 px-2 pt-2 font-mono text-[9px] text-[var(--muted)]">
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[#0ea5e9]" />
              灵感
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--warning)]" />
              逻辑
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--accent)]" />
              4K
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-[var(--success)]" />
              原型
            </span>
          </div>
        </div>

        {/* Section 2: Foundations */}
        <div className="flex-none border-t border-[var(--border)] px-2.5 py-3">
          <div className="mb-1.5 px-2 font-mono text-[10px] font-semibold tracking-[0.08em] text-[var(--muted)] uppercase">
            底座 FOUNDATIONS
          </div>
          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => onSelectMode({ kind: 'foundations' })}
              className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors ${
                isFoundations
                  ? 'bg-[var(--panel)] font-semibold text-[var(--text)] shadow-[var(--shadow-sm)] ring-1 ring-[var(--border-strong)]/80'
                  : 'text-[var(--text-2)] hover:bg-[var(--panel)]/65 hover:text-[var(--text)]'
              }`}
            >
              <BookOpen
                className={`h-3.5 w-3.5 flex-none ${
                  isFoundations ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                }`}
              />
              <span className="truncate">简报与设计系统</span>
            </button>

            <button
              type="button"
              onClick={() => onSelectMode({ kind: 'decisions' })}
              className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-[12.5px] transition-colors ${
                isDecisions
                  ? 'bg-[var(--panel)] font-semibold text-[var(--text)] shadow-[var(--shadow-sm)] ring-1 ring-[var(--border-strong)]/80'
                  : 'text-[var(--text-2)] hover:bg-[var(--panel)]/65 hover:text-[var(--text)]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <MessageSquareDot
                  className={`h-3.5 w-3.5 flex-none ${
                    isDecisions ? 'text-[var(--accent)]' : 'text-[var(--muted)]'
                  }`}
                />
                <span className="truncate">决策与反馈流</span>
              </span>
              {openCount > 0 && (
                <span className="flex-none rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold text-[var(--accent)] tabular-nums">
                  {openCount}
                </span>
              )}
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
