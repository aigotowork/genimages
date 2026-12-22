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
  Box,
  Check,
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
import { useMemo, useState } from 'react';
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

type ZoomPreset = 0.75 | 0.9 | 1 | 'fit';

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
  const [zoom, setZoom] = useState<ZoomPreset>(1);
  const [showRegions, setShowRegions] = useState(true);
  const [slotIndex, setSlotIndex] = useState(0);
  const [protoViewport, setProtoViewport] = useState<'mobile' | 'desktop'>('mobile');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [activeTopicIdx, setActiveTopicIdx] = useState(0);

  const patchConcept = usePatchProductConceptMutation();
  const showToast = useToastStore((s) => s.showToast);

  const nodes = project.flow?.nodes ?? [];
  const nodeIndex = nodes.findIndex((n) => n.screen_id === screenId);
  const node = nodeIndex >= 0 ? nodes[nodeIndex] : nodes[0];

  const sliceNum = String((nodeIndex >= 0 ? nodeIndex : 0) + 1).padStart(2, '0');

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
  const pinnedItems = useMemo(() => moodboard.slice(0, 3), [moodboard]);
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
  const hasProto = Boolean(node.prototype_html?.trim());

  const isBreadboardSelected = selected?.kind === 'breadboard' && selected.screenId === node.screen_id;
  const isCompSelected = selected?.kind === 'comp' && selected.screenId === node.screen_id;
  const isProtoSelected = selected?.kind === 'prototype' && selected.screenId === node.screen_id;
  const isTopicSelected = Boolean(
    activeTopic && selected?.kind === 'exploration' && selected.topicId === activeTopic.topic_id,
  );

  const numericZoom = zoom === 'fit' ? 0.82 : zoom;

  const handlePickPin = async (item: ResourceCatalogItem, note: string) => {
    const nextItem: MoodboardItem = {
      item_id: `mb_${Date.now().toString(36)}`,
      provider: item.provider,
      resource_id: item.resource_id,
      title: item.title,
      url: item.url,
      image_url: item.image_url,
      note,
      tags: item.tags ?? [],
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
        className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden px-4 pt-4 pb-20 md:px-6 md:pt-5"
      >
        <div
          className="mx-auto flex w-full max-w-[1680px] flex-col gap-6 transition-transform duration-150 ease-out"
          style={{
            transform: numericZoom === 1 ? undefined : `scale(${numericZoom})`,
            transformOrigin: 'top center',
          }}
        >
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
                  className="w-full cursor-pointer border-0 bg-transparent p-0 text-left"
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
                            className="group flex w-full cursor-pointer items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-left text-[11px] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]/50"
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
              <div className="mb-2 flex min-h-7 items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-[var(--accent)]">02</span>
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                    4K 视觉基准 COMP
                  </span>
                </div>
                <div className="flex items-center gap-1">
                  {slots.length > 1 && (
                    <div className="flex items-center rounded-md border border-[var(--border)] bg-[var(--panel)] p-0.5">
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

              <button
                type="button"
                onClick={() => onSelect({ kind: 'comp', screenId: node.screen_id })}
                className={`group flex w-full cursor-pointer flex-col overflow-hidden rounded-xl border bg-[#161513] p-0 text-left transition-all ${
                  isCompSelected
                    ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                    : 'border-[var(--border-strong)]/60 hover:border-[var(--accent-border)]'
                }`}
              >
                <div className="relative flex min-h-[260px] w-full items-center justify-center overflow-hidden bg-[#161513] p-2">
                  {compImgSrc ? (
                    <div className="relative inline-flex max-h-[500px] w-full items-center justify-center">
                      <SmartImage
                        src={compImgSrc}
                        alt={`${node.title} 4K 视觉基准`}
                        fill={false}
                        retryable={false}
                        className="max-h-[480px] w-full object-contain"
                      />
                      {showRegions && regions.length > 0 && (
                        <div className="pointer-events-none absolute inset-0">
                          {regions.map((reg) => {
                            const [x, y, w, h] = normalizeBbox(reg.bbox);
                            return (
                              <div
                                key={reg.region_id}
                                style={{
                                  left: `${x}%`,
                                  top: `${y}%`,
                                  width: `${w}%`,
                                  height: `${h}%`,
                                }}
                                className="absolute border border-[#818cf8]/85 bg-[#4f46e5]/12"
                              >
                                <span className="absolute -top-4 left-0 truncate rounded bg-[#161513]/90 px-1 py-0.2 font-mono text-[9px] text-[#c7d2fe] ring-1 ring-[#818cf8]/50">
                                  {reg.label || reg.region_id}
                                </span>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
                      <Layers className="h-5 w-5 text-white/35" />
                      <span className="text-[11.5px] text-white/55">尚未绑定 4K 视觉基准</span>
                      <span className="font-mono text-[10px] text-white/35">
                        点击右上角打开完整工作台采纳版本
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex w-full items-center justify-between gap-2 border-t border-white/10 bg-[#1c1b18] px-3 py-2 font-mono text-[10px] text-white/65">
                  <span className="truncate">
                    {activeSlot
                      ? `${pickSlotLabel(activeSlot)} · v${activeSlot.active_revision?.version ?? 0}`
                      : '未配置槽位'}
                  </span>
                  <span className="flex-none tabular-nums">
                    {regions.length} 区域 · {node.effective_components?.length ?? 0} 组件
                  </span>
                </div>
              </button>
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
                className={`flex flex-col overflow-hidden rounded-xl border bg-[#161513] transition-all ${
                  isProtoSelected
                    ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
                    : 'border-[var(--border-strong)]/60'
                }`}
              >
                {hasProto ? (
                  <>
                    <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#1c1b18] px-3 py-1.5">
                      <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-[#6ee7b7]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#34d399]" />
                        LIVE INTERACTIVE
                      </span>
                      <button
                        type="button"
                        onClick={() => onSelect({ kind: 'prototype', screenId: node.screen_id })}
                        className="min-h-7 cursor-pointer px-1.5 font-mono text-[10px] text-white/60 transition-colors hover:text-white"
                      >
                        编辑 HTML
                      </button>
                    </div>
                    <div className="w-full bg-white">
                      <iframe
                        title={`${node.title} 可交互活原型`}
                        srcDoc={node.prototype_html}
                        sandbox="allow-scripts"
                        className={`block w-full border-0 ${
                          protoViewport === 'desktop' ? 'h-[480px]' : 'h-[560px]'
                        }`}
                      />
                    </div>
                  </>
                ) : (
                  <div className="flex h-[340px] flex-col items-center justify-center gap-3 p-6 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/65">
                      <Play className="h-4 w-4" />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className="text-[12.5px] font-medium text-white/85">尚未编写本页活原型</span>
                      <span className="text-[11px] text-white/45">
                        直接编写自包含 HTML 原型，在画布上即时点击验证交互
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelect({ kind: 'prototype', screenId: node.screen_id })}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[var(--accent)] px-3 py-1.5 text-[11.5px] font-medium text-white transition-colors hover:bg-[var(--accent-hover)]"
                      >
                        <Code2 className="h-3.5 w-3.5" />
                        点击编写 HTML 活原型
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenFullStudio(node.screen_id, 'live')}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-[11.5px] font-medium text-white/80 transition-colors hover:bg-white/10"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        打开运行态 Live
                      </button>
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
              <div className="mb-2 flex min-h-7 items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5">
                  <span className="font-mono text-[10px] font-semibold text-[#0ea5e9]">04</span>
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                    灵感切片 PINBOARD ({moodboard.length})
                  </span>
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
              {pinnedItems.length === 0 ? (
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="flex h-[132px] w-full cursor-pointer flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/45 text-[11.5px] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Pin className="h-4 w-4 opacity-70" />
                  <span>从参考库贴入视觉灵感</span>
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
                        className={`group flex w-full cursor-pointer flex-col overflow-hidden rounded-xl border bg-[var(--panel)] text-left transition-all ${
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
                          className={`min-h-7 min-w-6 cursor-pointer rounded px-1.5 py-0.5 font-mono text-[9.5px] ${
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
                          className={`flex cursor-pointer flex-col overflow-hidden rounded-lg border text-left transition-colors ${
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
        </div>
      </div>

      {/* Floating bottom zoom dock (desktop) */}
      <div className="pointer-events-none absolute right-0 bottom-4 left-0 z-20 hidden justify-center md:flex">
        <div className="pointer-events-auto inline-flex items-center gap-0.5 rounded-full border border-[var(--border-strong)]/80 bg-[var(--panel)]/95 p-1 shadow-[var(--shadow-md)] backdrop-blur-md">
          {[
            { value: 0.75 as const, label: '75%' },
            { value: 0.9 as const, label: '90%' },
            { value: 1 as const, label: '100%' },
            { value: 'fit' as const, label: '适应' },
          ].map((opt) => (
            <button
              key={String(opt.value)}
              type="button"
              onClick={() => setZoom(opt.value)}
              className={`min-h-7 cursor-pointer rounded-full px-2.5 py-1 font-mono text-[10.5px] transition-colors ${
                zoom === opt.value
                  ? 'bg-[var(--text)] font-semibold text-[var(--panel)]'
                  : 'text-[var(--text-2)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]'
              }`}
            >
              {opt.label}
            </button>
          ))}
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
