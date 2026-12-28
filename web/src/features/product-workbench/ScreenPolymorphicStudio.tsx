import { ResourcePickerDrawer } from '@/features/product-workbench/ResourcePickerDrawer';
import { WireframePreview } from '@/features/product-workbench/WireframePreview';
import { PinnedCommentCanvas } from '@/features/reviews/PinnedCommentCanvas';
import { copyToClipboard } from '@/shared/api/client';
import {
  fetchRunFeedback,
  useAdoptScreenRevisionMutation,
  usePatchArtifactReviewMutation,
  usePatchProductScreenMutation,
  useRunDetailQuery,
} from '@/shared/api/queries';
import type {
  CommentSeverity,
  LifecycleStatus,
  ProductProjectSnapshot,
  ResourceCatalogItem,
  ScreenNode,
  ScreenRole,
  WireframeBlock,
  WireframeBlockKind,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { renderSimpleMarkdown } from '@/shared/utils/inlineMarkdown';
import { safeHref } from '@/shared/utils/safeHref';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  Columns2,
  Crosshair,
  Edit3,
  ExternalLink,
  FileText,
  Globe,
  Layers,
  Monitor,
  Package,
  Play,
  Plus,
  Save,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Star,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

export type PolymorphicMode = 'spec' | 'wireframe' | 'comp' | 'live' | 'audit';

const DESKTOP_W = 1440;
const DESKTOP_H = 900;
const MOBILE_W = 390;
const MOBILE_H = 844;

const BLOCK_KINDS: Array<{ value: WireframeBlockKind; label: string }> = [
  { value: 'nav', label: '导航' },
  { value: 'hero', label: '主视觉' },
  { value: 'media', label: '媒体' },
  { value: 'player', label: '舞台/播放器' },
  { value: 'form', label: '表单' },
  { value: 'list', label: '列表' },
  { value: 'grid', label: '网格' },
  { value: 'panel', label: '面板' },
  { value: 'rail', label: '侧栏' },
  { value: 'cta', label: '行动区' },
  { value: 'footer', label: '底栏' },
];

export interface ScreenPolymorphicStudioProps {
  project: ProductProjectSnapshot;
  screenId: string;
  initialMode?: PolymorphicMode;
  onSelectScreen?: (screenId: string) => void;
  onOpenFoundations?: () => void;
  onClose: () => void;
}

export function ScreenPolymorphicStudio({
  project,
  screenId,
  initialMode = 'wireframe',
  onSelectScreen,
  onOpenFoundations,
  onClose,
}: ScreenPolymorphicStudioProps) {
  const showToast = useToastStore((s) => s.showToast);
  const openDetail = useUiStore((s) => s.openDetail);
  const patchScreen = usePatchProductScreenMutation();
  const adoptMutation = useAdoptScreenRevisionMutation();
  const reviewMutation = usePatchArtifactReviewMutation();

  const node: ScreenNode | null = useMemo(
    () => project.flow.nodes.find((n) => n.screen_id === screenId) ?? null,
    [project.flow.nodes, screenId],
  );

  const [mode, setMode] = useState<PolymorphicMode>(initialMode);
  const [compSubMode, setCompSubMode] = useState<'view' | 'compare' | 'annotate'>('view');
  const [liveSplit, setLiveSplit] = useState(false);
  const [liveViewport, setLiveViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [slotIdx, setSlotIdx] = useState(0);
  const [sliderPct, setSliderPct] = useState(50);
  const [assetPickerOpen, setAssetPickerOpen] = useState(false);
  const [showRegionOverlay, setShowRegionOverlay] = useState(true);
  const [hoveredRegionId, setHoveredRegionId] = useState<string | null>(null);

  const liveBoxRef = useRef<HTMLDivElement | null>(null);
  const [liveBoxWidth, setLiveBoxWidth] = useState(860);

  // Spec editor state
  const [editingSpecMd, setEditingSpecMd] = useState(false);
  const [specTitle, setSpecTitle] = useState('');
  const [specRoute, setSpecRoute] = useState('/');
  const [specRole, setSpecRole] = useState<ScreenRole>('companion');
  const [specStatus, setSpecStatus] = useState<LifecycleStatus>('draft');
  const [specMd, setSpecMd] = useState('');
  const [specGoal, setSpecGoal] = useState('');
  const [specBlocksText, setSpecBlocksText] = useState('');
  const [specStatesText, setSpecStatesText] = useState('');
  const [specLivePath, setSpecLivePath] = useState('');
  const [specFeatureIds, setSpecFeatureIds] = useState<string[]>([]);
  const [specEntityIds, setSpecEntityIds] = useState<string[]>([]);

  // Breadboard & Living Prototype state
  const [wfSubMode, setWfSubMode] = useState<'breadboard' | 'prototype'>(() =>
    node?.prototype_html?.trim() ? 'prototype' : 'breadboard',
  );
  const [editingWf, setEditingWf] = useState(false);
  const [wfDraft, setWfDraft] = useState<WireframeBlock[]>([]);
  const [protoViewport, setProtoViewport] = useState<'desktop' | 'mobile'>('desktop');
  const [editingProtoHtml, setEditingProtoHtml] = useState(false);
  const [protoHtmlDraft, setProtoHtmlDraft] = useState('');
  const protoBoxRef = useRef<HTMLDivElement | null>(null);
  const [protoBoxWidth, setProtoBoxWidth] = useState(860);
  const prevScreenIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (screenId) {
      setMode(initialMode);
      setCompSubMode('view');
      setSlotIdx(0);
      setEditingWf(false);
      setEditingSpecMd(false);
      setEditingProtoHtml(false);
      setShowRegionOverlay(true);
      setHoveredRegionId(null);
    }
  }, [screenId, initialMode]);

  useEffect(() => {
    if (!node) return;
    setSpecTitle(node.title);
    setSpecRoute(node.route);
    setSpecRole(node.role);
    setSpecStatus(node.status ?? 'draft');
    setSpecMd(node.spec_md ?? '');
    setSpecGoal(node.user_goal || node.summary);
    setSpecBlocksText(node.key_blocks.join('\n'));
    setSpecStatesText(node.states.join(', '));
    setSpecLivePath(node.live_path);
    setSpecFeatureIds(node.implements_features ?? []);
    setSpecEntityIds(node.touches_entities ?? []);
    setWfDraft(node.wireframe_blocks ?? []);
    setProtoHtmlDraft(node.prototype_html ?? '');
    if (prevScreenIdRef.current !== node.screen_id) {
      prevScreenIdRef.current = node.screen_id;
      setWfSubMode(node.prototype_html?.trim() ? 'prototype' : 'breadboard');
    }
  }, [node]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !assetPickerOpen) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, assetPickerOpen]);

  useEffect(() => {
    if (mode !== 'live') return;
    const el = liveBoxRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setLiveBoxWidth(w);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);

  useEffect(() => {
    if (mode !== 'wireframe' || wfSubMode !== 'prototype') return;
    const el = protoBoxRef.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      if (w > 0) setProtoBoxWidth(w);
    };
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode, wfSubMode]);

  const slots = node?.slots ?? [];
  const activeSlot = slots[slotIdx] ?? slots[0] ?? null;
  const revisions = activeSlot?.revisions ?? [];
  const activeRev = activeSlot?.active_revision ?? revisions[0] ?? null;
  const prevRev = useMemo(() => {
    if (!activeRev) return null;
    return revisions.find((r) => r.revision_id !== activeRev.revision_id) ?? null;
  }, [activeRev, revisions]);

  const runDetailQuery = useRunDetailQuery(
    mode === 'comp' && compSubMode === 'annotate' && activeRev?.run_id ? activeRev.run_id : null,
  );
  const matchedArtifact = useMemo(() => {
    if (!runDetailQuery.data || !activeRev?.artifact_id) return null;
    return runDetailQuery.data.artifacts.find((a) => a.id === activeRev.artifact_id) ?? null;
  }, [runDetailQuery.data, activeRev?.artifact_id]);

  // V7 Regions Overlay: prefer hydrated node.regions, fallback to project.baseline_regions
  const screenRegions = useMemo(() => {
    if (!node) return [];
    if (node.regions && node.regions.length > 0) {
      return node.regions;
    }
    const matchedBaselines = (project.baseline_regions ?? []).filter((b) => b.screen_id === node.screen_id);
    return matchedBaselines.flatMap((b) =>
      (b.regions ?? []).map((r) => ({
        region_id: r.id,
        label: r.id,
        bbox: r.bbox,
        role: r.kind,
        notes: r.note,
      })),
    );
  }, [node, project.baseline_regions]);

  // V7 Effective Components: prefer hydrated node.effective_components, fallback to project.components
  const effectiveComponents = useMemo(() => {
    if (!node) return [];
    if (node.effective_components && node.effective_components.length > 0) {
      return node.effective_components;
    }
    return project.components.filter((c) => c.used_by_screens.includes(node.screen_id));
  }, [node, project.components]);

  if (!node) return null;
  const customBoundComponents = node.bound_components ?? [];

  const isPortraitSlot = activeSlot
    ? ['mobile', 'ios', 'android'].includes(activeSlot.platform.toLowerCase())
    : false;
  const activeImg = activeRev?.file_url || activeRev?.thumb_url || '';
  const prevImg = prevRev?.file_url || prevRev?.thumb_url || '';
  const liveHref = safeHref(node.live_url || '');

  const liveAvailW = Math.max(260, liveBoxWidth - 24);
  const desktopScale = Math.min(1, liveAvailW / DESKTOP_W);
  const desktopScaledW = Math.round(DESKTOP_W * desktopScale);
  const desktopScaledH = Math.round(DESKTOP_H * desktopScale);
  const mobileScale = Math.min(1, liveAvailW / MOBILE_W, 560 / MOBILE_H);
  const mobileScaledW = Math.round(MOBILE_W * mobileScale);
  const mobileScaledH = Math.round(MOBILE_H * mobileScale);

  const protoAvailW = Math.max(260, protoBoxWidth - 24);
  const protoDesktopScale = Math.min(1, protoAvailW / DESKTOP_W);
  const protoDesktopW = Math.round(DESKTOP_W * protoDesktopScale);
  const protoDesktopH = Math.round(DESKTOP_H * protoDesktopScale);
  const protoMobileScale = Math.min(1, protoAvailW / MOBILE_W, 600 / MOBILE_H);
  const protoMobileW = Math.round(MOBILE_W * protoMobileScale);
  const protoMobileH = Math.round(MOBILE_H * protoMobileScale);
  const activePrototypeHtml = editingProtoHtml ? protoHtmlDraft : (node.prototype_html ?? '');
  const hasPrototypeHtml = Boolean((node.prototype_html ?? '').trim() || node.has_prototype);

  const boundProductAssets = project.assets.filter(
    (a) => node.required_assets?.includes(a.asset_id) || a.used_by_screens.includes(node.screen_id),
  );
  const customBoundAssets = node.bound_assets ?? [];
  const boundProductAssetIds = new Set(boundProductAssets.map((a) => a.asset_id));
  const dedupCustomBoundAssets = customBoundAssets.filter(
    (ref) => !boundProductAssetIds.has(ref.resource_id),
  );
  const outgoingEdges = project.flow.edges.filter((e) => e.from_screen === node.screen_id);
  const breadboardConnections = outgoingEdges.map((edge) => ({
    trigger: edge.trigger || '前往',
    toTitle: project.flow.nodes.find((n) => n.screen_id === edge.to_screen)?.title ?? edge.to_screen,
    kind: edge.kind,
  }));
  const screenIds = new Set(project.flow.nodes.map((n) => n.screen_id));
  const allFeatures = project.feature_space?.features ?? [];
  const allEntities = project.architecture?.entities ?? [];
  const screenFeedbacks = (project.feedbacks ?? []).filter(
    (fb) => fb.target_ref === `screen:${node.screen_id}`,
  );

  const screenAudit = node.screen_audit;
  const isAudited = Boolean(screenAudit) && screenAudit?.audited !== false;
  const coverageGaps = screenAudit?.coverage_gaps ?? [];
  const isStale = Boolean(screenAudit?.stale);
  const staleReason = screenAudit?.stale_reason;
  const hardDefects = screenAudit?.hard_defects ?? 0;
  const auditFindings = screenAudit?.findings ?? [];
  const hasAuditEvidence = isAudited || coverageGaps.length > 0 || isStale;
  const isCleanAuditPass =
    isAudited && coverageGaps.length === 0 && !isStale && hardDefects === 0 && auditFindings.length === 0;
  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://192.168.10.10:8780';
  const targetUrl = liveHref
    ? liveHref
    : hasPrototypeHtml
      ? `${origin}/api/products/${project.id}/screens/${node.screen_id}/prototype.html`
      : `${project.live_base_url || 'http://192.168.10.10:8780'}${node.route || '/'}`;
  const probeCmd = `.venv/bin/python tools/ui-ux-walkthrough/scripts/ux.py probe ${targetUrl} --live --stress --viewports 1440x900,390x844 --out output/_products/${project.id}/audits/${node.screen_id}-probe.json --json`;

  const handleSaveSpec = async () => {
    try {
      await patchScreen.mutateAsync({
        projectId: project.id,
        screenId: node.screen_id,
        payload: {
          title: specTitle.trim() || node.title,
          route: specRoute.trim() || '/',
          role: specRole,
          status: specStatus,
          spec_md: specMd.trim(),
          summary: specGoal.trim(),
          user_goal: specGoal.trim(),
          live_path: specLivePath.trim(),
          key_blocks: specBlocksText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          states: specStatesText
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          implements_features: specFeatureIds,
          touches_entities: specEntityIds,
        },
      });
      showToast('已保存页面规约与叙事');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存规约失败');
    }
  };

  const handleSaveWireframe = async () => {
    try {
      await patchScreen.mutateAsync({
        projectId: project.id,
        screenId: node.screen_id,
        payload: {
          wireframe: wfDraft.filter((b) => b.label.trim()),
        },
      });
      setEditingWf(false);
      showToast('已保存面包板结构');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存面包板失败');
    }
  };

  const handleSavePrototype = async () => {
    try {
      await patchScreen.mutateAsync({
        projectId: project.id,
        screenId: node.screen_id,
        payload: {
          prototype_html: protoHtmlDraft,
        },
      });
      setEditingProtoHtml(false);
      showToast('已保存可交互活原型 HTML');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存原型失败');
    }
  };

  const handleAdopt = async (revisionId: string) => {
    if (!project.visual_group || !activeSlot) return;
    try {
      await adoptMutation.mutateAsync({
        group: project.visual_group,
        screenId: node.screen_id,
        payload: {
          platform: activeSlot.platform,
          state: activeSlot.state,
          revision_id: revisionId,
        },
      });
      showToast('已采纳定稿版本');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '采纳失败');
    }
  };

  const handleAddComment = async (payload: {
    text: string;
    bbox?: [number, number, number, number];
    point?: [number, number];
    severity: CommentSeverity;
  }) => {
    if (!activeRev?.run_id || !activeRev.artifact_id) return;
    try {
      await reviewMutation.mutateAsync({
        runId: activeRev.run_id,
        artifactId: activeRev.artifact_id,
        patch: {
          decision: payload.severity === 'issue' ? 'revise' : undefined,
          add_comment: payload,
        },
      });
      showToast('已保存图上定点批注');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '批注失败');
    }
  };

  const handlePickAsset = async (item: ResourceCatalogItem, note: string) => {
    const nextRef = {
      resource_id: item.resource_id,
      provider: item.provider,
      kind: 'external_ref' as const,
      role: 'asset',
      uri: item.image_url || item.url,
      title: item.title,
      metadata: { note },
    };
    const merged = [...customBoundAssets.filter((r) => r.resource_id !== item.resource_id), nextRef];
    try {
      await patchScreen.mutateAsync({
        projectId: project.id,
        screenId: node.screen_id,
        payload: { bound_assets: merged },
      });
      showToast(`已绑定素材到「${node.title}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '绑定失败');
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-label={`${node.title} 单屏五态聚焦台`}
      className="fixed inset-0 z-[70] m-0 flex h-full max-h-none w-full max-w-none flex-col border-0 bg-[var(--bg)] p-0"
    >
      {/* Top Bar: Screen Identity + 5-State Polymorphic Switcher */}
      <header className="flex flex-none flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)] px-4 py-2.5 sm:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="m-0 truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
                {node.title}
              </h2>
              <span className="font-mono text-[11.5px] text-[var(--muted)]">{node.route}</span>
            </div>
          </div>
        </div>

        {/* 5-State Polymorphic Switcher */}
        <fieldset
          aria-label="切换页面五态呈现"
          className="m-0 inline-flex flex-wrap rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
        >
          {(
            [
              ['spec', '规约 Spec', FileText],
              ['wireframe', '面包板 / 原型', Layers],
              ['comp', '视觉稿', Sparkles],
              ['live', '活体 Live', Globe],
              ['audit', '走查 Audit', ShieldCheck],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={mode === id}
              onClick={() => setMode(id)}
              className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[12px] font-medium transition-colors ${
                mode === id
                  ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </fieldset>

        <Button
          type="button"
          variant="ghost"
          aria-label="关闭单屏五态聚焦台"
          onClick={onClose}
          className="min-h-8.5 border border-[var(--border-strong)] bg-[var(--panel-2)] px-3 text-xs font-medium text-[var(--text)] hover:bg-[var(--border)]"
        >
          <X className="h-3.5 w-3.5" />
          返回画布
        </Button>
      </header>

      {/* Main Split: 70% Stage + 30% Screen Context Rail */}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        {/* Left Stage */}
        <section className="flex min-h-0 flex-1 flex-col overflow-y-auto bg-[var(--bg)] p-5 sm:p-7">
          {/* 1. SPEC MODE (Hybrid Markdown + Structured Metadata) */}
          {mode === 'spec' && (
            <div className="mx-auto flex w-full max-w-[760px] flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <h3 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">页面规约与状态机</h3>
                  {node.rev != null && node.rev > 0 && (
                    <span className="font-mono text-[11px] text-[var(--muted)]">rev.{node.rev}</span>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="页面规约状态"
                    value={specStatus}
                    onChange={(e) => setSpecStatus(e.target.value as LifecycleStatus)}
                    className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                  >
                    <option value="draft">草稿 draft</option>
                    <option value="proposed">待审 proposed</option>
                    <option value="approved">已定稿 approved</option>
                    <option value="archived">已归档 archived</option>
                  </select>
                  <Button
                    variant="primary"
                    disabled={patchScreen.isPending}
                    onClick={() => void handleSaveSpec()}
                    className="min-h-8 px-3 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    保存规约
                  </Button>
                </div>
              </div>

              {/* Hybrid Markdown Narrative Editor / Editorial Preview */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-medium text-[var(--text-2)]">
                    页面规约正文（交互规则、微文案、状态切换与边界条件）
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingSpecMd((v) => !v)}
                    className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                  >
                    <Edit3 className="h-3 w-3" />
                    {editingSpecMd ? '完成预览' : '编辑规约'}
                  </button>
                </div>
                {editingSpecMd ? (
                  <textarea
                    aria-label="页面规约正文"
                    name="spec-md"
                    rows={7}
                    value={specMd}
                    onChange={(e) => setSpecMd(e.target.value)}
                    placeholder={
                      '记录这一屏的完整交互叙事、微文案、动效节奏、空态/错态降级策略以及给协作 Agent 的实现说明…'
                    }
                    className="resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-[12.5px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                ) : specMd.trim() ? (
                  <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/55 p-4">
                    {renderSimpleMarkdown(specMd)}
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setEditingSpecMd(true)}
                    className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)]/40 px-4 py-3 text-left text-[12px] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text)]"
                  >
                    <span>尚未撰写页面规约正文，点击「编辑规约」补充交互规则与状态切换…</span>
                    <Edit3 className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 border-t border-[var(--border)] pt-4 sm:grid-cols-3">
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)] sm:col-span-2">
                  页面标题
                  <input
                    name="spec-title"
                    value={specTitle}
                    onChange={(e) => setSpecTitle(e.target.value)}
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--text)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  路由路径
                  <input
                    name="spec-route"
                    value={specRoute}
                    onChange={(e) => setSpecRoute(e.target.value)}
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--text)]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  页面角色
                  <select
                    name="spec-role"
                    value={specRole}
                    onChange={(e) => setSpecRole(e.target.value as ScreenRole)}
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)]"
                  >
                    <option value="anchor">主锚点 (anchor)</option>
                    <option value="companion">伴随页 (companion)</option>
                    <option value="modal">弹层 (modal)</option>
                    <option value="edge-state">边界态 (edge-state)</option>
                  </select>
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  活体覆盖路径（可选）
                  <input
                    name="spec-live-path"
                    value={specLivePath}
                    onChange={(e) => setSpecLivePath(e.target.value)}
                    placeholder={node.route}
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--text)]"
                  />
                </label>
              </div>
              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                核心用户目标与一句话摘要
                <textarea
                  name="spec-goal"
                  rows={2}
                  value={specGoal}
                  onChange={(e) => setSpecGoal(e.target.value)}
                  className="resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] p-3 text-xs text-[var(--text)]"
                />
              </label>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  关键信息区块（每行一个）
                  <textarea
                    name="spec-blocks"
                    rows={3}
                    value={specBlocksText}
                    onChange={(e) => setSpecBlocksText(e.target.value)}
                    className="resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs text-[var(--text)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  页面状态机（逗号分隔）
                  <textarea
                    name="spec-states"
                    rows={3}
                    value={specStatesText}
                    onChange={(e) => setSpecStatesText(e.target.value)}
                    placeholder="default, empty, loading, error"
                    className="resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 font-mono text-xs text-[var(--text)]"
                  />
                </label>
              </div>

              {/* V5 Causal Links: features & entities */}
              {(allFeatures.length > 0 || allEntities.length > 0) && (
                <div className="grid grid-cols-1 gap-3.5 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <span className="text-[11.5px] font-medium text-[var(--text-2)]">承载功能</span>
                    {allFeatures.length === 0 ? (
                      <span className="text-[11px] text-[var(--muted)]">尚未定义功能规格</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {allFeatures.map((feat) => {
                          const active = specFeatureIds.includes(feat.feature_id);
                          return (
                            <button
                              key={feat.feature_id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setSpecFeatureIds((prev) =>
                                  active
                                    ? prev.filter((id) => id !== feat.feature_id)
                                    : [...prev, feat.feature_id],
                                )
                              }
                              className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 text-[11px] font-medium transition-colors ${
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-2)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              {active ? (
                                <Check className="h-3 w-3 flex-none" />
                              ) : (
                                <Plus className="h-3 w-3 flex-none opacity-65" />
                              )}
                              {feat.title}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-2">
                    <span className="text-[11.5px] font-medium text-[var(--text-2)]">涉及实体</span>
                    {allEntities.length === 0 ? (
                      <span className="text-[11px] text-[var(--muted)]">尚未建模领域实体</span>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        {allEntities.map((ent) => {
                          const active = specEntityIds.includes(ent.entity_id);
                          return (
                            <button
                              key={ent.entity_id}
                              type="button"
                              aria-pressed={active}
                              onClick={() =>
                                setSpecEntityIds((prev) =>
                                  active
                                    ? prev.filter((id) => id !== ent.entity_id)
                                    : [...prev, ent.entity_id],
                                )
                              }
                              className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                                active
                                  ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-2)] hover:border-[var(--border-strong)]'
                              }`}
                            >
                              {active ? (
                                <Check className="h-3 w-3 flex-none" />
                              ) : (
                                <Plus className="h-3 w-3 flex-none opacity-65" />
                              )}
                              {ent.name}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* V7 Bound Components & Assets Spec Overview */}
              {(effectiveComponents.length > 0 ||
                customBoundComponents.length > 0 ||
                boundProductAssets.length > 0 ||
                customBoundAssets.length > 0) && (
                <div className="flex flex-col gap-3.5 border-t border-[var(--border)] pt-4">
                  {(effectiveComponents.length > 0 || customBoundComponents.length > 0) && (
                    <div className="flex flex-col gap-2">
                      <span className="text-[11.5px] font-semibold text-[var(--text-2)]">
                        本屏组件规约 ({effectiveComponents.length || customBoundComponents.length})
                      </span>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {effectiveComponents.map((comp) => (
                          <div
                            key={comp.component_id}
                            className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="truncate text-[12px] font-semibold text-[var(--text)]">
                                {comp.name}
                              </span>
                              <span className="flex-none rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--muted)]">
                                {comp.component_id}
                              </span>
                            </div>
                            {comp.purpose && (
                              <p className="m-0 text-[11px] leading-relaxed text-[var(--text-2)]">
                                {comp.purpose}
                              </p>
                            )}
                            {comp.states.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {comp.states.map((st) => (
                                  <span
                                    key={st}
                                    className="rounded bg-[var(--accent-soft)]/70 px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--accent)]"
                                  >
                                    {st}
                                  </span>
                                ))}
                              </div>
                            )}
                            {comp.region_bindings && comp.region_bindings.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1 text-[10px] text-[var(--muted)]">
                                <span>区域：</span>
                                {comp.region_bindings.map((rb) => (
                                  <code
                                    key={rb}
                                    className="rounded bg-[var(--panel)] px-1 py-0.5 font-mono text-[9.5px] text-[var(--text-2)]"
                                  >
                                    {rb}
                                  </code>
                                ))}
                              </div>
                            )}
                            {comp.props_ts && (
                              <pre className="m-0 max-h-24 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 font-mono text-[10px] leading-snug text-[var(--text-2)]">
                                {comp.props_ts}
                              </pre>
                            )}
                          </div>
                        ))}
                        {effectiveComponents.length === 0 &&
                          customBoundComponents.map((ref) => (
                            <div
                              key={ref.resource_id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 px-3 py-2 text-[11.5px]"
                            >
                              <span className="truncate font-medium text-[var(--text)]">
                                {ref.title || ref.resource_id}
                              </span>
                              <span className="font-mono text-[10px] text-[var(--muted)]">
                                {ref.provider}
                              </span>
                            </div>
                          ))}
                      </div>
                    </div>
                  )}

                  {(boundProductAssets.length > 0 || dedupCustomBoundAssets.length > 0) && (
                    <div className="flex flex-col gap-2">
                      <span className="text-[11.5px] font-semibold text-[var(--text-2)]">
                        本屏绑定素材 ({boundProductAssets.length + dedupCustomBoundAssets.length})
                      </span>
                      <div className="flex flex-wrap gap-2">
                        {boundProductAssets.map((a) => (
                          <div
                            key={a.asset_id}
                            className="inline-flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 px-2.5 py-1.5 text-[11px]"
                          >
                            {a.thumb_url && (
                              <div className="h-6 w-6 flex-none overflow-hidden rounded bg-[#161513]">
                                <SmartImage
                                  src={a.thumb_url}
                                  alt={a.asset_id}
                                  className="h-full w-full object-contain"
                                />
                              </div>
                            )}
                            <span className="font-medium text-[var(--text)]">{a.label || a.asset_id}</span>
                            <span className="font-mono text-[9.5px] text-[var(--muted)]">{a.asset_id}</span>
                          </div>
                        ))}
                        {dedupCustomBoundAssets.map((ref) => (
                          <div
                            key={ref.resource_id}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 px-2.5 py-1.5 text-[11px]"
                          >
                            <span className="font-medium text-[var(--text)]">
                              {ref.title || ref.resource_id}
                            </span>
                            <span className="font-mono text-[9.5px] text-[var(--muted)]">{ref.provider}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Screen-Targeted Feedbacks */}
              {screenFeedbacks.length > 0 && (
                <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-4">
                  <span className="text-[11.5px] font-semibold text-[var(--text-2)]">
                    本屏关联反馈 ({screenFeedbacks.length})
                  </span>
                  <div className="flex flex-col gap-1.5">
                    {screenFeedbacks.map((fb) => (
                      <div
                        key={fb.feedback_id}
                        className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[11.5px]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-[var(--text-2)]">
                            {fb.severity}
                          </span>
                          <span className="truncate font-medium text-[var(--text)]">{fb.title}</span>
                        </div>
                        <span className="flex-none rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                          {fb.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 2. BREADBOARD & LIVING PROTOTYPE MODE */}
          {mode === 'wireframe' && (
            <div className="mx-auto flex w-full max-w-[1040px] flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <fieldset
                  aria-label="切换面包板与可交互活原型"
                  className="m-0 inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--panel)] p-0.5"
                >
                  <button
                    type="button"
                    aria-pressed={wfSubMode === 'breadboard'}
                    onClick={() => setWfSubMode('breadboard')}
                    className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-[11.5px] font-medium transition-colors ${
                      wfSubMode === 'breadboard'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Layers className="h-3.5 w-3.5" />
                    面包板 Breadboard
                  </button>
                  <button
                    type="button"
                    aria-pressed={wfSubMode === 'prototype'}
                    onClick={() => setWfSubMode('prototype')}
                    className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-[11.5px] font-medium transition-colors ${
                      wfSubMode === 'prototype'
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Play className="h-3.5 w-3.5" />
                    可交互活原型 (HTML)
                    {hasPrototypeHtml && (
                      <span className="h-1.5 w-1.5 rounded-full bg-[var(--tone-emerald-text)]" />
                    )}
                  </button>
                </fieldset>

                {wfSubMode === 'breadboard' ? (
                  editingWf ? (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setWfDraft(node.wireframe_blocks ?? []);
                          setEditingWf(false);
                        }}
                        className="min-h-8 px-2.5 text-xs"
                      >
                        取消
                      </Button>
                      <Button
                        variant="primary"
                        disabled={patchScreen.isPending}
                        onClick={() => void handleSaveWireframe()}
                        className="min-h-8 px-3 text-xs"
                      >
                        <Save className="h-3.5 w-3.5" />
                        保存面包板
                      </Button>
                    </div>
                  ) : (
                    <Button
                      variant="ghost"
                      onClick={() => setEditingWf(true)}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      编辑区块
                    </Button>
                  )
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <fieldset
                      aria-label="活原型视口"
                      className="m-0 inline-flex rounded-[9px] border border-[var(--border)] bg-[var(--panel)] p-0.5"
                    >
                      <button
                        type="button"
                        aria-pressed={protoViewport === 'desktop'}
                        onClick={() => setProtoViewport('desktop')}
                        className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium ${
                          protoViewport === 'desktop'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <Monitor className="h-3 w-3" />
                        桌面 1440×900
                      </button>
                      <button
                        type="button"
                        aria-pressed={protoViewport === 'mobile'}
                        onClick={() => setProtoViewport('mobile')}
                        className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium ${
                          protoViewport === 'mobile'
                            ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <Smartphone className="h-3 w-3" />
                        移动 390×844
                      </button>
                    </fieldset>
                    <Button
                      variant={editingProtoHtml ? 'primary' : 'ghost'}
                      onClick={() => setEditingProtoHtml((v) => !v)}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      <Code2 className="h-3.5 w-3.5" />
                      {editingProtoHtml ? '收起 HTML 编辑' : '编辑原型 HTML'}
                    </Button>
                  </div>
                )}
              </div>

              {wfSubMode === 'breadboard' ? (
                <>
                  <WireframePreview
                    blocks={editingWf ? wfDraft : node.wireframe_blocks}
                    title={`${node.title} (${node.route})`}
                    connections={breadboardConnections}
                    hasPrototype={hasPrototypeHtml}
                  />

                  {editingWf && (
                    <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4">
                      {wfDraft.map((b, idx) => (
                        <div key={b.id} className="flex flex-wrap items-center gap-2">
                          <input
                            aria-label={`区块 ${idx + 1} 名称`}
                            value={b.label}
                            onChange={(e) =>
                              setWfDraft((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, label: e.target.value } : x)),
                              )
                            }
                            placeholder="交互载体 / 区块标题"
                            className="h-8 min-w-[150px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)]"
                          />
                          <input
                            aria-label={`区块 ${idx + 1} 说明`}
                            value={b.note ?? ''}
                            onChange={(e) =>
                              setWfDraft((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)),
                              )
                            }
                            placeholder="交互说明 / Affordance 备注"
                            className="h-8 min-w-[160px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)]"
                          />
                          <select
                            aria-label={`区块 ${idx + 1} 类型`}
                            value={b.kind}
                            onChange={(e) =>
                              setWfDraft((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, kind: e.target.value as WireframeBlockKind } : x,
                                ),
                              )
                            }
                            className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                          >
                            {BLOCK_KINDS.map((k) => (
                              <option key={k.value} value={k.value}>
                                {k.label}
                              </option>
                            ))}
                          </select>
                          <select
                            aria-label={`区块 ${idx + 1} 栅格列宽`}
                            value={b.span}
                            onChange={(e) =>
                              setWfDraft((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, span: Number(e.target.value) } : x)),
                              )
                            }
                            className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 font-mono text-xs text-[var(--text)]"
                          >
                            {[3, 4, 6, 8, 9, 12].map((sp) => (
                              <option key={sp} value={sp}>
                                {sp}/12 列
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            aria-label="删除区块"
                            onClick={() => setWfDraft((prev) => prev.filter((_, i) => i !== idx))}
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                      <Button
                        variant="ghost"
                        onClick={() =>
                          setWfDraft((prev) => [
                            ...prev,
                            { id: `wf-${Date.now().toString(36)}`, label: '新区块', kind: 'panel', span: 6 },
                          ])
                        }
                        className="mt-1 min-h-8 self-start px-2.5 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        添加面包板区块
                      </Button>
                    </div>
                  )}
                </>
              ) : (
                <div className="flex flex-col gap-3">
                  {editingProtoHtml && (
                    <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--accent)]/40 bg-[var(--panel)] p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-semibold text-[var(--text)]">
                          独立活原型 HTML（沙盒实时渲染，不污染 graph.json）
                        </span>
                        <div className="flex items-center gap-2">
                          <Button
                            variant="ghost"
                            onClick={() => {
                              setProtoHtmlDraft(node.prototype_html ?? '');
                              setEditingProtoHtml(false);
                            }}
                            className="min-h-7.5 px-2.5 text-xs"
                          >
                            取消
                          </Button>
                          <Button
                            variant="primary"
                            disabled={patchScreen.isPending}
                            onClick={() => void handleSavePrototype()}
                            className="min-h-7.5 px-3 text-xs"
                          >
                            <Save className="h-3.5 w-3.5" />
                            保存原型
                          </Button>
                        </div>
                      </div>
                      <textarea
                        aria-label="活原型 HTML 源码"
                        rows={10}
                        value={protoHtmlDraft}
                        onChange={(e) => setProtoHtmlDraft(e.target.value)}
                        placeholder="<!doctype html><html><body>...</body></html>"
                        className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 font-mono text-[11.5px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  )}

                  {activePrototypeHtml.trim() ? (
                    <div
                      ref={protoBoxRef}
                      className="flex w-full items-center justify-center overflow-hidden rounded-2xl border border-[var(--border)] bg-[#161513] p-3"
                    >
                      {protoViewport === 'desktop' ? (
                        <div
                          style={{ width: protoDesktopW, height: protoDesktopH }}
                          className="relative overflow-hidden rounded-xl border border-white/10 bg-white shadow-[var(--shadow-md)]"
                        >
                          <iframe
                            title={`${node.title} 桌面可交互活原型`}
                            srcDoc={activePrototypeHtml}
                            sandbox="allow-scripts"
                            style={{
                              width: DESKTOP_W,
                              height: DESKTOP_H,
                              transform: `scale(${protoDesktopScale})`,
                              transformOrigin: 'top left',
                            }}
                            className="border-0"
                          />
                        </div>
                      ) : (
                        <div
                          style={{ width: protoMobileW, height: protoMobileH }}
                          className="relative overflow-hidden rounded-[22px] border-2 border-white/15 bg-white shadow-[var(--shadow-md)]"
                        >
                          <iframe
                            title={`${node.title} 移动端可交互活原型`}
                            srcDoc={activePrototypeHtml}
                            sandbox="allow-scripts"
                            style={{
                              width: MOBILE_W,
                              height: MOBILE_H,
                              transform: `scale(${protoMobileScale})`,
                              transformOrigin: 'top left',
                            }}
                            className="border-0"
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel)] py-16 text-center">
                      <Code2 className="h-6 w-6 text-[var(--muted)]" />
                      <div className="flex flex-col gap-1">
                        <span className="text-[13px] font-medium text-[var(--text)]">
                          该页面尚未编写可交互活原型 HTML
                        </span>
                        <span className="text-xs text-[var(--muted)]">
                          可直接粘贴自包含 HTML/CSS/JS，或由 Agent 生成单屏原型后在此沙盒点击验证。
                        </span>
                      </div>
                      <Button
                        variant="primary"
                        onClick={() => setEditingProtoHtml(true)}
                        className="min-h-8 px-3 text-xs"
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        编写原型 HTML
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 3. VISUAL COMP MODE (Zero-Crop Darkroom Mat + Compare + Annotate) */}
          {mode === 'comp' && (
            <div className="mx-auto flex w-full max-w-[960px] flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                {slots.length > 0 && (
                  <div className="inline-flex rounded-[9px] border border-[var(--border)] bg-[var(--panel)] p-0.5">
                    {slots.map((s, idx) => {
                      const portrait = ['mobile', 'ios', 'android'].includes(s.platform.toLowerCase());
                      return (
                        <button
                          key={s.cell_key}
                          type="button"
                          onClick={() => {
                            setSlotIdx(idx);
                            setCompSubMode('view');
                          }}
                          className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium ${
                            idx === slotIdx
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {portrait ? <Smartphone className="h-3 w-3" /> : <Monitor className="h-3 w-3" />}
                          {portrait ? '移动端' : '桌面端'}
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2">
                  {compSubMode === 'view' && screenRegions.length > 0 && (
                    <button
                      type="button"
                      aria-pressed={showRegionOverlay}
                      onClick={() => setShowRegionOverlay((v) => !v)}
                      className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[9px] border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                        showRegionOverlay
                          ? 'border-[#f59e0b]/60 bg-[#f59e0b]/15 text-[#d97706] dark:text-[#fbbf24]'
                          : 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      显示区域标注 ({screenRegions.length})
                    </button>
                  )}
                  <div className="inline-flex rounded-[9px] border border-[var(--border)] bg-[var(--panel)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setCompSubMode('view')}
                      className={`min-h-7.5 cursor-pointer rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium ${
                        compSubMode === 'view'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      单图审阅
                    </button>
                    <button
                      type="button"
                      disabled={!prevImg || !activeImg}
                      onClick={() => setCompSubMode('compare')}
                      className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium disabled:opacity-40 ${
                        compSubMode === 'compare'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Columns2 className="h-3 w-3" />
                      版本对比
                    </button>
                    <button
                      type="button"
                      disabled={!activeRev?.run_id || !activeRev.artifact_id}
                      onClick={() => setCompSubMode('annotate')}
                      className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium disabled:opacity-40 ${
                        compSubMode === 'annotate'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Crosshair className="h-3 w-3" />
                      图上批注
                    </button>
                  </div>
                </div>
              </div>

              {!activeImg ? (
                <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel)] py-20 text-center text-xs text-[var(--muted)]">
                  该页面尚未产出 4K 视觉稿，可先在「面包板 / 原型」阶段推演结构，或使用 `genimages suite run`
                  生产。
                </div>
              ) : compSubMode === 'compare' && prevImg ? (
                <div
                  className={`mx-auto flex flex-col gap-3 ${isPortraitSlot ? 'w-full max-w-[380px]' : 'w-full'}`}
                >
                  <div className="flex items-center justify-between text-[11.5px] font-medium">
                    <span className="rounded-md bg-[var(--panel)] px-2 py-0.5 text-[var(--muted)]">
                      左侧: v{prevRev?.version}
                    </span>
                    <span className="text-[11px] text-[var(--muted)]">拖动滑块对照</span>
                    <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[var(--accent)]">
                      右侧: v{activeRev?.version}
                    </span>
                  </div>
                  <div className="relative overflow-hidden rounded-2xl border border-[var(--border)] bg-[#161513] shadow-[var(--shadow-md)]">
                    <img
                      src={activeImg}
                      alt={`v${activeRev?.version}`}
                      className="block max-h-[68vh] w-full object-contain"
                    />
                    <div
                      style={{ clipPath: `inset(0 ${100 - sliderPct}% 0 0)` }}
                      className="pointer-events-none absolute inset-0"
                    >
                      <img
                        src={prevImg}
                        alt={`v${prevRev?.version}`}
                        className="block h-full w-full object-contain"
                      />
                    </div>
                    <div
                      style={{ left: `${sliderPct}%` }}
                      className="pointer-events-none absolute inset-y-0 w-0.5 bg-[var(--accent)]"
                    />
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={sliderPct}
                      aria-label="版本对比滑块"
                      onChange={(e) => setSliderPct(Number(e.target.value))}
                      className="absolute inset-0 h-full w-full cursor-ew-resize opacity-0"
                    />
                  </div>
                </div>
              ) : compSubMode === 'annotate' && activeRev?.run_id && activeRev.path ? (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]">
                  <PinnedCommentCanvas
                    runId={activeRev.run_id}
                    artifactPath={activeRev.path}
                    artifactLabel={`${node.title} v${activeRev.version}`}
                    comments={matchedArtifact?.review?.comments ?? []}
                    busy={reviewMutation.isPending}
                    onAddComment={handleAddComment}
                  />
                </div>
              ) : (
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-center rounded-2xl border border-[var(--border)] bg-[#161513] p-3 ring-1 ring-inset ring-black/10 shadow-[var(--shadow-sm)]">
                    <div
                      className={`relative inline-block overflow-hidden rounded-lg ${isPortraitSlot ? 'max-w-[380px]' : 'w-full'}`}
                    >
                      <SmartImage
                        src={activeImg}
                        alt={`${node.title} v${activeRev?.version ?? 1}`}
                        className="block max-h-[70vh] w-full object-contain"
                      />
                      {showRegionOverlay && screenRegions.length > 0 && (
                        <div
                          aria-label="4K 视觉稿区域标注层"
                          className="pointer-events-none absolute inset-0"
                        >
                          {screenRegions.map((reg) => {
                            const [x, y, w, h] = reg.bbox;
                            const isHot = hoveredRegionId === reg.region_id;
                            return (
                              <div
                                key={reg.region_id}
                                style={{
                                  left: `${x * 100}%`,
                                  top: `${y * 100}%`,
                                  width: `${w * 100}%`,
                                  height: `${h * 100}%`,
                                }}
                                className={`absolute rounded-[4px] border-2 border-dashed transition-colors ${
                                  isHot
                                    ? 'border-[#fbbf24] bg-[#fbbf24]/20 shadow-[0_0_0_1px_rgba(251,191,36,0.5)]'
                                    : 'border-[#f59e0b]/85 bg-[#f59e0b]/10'
                                }`}
                              >
                                <span className="inline-flex max-w-full items-center gap-1 truncate rounded-br-[4px] bg-[#161513]/88 px-1.5 py-0.5 font-mono text-[10px] leading-none font-semibold text-[#fbbf24] shadow-sm">
                                  {reg.label || reg.region_id}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Compact Region -> Component Binding Strip */}
                  {screenRegions.length > 0 && (
                    <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-semibold text-[var(--text-2)]">
                          区域坐标与组件映射 ({screenRegions.length})
                        </span>
                        <span className="font-mono text-[10px] text-[var(--muted)]">
                          悬停条目可在 4K 图上高亮对应 bbox
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {screenRegions.map((reg) => {
                          const matchedComps = effectiveComponents.filter((c) =>
                            (c.region_bindings ?? []).some(
                              (rb) => rb === reg.region_id || rb.endsWith(`#${reg.region_id}`),
                            ),
                          );
                          const [, , w, h] = reg.bbox;
                          const isHot = hoveredRegionId === reg.region_id;
                          return (
                            <div
                              key={reg.region_id}
                              onMouseEnter={() => setHoveredRegionId(reg.region_id)}
                              onMouseLeave={() => setHoveredRegionId(null)}
                              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition-colors ${
                                isHot
                                  ? 'border-[#f59e0b] bg-[#f59e0b]/10 text-[var(--text)]'
                                  : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text-2)]'
                              }`}
                            >
                              <code className="font-mono text-[10.5px] font-semibold text-[var(--text)]">
                                {reg.label || reg.region_id}
                              </code>
                              <span className="font-mono text-[9.5px] text-[var(--muted)]">
                                {Math.round(w * 100)}%×{Math.round(h * 100)}%
                              </span>
                              {matchedComps.map((c) => (
                                <span
                                  key={c.component_id}
                                  className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[9.5px] font-medium text-[var(--accent)]"
                                >
                                  → {c.name}
                                </span>
                              ))}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 4. LIVE PROTOTYPE MODE (Scaled 1440x900 Desktop / 390x844 Mobile Sandbox) */}
          {mode === 'live' && (
            <div className="mx-auto flex w-full max-w-[1080px] flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <fieldset
                    aria-label="活体视口"
                    className="m-0 inline-flex rounded-[9px] border border-[var(--border)] bg-[var(--panel)] p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setLiveViewport('desktop')}
                      className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium ${
                        liveViewport === 'desktop'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      <Monitor className="h-3 w-3" />
                      桌面 1440
                    </button>
                    <button
                      type="button"
                      onClick={() => setLiveViewport('mobile')}
                      className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-[7px] px-2.5 py-1 text-[11.5px] font-medium ${
                        liveViewport === 'mobile'
                          ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      <Smartphone className="h-3 w-3" />
                      移动 390
                    </button>
                  </fieldset>
                  {activeImg && (
                    <Button
                      variant={liveSplit ? 'primary' : 'ghost'}
                      onClick={() => setLiveSplit((v) => !v)}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      <Columns2 className="h-3.5 w-3.5" />
                      {liveSplit ? '退出对照' : '与 4K 视觉稿并排对照'}
                    </Button>
                  )}
                </div>
                {liveHref && (
                  <a
                    href={liveHref}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-mono text-[11.5px] text-[var(--accent)] hover:underline"
                  >
                    {liveHref}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              {liveHref ? (
                <div className={liveSplit ? 'grid grid-cols-1 gap-4 xl:grid-cols-2' : 'flex justify-center'}>
                  {liveSplit && activeImg && (
                    <div className="flex flex-col gap-1.5 rounded-2xl border border-[var(--border)] bg-[#161513] p-3">
                      <span className="text-[11px] font-medium text-white/70">设计视觉稿 (Comp)</span>
                      <SmartImage
                        src={activeImg}
                        alt={node.title}
                        className="max-h-[60vh] w-full rounded-lg object-contain"
                      />
                    </div>
                  )}
                  <div
                    ref={liveBoxRef}
                    className="flex w-full items-center justify-center overflow-hidden rounded-2xl border border-[var(--border)] bg-[#161513] p-3"
                  >
                    {liveViewport === 'desktop' ? (
                      <div
                        style={{ width: desktopScaledW, height: desktopScaledH }}
                        className="relative overflow-hidden rounded-xl border border-white/10 bg-white shadow-[var(--shadow-md)]"
                      >
                        <iframe
                          key={`${liveHref}-studio-desktop`}
                          title={`${node.title} 桌面活体交互`}
                          src={liveHref}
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
                        className="relative overflow-hidden rounded-[22px] border-2 border-white/15 bg-white shadow-[var(--shadow-md)]"
                      >
                        <iframe
                          key={`${liveHref}-studio-mobile`}
                          title={`${node.title} 移动端活体交互`}
                          src={liveHref}
                          style={{
                            width: MOBILE_W,
                            height: MOBILE_H,
                            transform: `scale(${mobileScale})`,
                            transformOrigin: 'top left',
                          }}
                          className="border-0"
                        />
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel)] px-6 py-20 text-center text-xs text-[var(--muted)]">
                  <p className="m-0">
                    尚未配置产品的运行态地址，可在「简报与规范 →
                    产品简报」中配置运行态预览服务地址（live_base_url）后实时预览。
                  </p>
                  {onOpenFoundations && (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={onOpenFoundations}
                      className="min-h-8 border border-[var(--border)] px-3 text-xs text-[var(--accent)]"
                    >
                      <Globe className="h-3.5 w-3.5" />
                      前往产品简报配置
                    </Button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* 5. AUDIT MODE (True Per-Route Findings or Unaudited Probe Guide) */}
          {mode === 'audit' && (
            <div className="mx-auto flex w-full max-w-[780px] flex-col gap-4">
              {!hasAuditEvidence ? (
                <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
                  <div className="flex items-center gap-2">
                    <Terminal className="h-4 w-4 text-[var(--accent)]" />
                    <h3 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">
                      该路由尚未执行活页探针
                    </h3>
                  </div>
                  <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                    为避免首页探针结果误克隆到未实测页面，工作台仅展示针对{' '}
                    <code className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[11px]">
                      {node.route || '/'}
                    </code>{' '}
                    路由真实执行的走查证据。运行下方命令后刷新即可聚合本屏明细：
                  </p>
                  <pre className="m-0 overflow-x-auto rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 font-mono text-[11.5px] text-[var(--text)] select-all">
                    {probeCmd}
                  </pre>
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      onClick={() => void copyToClipboard(probeCmd, '已复制探针命令')}
                      className="min-h-8 px-3 text-xs"
                    >
                      <ClipboardCopy className="h-3.5 w-3.5" />
                      复制探针命令
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="m-0 text-[14px] font-semibold text-[var(--text)]">
                      本屏体验与视觉还原证据
                    </h3>
                    <span className="font-mono text-[11px] text-[var(--muted)]">路由 {node.route}</span>
                  </div>

                  {(coverageGaps.length > 0 || isStale) && (
                    <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/35 p-3.5 text-xs text-[var(--tone-amber-text)]">
                      <div className="flex items-center gap-2 font-semibold">
                        <AlertTriangle className="h-4 w-4 flex-none" />
                        <span>
                          {isStale && coverageGaps.length > 0
                            ? '探针证据已过期且覆盖不完整，请重新运行完整探针'
                            : isStale
                              ? '探针证据已过期，当前原型已变更，请重新实测'
                              : '探针覆盖不完整，尚不能判定本屏通过'}
                        </span>
                      </div>
                      {isStale && (
                        <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                          过期原因：{staleReason || '页面原型或内容哈希已更新，需重新运行探针以刷新证据。'}
                        </p>
                      )}
                      {coverageGaps.length > 0 && (
                        <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-[11.5px] text-[var(--text-2)]">
                          {coverageGaps.map((gap) => (
                            <li key={gap} className="font-mono">
                              {gap}
                            </li>
                          ))}
                        </ul>
                      )}
                      <pre className="m-0 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 font-mono text-[11px] text-[var(--text)] select-all">
                        {probeCmd}
                      </pre>
                      <div className="flex justify-end">
                        <Button
                          variant="ghost"
                          onClick={() => void copyToClipboard(probeCmd, '已复制重跑探针命令')}
                          className="min-h-7.5 px-2.5 text-xs"
                        >
                          <ClipboardCopy className="h-3.5 w-3.5" />
                          复制重跑命令
                        </Button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                      <div className="text-[11px] text-[var(--muted)]">阻断缺陷 (P0/P1)</div>
                      <div
                        className={`mt-1 font-mono text-2xl font-bold ${
                          hardDefects > 0
                            ? 'text-[var(--danger)]'
                            : isAudited && coverageGaps.length === 0 && !isStale
                              ? 'text-[var(--tone-emerald-text)]'
                              : 'text-[var(--tone-amber-text)]'
                        }`}
                      >
                        {hardDefects}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5">
                      <div className="text-[11px] text-[var(--muted)]">探针建议项 (P2)</div>
                      <div className="mt-1 font-mono text-2xl font-bold text-[var(--tone-amber-text)]">
                        {screenAudit?.advisory_count ?? 0}
                      </div>
                    </div>
                  </div>

                  {/* Findings List */}
                  <div className="flex flex-col gap-2">
                    <div className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                      本屏探针发现明细 ({auditFindings.length})
                    </div>
                    {isCleanAuditPass ? (
                      <div className="flex items-center gap-2 rounded-xl border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/20 px-3.5 py-3 text-xs text-[var(--tone-emerald-text)]">
                        <CheckCircle2 className="h-4 w-4 flex-none" />
                        <span>本屏实测探针无阻断缺陷与违规项，交互热区、溢出与可访问性状态良好。</span>
                      </div>
                    ) : auditFindings.length === 0 && hardDefects > 0 ? (
                      <div className="flex items-center gap-2 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-3 text-xs text-[var(--danger)]">
                        <AlertTriangle className="h-4 w-4 flex-none" />
                        <span>
                          本屏实测存在 {hardDefects}{' '}
                          项阻断缺陷（P0/P1），当前未展开具体明细，请检查探针原始报告并修复后重新执行。
                        </span>
                      </div>
                    ) : auditFindings.length === 0 ? (
                      <div className="flex items-center gap-2 rounded-xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/25 px-3.5 py-3 text-xs text-[var(--tone-amber-text)]">
                        <AlertTriangle className="h-4 w-4 flex-none" />
                        <span>
                          当前未列出具体违规明细，但由于探针证据{isStale ? '已过期' : '覆盖不完整'}
                          ，不能判定为通过，请重新运行上方探针命令。
                        </span>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {auditFindings.map((f) => {
                          const isHard = /p0|p1|error|critical|serious/i.test(f.severity);
                          return (
                            <div
                              key={`${f.rule}:${f.severity}:${f.message}`}
                              className="flex flex-col gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <AlertTriangle
                                    className={`h-3.5 w-3.5 flex-none ${
                                      isHard ? 'text-[var(--danger)]' : 'text-[var(--tone-amber-text)]'
                                    }`}
                                  />
                                  <span className="truncate font-mono text-[11.5px] font-semibold text-[var(--text)]">
                                    {f.rule}
                                  </span>
                                  {f.engine && (
                                    <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.2 font-mono text-[9.5px] text-[var(--muted)]">
                                      {f.engine}
                                    </span>
                                  )}
                                </div>
                                <span
                                  className={`flex-none rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                    isHard
                                      ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                      : 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                                  }`}
                                >
                                  {f.severity}
                                </span>
                              </div>
                              <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">
                                {f.message}
                              </p>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {(screenAudit?.visual_diffs?.length ?? 0) > 0 && (
                    <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3">
                      <div className="text-[11px] font-semibold text-[var(--muted)]">
                        Visual Diff 基准匹配
                      </div>
                      {screenAudit?.visual_diffs.map((c) => (
                        <div
                          key={c.binding_id}
                          className="flex items-center justify-between rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-xs"
                        >
                          <span className="font-medium text-[var(--text)]">{c.label || c.binding_id}</span>
                          <span className="font-mono text-[11px] text-[var(--text-2)]">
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
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Right 340px Context Rail */}
        <aside className="flex w-full flex-none flex-col gap-5 overflow-y-auto border-t border-[var(--border)] bg-[var(--panel)] p-5 lg:w-[340px] lg:border-t-0 lg:border-l">
          {/* Flow Jumps */}
          {outgoingEdges.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                下游流转
              </span>
              <div className="flex flex-wrap gap-1.5">
                {outgoingEdges.map((edge) => {
                  const targetNode = project.flow.nodes.find((n) => n.screen_id === edge.to_screen);
                  const exists = screenIds.has(edge.to_screen);
                  return (
                    <button
                      key={edge.edge_id}
                      type="button"
                      disabled={!exists}
                      onClick={() => exists && onSelectScreen?.(edge.to_screen)}
                      className="min-h-7.5 cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11.5px] text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)] disabled:opacity-45"
                    >
                      {edge.trigger || '前往'} → {targetNode?.title ?? edge.to_screen}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Screen Assets with Resource Picker */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                <Package className="h-3.5 w-3.5" />
                本屏素材 ({boundProductAssets.length + dedupCustomBoundAssets.length})
              </span>
              <button
                type="button"
                onClick={() => setAssetPickerOpen(true)}
                className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-1.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
              >
                <Plus className="h-3 w-3" />
                挑选绑定
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              {boundProductAssets.map((a) => (
                <div
                  key={a.asset_id}
                  className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2"
                >
                  {a.thumb_url && (
                    <div className="h-9 w-9 flex-none overflow-hidden rounded-lg bg-[#161513]">
                      <SmartImage
                        src={a.thumb_url}
                        alt={a.asset_id}
                        className="h-full w-full object-contain"
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div
                      title={a.label || a.asset_id}
                      className="truncate text-[11.5px] font-semibold text-[var(--text)]"
                    >
                      {a.label || a.asset_id}
                    </div>
                    <div className="truncate font-mono text-[10px] text-[var(--muted)]">{a.asset_id}</div>
                  </div>
                </div>
              ))}
              {dedupCustomBoundAssets.map((ref) => (
                <div
                  key={ref.resource_id}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-2.5 py-2 text-[11.5px]"
                >
                  <span className="truncate font-medium text-[var(--text)]">
                    {ref.title || ref.resource_id}
                  </span>
                  <span className="font-mono text-[10px] text-[var(--muted)]">{ref.provider}</span>
                </div>
              ))}
              {boundProductAssets.length === 0 && dedupCustomBoundAssets.length === 0 && (
                <div className="rounded-xl border border-dashed border-[var(--border)] py-4 text-center text-[11px] text-[var(--muted)]">
                  尚未绑定本屏专属素材
                </div>
              )}
            </div>
          </div>

          {/* Visual Version Chain */}
          {revisions.length > 0 && (
            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                视觉版本链 ({revisions.length})
              </span>
              <div className="flex flex-col gap-2">
                {revisions.map((rev) => {
                  const isAdopted = rev.status === 'adopted';
                  return (
                    <div
                      key={rev.revision_id}
                      className={`flex flex-col gap-2 rounded-xl border p-2.5 ${
                        isAdopted
                          ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/20'
                          : 'border-[var(--border)] bg-[var(--bg)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 text-[11.5px]">
                        <span className="font-mono font-bold text-[var(--text)]">v{rev.version}</span>
                        <div className="flex items-center gap-1.5">
                          {rev.review_score != null && (
                            <span className="inline-flex items-center gap-0.5 font-mono text-[10.5px] text-[var(--tone-amber-text)]">
                              <Star className="h-3 w-3 fill-current" />
                              {rev.review_score}/5
                            </span>
                          )}
                          <span className="text-[10.5px] text-[var(--muted)]">
                            {isAdopted ? '已定稿' : rev.status === 'superseded' ? '历史版' : '候选'}
                          </span>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {!isAdopted && project.visual_group && (
                          <Button
                            variant="primary"
                            disabled={adoptMutation.isPending}
                            onClick={() => void handleAdopt(rev.revision_id)}
                            className="min-h-7.5 px-2 text-[11px]"
                          >
                            <CheckCircle2 className="h-3 w-3" />
                            采纳定稿
                          </Button>
                        )}
                        {rev.run_id && (
                          <Button
                            variant="ghost"
                            onClick={() => {
                              if (rev.run_id) openDetail(rev.run_id, rev.artifact_id || null);
                            }}
                            className="min-h-7.5 px-2 text-[11px]"
                          >
                            <ExternalLink className="h-3 w-3" />
                            原图
                          </Button>
                        )}
                        {rev.run_id && (
                          <Button
                            variant="ghost"
                            onClick={async () => {
                              if (!rev.run_id) return;
                              try {
                                const pkt = await fetchRunFeedback(rev.run_id, rev.artifact_id || undefined);
                                await copyToClipboard(
                                  pkt.markdown || JSON.stringify(pkt, null, 2),
                                  '已复制 Agent 修改指令',
                                );
                              } catch (err) {
                                showToast(err instanceof Error ? err.message : '复制失败');
                              }
                            }}
                            className="min-h-7.5 px-2 text-[11px]"
                          >
                            <ClipboardCopy className="h-3 w-3" />给 Agent
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </aside>
      </div>

      <ResourcePickerDrawer
        open={assetPickerOpen}
        title={`为「${node.title}」绑定跨工作台素材`}
        defaultProvider="genimages"
        onClose={() => setAssetPickerOpen(false)}
        onPick={handlePickAsset}
      />
    </dialog>
  );
}
