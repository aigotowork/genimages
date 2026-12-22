import { useAgentUiStore } from '@/features/agent-hub/agentStore';
import {
  useCreateProductBriefMutation,
  usePatchProductBriefMutation,
  useProductBriefsQuery,
} from '@/shared/api/agentQueries';
import type { AgentTaskKind, AssetBriefKind } from '@/shared/api/agentTypes';
import { usePatchProductConceptMutation } from '@/shared/api/queries';
import type {
  ExplorationTopic,
  MoodboardItem,
  ProductProjectSnapshot,
  ResourceCatalogItem,
  ScreenRegionOverlay,
  WorkspaceSlot,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { SmartImage } from '@/shared/ui/SmartImage';
import { safeImageUrl } from '@/shared/utils/safeHref';
import {
  ArrowRight,
  Bot,
  Box,
  Check,
  ClipboardList,
  Code2,
  ExternalLink,
  Layers,
  Maximize2,
  Monitor,
  Pin,
  Play,
  Plus,
  Scan,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ResourcePickerDrawer } from './ResourcePickerDrawer';
import { WireframePreview } from './WireframePreview';
import type { SelectedDeskObject } from './sliceTypes';

export interface SliceDeskCanvasProps {
  project: ProductProjectSnapshot;
  screenId: string;
  selected: SelectedDeskObject | null;
  onSelect: (obj: SelectedDeskObject | null) => void;
  onSwitchSlice: (screenId: string) => void;
  onOpenFullStudio: (
    screenId: string,
    initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit',
  ) => void;
}

const CONN_DOT_CLS: Record<string, string> = {
  primary: 'bg-[var(--accent)]',
  branch: 'bg-[var(--text-2)]',
  modal: 'bg-[var(--warning)]',
  error: 'bg-[var(--danger)]',
};

function normalizeBbox(bbox: [number, number, number, number]): [number, number, number, number] {
  const [x, y, w, h] = bbox;
  const isUnit = Math.max(x, y, w, h) <= 1.001;
  return isUnit ? [x * 100, y * 100, w * 100, h * 100] : [x, y, w, h];
}

function pickRelevantTopics(
  project: ProductProjectSnapshot,
  screenId: string,
  screenTitle: string,
): ExplorationTopic[] {
  const topics = project.feature_space?.topics ?? [];
  const screenRef = `screen:${screenId}`;
  const matched = topics.filter((t) => {
    const refs = t.affected_refs ?? [];
    if (refs.includes(screenRef) || refs.includes(screenId)) return true;
    if (t.status === 'exploring') return true;
    const hay = `${t.title} ${t.problem_md}`.toLowerCase();
    if (screenTitle && hay.includes(screenTitle.toLowerCase())) return true;
    return false;
  });
  return matched;
}

function pickSlotLabel(slot: WorkspaceSlot): string {
  const plat = slot.platform === 'mobile' ? 'Mobile' : slot.platform === 'web' ? 'Web' : slot.platform;
  return slot.state && slot.state !== 'default' ? `${plat}·${slot.state}` : plat;
}

export function SliceDeskCanvas({
  project,
  screenId,
  selected,
  onSelect,
  onSwitchSlice,
  onOpenFullStudio,
}: SliceDeskCanvasProps) {
  const [showRegions, setShowRegions] = useState(true);
  const openAgentDrawer = useAgentUiStore((s) => s.openAgentDrawer);
  const briefsQuery = useProductBriefsQuery(project.id);
  const createBrief = useCreateProductBriefMutation();
  const patchBrief = usePatchProductBriefMutation();
  const [showNewBrief, setShowNewBrief] = useState(false);
  const [briefTitle, setBriefTitle] = useState('');
  const [briefKind, setBriefKind] = useState<AssetBriefKind>('comp');
  const [briefPrompt, setBriefPrompt] = useState('');
  const [hoveredRegion, setHoveredRegion] = useState<{ screenId: string; regionId: string } | null>(null);
  const [slotIndex, setSlotIndex] = useState(0);
  const [protoViewport, setProtoViewport] = useState<'mobile' | 'desktop'>('mobile');
  const [protoStageWidth, setProtoStageWidth] = useState(0);
  const [pinScopeState, setPinScopeState] = useState<{ screenId: string; mode: 'slice' | 'all' } | null>(
    null,
  );
  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeTopicIdx, setActiveTopicIdx] = useState(0);
  const protoStageRef = useRef<HTMLDivElement | null>(null);

  const patchConcept = usePatchProductConceptMutation();
  const showToast = useToastStore((s) => s.showToast);

  const nodes = project.flow?.nodes ?? [];
  const nodeIndex = nodes.findIndex((n) => n.screen_id === screenId);
  const node = nodeIndex >= 0 ? nodes[nodeIndex] : nodes[0];

  const sliceNum = String((nodeIndex >= 0 ? nodeIndex : 0) + 1).padStart(2, '0');
  const hasProto = Boolean(node?.prototype_html?.trim());

  useEffect(() => {
    if (protoViewport !== 'desktop' || !hasProto) return;
    const el = protoStageRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth;
      if (w > 0) setProtoStageWidth(w);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [protoViewport, hasProto]);

  const nodeTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const n of nodes) map.set(n.screen_id, n.title);
    return map;
  }, [nodes]);

  const featureTitleMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const f of project.feature_space?.features ?? []) map.set(f.feature_id, f.title);
    return map;
  }, [project.feature_space?.features]);

  const entityNameMap = useMemo(() => {
    const map = new Map<string, string>();
    for (const e of project.architecture?.entities ?? []) map.set(e.entity_id, e.name);
    return map;
  }, [project.architecture?.entities]);

  const moodboard = project.concept?.moodboard ?? [];
  const slicePinTag = node ? `screen:${node.screen_id}` : '';
  const sliceMoodboard = useMemo(
    () => (slicePinTag ? moodboard.filter((m) => (m.tags ?? []).includes(slicePinTag)) : []),
    [moodboard, slicePinTag],
  );
  const pinScopeOverride =
    pinScopeState && node && pinScopeState.screenId === node.screen_id ? pinScopeState.mode : null;
  const pinScope: 'slice' | 'all' = pinScopeOverride ?? (sliceMoodboard.length > 0 ? 'slice' : 'all');
  const pinnedItems = useMemo(
    () => (pinScope === 'slice' ? sliceMoodboard : moodboard).slice(0, 6),
    [moodboard, sliceMoodboard, pinScope],
  );
  const selectedMoodIds = useMemo(() => new Set(moodboard.map((m) => m.resource_id)), [moodboard]);

  const relevantTopics = useMemo(
    () => (node ? pickRelevantTopics(project, node.screen_id, node.title) : []),
    [project, node],
  );
  const activeTopic = relevantTopics[Math.min(activeTopicIdx, Math.max(0, relevantTopics.length - 1))];

  if (!node) {
    return (
      <div className="flex flex-1 items-center justify-center bg-[var(--bg)] p-8 text-xs text-[var(--muted)]">
        当前项目暂无页面切片，请点击左侧「+」创建第一个页面。
      </div>
    );
  }

  const blocks = node.wireframe_blocks?.length ? node.wireframe_blocks : (node.wireframe ?? []);
  const outgoingEdges = (project.flow?.edges ?? []).filter((e) => e.from_screen === node.screen_id);
  const slots = node.slots ?? [];
  const activeSlot = slots[Math.min(slotIndex, Math.max(0, slots.length - 1))] ?? null;
  const compImgSrc = safeImageUrl(
    activeSlot?.active_revision?.file_url ?? activeSlot?.active_revision?.thumb_url,
  );
  const regions: ScreenRegionOverlay[] = node.regions ?? [];
  const hoveredRegionId =
    hoveredRegion && hoveredRegion.screenId === node.screen_id ? hoveredRegion.regionId : null;

  const hasLiveUrl = Boolean(project.live_base_url?.trim());

  const isBreadboardSelected = selected?.kind === 'breadboard' && selected.screenId === node.screen_id;
  const isCompSelected = selected?.kind === 'comp' && selected.screenId === node.screen_id;
  const isProtoSelected = selected?.kind === 'prototype' && selected.screenId === node.screen_id;
  const isTopicSelected = Boolean(
    activeTopic && selected?.kind === 'exploration' && selected.topicId === activeTopic.topic_id,
  );

  const desktopScale = protoStageWidth > 0 ? Math.min(1, protoStageWidth / 1280) : 0.35;
  const desktopScaledHeight = Math.max(220, Math.round(800 * desktopScale));

  const handlePickPin = async (item: ResourceCatalogItem, note: string) => {
    const nextTags = Array.from(new Set([...(item.tags ?? []), `screen:${node.screen_id}`]));
    const nextItem: MoodboardItem = {
      item_id: `mb_${Date.now().toString(36)}`,
      provider: item.provider,
      resource_id: item.resource_id,
      title: item.title,
      url: item.url,
      image_url: item.image_url,
      note,
      tags: nextTags,
    };
    const existing = moodboard.filter((m) => m.resource_id !== item.resource_id);
    try {
      await patchConcept.mutateAsync({
        projectId: project.id,
        payload: { moodboard: [nextItem, ...existing] },
      });
      showToast(`已贴入灵感切片：${item.title}`);
      setPickerOpen(false);
    } catch {
      showToast('贴入灵感切片失败，请稍后重试');
    }
  };

  return (
    <div
      className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]"
      style={{
        backgroundImage: 'radial-gradient(var(--canvas-dot) 1px, transparent 1px)',
        backgroundSize: '20px 20px',
      }}
    >
      {/* Subtle architectural coordinate strip (not a KPI banner) */}
      <div className="flex flex-none items-center justify-between gap-3 border-b border-[var(--border)]/80 bg-[var(--bg)]/85 px-4 py-2 backdrop-blur-sm">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="rounded border border-[var(--border-strong)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[var(--accent)] tabular-nums">
            SLICE {sliceNum}
          </span>
          <h1 className="m-0 truncate text-[13.5px] font-semibold text-[var(--text)]">{node.title}</h1>
          <span className="hidden truncate font-mono text-[11px] text-[var(--muted)] sm:inline">
            {node.route}
          </span>
        </div>

        <div className="flex flex-none items-center gap-1.5">
          {node.user_goal && (
            <span className="hidden max-w-[340px] truncate text-[11.5px] text-[var(--muted)] lg:inline">
              {node.user_goal}
            </span>
          )}
          <button
            type="button"
            onClick={() => onOpenFullStudio(node.screen_id, 'spec')}
            className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <Maximize2 className="h-3 w-3" />
            完整工作台
          </button>
        </div>
      </div>

      {/* Scrollable Spatial Desk: responsive 3-column primary studio stage (zero viewport clipping) + secondary pinboard/divergence band */}
      <div
        role="presentation"
        onClick={(e) => {
          if (e.target === e.currentTarget) onSelect(null);
        }}
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-4 pb-8 md:px-6 md:pt-5"
      >
        <div className="mx-auto flex w-full max-w-[1680px] flex-col gap-6">
          {/* Primary Above-the-Fold Studio Band: Breadboard | 4K Visual Comp | Living Prototype */}
          <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(250px,0.88fr)_minmax(310px,1.08fr)_minmax(320px,1.04fr)]">
            {/* COL 1 · 面包板逻辑 (Breadboard) */}
            <section aria-label="面包板逻辑" className="flex min-w-0 flex-col">
              <button
                type="button"
                onClick={() => onSelect({ kind: 'breadboard', screenId: node.screen_id })}
                className="mb-2 flex min-h-7 w-full cursor-pointer items-center justify-between gap-2 px-0.5 text-left"
              >
                <span className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-[var(--warning)]">01</span>
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                    面包板逻辑 BREADBOARD
                  </span>
                </span>
                <span className="font-mono text-[10px] text-[var(--muted)] tabular-nums">
                  {blocks.length} 块
                </span>
              </button>

              <div
                className={`flex flex-col gap-2.5 rounded-xl border bg-[var(--panel)] p-2.5 transition-all ${
                  isBreadboardSelected
                    ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect({ kind: 'breadboard', screenId: node.screen_id })}
                  className="min-h-7 w-full cursor-pointer border-0 bg-transparent p-0 text-left"
                >
                  <WireframePreview
                    blocks={blocks}
                    compact={false}
                    mobile
                    title={node.title}
                    connections={[]}
                    hasPrototype={hasProto}
                  />
                </button>

                {/* Interactive outgoing connections */}
                {outgoingEdges.length > 0 && (
                  <div className="flex flex-col gap-1.5 border-t border-dashed border-[var(--border)] pt-2">
                    <span className="px-0.5 font-mono text-[9.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                      跳转流转 · 点击切换切片
                    </span>
                    <div className="flex flex-col gap-1">
                      {outgoingEdges.map((edge) => {
                        const toTitle = nodeTitleMap.get(edge.to_screen) ?? edge.to_screen;
                        return (
                          <button
                            key={edge.edge_id}
                            type="button"
                            onClick={() => onSwitchSlice(edge.to_screen)}
                            className="group flex min-h-7 w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-left text-[11px] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]/50"
                          >
                            <span className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`h-1.5 w-1.5 flex-none rounded-full ${
                                  CONN_DOT_CLS[edge.kind] ?? CONN_DOT_CLS.primary
                                }`}
                              />
                              <span className="truncate text-[var(--text-2)]">{edge.trigger}</span>
                            </span>
                            <span className="flex flex-none items-center gap-1 font-medium text-[var(--text)] group-hover:text-[var(--accent)]">
                              <ArrowRight className="h-3 w-3 text-[var(--muted)] group-hover:text-[var(--accent)]" />
                              <span className="max-w-[96px] truncate">{toTitle}</span>
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Carried features & entities micro-chips */}
                {((node.implements_features?.length ?? 0) > 0 ||
                  (node.touches_entities?.length ?? 0) > 0) && (
                  <div className="flex flex-wrap gap-1 border-t border-[var(--border)]/70 pt-2">
                    {(node.implements_features ?? []).map((fid) => (
                      <span
                        key={fid}
                        title={`承载功能 ${fid}`}
                        className="inline-flex items-center gap-1 rounded border border-[var(--accent-border)]/70 bg-[var(--accent-soft)]/60 px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--accent)]"
                      >
                        <Sparkles className="h-2.5 w-2.5" />
                        {featureTitleMap.get(fid) ?? fid}
                      </span>
                    ))}
                    {(node.touches_entities ?? []).map((eid) => (
                      <span
                        key={eid}
                        title={`触及领域实体 ${eid}`}
                        className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-2)]"
                      >
                        <Box className="h-2.5 w-2.5 text-[var(--muted)]" />
                        {entityNameMap.get(eid) ?? eid}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* COL 2 · 4K 视觉基准 (Visual Comp) */}
            <section aria-label="4K 视觉基准" className="flex min-w-0 flex-col">
              <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-[var(--accent)]">02</span>
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                    4K 视觉基准 COMP
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {slots.length > 1 && (
                    <div className="flex flex-wrap items-center rounded-md border border-[var(--border)] bg-[var(--panel)] p-0.5">
                      {slots.map((s, i) => (
                        <button
                          key={s.cell_key}
                          type="button"
                          onClick={() => setSlotIndex(i)}
                          className={`min-h-7 cursor-pointer rounded px-1.5 py-0.5 font-mono text-[9.5px] transition-colors ${
                            i === slotIndex
                              ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                              : 'text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {pickSlotLabel(s)}
                        </button>
                      ))}
                    </div>
                  )}
                  {regions.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowRegions((v) => !v)}
                      title="切换区域标注叠加层"
                      className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                        showRegions
                          ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Scan className="h-3 w-3" />
                      区域标注
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onOpenFullStudio(node.screen_id, 'comp')}
                    title="全屏批注"
                    aria-label="全屏批注"
                    className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-md border border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
                  >
                    <Maximize2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <div
                className={`group flex w-full flex-col overflow-hidden rounded-xl border transition-all ${
                  compImgSrc
                    ? `bg-[#161513] ${
                        isCompSelected
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                          : 'border-[var(--border-strong)]/60 hover:border-[var(--accent-border)]'
                      }`
                    : `border-dashed bg-[var(--panel-2)]/60 ${
                        isCompSelected
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                          : 'border-[var(--border-strong)] hover:border-[var(--accent-border)]'
                      }`
                }`}
              >
                {compImgSrc ? (
                  <button
                    type="button"
                    onClick={() => onSelect({ kind: 'comp', screenId: node.screen_id })}
                    className="relative flex min-h-[260px] max-h-[420px] w-full cursor-pointer items-center justify-center overflow-hidden border-0 bg-[#161513] p-2 text-left"
                  >
                    <div className="relative inline-flex max-h-[404px] w-full items-center justify-center">
                      <SmartImage
                        src={compImgSrc}
                        alt={`${node.title} 4K 视觉基准`}
                        fill={false}
                        retryable={false}
                        className="max-h-[404px] w-full object-contain"
                      />
                      {showRegions && regions.length > 0 && (
                        <div className="pointer-events-none absolute inset-0">
                          {regions.map((reg, idx) => {
                            const [x, y, w, h] = normalizeBbox(reg.bbox);
                            const isHovered = hoveredRegionId === reg.region_id;
                            const isDimmed = Boolean(hoveredRegionId && !isHovered);
                            return (
                              <div
                                key={reg.region_id}
                                onMouseEnter={() =>
                                  setHoveredRegion({ screenId: node.screen_id, regionId: reg.region_id })
                                }
                                onMouseLeave={() => setHoveredRegion(null)}
                                style={{
                                  left: `${x}%`,
                                  top: `${y}%`,
                                  width: `${w}%`,
                                  height: `${h}%`,
                                }}
                                className={`pointer-events-auto absolute transition-all duration-150 ${
                                  isHovered
                                    ? 'z-10 border-[1.5px] border-[#a5b4fc] bg-[#6366f1]/28 ring-1 ring-[#a5b4fc]/60'
                                    : isDimmed
                                      ? 'border border-[#818cf8]/50 bg-[#4f46e5]/6 opacity-45'
                                      : 'border border-[#818cf8]/85 bg-[#4f46e5]/12'
                                }`}
                              >
                                <span
                                  className={`absolute top-1 left-1 inline-flex h-4 min-w-4 items-center justify-center rounded px-1 font-mono text-[9px] leading-none font-semibold tabular-nums transition-colors ${
                                    isHovered
                                      ? 'bg-[#6366f1] text-white ring-1 ring-white/80'
                                      : 'bg-[#161513]/90 text-[#e0e7ff] ring-1 ring-[#818cf8]/75'
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </button>
                ) : (
                  <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 p-6 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel)] text-[var(--muted)]">
                      <Layers className="h-4 w-4" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[12.5px] font-medium text-[var(--text)]">
                        尚未绑定 4K 视觉基准
                      </span>
                      <span className="text-[11px] text-[var(--muted)]">
                        前往视觉工作台采纳或上传本页的 4K 视觉定稿
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openAgentDrawer({
                            productId: project.id,
                            productTitle: project.title,
                            screenId: node.screen_id,
                            screenTitle: node.title,
                            taskKind: 'explore-visuals',
                          })
                        }
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                      >
                        <Bot className="h-3.5 w-3.5" />
                        派发 visual-director 出图
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFullStudio(node.screen_id, 'comp')}
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
                      >
                        <Maximize2 className="h-3.5 w-3.5" />
                        采纳或上传 4K 稿
                      </button>
                    </div>
                  </div>
                )}

                {showRegions && regions.length > 0 && (
                  <div
                    aria-label="视觉区域图例"
                    className="flex flex-wrap items-center gap-1.5 border-t border-white/10 bg-[#191815] px-3 py-2"
                  >
                    {regions.map((reg, idx) => {
                      const isHovered = hoveredRegionId === reg.region_id;
                      return (
                        <button
                          key={reg.region_id}
                          type="button"
                          onMouseEnter={() =>
                            setHoveredRegion({ screenId: node.screen_id, regionId: reg.region_id })
                          }
                          onMouseLeave={() => setHoveredRegion(null)}
                          onFocus={() =>
                            setHoveredRegion({ screenId: node.screen_id, regionId: reg.region_id })
                          }
                          onBlur={() => setHoveredRegion(null)}
                          onClick={() => onSelect({ kind: 'comp', screenId: node.screen_id })}
                          title={reg.notes || reg.label || reg.region_id}
                          className={`inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                            isHovered
                              ? 'border-[#818cf8] bg-[#4f46e5]/30 text-[#e0e7ff]'
                              : 'border-white/10 bg-white/5 text-white/70 hover:border-[#818cf8]/60 hover:text-white'
                          }`}
                        >
                          <span
                            className={`inline-flex h-4 min-w-4 flex-none items-center justify-center rounded px-1 text-[9px] font-semibold tabular-nums ${
                              isHovered ? 'bg-[#6366f1] text-white' : 'bg-white/10 text-[#c7d2fe]'
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="truncate">{reg.label || reg.region_id}</span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div
                  className={`flex w-full items-center justify-between gap-2 border-t px-3 py-2 font-mono text-[10px] ${
                    compImgSrc
                      ? 'border-white/10 bg-[#1c1b18] text-white/65'
                      : 'border-[var(--border)] bg-[var(--panel)]/80 text-[var(--muted)]'
                  }`}
                >
                  <span className="truncate">
                    {activeSlot
                      ? `${pickSlotLabel(activeSlot)} · v${activeSlot.active_revision?.version ?? 0}`
                      : '未配置槽位'}
                  </span>
                  <span className="flex-none tabular-nums">
                    {regions.length} 区域 · {node.effective_components?.length ?? 0} 组件
                  </span>
                </div>
              </div>
            </section>

            {/* COL 3 · 可交互活原型 (Living Prototype) */}
            <section aria-label="可交互活原型" className="flex min-w-0 flex-col">
              <div className="mb-2 flex min-h-7 items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-[var(--success)]">03</span>
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                    可交互活原型 LIVE PROTO
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  <div className="flex items-center rounded-md border border-[var(--border)] bg-[var(--panel)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setProtoViewport('mobile')}
                      title="手机视口"
                      className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[9.5px] transition-colors ${
                        protoViewport === 'mobile'
                          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Smartphone className="h-2.5 w-2.5" />
                      手机
                    </button>
                    <button
                      type="button"
                      onClick={() => setProtoViewport('desktop')}
                      title="桌面视口"
                      className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[9.5px] transition-colors ${
                        protoViewport === 'desktop'
                          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Monitor className="h-2.5 w-2.5" />
                      桌面
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onSelect({ kind: 'prototype', screenId: node.screen_id })}
                    className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] transition-colors ${
                      isProtoSelected
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Code2 className="h-3 w-3" />
                    聚焦
                  </button>
                </div>
              </div>

              <div
                className={`flex flex-col overflow-hidden rounded-xl border transition-all ${
                  hasProto
                    ? `bg-[#161513] ${
                        isProtoSelected
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                          : 'border-[var(--border-strong)]/60'
                      }`
                    : `border-dashed bg-[var(--panel-2)]/60 ${
                        isProtoSelected
                          ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                          : 'border-[var(--border-strong)]'
                      }`
                }`}
              >
                {hasProto ? (
                  <>
                    <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#1c1b18] px-3 py-1.5">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[#6ee7b7]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
                        LIVE INTERACTIVE
                      </span>
                      <div className="flex items-center gap-1">
                        <a
                          href={`/api/products/${encodeURIComponent(project.id)}/screens/${encodeURIComponent(node.screen_id)}/prototype.html`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="在新标签页全屏打开活原型（可供 5 引擎探针直接访问）"
                          className="inline-flex min-h-7 items-center gap-1 px-1.5 font-mono text-[10px] text-white/60 transition-colors hover:text-white"
                        >
                          <ExternalLink className="h-2.5 w-2.5" />
                          新窗口
                        </a>
                        <button
                          type="button"
                          onClick={() => onSelect({ kind: 'prototype', screenId: node.screen_id })}
                          className="min-h-7 cursor-pointer px-1.5 font-mono text-[10px] text-white/60 transition-colors hover:text-white"
                        >
                          编辑 HTML
                        </button>
                      </div>
                    </div>
                    {protoViewport === 'desktop' ? (
                      <div
                        ref={protoStageRef}
                        className="relative w-full overflow-hidden bg-white"
                        style={{ height: desktopScaledHeight }}
                      >
                        <iframe
                          title={`${node.title} 可交互活原型`}
                          srcDoc={node.prototype_html}
                          sandbox="allow-scripts"
                          className="block border-0"
                          style={{
                            width: 1280,
                            height: 800,
                            transform: `scale(${desktopScale})`,
                            transformOrigin: 'top left',
                          }}
                        />
                      </div>
                    ) : (
                      <div className="w-full bg-[#161513] px-2 py-2.5">
                        <div className="mx-auto w-full max-w-[390px] overflow-hidden rounded-lg bg-white shadow-sm">
                          <iframe
                            title={`${node.title} 可交互活原型`}
                            srcDoc={node.prototype_html}
                            sandbox="allow-scripts"
                            className="block h-[540px] w-full border-0"
                          />
                        </div>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex min-h-[280px] flex-col items-center justify-center gap-3 p-6 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel)] text-[var(--muted)]">
                      <Play className="h-4 w-4" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[12.5px] font-medium text-[var(--text)]">尚未编写本页活原型</span>
                      <span className="text-[11px] text-[var(--muted)]">
                        直接编写自包含 HTML 原型，在画布上即时点击验证交互
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          openAgentDrawer({
                            productId: project.id,
                            productTitle: project.title,
                            screenId: node.screen_id,
                            screenTitle: node.title,
                            taskKind: 'craft-prototype',
                          })
                        }
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                      >
                        <Bot className="h-3.5 w-3.5" />
                        派发 prototype-crafter 生成
                      </button>
                      <button
                        type="button"
                        onClick={() => onSelect({ kind: 'prototype', screenId: node.screen_id })}
                        className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        手工编写 HTML
                      </button>
                      {hasLiveUrl && (
                        <button
                          type="button"
                          onClick={() => onOpenFullStudio(node.screen_id, 'live')}
                          className="inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border-strong)] bg-[var(--panel)] px-3 py-1.5 text-[11.5px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text)]"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          打开运行态 Live
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Secondary Studio Band: Visual Pinboard & A/B Divergence */}
          <div className="grid grid-cols-1 items-start gap-5 border-t border-dashed border-[var(--border)] pt-5 xl:grid-cols-[minmax(320px,1.25fr)_minmax(320px,1fr)]">
            {/* 04 · 灵感切片 (Pinboard) */}
            <section aria-label="灵感切片" className="flex min-w-0 flex-col">
              <div className="mb-2 flex min-h-7 flex-wrap items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-[#0ea5e9]">04</span>
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                    灵感切片 PINBOARD ({pinScope === 'slice' ? sliceMoodboard.length : moodboard.length})
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex items-center rounded-md border border-[var(--border)] bg-[var(--panel)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setPinScopeState({ screenId: node.screen_id, mode: 'slice' })}
                      aria-pressed={pinScope === 'slice'}
                      className={`min-h-7 cursor-pointer rounded px-2 py-0.5 font-mono text-[9.5px] tabular-nums transition-colors ${
                        pinScope === 'slice'
                          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      本切片 ({sliceMoodboard.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => setPinScopeState({ screenId: node.screen_id, mode: 'all' })}
                      aria-pressed={pinScope === 'all'}
                      className={`min-h-7 cursor-pointer rounded px-2 py-0.5 font-mono text-[9.5px] tabular-nums transition-colors ${
                        pinScope === 'all'
                          ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      全部 ({moodboard.length})
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(true)}
                    className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 font-mono text-[10px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                  >
                    <Plus className="h-2.5 w-2.5" />
                    贴入
                  </button>
                </div>
              </div>
              {pinnedItems.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="flex h-[132px] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/45 text-[11.5px] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Pin className="h-4 w-4 opacity-70" />
                  <span>
                    {pinScope === 'slice' && moodboard.length > 0
                      ? '本切片暂未单独贴入灵感，点击贴入或切换「全部」查看'
                      : '从参考库贴入视觉灵感'}
                  </span>
                </button>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  {pinnedItems.map((m) => {
                    const imgSrc = safeImageUrl(m.image_url);
                    const pinSelected = selected?.kind === 'pin' && selected.refId === m.item_id;
                    return (
                      <button
                        key={m.item_id}
                        type="button"
                        onClick={() => onSelect({ kind: 'pin', refId: m.item_id })}
                        className={`group flex min-h-7 w-full cursor-pointer flex-col overflow-hidden rounded-xl border bg-[var(--panel)] text-left transition-all ${
                          pinSelected
                            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                            : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#161513]">
                          {imgSrc ? (
                            <SmartImage
                              src={imgSrc}
                              alt={m.title}
                              className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.02]"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center font-mono text-[10px] text-white/40">
                              NO PREVIEW
                            </div>
                          )}
                        </div>
                        <div className="flex flex-col gap-0.5 px-2.5 py-2">
                          <span className="truncate text-[11.5px] font-medium text-[var(--text)]">
                            {m.title}
                          </span>
                          {m.note && (
                            <span className="line-clamp-1 text-[10.5px] text-[var(--muted)]">{m.note}</span>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>

            {/* 05 · 视觉发散 A/B (Divergence) */}
            {activeTopic && (
              <section aria-label="视觉发散 A/B" className="flex min-w-0 flex-col">
                <div className="mb-2 flex min-h-7 items-center justify-between gap-2 px-0.5">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] font-semibold text-[var(--tone-violet-text)]">
                      05
                    </span>
                    <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                      视觉 A/B DIVERGENCE
                    </span>
                  </div>
                  {relevantTopics.length > 1 && (
                    <div className="flex items-center gap-1">
                      {relevantTopics.map((t, i) => (
                        <button
                          key={t.topic_id}
                          type="button"
                          onClick={() => setActiveTopicIdx(i)}
                          className={`min-h-7 min-w-7 cursor-pointer rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
                            i === activeTopicIdx
                              ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                              : 'text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          #{i + 1}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div
                  className={`flex flex-col gap-2.5 rounded-xl border bg-[var(--panel)] p-3 transition-all ${
                    isTopicSelected
                      ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                      : 'border-[var(--border)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-semibold text-[var(--text)]">
                        {activeTopic.title}
                      </div>
                      <span className="font-mono text-[10px] text-[var(--muted)]">
                        {activeTopic.status === 'decided' ? '已拍板' : '探索中'} ·{' '}
                        {activeTopic.options.length} 个方案
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelect({ kind: 'exploration', topicId: activeTopic.topic_id })}
                      className="min-h-7 flex-none cursor-pointer rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent)] hover:text-white"
                    >
                      审阅并拍板
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {activeTopic.options.slice(0, 4).map((opt, idx) => {
                      const imgAtt = opt.attachments.find((a) => safeImageUrl(a.uri ?? ''));
                      const imgSrc = safeImageUrl(imgAtt?.uri ?? '');
                      const chosen = activeTopic.chosen_option_id === opt.option_id;
                      return (
                        <button
                          key={opt.option_id}
                          type="button"
                          onClick={() => onSelect({ kind: 'exploration', topicId: activeTopic.topic_id })}
                          className={`flex min-h-7 cursor-pointer flex-col overflow-hidden rounded-lg border text-left transition-colors ${
                            chosen
                              ? 'border-[var(--success-border)] bg-[var(--success-soft)]/35'
                              : 'border-[var(--border)] bg-[var(--panel-2)]/50 hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#161513]">
                            {imgSrc ? (
                              <SmartImage
                                src={imgSrc}
                                alt={opt.title}
                                className="h-full w-full object-contain"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center font-mono text-[11px] font-semibold text-white/45">
                                {String.fromCharCode(65 + idx)}
                              </div>
                            )}
                            {chosen && (
                              <span className="absolute top-1.5 right-1.5 inline-flex h-4 w-4 items-center justify-center rounded-full bg-[var(--success)] text-white">
                                <Check className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </div>
                          <div className="px-2 py-1.5">
                            <div className="truncate text-[11px] font-semibold text-[var(--text)]">
                              {opt.title}
                            </div>
                            {opt.summary && (
                              <div className="mt-0.5 line-clamp-2 text-[10px] leading-snug text-[var(--muted)]">
                                {opt.summary}
                              </div>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </section>
            )}
          </div>

          {/* 06 · 素材与原型需求单 (Asset Briefs & Provenance) */}
          <section
            aria-label="素材与原型需求单"
            className="flex flex-col gap-2.5 border-t border-dashed border-[var(--border)] pt-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
              <div className="flex items-center gap-1.5">
                <span className="font-mono text-[10px] font-semibold text-[var(--tone-amber-text)]">06</span>
                <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                  素材与原型需求单 ASSET BRIEFS (
                  {
                    (briefsQuery.data ?? []).filter((b) => !b.screen_id || b.screen_id === node.screen_id)
                      .length
                  }
                  )
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowNewBrief((v) => !v)}
                className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 font-mono text-[10px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <Plus className="h-2.5 w-2.5" />
                新建需求单
              </button>
            </div>

            {showNewBrief && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!briefTitle.trim()) return;
                  try {
                    await createBrief.mutateAsync({
                      productId: project.id,
                      payload: {
                        title: briefTitle.trim(),
                        kind: briefKind,
                        screen_id: node.screen_id,
                        prompt: briefPrompt.trim(),
                        source_refs: sliceMoodboard.map((m) => m.resource_id).filter(Boolean),
                      },
                    });
                    setBriefTitle('');
                    setBriefPrompt('');
                    setShowNewBrief(false);
                    showToast('已创建需求单');
                  } catch (err) {
                    showToast(err instanceof Error ? err.message : '创建需求单失败');
                  }
                }}
                className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--panel)] p-3 sm:grid-cols-[1fr_140px_auto]"
              >
                <input
                  required
                  aria-label="需求单标题"
                  value={briefTitle}
                  onChange={(e) => setBriefTitle(e.target.value)}
                  placeholder={`例如：为「${node.title}」生成 4K 移动端基准稿`}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <select
                  aria-label="需求类型"
                  value={briefKind}
                  onChange={(e) => setBriefKind(e.target.value as AssetBriefKind)}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                >
                  <option value="comp">4K 页面基准</option>
                  <option value="exploration">风格发散</option>
                  <option value="texture">无缝纹理</option>
                  <option value="icons">透明图标集</option>
                  <option value="prototype">活原型 HTML</option>
                  <option value="component">活体组件</option>
                </select>
                <button
                  type="submit"
                  disabled={createBrief.isPending}
                  className="inline-flex h-8 cursor-pointer items-center justify-center rounded-lg bg-[var(--accent)] px-3 text-xs font-medium text-white hover:bg-[var(--accent-hover)]"
                >
                  保存需求单
                </button>
                <input
                  aria-label="需求补充说明"
                  value={briefPrompt}
                  onChange={(e) => setBriefPrompt(e.target.value)}
                  placeholder="补充说明：参考哪些切片、目标气质、必含元素或边界态…"
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)] sm:col-span-3"
                />
              </form>
            )}

            {(() => {
              const sliceBriefs = (briefsQuery.data ?? []).filter(
                (b) => !b.screen_id || b.screen_id === node.screen_id,
              );
              const kindToTask = (k: AssetBriefKind): AgentTaskKind => {
                if (k === 'prototype') return 'craft-prototype';
                if (k === 'component') return 'craft-component';
                if (k === 'texture' || k === 'icons') return 'generate-assets';
                return 'explore-visuals';
              };
              if (sliceBriefs.length === 0) {
                return (
                  <div className="flex items-center justify-between gap-3 rounded-xl border border-dashed border-[var(--border)] bg-[var(--panel)]/45 px-4 py-3 text-[11.5px] text-[var(--muted)]">
                    <span className="inline-flex items-center gap-2">
                      <ClipboardList className="h-3.5 w-3.5 opacity-75" />
                      暂无挂接本切片的需求单。可新建需求单或直接派发 OpenCode Agent 补齐视觉与原型。
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        openAgentDrawer({
                          productId: project.id,
                          productTitle: project.title,
                          screenId: node.screen_id,
                          screenTitle: node.title,
                          taskKind: 'design-slice',
                        })
                      }
                      className="inline-flex min-h-7 flex-none cursor-pointer items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-[10.5px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                    >
                      <Bot className="h-3 w-3" />
                      派发 Agent
                    </button>
                  </div>
                );
              }
              return (
                <div className="grid grid-cols-1 gap-2.5 md:grid-cols-2 lg:grid-cols-3">
                  {sliceBriefs.map((brief) => (
                    <div
                      key={brief.brief_id}
                      className="flex flex-col justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3"
                    >
                      <div className="flex flex-col gap-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--text-2)] uppercase">
                            {brief.kind}
                          </span>
                          <span className="font-mono text-[9.5px] text-[var(--muted)] uppercase">
                            {brief.status}
                          </span>
                        </div>
                        <div className="text-[12.5px] font-semibold text-[var(--text)]">{brief.title}</div>
                        {brief.prompt && (
                          <p className="m-0 line-clamp-2 text-[11px] text-[var(--muted)]">{brief.prompt}</p>
                        )}
                      </div>
                      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2">
                        <span className="truncate font-mono text-[9.5px] text-[var(--muted)]">
                          {brief.provenance?.agent_run_id
                            ? `Agent ${brief.provenance.agent_run_id.slice(0, 8)}`
                            : `${brief.source_refs.length} 灵感来源`}
                        </span>
                        <div className="flex items-center gap-1">
                          {brief.status !== 'adopted' && (
                            <button
                              type="button"
                              onClick={() =>
                                void patchBrief.mutateAsync({
                                  productId: project.id,
                                  briefId: brief.brief_id,
                                  payload: { status: 'adopted' },
                                })
                              }
                              className="min-h-7 cursor-pointer rounded-md border border-[var(--border)] px-2 font-mono text-[10px] text-[var(--text-2)] hover:border-[var(--success)] hover:text-[var(--success)]"
                            >
                              采纳
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              openAgentDrawer({
                                productId: project.id,
                                productTitle: project.title,
                                screenId: node.screen_id,
                                screenTitle: node.title,
                                taskKind: kindToTask(brief.kind),
                                briefId: brief.brief_id,
                                note: brief.prompt || brief.title,
                              })
                            }
                            className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 font-mono text-[10px] font-semibold text-[var(--accent)] hover:bg-[var(--accent)] hover:text-white"
                          >
                            <Bot className="h-3 w-3" />
                            派发
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              );
            })()}
          </section>
        </div>
      </div>

      <ResourcePickerDrawer
        open={pickerOpen}
        title={`为「${node.title}」贴入灵感切片`}
        defaultProvider="references"
        selectedIds={selectedMoodIds}
        onClose={() => setPickerOpen(false)}
        onPick={handlePickPin}
      />
    </div>
  );
}
