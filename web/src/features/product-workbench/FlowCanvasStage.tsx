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
import {
  ArrowRight,
  Eye,
  GitBranch,
  Globe,
  Layers,
  LayoutGrid,
  Maximize2,
  Plus,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { type PointerEvent as ReactPointerEvent, useEffect, useMemo, useRef, useState } from 'react';

type NodeViewMode = 'wireframe' | 'comp' | 'minimal';

const NODE_W = 296;
const NODE_H_WIREFRAME = 232;
const NODE_H_COMP = 248;
const NODE_H_MINIMAL = 122;

const EDGE_STYLE: Record<FlowEdgeKind, { stroke: string; dash?: string; label: string }> = {
  primary: { stroke: 'var(--accent)', label: '主路径' },
  branch: { stroke: 'var(--border-strong)', dash: '5 4', label: '分支' },
  modal: { stroke: '#d97706', dash: '3 3', label: '弹层' },
  error: { stroke: 'var(--danger)', dash: '4 4', label: '异常' },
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
  // Deduplicate consecutive identical points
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
  onOpenScreen: (screenId: string, initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit') => void;
}

export function FlowCanvasStage({ project, onOpenScreen }: FlowCanvasStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const patchFlow = usePatchProductFlowMutation();

  const hasAnyComp = useMemo(
    () => project.flow.nodes.some((n) => n.representation_flags?.visual_comp),
    [project.flow.nodes],
  );
  const [nodeMode, setNodeMode] = useState<NodeViewMode>(() => (hasAnyComp ? 'comp' : 'wireframe'));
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
    nodeMode === 'minimal' ? NODE_H_MINIMAL : nodeMode === 'comp' ? NODE_H_COMP : NODE_H_WIREFRAME;

  const getPos = (n: ScreenNode) => localPositions[n.screen_id] ?? { x: n.x, y: n.y };
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.screen_id, n])), [nodes]);
  const selectedNode = selectedId ? (nodeMap.get(selectedId) ?? null) : null;

  const handleCanvasPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-flow-node]')) return;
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
    if ((e.target as HTMLElement).closest('button')) return;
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

  // Obstacle-aware orthogonal (smoothstep) routing with port offsets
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
            // Route cleanly above or below obstacle corridor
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

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {/* Clean Single-Row Responsive Canvas Toolbar */}
      <div className="z-20 flex flex-none items-center justify-between gap-2 overflow-x-auto border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2 backdrop-blur-sm sm:px-7">
        <div className="flex flex-none items-center gap-2">
          <fieldset
            aria-label="画布节点呈现形态"
            className="m-0 inline-flex flex-none rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
          >
            {(
              [
                ['wireframe', '线框', '结构线框', Layers],
                ['comp', '高保真', '高保真稿', Sparkles],
                ['minimal', '架构', '极简架构', LayoutGrid],
              ] as const
            ).map(([id, shortLabel, label, Icon]) => (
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
          <Button variant="ghost" onClick={() => void handleAutoLayout()} className="min-h-8 px-2.5 text-xs">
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

      {/* Inline Quick Creation Bar */}
      {showAddScreen && (
        <div className="z-20 flex flex-none flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5 sm:px-7">
          <input
            aria-label="新页面标题"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            placeholder="页面标题（如：创建向导 / 结算页）"
            className="h-8.5 w-52 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <input
            aria-label="新页面路由"
            value={newRoute}
            onChange={(e) => setNewRoute(e.target.value)}
            placeholder="/route"
            className="h-8.5 w-32 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <select
            aria-label="页面角色"
            value={newRole}
            onChange={(e) => setNewRole(e.target.value as ScreenRole)}
            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none"
          >
            <option value="anchor">主锚点</option>
            <option value="companion">伴随页</option>
            <option value="modal">弹层</option>
            <option value="edge-state">边界态</option>
          </select>
          <Button variant="primary" onClick={() => void handleAddScreen()} className="min-h-8 px-3 text-xs">
            添加到画布
          </Button>
          <Button variant="ghost" onClick={() => setShowAddScreen(false)} className="min-h-8 px-2 text-xs">
            <X className="h-3.5 w-3.5" />
          </Button>
        </div>
      )}

      {showAddEdge && (
        <div className="z-20 flex flex-none flex-wrap items-center gap-2 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-2.5 sm:px-7">
          <select
            aria-label="起点页面"
            value={edgeFrom}
            onChange={(e) => setEdgeFrom(e.target.value)}
            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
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
            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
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
            placeholder="触发动作（如：点击开始创作）"
            className="h-8.5 w-48 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
          <select
            aria-label="连线类型"
            value={edgeKind}
            onChange={(e) => setEdgeKind(e.target.value as FlowEdgeKind)}
            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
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
                <path d="M 0 1 L 10 5 L 0 9 z" fill="var(--border-strong)" />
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
                  strokeWidth={isHighlighted ? 2.5 : edge.kind === 'primary' ? 1.8 : 1.4}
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
                  className={`inline-flex items-center gap-1 rounded-full border bg-[var(--panel)]/95 px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--text-2)] ring-2 ring-[var(--bg)] shadow-[var(--shadow-sm)] ${
                    isHighlighted ? 'border-[var(--accent)] text-[var(--text)]' : 'border-[var(--border)]'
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
            const webSlot = node.slots.find((s) => s.platform === 'web') ?? node.slots[0];
            const isPortrait = webSlot ? ['mobile', 'ios', 'android'].includes(webSlot.platform) : false;
            const thumb = webSlot?.active_revision?.thumb_url || webSlot?.active_revision?.file_url || '';
            const flags = node.representation_flags;

            return (
              <div
                key={node.screen_id}
                data-flow-node={node.screen_id}
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onMouseEnter={() => setHoveredNodeId(node.screen_id)}
                onMouseLeave={() => setHoveredNodeId((prev) => (prev === node.screen_id ? null : prev))}
                onDoubleClick={() =>
                  onOpenScreen(node.screen_id, nodeMode === 'comp' && thumb ? 'comp' : 'wireframe')
                }
                style={{ left: pos.x, top: pos.y, width: NODE_W }}
                className={`absolute flex cursor-move flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] shadow-[var(--shadow-md)] transition-shadow ${
                  isSelected
                    ? 'z-20 border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                    : 'z-10 border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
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

                {/* Polymorphic Body Preview (Zero-Crop Darkroom Mat for Hi-Fi Comps) */}
                {nodeMode === 'comp' ? (
                  <div
                    className={`relative flex w-full items-center justify-center overflow-hidden bg-[#161513] ring-1 ring-inset ring-black/10 ${
                      isPortrait ? 'h-[172px]' : 'aspect-video'
                    }`}
                  >
                    {thumb ? (
                      <SmartImage src={thumb} alt={node.title} className="h-full w-full object-contain" />
                    ) : (
                      <div className="w-full bg-[var(--bg)] p-2">
                        <WireframePreview blocks={node.wireframe_blocks} compact />
                      </div>
                    )}
                  </div>
                ) : nodeMode === 'wireframe' ? (
                  <div className="bg-[var(--bg)]/50 p-2">
                    <WireframePreview blocks={node.wireframe_blocks} compact />
                  </div>
                ) : (
                  <div className="px-3 py-2.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                    <p className="m-0 line-clamp-2">
                      {node.summary || node.user_goal || '双击或点击「五态」进入编辑规约与线框'}
                    </p>
                  </div>
                )}

                {/* Node Footer */}
                <div className="flex items-center justify-between gap-2 border-t border-[var(--border)]/60 px-3 py-1.5 text-[10.5px]">
                  <div
                    className="flex items-center gap-1"
                    title="五态就绪度：规约 / 线框 / 视觉稿 / 活体 / 走查"
                  >
                    <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-2)]">
                      Spec
                    </span>
                    <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-2)]">
                      WF
                    </span>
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
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onOpenScreen(node.screen_id, nodeMode === 'comp' && thumb ? 'comp' : 'wireframe')
                    }
                    className="inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    五态
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Selected Node Floating Quick Bar */}
        {selectedNode && (
          <div className="absolute right-5 bottom-5 z-30 flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2.5 shadow-[var(--shadow-lg)] backdrop-blur-md">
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
      </div>

      {/* Mobile Clean Vertical Journey Flow (< md, zero horizontal overflow, zero crop) */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 md:hidden">
        {nodes.map((node, idx) => {
          const webSlot = node.slots.find((s) => s.platform === 'web') ?? node.slots[0];
          const isPortrait = webSlot ? ['mobile', 'ios', 'android'].includes(webSlot.platform) : false;
          const thumb = webSlot?.active_revision?.thumb_url || webSlot?.active_revision?.file_url || '';
          const outgoing = edges.filter((e) => e.from_screen === node.screen_id);
          return (
            <div
              key={node.screen_id}
              className="flex flex-none flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]"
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
                  onClick={() => onOpenScreen(node.screen_id)}
                  className="min-h-8 px-2.5 text-[11.5px]"
                >
                  五态审稿
                </Button>
              </div>
              {nodeMode === 'comp' && thumb ? (
                <div
                  className={`flex w-full items-center justify-center overflow-hidden bg-[#161513] ring-1 ring-inset ring-black/10 ${
                    isPortrait ? 'max-h-[260px] py-2' : 'aspect-video'
                  }`}
                >
                  <SmartImage src={thumb} alt={node.title} className="h-full w-full object-contain" />
                </div>
              ) : (
                <div className="p-2.5">
                  <WireframePreview blocks={node.wireframe_blocks} compact />
                </div>
              )}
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
