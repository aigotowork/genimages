import { FeatureExplorationStage } from '@/features/product-workbench/FeatureExplorationStage';
import { LiveAuditStage } from '@/features/product-workbench/LiveAuditStage';
import {
  deriveProductVerifyFromSnapshot,
  useProductVerifyQuery,
  useUpdateProductIterationMutation,
} from '@/shared/api/queries';
import type { ProductProjectSnapshot } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Globe,
  Layers,
  Lightbulb,
  Palette,
  Scale,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

export type StreamSection = 'explore' | 'live';

export interface EvolutionVerifySpaceProps {
  project: ProductProjectSnapshot;
  initialSection?: StreamSection;
  onOpenScreen: (screenId: string, initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit') => void;
  onJumpToTarget: (targetRef: string, fallbackStage?: string) => void;
  onOpenLint: () => void;
}

export function EvolutionVerifySpace({
  project,
  initialSection,
  onOpenScreen,
  onJumpToTarget,
  onOpenLint,
}: EvolutionVerifySpaceProps) {
  const showToast = useToastStore((s) => s.showToast);
  const updateIteration = useUpdateProductIterationMutation();
  const verifyQuery = useProductVerifyQuery(project.id);

  const [section, setSection] = useState<StreamSection>(initialSection ?? 'explore');

  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection]);

  const verify = useMemo(
    () => verifyQuery.data ?? deriveProductVerifyFromSnapshot(project),
    [verifyQuery.data, project],
  );

  const isColdStart =
    project.flow.nodes.length <= 1 &&
    (project.feature_space?.features.length ?? 0) === 0 &&
    (project.architecture?.entities.length ?? 0) === 0;

  const iterations = project.iterations ?? [];
  const decisions = project.collab?.decisions ?? [];
  const openTopicsCount = (project.feature_space?.topics ?? []).filter(
    (t) => t.status === 'exploring',
  ).length;
  const openFeedbacksCount = (project.feedbacks ?? []).filter(
    (f) => !['resolved', 'verified', 'wontfix'].includes(f.status),
  ).length;

  const handleSwitchIteration = async (iterationId: string) => {
    if (iterationId === project.active_iteration_id) return;
    try {
      await updateIteration.mutateAsync({
        projectId: project.id,
        iterationId,
        payload: { set_active: true },
      });
      showToast('已切换当前激活迭代');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换迭代失败');
    }
  };

  const gateMeta = isColdStart
    ? {
        label: '待起步',
        cls: 'bg-[var(--panel-2)] text-[var(--muted)]',
        icon: ShieldCheck,
      }
    : verify.gate_status === 'blocked'
      ? {
          label: `${verify.blockers.length} 项阻断`,
          cls: 'bg-[var(--danger-soft)] text-[var(--danger)]',
          icon: AlertCircle,
        }
      : verify.gate_status === 'needs_attention'
        ? {
            label: `${verify.warnings.length} 项待关注`,
            cls: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
            icon: AlertTriangle,
          }
        : {
            label: '门禁已就绪',
            cls: 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
            icon: CheckCircle2,
          };
  const GateIcon = gateMeta.icon;

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-4 py-5 sm:px-7">
      {/* 1. Unified Verify Gate Bar (Structural + Visual + Runtime) */}
      <section
        aria-label="统一验证门禁"
        className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)] sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${gateMeta.cls}`}
            >
              <GateIcon className="h-3.5 w-3.5" />
              {gateMeta.label}
            </span>
            <h2 className="m-0 text-[14px] font-semibold tracking-tight text-[var(--text)]">
              三合一验闭门禁
            </h2>
            <span className="hidden text-[11.5px] text-[var(--muted)] sm:inline">
              结构一致性 · 视觉基准就绪度 · 实机运行态探针
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenLint}
            className="inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11.5px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            完整体检报告
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {/* Structural Lint */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <div className="text-[11px] font-medium text-[var(--muted)]">结构一致性</div>
                <div className="text-[12.5px] font-semibold text-[var(--text)]">
                  {isColdStart
                    ? '尚未进入校验'
                    : verify.structural.error_count > 0
                      ? `${verify.structural.error_count} 错误 · ${verify.structural.warning_count} 警告`
                      : verify.structural.warning_count > 0
                        ? `0 错误 · ${verify.structural.warning_count} 警告`
                        : '跨层图谱 0 冲突'}
                </div>
              </div>
            </div>
            {!isColdStart && (
              <span className="font-mono text-sm font-bold text-[var(--text)] tabular-nums">
                {verify.structural.score}
              </span>
            )}
          </div>

          {/* Visual Readiness */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <div className="text-[11px] font-medium text-[var(--muted)]">视觉基准就绪度</div>
                <div className="text-[12.5px] font-semibold text-[var(--text)]">
                  {verify.visual.total_slots > 0
                    ? `${verify.visual.adopted_slots}/${verify.visual.total_slots} 画板已采纳`
                    : '尚未绑定 4K 画板'}
                </div>
              </div>
            </div>
            {verify.visual.total_slots > 0 && (
              <span className="font-mono text-sm font-bold text-[var(--text)] tabular-nums">
                {verify.visual.readiness_pct}%
              </span>
            )}
          </div>

          {/* Runtime Probe Health */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <div className="text-[11px] font-medium text-[var(--muted)]">实机运行态探针</div>
                <div className="text-[12.5px] font-semibold text-[var(--text)]">
                  {verify.runtime.audited_screens > 0
                    ? `${verify.runtime.audited_screens}/${verify.runtime.total_screens} 屏已测 · ${verify.runtime.hard_defect_count} 硬缺陷`
                    : verify.runtime.live_base_url
                      ? '已连活体 · 待采集探针'
                      : '尚未挂载活体地址'}
                </div>
              </div>
            </div>
            {verify.runtime.audited_screens > 0 && (
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums ${
                  verify.runtime.hard_defect_count > 0
                    ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                    : 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                }`}
              >
                {verify.runtime.hard_defect_count === 0 ? 'PASS' : 'BLOCK'}
              </span>
            )}
          </div>
        </div>

        {/* Top Blockers Quick Strip */}
        {verify.blockers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)]/60 pt-2.5">
            <span className="font-mono text-[10.5px] font-semibold text-[var(--danger)] uppercase">
              阻断项：
            </span>
            {verify.blockers.slice(0, 3).map((b, idx) => (
              <button
                key={`${b.code}-${b.target_ref}-${idx}`}
                type="button"
                onClick={() => onJumpToTarget(b.target_ref)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--danger)]/35 bg-[var(--danger-soft)]/40 px-2.5 py-0.5 text-[11px] font-medium text-[var(--danger)] hover:border-[var(--danger)]"
              >
                <span>{b.message}</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 2. Iteration Timeline + Section Segmented Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <fieldset
          aria-label="演进与验闭分区"
          className="m-0 inline-flex rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
        >
          <button
            type="button"
            aria-pressed={section === 'explore'}
            onClick={() => setSection('explore')}
            className={`inline-flex min-h-8.5 cursor-pointer items-center gap-1.5 rounded-[10px] px-3.5 text-[12.5px] font-medium transition-colors ${
              section === 'explore'
                ? 'bg-[var(--panel)] font-semibold text-[var(--accent)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            探索对比与决策档案
            {openTopicsCount > 0 && (
              <span className="rounded-full bg-[var(--tone-amber-bg)] px-1.5 font-mono text-[10px] text-[var(--tone-amber-text)] tabular-nums">
                {openTopicsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-pressed={section === 'live'}
            onClick={() => setSection('live')}
            className={`inline-flex min-h-8.5 cursor-pointer items-center gap-1.5 rounded-[10px] px-3.5 text-[12.5px] font-medium transition-colors ${
              section === 'live'
                ? 'bg-[var(--panel)] font-semibold text-[var(--accent)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Globe className="h-3.5 w-3.5" />
            活体沙盒与反馈闭环
            {openFeedbacksCount > 0 && (
              <span className="rounded-full bg-[var(--accent-soft)] px-1.5 font-mono text-[10px] text-[var(--accent)] tabular-nums">
                {openFeedbacksCount}
              </span>
            )}
          </button>
        </fieldset>

        {/* Compact Iteration Timeline Pills */}
        {iterations.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <Layers className="h-3.5 w-3.5 flex-none text-[var(--muted)]" />
            {iterations.map((it) => {
              const isActive = it.iteration_id === project.active_iteration_id;
              return (
                <button
                  key={it.iteration_id}
                  type="button"
                  disabled={updateIteration.isPending}
                  onClick={() => void handleSwitchIteration(it.iteration_id)}
                  title={it.goal_md || it.title}
                  className={`inline-flex min-h-7.5 flex-none cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
                    isActive
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span>{it.title}</span>
                  <span className="font-mono text-[9.5px] uppercase opacity-75">{it.status}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Active Section Content */}
      {section === 'explore' ? (
        <div className="flex flex-col gap-6 [&>div]:mx-0 [&>div]:max-w-none [&>div]:px-0 [&>div]:py-0">
          <FeatureExplorationStage project={project} onOpenScreen={onOpenScreen} />

          {/* Compact Locked Decisions (ADR) Timeline */}
          <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scale className="h-4 w-4 text-[var(--accent)]" />
                <h3 className="m-0 text-[14.5px] font-semibold tracking-tight text-[var(--text)]">
                  已锁定决策档案（ADR · {decisions.length}）
                </h3>
              </div>
              <span className="text-[11.5px] text-[var(--muted)]">
                Agent 拉取上下文时自动注入，避免推翻已确认取舍
              </span>
            </div>
            {decisions.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted)]">
                尚无已锁定决策。在上方探索对比台拍板任意方案后，将自动沉淀为不可推翻的 ADR。
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {decisions.map((d) => (
                  <article
                    key={d.decision_id}
                    className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text)]">{d.title}</span>
                      <span className="flex-none rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--tone-emerald-text)]">
                        {d.status}
                      </span>
                    </div>
                    {d.rationale_md && (
                      <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">
                        {renderInlineMarkdown(d.rationale_md)}
                      </p>
                    )}
                    {d.affected_refs.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {d.affected_refs.map((ref) => (
                          <button
                            key={ref}
                            type="button"
                            onClick={() => onJumpToTarget(ref)}
                            className="cursor-pointer rounded bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)] hover:text-[var(--accent)]"
                          >
                            {ref}
                          </button>
                        ))}
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      ) : (
        <div className="[&>div]:mx-0 [&>div]:max-w-none [&>div]:px-0 [&>div]:py-0">
          <LiveAuditStage project={project} onJumpToTarget={onJumpToTarget} />
        </div>
      )}
    </div>
  );
}
