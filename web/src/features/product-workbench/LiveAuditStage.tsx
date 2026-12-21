import { usePatchProductMetaMutation } from '@/shared/api/queries';
import type { ProductProjectSnapshot } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { safeHref } from '@/shared/utils/safeHref';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Monitor,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

const DESKTOP_W = 1440;
const DESKTOP_H = 900;
const MOBILE_W = 390;
const MOBILE_H = 844;

export interface LiveAuditStageProps {
  project: ProductProjectSnapshot;
}

export function LiveAuditStage({ project }: LiveAuditStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const setWorkbench = useUiStore((s) => s.setWorkbench);
  const patchMeta = usePatchProductMetaMutation();

  const [viewport, setViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [selectedScreenId, setSelectedScreenId] = useState<string>(project.flow.nodes[0]?.screen_id ?? '');
  const [liveUrlInput, setLiveUrlInput] = useState(project.live_base_url);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(720);

  useEffect(() => {
    setLiveUrlInput(project.live_base_url);
    setSelectedScreenId(project.flow.nodes[0]?.screen_id ?? '');
  }, [project.live_base_url, project.flow.nodes]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setStageWidth(w);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const activeNode =
    project.flow.nodes.find((n) => n.screen_id === selectedScreenId) ?? project.flow.nodes[0] ?? null;
  const iframeSrc = safeHref(activeNode?.live_url || project.live_base_url);

  const audit = project.audit_summary;
  const latestProbe = audit?.latest_probe ?? null;
  const stress = latestProbe?.stress_summary ?? null;
  const visualDiffs = audit?.visual_diffs ?? [];
  const advisoryGroups = latestProbe?.advisory_groups ?? [];
  const boundaryViolations =
    (stress?.long_text_overflows ?? 0) +
    (stress?.large_list_overflows ?? 0) +
    (stress?.reduced_motion_violations ?? 0);

  const availW = Math.max(240, stageWidth - 32);
  const desktopScale = Math.min(1, availW / DESKTOP_W);
  const desktopScaledW = Math.round(DESKTOP_W * desktopScale);
  const desktopScaledH = Math.round(DESKTOP_H * desktopScale);

  const mobileScale = Math.min(1, availW / MOBILE_W, 560 / MOBILE_H);
  const mobileScaledW = Math.round(MOBILE_W * mobileScale);
  const mobileScaledH = Math.round(MOBILE_H * mobileScale);

  const handleSaveLiveUrl = async () => {
    try {
      await patchMeta.mutateAsync({
        projectId: project.id,
        payload: { live_base_url: liveUrlInput.trim() },
      });
      showToast('已更新活体原型地址');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-4 py-5 sm:px-7">
      {/* Top Environment & Viewport Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] px-4 py-3 shadow-[var(--shadow-sm)]">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Globe className="h-4 w-4 flex-none text-[var(--accent)]" />
          <input
            aria-label="运行态活体原型基地址"
            value={liveUrlInput}
            onChange={(e) => setLiveUrlInput(e.target.value)}
            placeholder="输入运行态预览地址（如 http://192.168.10.10:8780）"
            className="h-8.5 min-w-[220px] flex-1 max-w-[340px] rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <Button
            variant="ghost"
            disabled={patchMeta.isPending || liveUrlInput.trim() === project.live_base_url}
            onClick={() => void handleSaveLiveUrl()}
            className="min-h-8 px-2.5 text-xs"
          >
            <Save className="h-3.5 w-3.5" />
            保存地址
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {project.flow.nodes.length > 0 && (
            <select
              aria-label="选择预览页面路由"
              value={activeNode?.screen_id ?? ''}
              onChange={(e) => setSelectedScreenId(e.target.value)}
              className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)]"
            >
              {project.flow.nodes.map((n) => (
                <option key={n.screen_id} value={n.screen_id}>
                  {n.title} ({n.route})
                </option>
              ))}
            </select>
          )}
          <fieldset
            aria-label="预览视口切换"
            className="m-0 inline-flex rounded-[9px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
          >
            <button
              type="button"
              onClick={() => setViewport('desktop')}
              className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium ${
                viewport === 'desktop'
                  ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Monitor className="h-3.5 w-3.5" />
              桌面 1440
            </button>
            <button
              type="button"
              onClick={() => setViewport('mobile')}
              className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium ${
                viewport === 'mobile'
                  ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              移动 390
            </button>
          </fieldset>
          {iframeSrc && (
            <a
              href={iframeSrc}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:text-[var(--accent)]"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              新窗口
            </a>
          )}
        </div>
      </div>

      {/* Main Split: 7 cols Scaled Live Prototype Sandbox + 5 cols Audit & Triage */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <section className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] lg:col-span-7">
          <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--panel-2)]/60 px-4 py-2 text-[11.5px]">
            <span className="truncate font-semibold text-[var(--text)]">
              活体原型沙盒 {activeNode ? `· ${activeNode.title}` : ''}
            </span>
            <div className="flex flex-none items-center gap-2 font-mono text-[10.5px] text-[var(--muted)]">
              <span>
                {viewport === 'desktop'
                  ? `1440×900 (${Math.round(desktopScale * 100)}%)`
                  : `390×844 (${Math.round(mobileScale * 100)}%)`}
              </span>
            </div>
          </div>
          <div
            ref={stageRef}
            className="flex min-h-[480px] flex-1 items-center justify-center bg-[#161513] p-4"
          >
            {iframeSrc ? (
              viewport === 'desktop' ? (
                <div
                  style={{ width: desktopScaledW, height: desktopScaledH }}
                  className="relative overflow-hidden rounded-xl border border-white/10 bg-white shadow-[var(--shadow-lg)]"
                >
                  <iframe
                    key={`${iframeSrc}-desktop`}
                    title={`${project.title} 桌面活体原型预览`}
                    src={iframeSrc}
                    style={{
                      width: DESKTOP_W,
                      height: DESKTOP_H,
                      transform: `scale(${desktopScale})`,
                      transformOrigin: 'top left',
                    }}
                    className="border-0"
                  />
                </div>
              ) : (
                <div
                  style={{ width: mobileScaledW, height: mobileScaledH }}
                  className="relative overflow-hidden rounded-[22px] border-2 border-white/15 bg-white shadow-[var(--shadow-lg)]"
                >
                  <iframe
                    key={`${iframeSrc}-mobile`}
                    title={`${project.title} 移动端活体原型预览`}
                    src={iframeSrc}
                    style={{
                      width: MOBILE_W,
                      height: MOBILE_H,
                      transform: `scale(${mobileScale})`,
                      transformOrigin: 'top left',
                    }}
                    className="border-0"
                  />
                </div>
              )
            ) : (
              <div className="flex max-w-md flex-col items-center gap-2 text-center text-xs text-white/70">
                <Globe className="h-6 w-6 text-white/50" />
                <p className="m-0 leading-relaxed">
                  在上方输入本地或局域网运行态地址（例如 `http://192.168.10.10:8780`），即可在工作台内以真实
                  1440×900 桌面视口或 390×844 移动视口实时交互验证。
                </p>
              </div>
            )}
          </div>
        </section>

        <aside className="flex flex-col gap-4 lg:col-span-5">
          {/* Unified 4-Card Health KPI */}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {(audit?.total_hard_defects ?? 0) === 0 ? (
                  <ShieldCheck className="h-4 w-4 text-[var(--tone-emerald-text)]" />
                ) : (
                  <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
                )}
                <h2 className="m-0 text-[14px] font-semibold text-[var(--text)]">体验健康度与探针</h2>
              </div>
              <Button
                variant="ghost"
                onClick={() => setWorkbench('walkthrough')}
                className="min-h-7.5 px-2 text-[11.5px]"
              >
                <ExternalLink className="h-3 w-3" />
                走查工作台
              </Button>
            </div>

            {latestProbe ? (
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                  <div className="text-[11px] text-[var(--muted)]">阻断缺陷 (P0/P1)</div>
                  <div
                    className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                      latestProbe.hard_defect_count > 0
                        ? 'text-[var(--danger)]'
                        : 'text-[var(--tone-emerald-text)]'
                    }`}
                  >
                    {latestProbe.hard_defect_count}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                  <div className="text-[11px] text-[var(--muted)]">建议项 (P2)</div>
                  <div className="mt-1 font-mono text-xl font-bold text-[var(--tone-amber-text)] tabular-nums">
                    {latestProbe.advisory_count}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                  <div className="text-[11px] text-[var(--muted)]">布局偏移 (CLS)</div>
                  <div className="mt-1 font-mono text-xl font-bold text-[var(--text)] tabular-nums">
                    {stress?.cls_score != null ? stress.cls_score.toFixed(3) : '—'}
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                  <div className="text-[11px] text-[var(--muted)]">边界压力违规</div>
                  <div
                    className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                      boundaryViolations > 0 ? 'text-[var(--danger)]' : 'text-[var(--tone-emerald-text)]'
                    }`}
                  >
                    {boundaryViolations}
                  </div>
                </div>
              </div>
            ) : (
              <p className="m-0 text-xs text-[var(--muted)]">
                暂无实测探针记录。运行 `ux.py probe &lt;url&gt; --live --stress` 后将自动聚合。
              </p>
            )}
          </div>

          {/* Inline Advisory Triage */}
          {advisoryGroups.length > 0 && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="m-0 text-[13px] font-semibold text-[var(--text)]">
                  可优化建议分诊（按规则聚合）
                </h3>
                <span className="font-mono text-[11px] text-[var(--muted)]">
                  {latestProbe?.advisory_count ?? 0} 条 · {advisoryGroups.length} 类
                </span>
              </div>
              <div className="flex flex-col gap-2">
                {advisoryGroups.map((grp) => (
                  <div
                    key={grp.rule}
                    className="flex flex-col gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-[11.5px] font-semibold text-[var(--text)]">
                        {grp.rule}
                      </span>
                      <span className="flex-none rounded-full bg-[var(--tone-amber-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--tone-amber-text)]">
                        {grp.severity} × {grp.count}
                      </span>
                    </div>
                    {grp.sample_message && (
                      <p className="m-0 line-clamp-2 text-[11.5px] text-[var(--text-2)]">
                        {grp.sample_message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Visual Diff Summary */}
          {visualDiffs.length > 0 && (
            <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
              <h3 className="m-0 mb-2.5 text-[13px] font-semibold text-[var(--text)]">视觉基准还原对比</h3>
              <div className="flex flex-col gap-2">
                {visualDiffs.flatMap((vd) =>
                  vd.comparisons.map((c) => (
                    <div
                      key={`${vd.file}-${c.binding_id}`}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                    >
                      <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--text)]">
                        <CheckCircle2 className="h-3.5 w-3.5 flex-none text-[var(--tone-emerald-text)]" />
                        <span className="truncate">{c.label || c.binding_id}</span>
                      </span>
                      <span className="flex-none font-mono text-[11px] text-[var(--text-2)]">
                        综合{' '}
                        {c.overall_similarity != null ? `${Math.round(c.overall_similarity * 100)}%` : '—'}
                      </span>
                    </div>
                  )),
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
