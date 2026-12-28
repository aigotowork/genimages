import { useWalkthroughOverviewQuery } from '@/shared/api/queries';
import { buildWalkthroughPath } from '@/shared/routing/routes';
import { LinkButton } from '@/shared/ui/Button';
import { AlertTriangle, CheckCircle2, ExternalLink, Loader2, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';

export function WalkthroughWorkbenchView() {
  const { data, isLoading, isError, error } = useWalkthroughOverviewQuery(true);
  const projects = data?.projects ?? [];
  const { projectId } = useParams<{ projectId?: string }>();
  const navigate = useNavigate();

  const active = projects.find((p) => p.project_id === projectId) ?? projects[0] ?? null;
  const latestProbe = active?.latest_probe ?? null;
  const stress = latestProbe?.stress_summary;
  const advisoryGroups = latestProbe?.advisory_groups ?? [];
  const stressViolations =
    (stress?.long_text_overflows ?? 0) +
    (stress?.large_list_overflows ?? 0) +
    (stress?.reduced_motion_violations ?? 0);

  const probeCount = active?.probes.length ?? 0;
  const coverageGaps = Array.from(
    new Set([...(active?.coverage_gaps ?? []), ...(latestProbe?.coverage_gaps ?? [])]),
  );
  const hasCoverageGaps = coverageGaps.length > 0;
  const totalHardDefects = active?.total_hard_defects ?? 0;

  const statusKind: 'unprobed' | 'failed' | 'incomplete' | 'passed' =
    probeCount === 0
      ? 'unprobed'
      : totalHardDefects > 0
        ? 'failed'
        : hasCoverageGaps
          ? 'incomplete'
          : 'passed';

  const statusLabel =
    statusKind === 'unprobed'
      ? '尚未执行探针'
      : statusKind === 'failed'
        ? `${totalHardDefects} 项阻断缺陷`
        : statusKind === 'incomplete'
          ? '探针覆盖不完整'
          : '零硬缺陷通过';

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      <header className="flex-none border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 py-3.5 sm:px-7">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="m-0 text-[16px] font-bold tracking-tight text-[var(--text)]">体验走查工作台</h1>
            <p className="mt-0.5 mb-0 text-[12px] text-[var(--muted)]">
              汇总本地多项目的 5 引擎机器探针、边界压力/CLS 测试与视觉还原基准报告。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {projects.length > 0 && (
              <div className="inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
                {projects.map((p) => (
                  <button
                    key={p.project_id}
                    type="button"
                    onClick={() => navigate(buildWalkthroughPath(p.project_id))}
                    className={`cursor-pointer rounded-[8px] px-3 py-1 text-[12px] font-medium transition-colors ${
                      active?.project_id === p.project_id
                        ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {p.project_id}
                  </button>
                ))}
              </div>
            )}
            {data?.atlas_url && (
              <LinkButton
                variant="primary"
                href={data.atlas_url}
                target="_blank"
                rel="noreferrer"
                className="min-h-8 px-3 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                打开完整 UX Atlas
              </LinkButton>
            )}
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-7">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-6">
          {isLoading ? (
            <div className="flex items-center justify-center py-24 text-[13px] text-[var(--muted)]">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              正在聚合多项目体验走查证据…
            </div>
          ) : isError ? (
            <div className="rounded-2xl border border-[var(--danger-border)] bg-[var(--danger-soft)] p-5 text-[13px] text-[var(--danger)]">
              加载体验走查数据失败：{error instanceof Error ? error.message : '未知错误'}
            </div>
          ) : !active ? (
            <div className="mx-auto max-w-lg rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)] p-10 text-center">
              <ShieldCheck className="mx-auto h-8 w-8 text-[var(--muted)]" />
              <h3 className="mt-3 mb-1 text-[15px] font-semibold text-[var(--text)]">暂无走查报告</h3>
              <p className="m-0 text-[12.5px] text-[var(--muted)]">
                运行 `ux.py probe &lt;url&gt; --live --stress` 后，报告将自动出现在此工作台。
              </p>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    {statusKind === 'passed' ? (
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]">
                        <CheckCircle2 className="h-5 w-5" />
                      </span>
                    ) : statusKind === 'failed' ? (
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger)]">
                        <ShieldAlert className="h-5 w-5" />
                      </span>
                    ) : (
                      <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]">
                        <AlertTriangle className="h-5 w-5" />
                      </span>
                    )}
                    <div>
                      <div className="text-[16px] font-bold text-[var(--text)]">
                        {active.project_id} · {statusLabel}
                      </div>
                      <div className="mt-0.5 font-mono text-[11.5px] text-[var(--muted)]">
                        交互本体：{active.has_ontology ? '已就绪' : '未配置'} · 探针 {active.probes.length} 份
                        · 视觉基准 {active.visual_diffs.length} 份
                      </div>
                    </div>
                  </div>
                </div>

                {hasCoverageGaps && (
                  <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/30 px-3.5 py-2.5 text-xs text-[var(--tone-amber-text)]">
                    <div className="font-semibold">探针覆盖缺口（补齐后方可判定通过）：</div>
                    <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-[11.5px] text-[var(--text-2)]">
                      {coverageGaps.map((gap) => (
                        <li key={gap} className="font-mono">
                          {gap}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>

              {latestProbe && (
                <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4">
                    <div className="text-[11px] text-[var(--muted)]">阻断缺陷 (P0/P1)</div>
                    <div
                      className={`mt-1 font-mono text-[22px] font-bold tabular-nums ${
                        latestProbe.hard_defect_count > 0
                          ? 'text-[var(--danger)]'
                          : (latestProbe.coverage_gaps?.length ?? 0) === 0
                            ? 'text-[var(--tone-emerald-text)]'
                            : 'text-[var(--tone-amber-text)]'
                      }`}
                    >
                      {latestProbe.hard_defect_count}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4">
                    <div className="text-[11px] text-[var(--muted)]">建议项 (P2)</div>
                    <div className="mt-1 font-mono text-[22px] font-bold text-[var(--text)] tabular-nums">
                      {latestProbe.advisory_count}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4">
                    <div className="text-[11px] text-[var(--muted)]">布局偏移 (CLS)</div>
                    <div className="mt-1 font-mono text-[22px] font-bold text-[var(--text)] tabular-nums">
                      {stress?.cls_score != null ? stress.cls_score.toFixed(3) : '—'}
                    </div>
                  </div>
                  <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4">
                    <div className="text-[11px] text-[var(--muted)]">边界压力违规</div>
                    <div
                      className={`mt-1 font-mono text-[22px] font-bold tabular-nums ${
                        stressViolations > 0
                          ? 'text-[var(--danger)]'
                          : stress?.enabled
                            ? 'text-[var(--tone-emerald-text)]'
                            : 'text-[var(--muted)]'
                      }`}
                    >
                      {stress?.enabled ? stressViolations : '未启用'}
                    </div>
                  </div>
                </div>
              )}

              {advisoryGroups.length > 0 && (
                <section className="flex flex-col gap-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h2 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">
                      可优化建议分诊（按规则聚合）
                    </h2>
                    <span className="font-mono text-[11px] text-[var(--muted)]">
                      共 {latestProbe?.advisory_count ?? 0} 条 · {advisoryGroups.length} 类规则
                    </span>
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2">
                    {advisoryGroups.map((g) => (
                      <div
                        key={g.rule}
                        className="flex flex-col gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[12px] font-semibold text-[var(--text)]">
                            {g.rule}
                          </span>
                          <span className="rounded-full bg-[var(--tone-amber-bg)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--tone-amber-text)]">
                            {g.severity} × {g.count}
                          </span>
                        </div>
                        <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">
                          {g.sample_message}
                        </p>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              <section className="flex flex-col gap-3">
                <h2 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">探针体检记录</h2>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {active.probes.map((pr) => {
                    const prGaps = pr.coverage_gaps ?? [];
                    return (
                      <div
                        key={pr.file}
                        className="flex flex-col gap-1.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[12.5px] font-semibold text-[var(--text)]">
                            {pr.file}
                          </span>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold ${
                              pr.hard_defect_count > 0
                                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                : prGaps.length > 0
                                  ? 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                                  : 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                            }`}
                          >
                            {prGaps.length > 0
                              ? `覆盖不完整 · 阻断 ${pr.hard_defect_count}`
                              : `阻断 ${pr.hard_defect_count} · 建议 ${pr.advisory_count}`}
                          </span>
                        </div>
                        <div className="truncate font-mono text-[11px] text-[var(--muted)]">
                          {pr.target || '—'}
                        </div>
                        {prGaps.length > 0 && (
                          <div className="truncate font-mono text-[10.5px] text-[var(--tone-amber-text)]">
                            缺口：{prGaps.join(' · ')}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {active.visual_diffs.length > 0 && (
                <section className="flex flex-col gap-3">
                  <h2 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">视觉还原基准报告</h2>
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    {active.visual_diffs.map((vd) => (
                      <div
                        key={vd.file}
                        className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[12.5px] font-semibold text-[var(--text)]">
                            {vd.run_id}
                          </span>
                          <span className="font-mono text-[11px] text-[var(--muted)]">{vd.file}</span>
                        </div>
                        {vd.comparisons.map((c) => (
                          <div
                            key={c.binding_id}
                            className="flex items-center justify-between rounded-xl bg-[var(--panel-2)] px-3 py-2 text-[12px]"
                          >
                            <span className="font-medium text-[var(--text)]">{c.label}</span>
                            <span className="font-mono text-[11.5px] text-[var(--accent)] tabular-nums">
                              综合{' '}
                              {c.overall_similarity != null
                                ? `${Math.round(c.overall_similarity * 100)}%`
                                : '—'}{' '}
                              · 色板{' '}
                              {c.palette_similarity != null
                                ? `${Math.round(c.palette_similarity * 100)}%`
                                : '—'}
                            </span>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
