import {
  useCreateProductFeedbackMutation,
  useDeleteProductFeedbackMutation,
  usePatchProductMetaMutation,
  usePromoteProductFeedbackMutation,
  useUpdateProductFeedbackMutation,
} from '@/shared/api/queries';
import type {
  FeedbackSeverity,
  FeedbackSource,
  FeedbackStatus,
  ProductProjectSnapshot,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import { safeHref } from '@/shared/utils/safeHref';
import {
  ArrowUpRight,
  CheckCircle2,
  ExternalLink,
  Globe,
  Layers,
  Lightbulb,
  MessageSquarePlus,
  Monitor,
  Plus,
  Save,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

const DESKTOP_W = 1440;
const DESKTOP_H = 900;
const MOBILE_W = 390;
const MOBILE_H = 844;

const STATUS_OPTIONS: Array<{ value: FeedbackStatus; label: string }> = [
  { value: 'new', label: '新录入 new' },
  { value: 'triaged', label: '已分诊 triaged' },
  { value: 'exploring', label: '探索中 exploring' },
  { value: 'planned', label: '已排期 planned' },
  { value: 'resolved', label: '已修复 resolved' },
  { value: 'verified', label: '已验闭 verified' },
  { value: 'wontfix', label: '不处理 wontfix' },
];

const SEVERITY_CLS: Record<FeedbackSeverity, string> = {
  p0: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  p1: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  p2: 'bg-[var(--panel-2)] text-[var(--text-2)]',
  insight: 'bg-[var(--accent-soft)] text-[var(--accent)]',
};

export interface LiveAuditStageProps {
  project: ProductProjectSnapshot;
  onJumpToTarget?: (ref: string, stage?: string) => void;
}

export function LiveAuditStage({ project, onJumpToTarget }: LiveAuditStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const setWorkbench = useUiStore((s) => s.setWorkbench);
  const patchMeta = usePatchProductMetaMutation();
  const createFeedback = useCreateProductFeedbackMutation();
  const updateFeedback = useUpdateProductFeedbackMutation();
  const deleteFeedback = useDeleteProductFeedbackMutation();
  const promoteFeedback = usePromoteProductFeedbackMutation();

  const [viewport, setViewport] = useState<'desktop' | 'mobile'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'mobile' : 'desktop',
  );
  const [selectedScreenId, setSelectedScreenId] = useState<string>(project.flow.nodes[0]?.screen_id ?? '');
  const [liveUrlInput, setLiveUrlInput] = useState(project.live_base_url);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageWidth, setStageWidth] = useState(720);

  // Right panel 2-tab switcher
  const [rightTab, setRightTab] = useState<'feedbacks' | 'probes'>('feedbacks');
  const [fbStatusFilter, setFbStatusFilter] = useState<'all' | 'open' | FeedbackStatus>('all');
  const [fbSevFilter, setFbSevFilter] = useState<'all' | FeedbackSeverity>('all');

  // Inline create feedback form
  const [showNewFb, setShowNewFb] = useState(false);
  const [fbTitle, setFbTitle] = useState('');
  const [fbBody, setFbBody] = useState('');
  const [fbSeverity, setFbSeverity] = useState<FeedbackSeverity>('p1');
  const [fbSource, setFbSource] = useState<FeedbackSource>('human-review');
  const [fbTargetRef, setFbTargetRef] = useState('');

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

  const feedbacks = project.feedbacks ?? [];
  const filteredFeedbacks = useMemo(() => {
    return feedbacks.filter((fb) => {
      if (fbStatusFilter === 'open') {
        if (['resolved', 'verified', 'wontfix'].includes(fb.status)) return false;
      } else if (fbStatusFilter !== 'all' && fb.status !== fbStatusFilter) {
        return false;
      }
      if (fbSevFilter !== 'all' && fb.severity !== fbSevFilter) return false;
      return true;
    });
  }, [feedbacks, fbStatusFilter, fbSevFilter]);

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

  const handleCreateFeedback = async () => {
    if (!fbTitle.trim()) {
      showToast('请填写反馈标题');
      return;
    }
    const defaultTarget = activeNode ? `screen:${activeNode.screen_id}` : 'concept';
    try {
      await createFeedback.mutateAsync({
        projectId: project.id,
        payload: {
          title: fbTitle.trim(),
          body_md: fbBody.trim(),
          severity: fbSeverity,
          source: fbSource,
          target_ref: fbTargetRef.trim() || defaultTarget,
          iteration_id: project.active_iteration_id || undefined,
        },
      });
      setFbTitle('');
      setFbBody('');
      setShowNewFb(false);
      showToast('已记录反馈');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '记录反馈失败');
    }
  };

  const handleStatusChange = async (feedbackId: string, status: FeedbackStatus) => {
    try {
      await updateFeedback.mutateAsync({
        projectId: project.id,
        feedbackId,
        payload: { status },
      });
      showToast('已更新反馈状态');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新状态失败');
    }
  };

  const handlePromote = async (feedbackId: string, target: 'topic' | 'feature') => {
    try {
      const res = await promoteFeedback.mutateAsync({
        projectId: project.id,
        feedbackId,
        payload: {
          target,
          iteration_id: project.active_iteration_id || undefined,
          scope: target === 'feature' ? 'mvp' : undefined,
        },
      });
      showToast(
        target === 'topic' ? `已转为探索议题 (${res.created_ref})` : `已转为迭代功能 (${res.created_ref})`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '转化失败');
    }
  };

  const handleDeleteFeedback = async (feedbackId: string) => {
    try {
      await deleteFeedback.mutateAsync({ projectId: project.id, feedbackId });
      showToast('已删除反馈');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败');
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

      {/* Main Split: 7 cols Scaled Live Prototype Sandbox + 5 cols Feedback Pool / Probes */}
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

        {/* Right 5 cols: 2-Tab Feedback Pool & Machine Probes */}
        <aside className="flex flex-col gap-4 lg:col-span-5">
          <fieldset
            aria-label="反馈与验证右栏切换"
            className="m-0 grid grid-cols-2 rounded-[12px] border border-[var(--border)] bg-[var(--panel-2)] p-1"
          >
            <button
              type="button"
              aria-pressed={rightTab === 'feedbacks'}
              onClick={() => setRightTab('feedbacks')}
              className={`inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-3 text-xs font-semibold transition-colors ${
                rightTab === 'feedbacks'
                  ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <MessageSquarePlus className="h-3.5 w-3.5" />
              统一反馈池 ({feedbacks.length})
            </button>
            <button
              type="button"
              aria-pressed={rightTab === 'probes'}
              onClick={() => setRightTab('probes')}
              className={`inline-flex min-h-8 cursor-pointer items-center justify-center gap-1.5 rounded-[9px] px-3 text-xs font-semibold transition-colors ${
                rightTab === 'probes'
                  ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-2)] hover:text-[var(--text)]'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              探针与视觉基准
            </button>
          </fieldset>

          {rightTab === 'feedbacks' ? (
            <div className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    aria-label="按状态筛选反馈"
                    value={fbStatusFilter}
                    onChange={(e) => setFbStatusFilter(e.target.value as 'all' | 'open' | FeedbackStatus)}
                    className="h-7.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] text-[var(--text)]"
                  >
                    <option value="all">全部状态</option>
                    <option value="open">未关闭</option>
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="按严重度筛选反馈"
                    value={fbSevFilter}
                    onChange={(e) => setFbSevFilter(e.target.value as 'all' | FeedbackSeverity)}
                    className="h-7.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] text-[var(--text)]"
                  >
                    <option value="all">全部级别</option>
                    <option value="p0">P0</option>
                    <option value="p1">P1</option>
                    <option value="p2">P2</option>
                    <option value="insight">Insight</option>
                  </select>
                </div>
                <Button
                  variant="primary"
                  onClick={() => setShowNewFb((v) => !v)}
                  className="min-h-8 px-2.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  记录反馈
                </Button>
              </div>

              {showNewFb && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--bg)] p-3.5">
                  <input
                    aria-label="反馈标题"
                    value={fbTitle}
                    onChange={(e) => setFbTitle(e.target.value)}
                    placeholder="简述发现的问题、体验断点或用户原话"
                    className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    <select
                      aria-label="反馈级别"
                      value={fbSeverity}
                      onChange={(e) => setFbSeverity(e.target.value as FeedbackSeverity)}
                      className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      <option value="p0">P0 阻断</option>
                      <option value="p1">P1 重要</option>
                      <option value="p2">P2 体验</option>
                      <option value="insight">Insight 洞察</option>
                    </select>
                    <select
                      aria-label="反馈来源"
                      value={fbSource}
                      onChange={(e) => setFbSource(e.target.value as FeedbackSource)}
                      className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      <option value="human-review">人工走查</option>
                      <option value="user-interview">用户访谈</option>
                      <option value="ux-probe">机器探针</option>
                      <option value="visual-diff">视觉还原</option>
                      <option value="analytics">数据分析</option>
                      <option value="agent">Agent</option>
                    </select>
                  </div>
                  <select
                    aria-label="反馈关联锚点"
                    value={fbTargetRef}
                    onChange={(e) => setFbTargetRef(e.target.value)}
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                  >
                    <option value="">
                      默认关联（{activeNode ? `screen:${activeNode.screen_id}` : 'concept'}）
                    </option>
                    <option value="concept">概念与定位 (concept)</option>
                    <option value="system">视觉与组件 (system)</option>
                    {project.flow.nodes.map((n) => (
                      <option key={n.screen_id} value={`screen:${n.screen_id}`}>
                        页面 · {n.title}
                      </option>
                    ))}
                  </select>
                  <textarea
                    aria-label="反馈详情"
                    rows={2}
                    value={fbBody}
                    onChange={(e) => setFbBody(e.target.value)}
                    placeholder="复现步骤、具体现象或建议方向…"
                    className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => setShowNewFb(false)}
                      className="min-h-7.5 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      variant="primary"
                      disabled={createFeedback.isPending}
                      onClick={() => void handleCreateFeedback()}
                      className="min-h-7.5 px-3 text-xs"
                    >
                      保存反馈
                    </Button>
                  </div>
                </div>
              )}

              {filteredFeedbacks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--muted)]">
                  {feedbacks.length === 0
                    ? '反馈池为空。走查或访谈中发现的问题可在此沉淀，并一键转化为探索议题或迭代功能。'
                    : '当前筛选下没有反馈条目。'}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {filteredFeedbacks.map((fb) => (
                    <article
                      key={fb.feedback_id}
                      className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                              SEVERITY_CLS[fb.severity] ?? SEVERITY_CLS.p1
                            }`}
                          >
                            {fb.severity}
                          </span>
                          {fb.target_ref && (
                            <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                              {fb.target_ref}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-none items-center gap-1">
                          <select
                            aria-label={`更新反馈 ${fb.title} 状态`}
                            value={fb.status}
                            onChange={(e) =>
                              void handleStatusChange(fb.feedback_id, e.target.value as FeedbackStatus)
                            }
                            className="h-7 rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 text-[10.5px] text-[var(--text)]"
                          >
                            {STATUS_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            aria-label={`删除反馈 ${fb.title}`}
                            onClick={() => void handleDeleteFeedback(fb.feedback_id)}
                            className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="text-[12.5px] font-semibold text-[var(--text)]">{fb.title}</div>
                      {fb.body_md && (
                        <p className="m-0 text-[11.5px] leading-relaxed whitespace-pre-wrap text-[var(--text-2)]">
                          {renderInlineMarkdown(fb.body_md)}
                        </p>
                      )}

                      {(() => {
                        const promotedTopic = fb.promoted_to.find((r) => r.startsWith('topic:'));
                        const promotedFeature = fb.promoted_to.find((r) => r.startsWith('feature:'));
                        const otherRefs = fb.promoted_to.filter(
                          (r) => !r.startsWith('topic:') && !r.startsWith('feature:'),
                        );
                        return (
                          <>
                            {otherRefs.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {otherRefs.map((ref) => (
                                  <span
                                    key={ref}
                                    className="rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--tone-emerald-text)]"
                                  >
                                    已转化 → {ref}
                                  </span>
                                ))}
                              </div>
                            )}
                            <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)]/60 pt-2">
                              {promotedTopic ? (
                                <button
                                  type="button"
                                  onClick={() => onJumpToTarget?.(promotedTopic, 'explore')}
                                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/30 px-2 text-[11px] font-medium text-[var(--tone-emerald-text)] hover:bg-[var(--tone-emerald-bg)]/50"
                                >
                                  <Lightbulb className="h-3 w-3" />
                                  已转探索 · 查看
                                  <ArrowUpRight className="h-3 w-3" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={promoteFeedback.isPending}
                                  onClick={() => void handlePromote(fb.feedback_id, 'topic')}
                                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                >
                                  <Lightbulb className="h-3 w-3" />
                                  转为探索议题
                                </button>
                              )}
                              {promotedFeature ? (
                                <button
                                  type="button"
                                  onClick={() => onJumpToTarget?.(promotedFeature, 'explore')}
                                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/30 px-2 text-[11px] font-medium text-[var(--tone-emerald-text)] hover:bg-[var(--tone-emerald-bg)]/50"
                                >
                                  <Layers className="h-3 w-3" />
                                  已转功能 · 查看
                                  <ArrowUpRight className="h-3 w-3" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={promoteFeedback.isPending}
                                  onClick={() => void handlePromote(fb.feedback_id, 'feature')}
                                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                >
                                  <Layers className="h-3 w-3" />
                                  转为迭代功能
                                </button>
                              )}
                            </div>
                          </>
                        );
                      })()}
                    </article>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col gap-4">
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
                  <h3 className="m-0 mb-2.5 text-[13px] font-semibold text-[var(--text)]">
                    视觉基准还原对比
                  </h3>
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
                            {c.overall_similarity != null
                              ? `${Math.round(c.overall_similarity * 100)}%`
                              : '—'}
                          </span>
                        </div>
                      )),
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
