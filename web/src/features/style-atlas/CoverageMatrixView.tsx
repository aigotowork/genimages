import { copyToClipboard } from '@/shared/api/client';
import { useCatalogGapsQuery } from '@/shared/api/queries';
import { Button } from '@/shared/ui/Button';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  Filter,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { useMemo, useState } from 'react';

interface CoverageMatrixViewProps {
  onSelectFamily?: (familyName: string) => void;
}

const ACTION_TYPE_LABELS: Record<string, { label: string; className: string }> = {
  specimen: {
    label: '补标本',
    className: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  },
  scene: {
    label: '补场景',
    className: 'border-[var(--tone-blue-border)] bg-[var(--tone-blue-bg)] text-[var(--tone-blue-text)]',
  },
  review: {
    label: '待审阅',
    className: 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]',
  },
};

function cellHeatClass(count: number, isHighlighted: boolean): string {
  const ring = isHighlighted ? 'ring-1 ring-inset ring-[var(--accent)]' : '';
  if (count <= 0) {
    return `bg-transparent text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--text)] ${ring}`;
  }
  if (count === 1) {
    return `bg-[var(--tone-emerald-bg)]/55 text-[var(--tone-emerald-text)] hover:bg-[var(--tone-emerald-bg)] ${ring}`;
  }
  if (count === 2) {
    return `bg-[var(--tone-emerald-bg)] font-semibold text-[var(--tone-emerald-text)] hover:brightness-95 ${ring}`;
  }
  return `bg-[var(--accent-soft)] font-bold text-[var(--accent)] hover:brightness-95 ${ring}`;
}

export function CoverageMatrixView({ onSelectFamily }: CoverageMatrixViewProps) {
  const gapsQuery = useCatalogGapsQuery(true);
  const [onlyMissingSpecimen, setOnlyMissingSpecimen] = useState(false);
  const [selectedScene, setSelectedScene] = useState<string | null>(null);
  const [actionsExpanded, setActionsExpanded] = useState(true);
  const [copiedActionKey, setCopiedActionKey] = useState<string | null>(null);

  const handleCopyAction = (key: string, command: string) => {
    void copyToClipboard(command, '已复制补齐命令');
    setCopiedActionKey(key);
    window.setTimeout(() => {
      setCopiedActionKey((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const data = gapsQuery.data;

  const filteredRows = useMemo(() => {
    const rows = data?.matrix ?? [];
    if (!onlyMissingSpecimen) return rows;
    return rows.filter((row) => !row.has_specimen);
  }, [data?.matrix, onlyMissingSpecimen]);

  if (gapsQuery.isError) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-6 py-12 text-center">
        <p className="m-0 text-[13px] font-medium text-[var(--danger)]">
          加载覆盖矩阵失败：{gapsQuery.error instanceof Error ? gapsQuery.error.message : '未知错误'}
        </p>
        <Button variant="ghost" onClick={() => void gapsQuery.refetch()}>
          重试
        </Button>
      </div>
    );
  }

  if (gapsQuery.isLoading || !data) {
    return (
      <div className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {['kpi-1', 'kpi-2', 'kpi-3'].map((id) => (
            <div
              key={id}
              className="h-24 animate-pulse rounded-[14px] border border-[var(--border)] bg-[var(--panel-2)]"
            />
          ))}
        </div>
        <div className="h-72 animate-pulse rounded-[14px] border border-[var(--border)] bg-[var(--panel-2)]" />
      </div>
    );
  }

  const { summary, scenes, recommended_actions: actions } = data;
  const coveragePct =
    summary.total_families > 0
      ? Math.round((summary.families_with_specimen / summary.total_families) * 100)
      : 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Compact KPI Strip */}
      <section aria-label="图谱覆盖率概览" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="flex flex-col justify-between gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--panel)] p-3.5 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-[var(--muted)]">风格家族标本覆盖率</span>
            <span className="rounded-full border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--tone-emerald-text)] tabular-nums">
              {coveragePct}%
            </span>
          </div>
          <div className="flex items-baseline gap-1.5 tabular-nums">
            <span className="text-[22px] font-bold tracking-tight text-[var(--text)]">
              {summary.families_with_specimen}
            </span>
            <span className="text-[13px] text-[var(--muted)]">/ {summary.total_families} 个家族</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[var(--panel-3)]">
            <div
              className="h-full rounded-full bg-[var(--tone-emerald-text)] transition-all"
              style={{ width: `${coveragePct}%` }}
            />
          </div>
        </div>

        <button
          type="button"
          onClick={() => setOnlyMissingSpecimen((v) => !v)}
          aria-pressed={onlyMissingSpecimen}
          className={`flex cursor-pointer flex-col justify-between gap-2 rounded-[14px] border p-3.5 text-left shadow-[var(--shadow-sm)] transition-colors ${
            onlyMissingSpecimen
              ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/40'
              : 'border-[var(--border)] bg-[var(--panel)] hover:border-[var(--border-strong)]'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-[var(--muted)]">空缺标本家族数</span>
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${
                summary.families_without_specimen_count > 0
                  ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                  : 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
              }`}
            >
              {summary.families_without_specimen_count > 0 ? (
                <>
                  <AlertCircle className="h-3 w-3" />
                  待补齐
                </>
              ) : (
                <>
                  <CheckCircle2 className="h-3 w-3" />
                  已全覆盖
                </>
              )}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-[22px] font-bold tracking-tight text-[var(--text)]">
              {summary.families_without_specimen_count}
            </span>
            <span className="text-[11px] text-[var(--muted)]">
              {onlyMissingSpecimen ? '已筛选缺标本家族' : '点击筛选缺标本家族'}
            </span>
          </div>
        </button>

        <div className="flex flex-col justify-between gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--panel)] p-3.5 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11.5px] font-medium text-[var(--muted)]">待 Agent 视觉审阅产物</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)] tabular-nums">
              <Sparkles className="h-3 w-3 text-[var(--accent)]" />
              {summary.total_worlds} worlds
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2 tabular-nums">
            <span className="text-[22px] font-bold tracking-tight text-[var(--text)]">
              {summary.pending_review_artifacts}
            </span>
            <span className="text-[11px] text-[var(--muted)]">auto-pixel 待复核</span>
          </div>
        </div>
      </section>

      {/* Recommended Actions Strip */}
      {actions.length > 0 && (
        <section
          aria-label="推荐补齐动作"
          className="overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--panel-2)] px-3.5 py-2">
            <div className="flex items-center gap-2">
              <Terminal className="h-3.5 w-3.5 text-[var(--accent)]" />
              <h3 className="m-0 text-[12.5px] font-semibold text-[var(--text)]">推荐补齐动作</h3>
              <span className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)] tabular-nums">
                {actions.length}
              </span>
            </div>
            <Button
              variant="mini"
              onClick={() => setActionsExpanded((v) => !v)}
              aria-expanded={actionsExpanded}
              className="min-h-7"
            >
              {actionsExpanded ? (
                <>
                  收起
                  <ChevronUp className="h-3 w-3" />
                </>
              ) : (
                <>
                  展开
                  <ChevronDown className="h-3 w-3" />
                </>
              )}
            </Button>
          </div>

          {actionsExpanded && (
            <ul className="m-0 flex list-none flex-col divide-y divide-[var(--border)] p-0">
              {actions.map((action, idx) => {
                const badge = ACTION_TYPE_LABELS[action.type] ?? {
                  label: action.type,
                  className: 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)]',
                };
                const actionKey = `${action.type}-${action.family_id ?? ''}-${action.scene ?? ''}-${idx}`;
                const isCopied = copiedActionKey === actionKey;
                return (
                  <li
                    key={actionKey}
                    className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-[12px]"
                  >
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <span
                        className={`flex-none rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${badge.className}`}
                      >
                        {badge.label}
                      </span>
                      <span className="text-[var(--text-2)]">{action.reason}</span>
                      <code className="max-w-full truncate rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--muted)]">
                        {action.command}
                      </code>
                    </div>
                    <Button
                      variant={isCopied ? 'mini-accent' : 'mini'}
                      onClick={() => handleCopyAction(actionKey, action.command)}
                      className="min-h-7 flex-none"
                      title={`复制命令：${action.command}`}
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3" />
                          已复制
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          复制命令
                        </>
                      )}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* Family × Scene Coverage Matrix */}
      <section aria-label="风格家族与场景覆盖矩阵" className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h3 className="m-0 text-[14px] font-semibold tracking-tight text-[var(--text)]">
              家族 × 场景覆盖矩阵
            </h3>
            <span className="text-[11.5px] text-[var(--muted)] tabular-nums">
              显示 {filteredRows.length} / {data.matrix.length} 个家族 · 点击单元格复制探索命令
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {selectedScene && (
              <Button
                variant="mini"
                onClick={() => setSelectedScene(null)}
                className="min-h-7"
                title="取消高亮场景列"
              >
                场景：{selectedScene} ×
              </Button>
            )}
            <button
              type="button"
              onClick={() => setOnlyMissingSpecimen((v) => !v)}
              aria-pressed={onlyMissingSpecimen}
              className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[9px] border px-2.5 text-[12px] font-medium transition-colors ${
                onlyMissingSpecimen
                  ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                  : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
              }`}
            >
              <Filter className="h-3.5 w-3.5" />
              仅看缺标本家族
            </button>
          </div>
        </div>

        {filteredRows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-[14px] border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)] px-6 py-12 text-center">
            <CheckCircle2 className="h-7 w-7 text-[var(--tone-emerald-text)]" />
            <p className="m-0 text-[13.5px] font-semibold text-[var(--text)]">
              {onlyMissingSpecimen ? '所有风格家族均已配备视觉标本' : '暂无矩阵数据'}
            </p>
            {onlyMissingSpecimen && (
              <Button variant="ghost" onClick={() => setOnlyMissingSpecimen(false)}>
                查看全部家族
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-[14px] border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]">
            <table className="w-full border-collapse text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border)] bg-[var(--panel-2)]">
                  <th
                    scope="col"
                    className="sticky left-0 z-20 min-w-[200px] border-r border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)]"
                  >
                    风格家族
                  </th>
                  <th
                    scope="col"
                    className="w-16 border-r border-[var(--border)] px-2.5 py-2 text-center text-[11px] font-semibold text-[var(--muted)]"
                  >
                    总计
                  </th>
                  {scenes.map((scene) => {
                    const isSelected = selectedScene === scene;
                    return (
                      <th
                        key={scene}
                        scope="col"
                        className={`min-w-[84px] border-r border-[var(--border)] px-1.5 py-1.5 text-center last:border-r-0 ${
                          isSelected ? 'bg-[var(--accent-soft)]' : ''
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedScene((prev) => (prev === scene ? null : scene));
                            void copyToClipboard(
                              `genimages catalog roll --mode ${scene}`,
                              `已复制场景 ${scene} 探索命令`,
                            );
                          }}
                          title={`点击高亮「${scene}」并复制探索命令`}
                          className={`inline-flex min-h-7 w-full cursor-pointer items-center justify-center rounded-md px-1.5 font-mono text-[11px] font-semibold transition-colors ${
                            isSelected
                              ? 'text-[var(--accent)]'
                              : 'text-[var(--text-2)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'
                          }`}
                        >
                          {scene}
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {filteredRows.map((row) => (
                  <tr key={row.family_id} className="group transition-colors hover:bg-[var(--panel-2)]/50">
                    <th
                      scope="row"
                      className="sticky left-0 z-10 border-r border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 font-normal group-hover:bg-[var(--panel-2)]"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-2 w-2 flex-none rounded-full ${
                            row.has_specimen ? 'bg-[var(--tone-emerald-text)]' : 'bg-[var(--tone-amber-text)]'
                          }`}
                          title={row.has_specimen ? '已有视觉标本' : '缺少视觉标本'}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (onSelectFamily) {
                              onSelectFamily(row.family_name);
                            } else {
                              void copyToClipboard(row.family_id, `已复制家族 ID: ${row.family_id}`);
                            }
                          }}
                          title={
                            onSelectFamily
                              ? `在风格家族树中查看「${row.family_name}」`
                              : `复制家族 ID: ${row.family_id}`
                          }
                          className="inline-flex min-h-7 min-w-0 cursor-pointer items-center gap-1.5 rounded px-1 text-left transition-colors hover:bg-[var(--panel-3)]"
                        >
                          <span className="truncate font-medium text-[var(--text)]">{row.family_name}</span>
                          {row.lineage && (
                            <span className="flex-none rounded border border-[var(--border)] bg-[var(--panel-2)] px-1 py-0.5 font-mono text-[9.5px] text-[var(--muted)]">
                              {row.lineage}
                            </span>
                          )}
                        </button>
                      </div>
                    </th>

                    <td className="border-r border-[var(--border)] px-2.5 py-1.5 text-center font-mono text-[11.5px] text-[var(--text-2)] tabular-nums">
                      {row.world_count}
                    </td>

                    {scenes.map((scene) => {
                      const cell = row.cells[scene];
                      const count = cell?.count ?? 0;
                      const isHighlighted = selectedScene === scene;
                      const cmd = `genimages catalog explore --family ${row.family_id} --scene ${scene}`;
                      return (
                        <td
                          key={scene}
                          className="border-r border-[var(--border)] p-1 text-center last:border-r-0"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              void copyToClipboard(cmd, `已复制 ${row.family_name} × ${scene} 探索命令`)
                            }
                            aria-label={`${row.family_name} 在 ${scene} 场景有 ${count} 个视觉世界，点击复制探索命令`}
                            title={
                              count > 0
                                ? `${row.family_name} × ${scene}: ${count} 个 (${cell.world_ids.join(', ')}) · 点击复制探索命令`
                                : `${row.family_name} × ${scene}: 暂无覆盖 · 点击复制补齐命令`
                            }
                            className={`inline-flex min-h-7 w-full cursor-pointer items-center justify-center rounded-md font-mono text-[11.5px] tabular-nums transition-colors ${cellHeatClass(count, isHighlighted)}`}
                          >
                            {count > 0 ? count : '—'}
                          </button>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
