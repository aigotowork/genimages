import { WireframePreview } from '@/features/product-workbench/WireframePreview';
import { usePatchProductFlowMutation } from '@/shared/api/queries';
import type { FlowEdgeKind, ProductProjectSnapshot, ScreenNode, ScreenRole } from '@/shared/api/types';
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

const NODE_W = 286;
const NODE_H_WIREFRAME = 236;
const NODE_H_COMP = 230;
const NODE_H_MINIMAL = 122;

const EDGE_STYLE: Record<FlowEdgeKind, { stroke: string; dash?: string; label: string }> = {
  primary: { stroke: 'var(--accent)', label: '主路径' },
  branch: { stroke: 'var(--border-strong)', dash: '5 4', label: '分支' },
  modal: { stroke: '#d97706', dash: '3 3', label: '弹层' },
  error: { stroke: 'var(--danger)', dash: '4 4', label: '异常' },
};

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
  const [pan, setPan] = useState({ x: 36, y: 28 });
  const [zoom, setZoom] = useState(0.92);

  // Local optimistic node coordinates while dragging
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

  // Add Screen / Add Edge popovers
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
      positions[n.screen_id] = { x: 60 + col * 350, y: 60 + row * 310 };
    });
    setLocalPositions(positions);
    setPan({ x: 32, y: 24 });
    setZoom(0.92);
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
    const maxX = nodes.reduce((acc, n) => Math.max(acc, getPos(n).x), -280);
    try {
      await patchFlow.mutateAsync({
        projectId: project.id,
        payload: {
          add_node: {
            title: newTitle.trim(),
            route: newRoute.trim() || '/',
            role: newRole,
            x: maxX + 340,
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

  // Compute SVG bezier paths between connected nodes (supports horizontal & vertical routing)
  const edgePaths = useMemo(() => {
    return edges
      .map((edge) => {
        const fromNode = nodeMap.get(edge.from_screen);
        const toNode = nodeMap.get(edge.to_screen);
        if (!fromNode || !toNode) return null;
        const p1 = localPositions[fromNode.screen_id] ?? { x: fromNode.x, y: fromNode.y };
        const p2 = localPositions[toNode.screen_id] ?? { x: toNode.x, y: toNode.y };
        const cx1 = p1.x + NODE_W / 2;
        const cx2 = p2.x + NODE_W / 2;
        const isVertical = Math.abs(cx2 - cx1) < NODE_W * 0.65;
        let sx: number;
        let sy: number;
        let tx: number;
        let ty: number;
        let path: string;
        if (isVertical) {
          const down = p2.y >= p1.y;
          sx = cx1;
          sy = down ? p1.y + nodeHeight : p1.y;
          tx = cx2;
          ty = down ? p2.y : p2.y + nodeHeight;
          const dy = Math.max(48, Math.abs(ty - sy) * 0.45);
          const c1y = down ? sy + dy : sy - dy;
          const c2y = down ? ty - dy : ty + dy;
          path = `M ${sx} ${sy} C ${sx} ${c1y}, ${tx} ${c2y}, ${tx} ${ty}`;
        } else {
          const rightToLeft = cx2 < cx1;
          sx = rightToLeft ? p1.x : p1.x + NODE_W;
          sy = p1.y + nodeHeight / 2;
          tx = rightToLeft ? p2.x + NODE_W : p2.x;
          ty = p2.y + nodeHeight / 2;
          const dx = Math.max(64, Math.abs(tx - sx) * 0.45);
          const c1x = rightToLeft ? sx - dx : sx + dx;
          const c2x = rightToLeft ? tx + dx : tx - dx;
          path = `M ${sx} ${sy} C ${c1x} ${sy}, ${c2x} ${ty}, ${tx} ${ty}`;
        }
        const mx = (sx + tx) / 2;
        const my = (sy + ty) / 2;
        return { edge, path, mx, my };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);
  }, [edges, nodeMap, localPositions, nodeHeight]);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {/* Floating Canvas Toolbar */}
      <div className="z-20 flex flex-none flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--panel)]/90 px-4 py-2.5 backdrop-blur-sm sm:px-7">
        <div className="flex flex-wrap items-center gap-2">
          <fieldset
            aria-label="画布节点呈现形态"
            className="m-0 inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
          >
            {(
              [
                ['wireframe', '结构线框', Layers],
                ['comp', '高保真稿', Sparkles],
                ['minimal', '极简架构', LayoutGrid],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                aria-pressed={nodeMode === id}
                onClick={() => setNodeMode(id)}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                  nodeMode === id
                    ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </fieldset>

          <Button
            variant="ghost"
            onClick={() => {
              setShowAddScreen((v) => !v);
              setShowAddEdge(false);
            }}
            className="min-h-8 px-2.5 text-xs"
          >
            <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
            新增页面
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
            className="min-h-8 px-2.5 text-xs"
          >
            <GitBranch className="h-3.5 w-3.5 text-[var(--accent)]" />
            添加连线
          </Button>
        </div>

        <div className="hidden items-center gap-1.5 md:flex">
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
          {/* Directed Flow Edges Layer */}
          <svg
            aria-hidden="true"
            className="pointer-events-none absolute top-0 left-0 overflow-visible"
            width={2400}
            height={1600}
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
              const isHighlighted = selectedId === edge.from_screen || selectedId === edge.to_screen;
              return (
                <path
                  key={edge.edge_id}
                  d={path}
                  fill="none"
                  stroke={st.stroke}
                  strokeWidth={isHighlighted ? 2.4 : edge.kind === 'primary' ? 1.8 : 1.3}
                  strokeDasharray={st.dash}
                  opacity={selectedId && !isHighlighted ? 0.3 : 0.9}
                  markerEnd={edge.kind === 'primary' ? 'url(#flow-arrow-accent)' : 'url(#flow-arrow-muted)'}
                />
              );
            })}
          </svg>

          {/* Edge Trigger Pills */}
          {edgePaths.map(({ edge, mx, my }) => (
            <div
              key={`lbl-${edge.edge_id}`}
              style={{ left: mx, top: my }}
              className="group pointer-events-auto absolute z-[15] -translate-x-1/2 -translate-y-1/2"
            >
              <div className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel)]/95 px-2.5 py-0.5 text-[10.5px] font-medium text-[var(--text-2)] shadow-[var(--shadow-sm)]">
                <span>{edge.trigger || '前往'}</span>
                <button
                  type="button"
                  aria-label={`删除连线 ${edge.trigger}`}
                  onClick={() => void handleRemoveEdge(edge.edge_id)}
                  className="hidden h-3.5 w-3.5 cursor-pointer items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] group-hover:inline-flex"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            </div>
          ))}

          {/* Screen Nodes */}
          {nodes.map((node, idx) => {
            const pos = getPos(node);
            const isSelected = selectedId === node.screen_id;
            const webSlot = node.slots.find((s) => s.platform === 'web') ?? node.slots[0];
            const thumb = webSlot?.active_revision?.thumb_url || webSlot?.active_revision?.file_url || '';
            const flags = node.representation_flags;

            return (
              <div
                key={node.screen_id}
                data-flow-node={node.screen_id}
                onPointerDown={(e) => handleNodePointerDown(e, node)}
                onDoubleClick={() =>
                  onOpenScreen(node.screen_id, nodeMode === 'comp' && thumb ? 'comp' : 'wireframe')
                }
                style={{ left: pos.x, top: pos.y, width: NODE_W }}
                className={`absolute flex cursor-move flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] shadow-[var(--shadow-md)] transition-shadow ${
                  isSelected
                    ? 'z-10 border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                    : 'border-[var(--border)] hover:border-[var(--border-strong)]'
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

                {/* Polymorphic Body Preview */}
                {nodeMode === 'comp' ? (
                  <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--panel-2)]">
                    {thumb ? (
                      <SmartImage src={thumb} alt={node.title} className="h-full w-full object-cover" />
                    ) : (
                      <div className="p-2">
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
                      {node.summary || node.user_goal || '点击进入编辑规约与线框'}
                    </p>
                  </div>
                )}

                {/* Node Footer: 5-Representation Indicator Dots + Open Studio CTA */}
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
                    className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-md px-2.5 py-1 font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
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
          <div className="absolute right-5 bottom-5 z-20 flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2.5 shadow-[var(--shadow-lg)] backdrop-blur-md">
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
                className="min-h-8 px-2 text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)]"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Mobile Clean Vertical Journey Flow (< md, zero horizontal overflow) */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 md:hidden">
        {nodes.map((node, idx) => {
          const webSlot = node.slots.find((s) => s.platform === 'web') ?? node.slots[0];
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
                  className="min-h-7.5 px-2 text-[11.5px]"
                >
                  五态审稿
                </Button>
              </div>
              {nodeMode === 'comp' && thumb ? (
                <div className="aspect-[16/10] w-full overflow-hidden bg-[var(--panel-2)]">
                  <SmartImage src={thumb} alt={node.title} className="h-full w-full object-cover" />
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
