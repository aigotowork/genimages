import { deriveProductVerifyFromSnapshot } from '@/shared/api/queries';
import type { LintIssue, ProductProjectSnapshot, ProductVerifyReport } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

const LINT_RULES_CATALOG: Array<{ id: string; label: string }> = [
  { id: 'LINT-001', label: '探索议题拍板选项命中候选方案' },
  { id: 'LINT-002', label: '领域实体关系指向已定义目标实体' },
  { id: 'LINT-003', label: '实体状态机初始态与流转状态闭合' },
  { id: 'LINT-004', label: '页面引用的功能与领域实体均有效' },
  { id: 'LINT-005', label: 'MVP 功能均已落屏承接' },
  { id: 'LINT-006', label: '领域实体均已被至少一个页面使用' },
  { id: 'LINT-007', label: '非锚点页面均有上游入边可达' },
  { id: 'LINT-008', label: '用户旅程步骤均指向有效页面' },
  { id: 'LINT-009', label: 'MVP 功能均具备可验证验收标准' },
  { id: 'LINT-010', label: '高优反馈（P0/P1）已分诊或转化' },
  { id: 'LINT-011', label: '探索议题至少对比 2 个候选方案' },
  { id: 'LINT-012', label: '多页流主/辅页面均有出边防死胡同' },
  { id: 'LINT-013', label: '定义 MVP 功能时已明确反目标边界' },
  { id: 'LINT-014', label: '页面明确用户目标且旅程控制在 1~6 步' },
  { id: 'LINT-015', label: '数据页已声明 loading/empty/error 边界态' },
  { id: 'LINT-016', label: 'MVP 页面具备页面规约或结构线框' },
  { id: 'LINT-017', label: 'MVP 页面规约正文非存根且具备完整结构线框' },
  { id: 'LINT-018', label: '已锁定决策（ADR）的下游受影响对象无过时冲突' },
  { id: 'LINT-019', label: 'Design System 具备完整字阶/间距 Token 且无色值漂移' },
];

export interface LintDrawerProps {
  open: boolean;
  project: ProductProjectSnapshot;
  verifyReport?: ProductVerifyReport | null;
  onJumpToTarget: (targetRef: string) => void;
  onClose: () => void;
}

export function LintDrawer({ open, project, verifyReport, onJumpToTarget, onClose }: LintDrawerProps) {
  const [severityFilter, setSeverityFilter] = useState<'all' | 'error' | 'warning'>('all');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const report = useMemo(
    () => verifyReport ?? deriveProductVerifyFromSnapshot(project),
    [verifyReport, project],
  );
  const lint = project.lint;
  const issues = lint?.issues ?? [];
  const score = report.structural?.score ?? lint?.score ?? 100;
  const errorCount = report.structural?.error_count ?? lint?.error_count ?? 0;
  const warningCount = report.structural?.warning_count ?? lint?.warning_count ?? 0;

  const blockers = report.blockers ?? [];
  const gateStatus = report.gate_status;
  const gatePassed = report.passed;
  const auditedScreens = report.evidence?.audited_screens ?? report.runtime?.audited_screens ?? 0;
  const probeRequiredScreens =
    report.runtime?.probe_required_screens ??
    report.evidence?.required_screens?.length ??
    report.runtime?.total_screens ??
    0;
  const missingScreens = report.runtime?.missing_screens ?? report.evidence?.missing_screens ?? [];
  const staleScreens = report.runtime?.stale_screens ?? report.evidence?.stale_screens ?? [];
  const incompleteScreens = report.runtime?.incomplete_screens ?? report.evidence?.incomplete_screens ?? [];

  const screenTitleById = useMemo(
    () => new Map(project.flow.nodes.map((n) => [n.screen_id, n.title])),
    [project.flow.nodes],
  );

  const filteredIssues = useMemo(() => {
    if (severityFilter === 'all') return issues;
    return issues.filter((item) => item.severity === severityFilter);
  }, [issues, severityFilter]);

  if (!open) return null;

  const scoreTone =
    gateStatus === 'blocked' || errorCount > 0
      ? 'text-[var(--danger)]'
      : gateStatus === 'needs_attention' || warningCount > 0
        ? 'text-[var(--tone-amber-text)]'
        : 'text-[var(--tone-emerald-text)]';

  const gateBadge = (() => {
    if (gateStatus === 'blocked' || !gatePassed) {
      return {
        label: '门禁阻断 · blocked',
        cls: 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]',
      };
    }
    if (gateStatus === 'needs_attention') {
      return {
        label: '需关注 · needs_attention',
        cls: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
      };
    }
    return {
      label: '门禁通过 · ready',
      cls: 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
    };
  })();

  const handleJumpRef = (targetRef: string) => {
    onJumpToTarget(targetRef);
    onClose();
  };

  const handleJump = (issue: LintIssue) => {
    handleJumpRef(issue.target_ref);
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-label="一致性体检报告"
      className="fixed inset-0 z-[80] m-0 flex h-full max-h-none w-full max-w-none justify-end border-0 bg-transparent p-0"
    >
      <button
        type="button"
        aria-label="关闭一致性体检抽屉"
        onClick={onClose}
        className="fixed inset-0 cursor-default border-0 bg-[#1a1815]/40 backdrop-blur-[2px]"
      />
      <aside className="relative z-10 flex h-full w-full max-w-[520px] flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)]">
        {/* Header */}
        <header className="flex flex-none items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 flex-none text-[var(--accent)]" />
              <h2 className="m-0 truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
                一致性体检 · {project.title}
              </h2>
            </div>
            <p className="m-0 mt-0.5 text-[11.5px] text-[var(--muted)]">
              跨层因果校验（LINT-001 ~ LINT-019），点击任意条目直达修复位置
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            aria-label="关闭一致性体检"
            onClick={onClose}
            className="h-8 w-8 border border-[var(--border)] bg-[var(--panel-2)] p-0 text-[var(--text)] hover:bg-[var(--border)]"
          >
            <X className="h-4 w-4" />
          </Button>
        </header>

        {/* Score Summary Strip */}
        <div className="flex flex-none flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel-2)]/50 px-5 py-3">
          <div className="flex items-baseline gap-3">
            <div className="flex items-baseline gap-1">
              <span className={`font-mono text-2xl font-bold tabular-nums ${scoreTone}`}>{score}</span>
              <span className="font-mono text-[11px] text-[var(--muted)]">/100</span>
            </div>
            <div className="flex items-center gap-2 text-[11.5px]">
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--danger)] tabular-nums">
                {errorCount} 错误
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-amber-bg)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--tone-amber-text)] tabular-nums">
                {warningCount} 警告
              </span>
            </div>
          </div>

          <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--panel)] p-0.5">
            {(
              [
                ['all', '全部'],
                ['error', '错误'],
                ['warning', '警告'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSeverityFilter(val)}
                className={`min-h-7 cursor-pointer rounded-md px-2.5 text-[11px] font-medium transition-colors ${
                  severityFilter === val
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Issue List & Verify Gate Scorecard */}
        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Product Verify Gate Scorecard */}
          <section
            aria-label="产品门禁评分卡"
            className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--bg)]/70 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {gatePassed ? (
                  <ShieldCheck className="h-4 w-4 text-[var(--tone-emerald-text)]" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
                )}
                <span className="text-[12.5px] font-semibold text-[var(--text)]">发布门禁状态</span>
              </div>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] font-semibold ${gateBadge.cls}`}
              >
                {gateBadge.label}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2">
                <div className="text-[10.5px] text-[var(--muted)]">门禁阻断</div>
                <div
                  className={`mt-0.5 font-mono text-[16px] font-bold tabular-nums ${
                    blockers.length > 0 ? 'text-[var(--danger)]' : 'text-[var(--tone-emerald-text)]'
                  }`}
                >
                  {blockers.length}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2">
                <div className="text-[10.5px] text-[var(--muted)]">实机证据覆盖</div>
                <div
                  className={`mt-0.5 font-mono text-[16px] font-bold tabular-nums ${
                    probeRequiredScreens > 0 && auditedScreens < probeRequiredScreens
                      ? 'text-[var(--tone-amber-text)]'
                      : 'text-[var(--text)]'
                  }`}
                >
                  {auditedScreens}/{probeRequiredScreens}
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2">
                <div className="text-[10.5px] text-[var(--muted)]">视觉就绪度</div>
                <div className="mt-0.5 font-mono text-[16px] font-bold text-[var(--text)] tabular-nums">
                  {report.visual?.readiness_pct ?? 0}%
                </div>
              </div>
            </div>

            {(missingScreens.length > 0 || staleScreens.length > 0 || incompleteScreens.length > 0) && (
              <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-2.5 text-[11.5px]">
                {missingScreens.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-[var(--danger)]">
                      缺实测证据 ({missingScreens.length})：
                    </span>
                    {missingScreens.map((sid) => (
                      <button
                        key={`missing-${sid}`}
                        type="button"
                        onClick={() => handleJumpRef(`screen:${sid}`)}
                        className="cursor-pointer rounded-md border border-[var(--danger-border)] bg-[var(--danger-soft)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--danger)] hover:underline"
                      >
                        {screenTitleById.get(sid) || sid}
                      </button>
                    ))}
                  </div>
                )}
                {staleScreens.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-[var(--tone-amber-text)]">
                      证据已过期 ({staleScreens.length})：
                    </span>
                    {staleScreens.map((sid) => (
                      <button
                        key={`stale-${sid}`}
                        type="button"
                        onClick={() => handleJumpRef(`screen:${sid}`)}
                        className="cursor-pointer rounded-md border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--tone-amber-text)] hover:underline"
                      >
                        {screenTitleById.get(sid) || sid}
                      </button>
                    ))}
                  </div>
                )}
                {incompleteScreens.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium text-[var(--tone-amber-text)]">
                      覆盖不完整 ({incompleteScreens.length})：
                    </span>
                    {incompleteScreens.map((sid) => (
                      <button
                        key={`incomplete-${sid}`}
                        type="button"
                        onClick={() => handleJumpRef(`screen:${sid}`)}
                        className="cursor-pointer rounded-md border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--tone-amber-text)] hover:underline"
                      >
                        {screenTitleById.get(sid) || sid}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {blockers.length > 0 && (
              <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-2.5">
                <div className="text-[11px] font-semibold tracking-wider text-[var(--danger)] uppercase">
                  阻断项 Blockers ({blockers.length})
                </div>
                <div className="flex flex-col gap-1.5">
                  {blockers.map((b, idx) => (
                    <div
                      key={`${b.layer}-${b.code}-${b.target_ref}-${idx}`}
                      className="flex items-start justify-between gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)]/25 px-3 py-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-[var(--danger-soft)] px-1.5 py-0.2 font-mono text-[9.5px] font-semibold text-[var(--danger)] uppercase">
                            {b.layer}
                          </span>
                          <span className="font-mono text-[10.5px] font-semibold text-[var(--text)]">
                            {b.code}
                          </span>
                          {b.target_ref && (
                            <span className="truncate rounded bg-[var(--panel-2)] px-1.5 py-0.2 font-mono text-[10px] text-[var(--text-2)]">
                              {b.target_ref}
                            </span>
                          )}
                        </div>
                        <p className="m-0 mt-1 text-[12px] leading-relaxed text-[var(--text)]">{b.message}</p>
                      </div>
                      {b.target_ref && (
                        <button
                          type="button"
                          onClick={() => handleJumpRef(b.target_ref)}
                          className="inline-flex min-h-7 flex-none cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--accent)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
                        >
                          定位
                          <ArrowUpRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </section>

          {filteredIssues.length === 0 ? (
            <div className="flex flex-col gap-4">
              <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/15 px-4 py-6 text-center">
                <CheckCircle2 className="h-6 w-6 text-[var(--tone-emerald-text)]" />
                <p className="m-0 text-[13px] font-medium text-[var(--text)]">
                  {issues.length === 0 ? '跨层设计图谱一致，无断链或遗漏' : '当前筛选下没有体检项'}
                </p>
                <p className="m-0 text-[11.5px] text-[var(--muted)]">
                  探索方案、MVP 功能、领域实体状态机、页面流与高优反馈均已对齐。
                </p>
              </div>
              {issues.length === 0 && (
                <div className="flex flex-col gap-2">
                  <div className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    已通过的 {LINT_RULES_CATALOG.length} 项跨层校验规则
                  </div>
                  <ul className="m-0 flex list-none flex-col divide-y divide-[var(--border)]/60 overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--bg)]/60 p-0">
                    {LINT_RULES_CATALOG.map((rule) => (
                      <li
                        key={rule.id}
                        className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-[12px]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 flex-none text-[var(--tone-emerald-text)]" />
                          <span className="font-mono text-[10.5px] font-semibold text-[var(--muted)]">
                            {rule.id}
                          </span>
                          <span className="truncate text-[var(--text-2)]">{rule.label}</span>
                        </div>
                        <span className="flex-none rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--tone-emerald-text)]">
                          通过
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {filteredIssues.map((issue, idx) => {
                const isError = issue.severity === 'error';
                return (
                  <div
                    key={`${issue.rule_id}-${issue.target_ref}-${idx}`}
                    className={`flex flex-col gap-2 rounded-2xl border p-4 ${
                      isError
                        ? 'border-[var(--danger)]/35 bg-[var(--danger-soft)]/20'
                        : 'border-[var(--border)] bg-[var(--bg)]/70'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {isError ? (
                          <AlertCircle className="h-3.5 w-3.5 flex-none text-[var(--danger)]" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 flex-none text-[var(--tone-amber-text)]" />
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                            isError
                              ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                              : 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                          }`}
                        >
                          {issue.rule_id}
                        </span>
                        {issue.target_ref && (
                          <span className="truncate rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                            {issue.target_ref}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleJump(issue)}
                        className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--accent)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
                      >
                        定位处理
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                    <p className="m-0 text-[12.5px] leading-relaxed font-medium text-[var(--text)]">
                      {issue.message}
                    </p>
                    {issue.hint && (
                      <p className="m-0 text-[11.5px] leading-relaxed text-[var(--muted)]">{issue.hint}</p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </dialog>
  );
}
