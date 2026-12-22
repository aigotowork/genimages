import { WireframePreview } from '@/features/product-workbench/WireframePreview';
import { usePatchProductFlowMutation } from '@/shared/api/queries';
import type {
  FlowEdge,
  FlowEdgeKind,
  ProductProjectSnapshot,
  ScreenNode,
  ScreenRole,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { safeHref } from '@/shared/utils/safeHref';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  Eye,
  GitBranch,
  Globe,
  Layers,
  Maximize2,
  Play,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

export type CanvasLayerMode = 'wireframe' | 'comp' | 'live' | 'audit';

const NODE_W = 296;
const NODE_H_WIREFRAME = 232;
const NODE_H_COMP = 248;
const NODE_H_LIVE = 168;
const NODE_H_AUDIT = 184;

const EDGE_STYLE: Record<FlowEdgeKind, { stroke: string; dash?: string; label: string }> = {
  primary: { stroke: 'var(--accent)', label: '主路径' },
  branch: { stroke: 'var(--text-2)', dash: '6 4', label: '分支' },
  modal: { stroke: '#d97706', dash: '4 3', label: '弹层' },
  error: { stroke: 'var(--danger)', dash: '5 4', label: '异常' },
};

interface Pt {
  x: number;
  y: number;
}

interface Box {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function buildRoundedOrthogonalPath(points: Pt[], radius = 12): string {
  if (points.length < 2) return '';
  const pts: Pt[] = [points[0]];
  for (let i = 1; i < points.length; i += 1) {
    const prev = pts[pts.length - 1];
    if (Math.hypot(points[i].x - prev.x, points[i].y - prev.y) > 1) {
      pts.push(points[i]);
    }
  }
  if (pts.length < 2) return '';
  let d = `M ${pts[0].x} ${pts[0].y}`;
  for (let i = 1; i < pts.length - 1; i += 1) {
    const p0 = pts[i - 1];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const v1x = p0.x - p1.x;
    const v1y = p0.y - p1.y;
    const v2x = p2.x - p1.x;
    const v2y = p2.y - p1.y;
    const l1 = Math.hypot(v1x, v1y);
    const l2 = Math.hypot(v2x, v2y);
    if (l1 < 1 || l2 < 1) continue;
    const r = Math.min(radius, l1 / 2, l2 / 2);
    const sx = p1.x + (v1x / l1) * r;
    const sy = p1.y + (v1y / l1) * r;
    const ex = p1.x + (v2x / l2) * r;
    const ey = p1.y + (v2y / l2) * r;
    d += ` L ${sx} ${sy} Q ${p1.x} ${p1.y} ${ex} ${ey}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

function segmentIntersectsBox(a: Pt, b: Pt, box: Box, pad = 14): boolean {
  const minX = Math.min(a.x, b.x);
  const maxX = Math.max(a.x, b.x);
  const minY = Math.min(a.y, b.y);
  const maxY = Math.max(a.y, b.y);
  return maxX > box.x - pad && minX < box.x + box.w + pad && maxY > box.y - pad && minY < box.y + box.h + pad;
}

function pickLabelPoint(pts: Pt[]): Pt {
  let bestLen = -1;
  let bestPt: Pt = pts[0] ?? { x: 0, y: 0 };
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len > bestLen) {
      bestLen = len;
      bestPt = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
  }
  return bestPt;
}

export interface FlowCanvasStageProps {
  project: ProductProjectSnapshot;
  highlightScreenIds?: string[];
  activeFilterLabel?: string;
  onClearFilter?: () => void;
  embedded?: boolean;
  rightDockSlot?: ReactNode;
  onOpenScreen: (screenId: string, initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit') => void;
}

const LAYER_OPTIONS: Array<{
  id: CanvasLayerMode;
  label: string;
  shortLabel: string;
  icon: typeof Layers;
}> = [
  { id: 'wireframe', label: '面包板', shortLabel: '面包板', icon: Layers },
  { id: 'comp', label: '4K 视觉', shortLabel: '4K', icon: Sparkles },
  { id: 'live', label: '活体', shortLabel: '活体', icon: Globe },
  { id: 'audit', label: '走查', shortLabel: '走查', icon: ShieldCheck },
];

export function FlowCanvasStage({
  project,
  highlightScreenIds,
  activeFilterLabel,
  onClearFilter,
  embedded = false,
  rightDockSlot,
  onOpenScreen,
}: FlowCanvasStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const patchFlow = usePatchProductFlowMutation();
  const [causalFilter, setCausalFilter] = useState<string>('');

  const hasAnyComp = useMemo(
    () => project.flow.nodes.some((n) => n.representation_flags?.visual_comp),
    [project.flow.nodes],
  );
  const [nodeMode, setNodeMode] = useState<CanvasLayerMode>(() => (hasAnyComp ? 'comp' : 'wireframe'));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [pan, setPan] = useState({ x: 36, y: 36 });
  const [zoom, setZoom] = useState(0.9);

  const [localPositions, setLocalPositions] = useState<Record<string, { x: number; y: number }>>({});
  const dragRef = useRef<
    | { type: 'pan'; startX: number; startY: number; origPanX: number; origPanY: number }
    | {
        type: 'node';
        screenId: string;
        startX: number;
        startY: number;
        origX: number;
        origY: number;
        moved: boolean;
      }
    | null
  >(null);

  const [showAddScreen, setShowAddScreen] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newRoute, setNewRoute] = useState('/');
  const [newRole, setNewRole] = useState<ScreenRole>('companion');

  const [showAddEdge, setShowAddEdge] = useState(false);
  const [edgeFrom, setEdgeFrom] = useState('');
  const [edgeTo, setEdgeTo] = useState('');
  const [edgeTrigger, setEdgeTrigger] = useState('');
  const [edgeKind, setEdgeKind] = useState<FlowEdgeKind>('primary');

  useEffect(() => {
    if (project.id) {
      setLocalPositions({});
      setSelectedId(null);
      setHoveredNodeId(null);
      setHoveredEdgeId(null);
      setNodeMode(hasAnyComp ? 'comp' : 'wireframe');
    }
  }, [project.id, hasAnyComp]);

  const nodes = project.flow.nodes;
  const edges = project.flow.edges;
  const nodeHeight =
    nodeMode === 'comp'
      ? NODE_H_COMP
      : nodeMode === 'live'
        ? NODE_H_LIVE
        : nodeMode === 'audit'
          ? NODE_H_AUDIT
          : NODE_H_WIREFRAME;

  const getPos = (n: ScreenNode) => localPositions[n.screen_id] ?? { x: n.x, y: n.y };
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.screen_id, n])), [nodes]);
  const selectedNode = selectedId ? (nodeMap.get(selectedId) ?? null) : null;

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-flow-node]')) return;
    if ((e.target as HTMLElement).closest('[data-canvas-chrome]')) return;
    setSelectedId(null);
    dragRef.current = {
      type: 'pan',
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleNodePointerDown = (e: ReactPointerEvent<HTMLDivElement>, node: ScreenNode) => {
    if ((e.target as HTMLElement).closest('button, a')) return;
    e.stopPropagation();
    setSelectedId(node.screen_id);
    const pos = getPos(node);
    dragRef.current = {
      type: 'node',
      screenId: node.screen_id,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.x,
      origY: pos.y,
      moved: false,
    };
    (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (drag.type === 'pan') {
      setPan({ x: drag.origPanX + dx, y: drag.origPanY + dy });
      return;
    }
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      drag.moved = true;
    }
    const nx = Math.round((drag.origX + dx / zoom) / 10) * 10;
    const ny = Math.round((drag.origY + dy / zoom) / 10) * 10;
    setLocalPositions((prev) => ({ ...prev, [drag.screenId]: { x: nx, y: ny } }));
  };

  const handlePointerUp = async () => {
    const drag = dragRef.current;
    dragRef.current = null;
    if (!drag || drag.type !== 'node' || !drag.moved) return;
    const pos = localPositions[drag.screenId];
    if (!pos) return;
    try {
      await patchFlow.mutateAsync({
        projectId: project.id,
        payload: { node_positions: { [drag.screenId]: pos } },
      });
    } catch {
      /* ignore transient drag save errors */
    }
  };

  const handleAutoLayout = async () => {
    const positions: Record<string, { x: number; y: number }> = {};
    nodes.forEach((n, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      positions[n.screen_id] = { x: 60 + col * 380, y: 70 + row * 340 };
    });
    setLocalPositions(positions);
    setPan({ x: 32, y: 32 });
    setZoom(0.9);
    try {
      await patchFlow.mutateAsync({ projectId: project.id, payload: { node_positions: positions } });
      showToast('已自动排布画布节点');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '排布失败');
    }
  };

  const handleAddScreen = async () => {
    if (!newTitle.trim()) {
      showToast('请填写页面标题');
      return;
    }
    const maxX = nodes.reduce((acc, n) => Math.max(acc, getPos(n).x), -300);
    try {
      await patchFlow.mutateAsync({
        projectId: project.id,
        payload: {
          add_node: {
            title: newTitle.trim(),
            route: newRoute.trim() || '/',
            role: newRole,
            x: maxX + 360,
            y: 90,
            key_blocks: ['顶部导航', '核心内容区', '主行动按钮'],
          },
        },
      });
      setNewTitle('');
      setNewRoute('/');
      setShowAddScreen(false);
      showToast('已新增页面节点');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新增页面失败');
    }
  };

  const handleAddEdge = async () => {
    if (!edgeFrom || !edgeTo || edgeFrom === edgeTo) {
      showToast('请选择不同的起点与终点页面');
      return;
    }
    try {
      await patchFlow.mutateAsync({
        projectId: project.id,
        payload: {
          add_edge: {
            from_screen: edgeFrom,
            to_screen: edgeTo,
            trigger: edgeTrigger.trim() || '前往',
            kind: edgeKind,
          },
        },
      });
      setEdgeTrigger('');
      setShowAddEdge(false);
      showToast('已添加页面流转连线');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '添加连线失败');
    }
  };

  const handleRemoveNode = async (screenId: string) => {
    try {
      await patchFlow.mutateAsync({
        projectId: project.id,
        payload: { remove_node_id: screenId },
      });
      setSelectedId(null);
      showToast('已删除页面节点');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleRemoveEdge = async (edgeId: string) => {
    try {
      await patchFlow.mutateAsync({
        projectId: project.id,
        payload: { remove_edge_id: edgeId },
      });
      showToast('已移除流转连线');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除失败');
    }
  };

  const edgePaths = useMemo(() => {
    const boxes: Box[] = nodes.map((n) => {
      const p = localPositions[n.screen_id] ?? { x: n.x, y: n.y };
      return { id: n.screen_id, x: p.x, y: p.y, w: NODE_W, h: nodeHeight };
    });
    const boxMap = new Map(boxes.map((b) => [b.id, b]));

    const outCount = new Map<string, number>();
    const inCount = new Map<string, number>();
    const outSeen = new Map<string, number>();
    const inSeen = new Map<string, number>();

    for (const e of edges) {
      outCount.set(e.from_screen, (outCount.get(e.from_screen) ?? 0) + 1);
      inCount.set(e.to_screen, (inCount.get(e.to_screen) ?? 0) + 1);
    }

    let bypassLaneIdx = 0;

    return edges
      .map((edge: FlowEdge) => {
        const b1 = boxMap.get(edge.from_screen);
        const b2 = boxMap.get(edge.to_screen);
        if (!b1 || !b2) return null;

        const oIdx = outSeen.get(edge.from_screen) ?? 0;
        outSeen.set(edge.from_screen, oIdx + 1);
        const iIdx = inSeen.get(edge.to_screen) ?? 0;
        inSeen.set(edge.to_screen, iIdx + 1);
        const oTotal = outCount.get(edge.from_screen) ?? 1;
        const iTotal = inCount.get(edge.to_screen) ?? 1;

        const outOffset = (oIdx - (oTotal - 1) / 2) * 26;
        const inOffset = (iIdx - (iTotal - 1) / 2) * 26;

        const cx1 = b1.x + b1.w / 2;
        const cy1 = b1.y + b1.h / 2;
        const cx2 = b2.x + b2.w / 2;
        const cy2 = b2.y + b2.h / 2;

        const obstacles = boxes.filter((b) => b.id !== b1.id && b.id !== b2.id);
        const isVertical = Math.abs(cx2 - cx1) < NODE_W * 0.65;

        let pts: Pt[];
        if (isVertical) {
          const down = cy2 >= cy1;
          const sx = cx1 + outOffset;
          const sy = down ? b1.y + b1.h : b1.y;
          const tx = cx2 + inOffset;
          const ty = down ? b2.y : b2.y + b2.h;
          const midY = (sy + ty) / 2 + (oIdx - iIdx) * 10;
          pts = [
            { x: sx, y: sy },
            { x: sx, y: midY },
            { x: tx, y: midY },
            { x: tx, y: ty },
          ];
        } else {
          const rightToLeft = cx2 < cx1;
          const sx = rightToLeft ? b1.x : b1.x + b1.w;
          const sy = cy1 + outOffset;
          const tx = rightToLeft ? b2.x + b2.w : b2.x;
          const ty = cy2 + inOffset;
          const stub = 28;
          const s1: Pt = { x: rightToLeft ? sx - stub : sx + stub, y: sy };
          const t1: Pt = { x: rightToLeft ? tx + stub : tx - stub, y: ty };
          const midX = (s1.x + t1.x) / 2;
          const directPts: Pt[] = [
            { x: sx, y: sy },
            { x: midX, y: sy },
            { x: midX, y: ty },
            { x: tx, y: ty },
          ];

          const blocked = obstacles.some(
            (ob) =>
              segmentIntersectsBox(directPts[0], directPts[1], ob) ||
              segmentIntersectsBox(directPts[1], directPts[2], ob) ||
              segmentIntersectsBox(directPts[2], directPts[3], ob),
          );

          if (!blocked) {
            pts = directPts;
          } else {
            const laneOffset = 34 + bypassLaneIdx * 24;
            bypassLaneIdx += 1;
            const minObstacleTop = Math.min(b1.y, b2.y, ...obstacles.map((o) => o.y));
            const maxObstacleBottom = Math.max(b1.y + b1.h, b2.y + b2.h, ...obstacles.map((o) => o.y + o.h));
            const useBottom = bypassLaneIdx % 2 === 1;
            const channelY = useBottom ? maxObstacleBottom + laneOffset : minObstacleTop - laneOffset;
            pts = [
              { x: sx, y: sy },
              s1,
              { x: s1.x, y: channelY },
              { x: t1.x, y: channelY },
              t1,
              { x: tx, y: ty },
            ];
          }
        }

        const path = buildRoundedOrthogonalPath(pts, 12);
        const lbl = pickLabelPoint(pts);
        return { edge, path, mx: lbl.x, my: lbl.y };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [edges, nodes, localPositions, nodeHeight]);

  const focusNodeId = hoveredNodeId || selectedId;
  const featureList = project.feature_space?.features ?? [];
  const entityList = project.architecture?.entities ?? [];

  const activeHighlightSet = useMemo(() => {
    if (highlightScreenIds !== undefined) {
      return new Set(highlightScreenIds);
    }
    if (!causalFilter) return null;
    if (causalFilter.startsWith('feature:')) {
      const fid = causalFilter.slice(8);
      return new Set(
        nodes.filter((n) => (n.implements_features ?? []).includes(fid)).map((n) => n.screen_id),
      );
    }
    if (causalFilter.startsWith('entity:')) {
      const eid = causalFilter.slice(7);
      return new Set(nodes.filter((n) => (n.touches_entities ?? []).includes(eid)).map((n) => n.screen_id));
    }
    return null;
  }, [highlightScreenIds, causalFilter, nodes]);

  const resolveOpenMode = (thumb: string): 'wireframe' | 'comp' | 'live' | 'audit' => {
    if (nodeMode === 'live') return 'live';
    if (nodeMode === 'audit') return 'audit';
    if (nodeMode === 'comp' && thumb) return 'comp';
    return 'wireframe';
  };

  const renderNodeBody = (node: ScreenNode, thumb: string, isPortrait: boolean) => {
    const outgoingConnections = edges
      .filter((e) => e.from_screen === node.screen_id)
      .map((e) => ({
        trigger: e.trigger || '前往',
        toTitle: nodeMap.get(e.to_screen)?.title ?? e.to_screen,
        kind: e.kind,
      }));
    const hasProto = Boolean(node.has_prototype || node.prototype_html?.trim());

    if (nodeMode === 'comp') {
      return (
        <div
          className={`relative flex w-full items-center justify-center overflow-hidden bg-[#161513] ring-1 ring-inset ring-black/10 ${
            isPortrait ? 'h-[172px]' : 'aspect-video'
          }`}
        >
          {thumb ? (
            <SmartImage src={thumb} alt={node.title} className="h-full w-full object-contain" />
          ) : (
            <div className="w-full bg-[var(--bg)] p-2">
              <WireframePreview
                blocks={node.wireframe_blocks}
                connections={outgoingConnections}
                hasPrototype={hasProto}
                compact
              />
            </div>
          )}
        </div>
      );
    }

    if (nodeMode === 'live') {
      const liveHref = safeHref(
        node.live_url ||
          (project.live_base_url
            ? `${project.live_base_url.replace(/\/$/, '')}${node.live_path || node.route}`
            : ''),
      );
      return (
        <div className="flex flex-col gap-2 bg-[var(--bg)]/60 px-3 py-3">
          <div className="flex items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                liveHref
                  ? 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                  : 'bg-[var(--panel-2)] text-[var(--muted)]'
              }`}
            >
              <Globe className="h-3 w-3" />
              {liveHref ? '活体已就绪' : '未配置活体地址'}
            </span>
            <span className="truncate font-mono text-[10.5px] text-[var(--muted)]">
              {node.live_path || node.route}
            </span>
          </div>
          <p className="m-0 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
            {node.summary || node.user_goal || '进入单屏五态查看活体原型与交互状态'}
          </p>
          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={() => onOpenScreen(node.screen_id, 'live')}
              className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg bg-[var(--accent-soft)] px-2.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent)]/15"
            >
              <Globe className="h-3 w-3" />
              沙盒预览
            </button>
            {liveHref && (
              <a
                href={liveHref}
                target="_blank"
                rel="noreferrer"
                className="inline-flex min-h-7 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--text-2)] no-underline hover:border-[var(--accent)] hover:text-[var(--accent)]"
              >
                <ExternalLink className="h-3 w-3" />
                新窗口打开
              </a>
            )}
          </div>
        </div>
      );
    }

    if (nodeMode === 'audit') {
      const sa = node.screen_audit;
      const audited = Boolean(sa?.audited);
      const hardDefects = sa?.hard_defects ?? 0;
      const advisories = sa?.advisory_count ?? 0;
      const topDiff = sa?.visual_diffs?.[0];
      const simPct =
        topDiff?.overall_similarity != null ? Math.round(topDiff.overall_similarity * 100) : null;
      return (
        <div className="flex flex-col gap-2 bg-[var(--bg)]/60 px-3 py-3">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            {!audited ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--muted)]">
                未探针
              </span>
            ) : hardDefects > 0 ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--danger-soft)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--danger)]">
                <AlertTriangle className="h-3 w-3" />
                {hardDefects} 项硬缺陷
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--tone-emerald-text)]">
                <CheckCircle2 className="h-3 w-3" />0 硬缺陷
              </span>
            )}
            {simPct != null && (
              <span className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-2)] tabular-nums">
                视觉还原 {simPct}%
              </span>
            )}
          </div>
          <div className="flex items-center justify-between text-[11px] text-[var(--text-2)]">
            <span>
              {audited
                ? advisories > 0
                  ? `${advisories} 条体验建议待查看`
                  : '实机探针与视觉基线健康'
                : '尚未采集该路由的实机走查探针'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onOpenScreen(node.screen_id, 'audit')}
            className="inline-flex min-h-7 w-fit cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11px] font-medium text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            <ShieldCheck className="h-3 w-3 text-[var(--accent)]" />
            查看走查详情
          </button>
        </div>
      );
    }

    return (
      <div className="bg-[var(--bg)]/50 p-2">
        <WireframePreview
          blocks={node.wireframe_blocks}
          connections={outgoingConnections}
          hasPrototype={hasProto}
          compact
        />
      </div>
    );
  };

  const renderInlineForms = (floating: boolean) => (
    <>
      {showAddScreen && (
        <div
          data-canvas-chrome
          className={
            floating
              ? 'pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)]/95 px-3.5 py-2.5 shadow-[var(--shadow-lg)] backdrop-blur-md'
              : 'z-20 flex flex-none flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5 sm:px-7'
          }
        >
          <input
            aria-label="新页面标题"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="页面标题（如：创建向导 / 结算页）"
            className="h-8.5 w-48 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <input
            aria-label="新页面路由"
            value={newRoute}
            onChange={(e) => setNewRoute(e.target.value)}
            placeholder="/route"
            className="h-8.5 w-28 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <select
            aria-label="页面角色"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as ScreenRole)}
            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)] outline-none"
          >
            <option value="anchor">主锚点</option>
            <option value="companion">伴随页</option>
            <option value="modal">弹层</option>
            <option value="edge-state">边界态</option>
          </select>
          <Button variant="primary" onClick={() => void handleAddScreen()} className="min-h-8 px-3 text-xs">
            添加
          </Button>
          <Button variant="ghost" onClick={() => setShowAddScreen(false)} className="min-h-8 px-2 text-xs">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {showAddEdge && (
        <div
          data-canvas-chrome
          className={
            floating
              ? 'pointer-events-auto flex flex-wrap items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)]/95 px-3.5 py-2.5 shadow-[var(--shadow-lg)] backdrop-blur-md'
              : 'z-20 flex flex-none flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5 sm:px-7'
          }
        >
          <select
            aria-label="起点页面"
            value={edgeFrom}
            onChange={(e) => setEdgeFrom(e.target.value)}
            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
          >
            {nodes.map((n) => (
              <option key={n.screen_id} value={n.screen_id}>
                {n.title}
              </option>
            ))}
          </select>
          <ArrowRight className="h-3.5 w-3.5 text-[var(--muted)]" />
          <select
            aria-label="终点页面"
            value={edgeTo}
            onChange={(e) => setEdgeTo(e.target.value)}
            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
          >
            {nodes.map((n) => (
              <option key={n.screen_id} value={n.screen_id}>
                {n.title}
              </option>
            ))}
          </select>
          <input
            aria-label="触发动作文案"
            value={edgeTrigger}
            onChange={(e) => setEdgeTrigger(e.target.value)}
            placeholder="触发动作（如：点击开始）"
            className="h-8.5 w-40 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <select
            aria-label="连线类型"
            value={edgeKind}
            onChange={(e) => setEdgeKind(e.target.value as FlowEdgeKind)}
            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
          >
            <option value="primary">主路径</option>
            <option value="branch">分支</option>
            <option value="modal">弹层</option>
            <option value="error">异常</option>
          </select>
          <Button variant="primary" onClick={() => void handleAddEdge()} className="min-h-8 px-3 text-xs">
            连接
          </Button>
          <Button variant="ghost" onClick={() => setShowAddEdge(false)} className="min-h-8 px-2 text-xs">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}
    </>
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {/* Legacy Top Toolbar (only when NOT embedded in V6 Full-Bleed Map Space) */}
      {!embedded && (
        <div className="z-20 flex flex-none items-center justify-between gap-2 overflow-x-auto border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2 backdrop-blur-sm sm:px-7">
          <div className="flex flex-none items-center gap-2">
            <fieldset
              aria-label="画布节点呈现形态"
              className="m-0 inline-flex flex-none rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
            >
              {LAYER_OPTIONS.map(({ id, label, shortLabel, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={nodeMode === id}
                  onClick={() => setNodeMode(id)}
                  className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 whitespace-nowrap rounded-[8px] px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                    nodeMode === id
                      ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 flex-none" />
                  <span className="hidden sm:inline">{label}</span>
                  <span className="sm:hidden">{shortLabel}</span>
                </button>
              ))}
            </fieldset>

            <Button
              variant="ghost"
              onClick={() => {
                setShowAddScreen((v) => !v);
                setShowAddEdge(false);
              }}
              className="min-h-8 flex-none whitespace-nowrap px-2.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="hidden sm:inline">新增页面</span>
              <span className="sm:hidden">页面</span>
            </Button>
            <Button
              variant="ghost"
              disabled={nodes.length < 2}
              onClick={() => {
                setEdgeFrom(selectedId || nodes[0]?.screen_id || '');
                setEdgeTo(nodes[1]?.screen_id || '');
                setShowAddEdge((v) => !v);
                setShowAddScreen(false);
              }}
              className="min-h-8 flex-none whitespace-nowrap px-2.5 text-xs"
            >
              <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="hidden sm:inline">添加连线</span>
              <span className="sm:hidden">连线</span>
            </Button>
          </div>

          <div className="hidden flex-none items-center gap-1.5 md:flex">
            {(featureList.length > 0 || entityList.length > 0) && (
              <select
                aria-label="按功能或实体高亮页面"
                value={causalFilter}
                onChange={(e) => setCausalFilter(e.target.value)}
                className="h-8 max-w-[180px] rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                <option value="">全部页面（因果高亮）</option>
                {featureList.length > 0 && (
                  <optgroup label="按功能筛选">
                    {featureList.map((f) => (
                      <option key={f.feature_id} value={`feature:${f.feature_id}`}>
                        功能 · {f.title}
                      </option>
                    ))}
                  </optgroup>
                )}
                {entityList.length > 0 && (
                  <optgroup label="按实体筛选">
                    {entityList.map((e) => (
                      <option key={e.entity_id} value={`entity:${e.entity_id}`}>
                        实体 · {e.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            )}
            <Button
              variant="ghost"
              onClick={() => void handleAutoLayout()}
              className="min-h-8 px-2.5 text-xs"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              自动排布
            </Button>
            <div className="inline-flex items-center rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-1">
              <button
                type="button"
                aria-label="缩小画布"
                onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
                className="flex h-7 w-7 cursor-pointer items-center justify-center text-[var(--muted)] hover:text-[var(--text)]"
              >
                <ZoomOut className="h-3.5 w-3.5" />
              </button>
              <span className="min-w-[40px] text-center font-mono text-[11px] text-[var(--text-2)] tabular-nums">
                {Math.round(zoom * 100)}%
              </span>
              <button
                type="button"
                aria-label="放大画布"
                onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
                className="flex h-7 w-7 cursor-pointer items-center justify-center text-[var(--muted)] hover:text-[var(--text)]"
              >
                <ZoomIn className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {!embedded && renderInlineForms(false)}

      {/* Desktop Interactive Spatial Canvas (md+) */}
      <div
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={() => void handlePointerUp()}
        style={{
          backgroundImage: 'radial-gradient(circle, var(--border-strong) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
        className="relative hidden min-h-0 flex-1 cursor-grab overflow-hidden select-none active:cursor-grabbing md:block"
      >
        {/* Floating Active Causal Filter Banner (top-left) */}
        {activeFilterLabel && (
          <div
            data-canvas-chrome
            className="absolute top-4 left-4 z-30 inline-flex items-center gap-2 rounded-full border border-[var(--accent)]/40 bg-[var(--panel)]/95 px-3.5 py-1.5 text-xs font-medium text-[var(--text)] shadow-[var(--shadow-md)] backdrop-blur-md"
          >
            <span className="h-2 w-2 rounded-full bg-[var(--accent)]" />
            <span>因果高亮：{activeFilterLabel}</span>
            <span className="font-mono text-[11px] text-[var(--muted)]">
              ({activeHighlightSet?.size ?? 0}/{nodes.length} 屏)
            </span>
            {onClearFilter && (
              <button
                type="button"
                aria-label="清除因果高亮"
                onClick={onClearFilter}
                className="ml-1 inline-flex h-5 w-5 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]"
              >
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
        )}

        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="relative h-full w-full"
        >
          {/* Directed Orthogonal Flow Edges Layer */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
            width={2800}
            height={1800}
          >
            <defs>
              <marker
                id="flow-arrow-accent"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--accent)" />
              </marker>
              <marker
                id="flow-arrow-muted"
                viewBox="0 0 10 10"
                refX="8"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--text-2)" />
              </marker>
            </defs>
            {edgePaths.map(({ edge, path }) => {
              const st = EDGE_STYLE[edge.kind] ?? EDGE_STYLE.primary;
              const isHighlighted =
                hoveredEdgeId === edge.edge_id ||
                (focusNodeId !== null &&
                  (focusNodeId === edge.from_screen || focusNodeId === edge.to_screen));
              const isDimmed = (focusNodeId !== null || hoveredEdgeId !== null) && !isHighlighted;
              return (
                <path
                  key={edge.edge_id}
                  d={path}
                  fill="none"
                  stroke={st.stroke}
                  strokeWidth={isHighlighted ? 2.5 : edge.kind === 'primary' ? 2 : 1.75}
                  strokeDasharray={st.dash}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  opacity={isDimmed ? 0.35 : 0.95}
                  markerEnd={edge.kind === 'primary' ? 'url(#flow-arrow-accent)' : 'url(#flow-arrow-muted)'}
                />
              );
            })}
          </svg>

          {/* Edge Trigger Pills with Halo & Z-Lift */}
          {edgePaths.map(({ edge, mx, my }) => {
            const isHighlighted =
              hoveredEdgeId === edge.edge_id ||
              (focusNodeId !== null && (focusNodeId === edge.from_screen || focusNodeId === edge.to_screen));
            const isDimmed = (focusNodeId !== null || hoveredEdgeId !== null) && !isHighlighted;
            return (
              <div
                key={`lbl-${edge.edge_id}`}
                style={{ left: mx, top: my }}
                onMouseEnter={() => setHoveredEdgeId(edge.edge_id)}
                onMouseLeave={() => setHoveredEdgeId((prev) => (prev === edge.edge_id ? null : prev))}
                className={`group pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 transition-opacity ${
                  isHighlighted ? 'z-[25]' : 'z-[15]'
                } ${isDimmed ? 'opacity-35' : 'opacity-100'}`}
              >
                <div
                  className={`inline-flex items-center gap-1.5 rounded-full border bg-[var(--panel)] px-3 py-1 text-[10.5px] font-medium text-[var(--text-2)] ring-4 ring-[var(--bg)] shadow-[var(--shadow-sm)] ${
                    isHighlighted
                      ? 'border-[var(--accent)] text-[var(--text)]'
                      : 'border-[var(--border-strong)]'
                  }`}
                >
                  <span className="whitespace-nowrap">{edge.trigger || '前往'}</span>
                  {hoveredEdgeId === edge.edge_id && (
                    <button
                      type="button"
                      aria-label={`删除连线 ${edge.trigger}`}
                      onClick={() => void handleRemoveEdge(edge.edge_id)}
                      className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {/* Screen Nodes */}
          {nodes.map((node, idx) => {
            const pos = getPos(node);
            const isSelected = selectedId === node.screen_id;
            const isFilterDimmed = activeHighlightSet !== null && !activeHighlightSet.has(node.screen_id);
            const isFilterHit = Boolean(activeHighlightSet?.has(node.screen_id));
            const webSlot = node.slots.find((s) => s.platform === 'web') ?? node.slots[0];
            const isPortrait = webSlot ? ['mobile', 'ios', 'android'].includes(webSlot.platform) : false;
            const thumb = webSlot?.active_revision?.thumb_url || webSlot?.active_revision?.file_url || '';
            const flags = node.representation_flags;
            const featCount = node.implements_features?.length ?? 0;
            const entCount = node.touches_entities?.length ?? 0;

            return (
              <div
                key={node.screen_id}
                data-flow-node={node.screen_id}
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onMouseEnter={() => setHoveredNodeId(node.screen_id)}
                onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.screen_id ? null : prev))}
                onDoubleClick={() => onOpenScreen(node.screen_id, resolveOpenMode(thumb))}
                style={{ left: pos.x, top: pos.y, width: NODE_W }}
                className={`absolute flex cursor-move flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] shadow-[var(--shadow-md)] transition-all ${
                  isSelected || isFilterHit
                    ? 'z-20 border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                    : 'z-10 border-[var(--border)] hover:border-[var(--border-strong)]'
                } ${isFilterDimmed ? 'opacity-40' : 'opacity-100'}`}
              >
                {/* Node Header */}
                <div className="flex items-center justify-between gap-2 border-b border-[var(--border)]/70 bg-[var(--panel-2)]/50 px-3 py-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="font-mono text-[10.5px] font-bold text-[var(--text-2)]">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span
                      title={node.title}
                      className="truncate text-[12.5px] font-semibold text-[var(--text)]"
                    >
                      {node.title}
                    </span>
                  </div>
                  <span className="flex-none font-mono text-[10px] text-[var(--text-2)]">{node.route}</span>
                </div>

                {/* Polymorphic Body Preview */}
                {renderNodeBody(node, thumb, isPortrait)}

                {/* Node Footer */}
                <div className="flex items-center justify-between gap-1.5 border-t border-[var(--border)]/60 px-2.5 py-1.5 text-[10.5px]">
                  <div
                    className="flex min-w-0 flex-wrap items-center gap-1"
                    title="五态就绪度：规约 / 面包板与原型 / 视觉稿 / 活体 / 走查"
                  >
                    <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-2)]">
                      Spec
                    </span>
                    <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-2)]">
                      BB
                    </span>
                    {(node.has_prototype || node.prototype_html?.trim()) && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-[var(--tone-emerald-bg)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--tone-emerald-text)]">
                        <Play className="h-2.5 w-2.5 fill-current" />
                        活原型
                      </span>
                    )}
                    {flags?.visual_comp && (
                      <span className="rounded bg-[var(--tone-emerald-bg)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--tone-emerald-text)]">
                        4K
                      </span>
                    )}
                    {flags?.live && (
                      <span className="inline-flex items-center gap-0.5 rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--accent)]">
                        <Globe className="h-2.5 w-2.5" />
                        Live
                      </span>
                    )}
                    {(featCount > 0 || entCount > 0) && (
                      <span
                        title={`${featCount} 功能 · ${entCount} 实体`}
                        className="whitespace-nowrap rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--muted)]"
                      >
                        {featCount}功·{entCount}体
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenScreen(node.screen_id, resolveOpenMode(thumb))}
                    className="inline-flex min-h-8 flex-none cursor-pointer items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                  >
                    <Eye className="h-3.5 w-3.5 flex-none" />
                    五态
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Selected Node Floating Quick Bar */}
        {selectedNode && (
          <div
            data-canvas-chrome
            className="absolute top-4 right-4 z-30 flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2 shadow-[var(--shadow-lg)] backdrop-blur-md"
          >
            <div className="mr-2 flex flex-col">
              <span className="text-[12.5px] font-semibold text-[var(--text)]">{selectedNode.title}</span>
              <span className="font-mono text-[10.5px] text-[var(--muted)]">
                {selectedNode.route} · {selectedNode.states.length} 状态
              </span>
            </div>
            <Button
              variant="primary"
              onClick={() => onOpenScreen(selectedNode.screen_id)}
              className="min-h-8 px-3 text-xs"
            >
              <Eye className="h-3.5 w-3.5" />
              打开单屏五态
            </Button>
            {nodes.length > 1 && (
              <Button
                variant="ghost"
                aria-label="删除此页面节点"
                onClick={() => void handleRemoveNode(selectedNode.screen_id)}
                className="min-h-8 min-w-8 px-2 text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        )}

        {/* V6 Floating Bottom-Center Glassmorphic Pill Dock (when embedded) */}
        {embedded && (
          <div
            data-canvas-chrome
            className="pointer-events-none absolute inset-x-0 bottom-5 z-30 flex flex-col items-center gap-2.5 px-4"
          >
            {renderInlineForms(true)}
            <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel)]/90 px-2.5 py-1.5 shadow-[var(--shadow-lg)] backdrop-blur-md">
              <fieldset
                aria-label="画布显影层"
                className="m-0 inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--panel-2)]/80 p-0.5"
              >
                {LAYER_OPTIONS.map(({ id, label, icon: Icon }) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={nodeMode === id}
                    onClick={() => setNodeMode(id)}
                    className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                      nodeMode === id
                        ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                        : 'text-[var(--text-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 flex-none" />
                    <span>{label}</span>
                  </button>
                ))}
              </fieldset>

              <span className="mx-0.5 h-5 w-px bg-[var(--border)]" aria-hidden="true" />

              <button
                type="button"
                onClick={() => {
                  setShowAddScreen((v) => !v);
                  setShowAddEdge(false);
                }}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                页面
              </button>
              <button
                type="button"
                disabled={nodes.length < 2}
                onClick={() => {
                  setEdgeFrom(selectedId || nodes[0]?.screen_id || '');
                  setEdgeTo(nodes[1]?.screen_id || '');
                  setShowAddEdge((v) => !v);
                  setShowAddScreen(false);
                }}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-40"
              >
                <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" />
                连线
              </button>
              <button
                type="button"
                aria-label="自动排布画布"
                onClick={() => void handleAutoLayout()}
                className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11.5px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--text)]"
              >
                <Maximize2 className="h-3.5 w-3.5" />
                <span className="hidden lg:inline">排布</span>
              </button>

              <div className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--bg)]/80 px-1">
                <button
                  type="button"
                  aria-label="缩小画布"
                  onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.1).toFixed(2))))}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <ZoomOut className="h-3.5 w-3.5" />
                </button>
                <span className="min-w-[36px] text-center font-mono text-[10.5px] text-[var(--text-2)] tabular-nums">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="放大画布"
                  onClick={() => setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2))))}
                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                </button>
              </div>

              {rightDockSlot && (
                <>
                  <span className="mx-0.5 h-5 w-px bg-[var(--border)]" aria-hidden="true" />
                  {rightDockSlot}
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Mobile Clean Vertical Journey Flow (< md) */}
      <div className="flex flex-1 flex-col gap-3 overflow-y-auto px-4 pt-3 pb-24 md:hidden">
        {embedded && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <fieldset
              aria-label="移动端画布显影层"
              className="m-0 inline-flex rounded-full border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
            >
              {LAYER_OPTIONS.map(({ id, shortLabel, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={nodeMode === id}
                  onClick={() => setNodeMode(id)}
                  className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium ${
                    nodeMode === id
                      ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--text-2)]'
                  }`}
                >
                  <Icon className="h-3 w-3" />
                  {shortLabel}
                </button>
              ))}
            </fieldset>
            <div className="flex items-center gap-1.5">
              <Button
                variant="ghost"
                onClick={() => {
                  setShowAddScreen((v) => !v);
                  setShowAddEdge(false);
                }}
                className="min-h-8 px-2 text-xs"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                页面
              </Button>
              {rightDockSlot}
            </div>
          </div>
        )}
        {embedded && renderInlineForms(false)}
        {activeFilterLabel && (
          <div className="flex items-center justify-between rounded-xl border border-[var(--accent)]/40 bg-[var(--accent-soft)]/40 px-3 py-2 text-xs text-[var(--text)]">
            <span>因果高亮：{activeFilterLabel}</span>
            {onClearFilter && (
              <button
                type="button"
                onClick={onClearFilter}
                className="cursor-pointer text-[11px] font-medium text-[var(--accent)]"
              >
                清除
              </button>
            )}
          </div>
        )}
        {nodes.map((node, idx) => {
          const webSlot = node.slots.find((s) => s.platform === 'web') ?? node.slots[0];
          const isPortrait = webSlot ? ['mobile', 'ios', 'android'].includes(webSlot.platform) : false;
          const thumb = webSlot?.active_revision?.thumb_url || webSlot?.active_revision?.file_url || '';
          const outgoing = edges.filter((e) => e.from_screen === node.screen_id);
          const isFilterDimmed = activeHighlightSet !== null && !activeHighlightSet.has(node.screen_id);
          return (
            <div
              key={node.screen_id}
              className={`flex flex-none flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] transition-opacity ${
                isFilterDimmed ? 'opacity-40' : 'opacity-100'
              }`}
            >
              <div className="flex items-center justify-between gap-2 border-b border-[var(--border)]/70 px-3.5 py-2.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-xs font-bold text-[var(--accent)]">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="truncate text-[13.5px] font-semibold text-[var(--text)]">
                    {node.title}
                  </span>
                </div>
                <Button
                  variant="ghost"
                  onClick={() => onOpenScreen(node.screen_id, resolveOpenMode(thumb))}
                  className="min-h-8 px-2.5 text-[11.5px]"
                >
                  五态审稿
                </Button>
              </div>
              {renderNodeBody(node, thumb, isPortrait)}
              {outgoing.length > 0 && (
                <div className="flex flex-wrap gap-1.5 border-t border-[var(--border)]/60 bg-[var(--panel-2)]/50 px-3.5 py-2 text-[11px] text-[var(--text-2)]">
                  {outgoing.map((e) => (
                    <span key={e.edge_id} className="inline-flex items-center gap-1">
                      <ArrowRight className="h-3 w-3 text-[var(--accent)]" />
                      {e.trigger} → {nodeMap.get(e.to_screen)?.title ?? e.to_screen}
                    </span>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
