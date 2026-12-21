import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { isTransparentMode } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { apiFetch, fileUrl, thumbUrl } from '@/shared/api/client';
import { queryKeys, useCanvasGraphQuery, viewToCanvasFilter } from '@/shared/api/queries';
import type { CanvasNode, CanvasViewport, StudioTask, ViewerSlide } from '@/shared/api/types';
import { useKeyScope } from '@/shared/hooks/useKeyScope';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { Menu } from '@/shared/ui/Menu';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, HelpCircle, Info, Layers, Loader2, Maximize2, Minus, Plus, Star } from 'lucide-react';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { CanvasComposer } from './CanvasComposer';
import { CanvasNodeCard, isPackNode } from './CanvasNodeCard';
import { PackSubCanvasModal } from './PackSubCanvasModal';
import { useCanvasStore } from './canvasStore';

import { computeCanvasPinchViewport } from '@/shared/gestures/canvasPinch';
import { fitWorkspace, frameBounds } from './geometry';
const MIN_ZOOM = 0.01;
const MAX_ZOOM = 2.2;
const TASK_CARD_W = 240;
const TASK_CARD_H = 150;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

function edgeRelationClass(relation: string): string {
  switch (relation) {
    case 'anchor':
      return 'cedge-anchor';
    case 'style_ref':
      return 'cedge-style-ref';
    case 'style_explore':
      return 'cedge-style-explore';
    case 'design_system':
      return 'cedge-design-system';
    case 'pin':
      return 'cedge-pin';
    default:
      return '';
  }
}

function bezierPath(x1: number, y1: number, x2: number, y2: number): { d: string; mx: number; my: number } {
  const dx = Math.abs(x2 - x1);
  const c = Math.max(48, Math.min(180, dx * 0.45));
  const cx1 = x1 + c;
  const cx2 = x2 - c;
  return {
    d: `M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}`,
    mx: (x1 + x2) / 2,
    my: (y1 + y2) / 2,
  };
}

type CanvasPointerMap = Map<number, { x: number; y: number }>;

type DragMode =
  | {
      kind: 'pan';
      pointerId: number;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      fromPinch?: boolean;
    }
  | {
      kind: 'pinch';
      startMid: { x: number; y: number };
      startDist: number;
      startViewport: CanvasViewport;
    }
  | {
      kind: 'marquee';
      pointerId: number;
      startLocalX: number;
      startLocalY: number;
      curLocalX: number;
      curLocalY: number;
    }
  | {
      kind: 'nodes';
      pointerId: number;
      ids: string[];
      startClientX: number;
      startClientY: number;
      initialPositions: Record<string, { x: number; y: number }>;
      moved: boolean;
      pointerType: string;
    }
  | {
      kind: 'task';
      pointerId: number;
      taskId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      moved: boolean;
      pointerType: string;
    };

export function CanvasStudio({ active }: { active: boolean }) {
  const qc = useQueryClient();
  const view = useUiStore((s) => s.view);
  const search = useUiStore((s) => s.search);
  const detailRunId = useUiStore((s) => s.detailRunId);
  const compareRunIds = useUiStore((s) => s.compareRunIds);
  const openDetail = useUiStore((s) => s.openDetail);
  const cacheBust = useUiStore((s) => s.cacheBust);

  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const openPackId = useCanvasStore((s) => s.openPackId);
  const setSelectedIds = useCanvasStore((s) => s.setSelectedIds);
  const toggleSelectId = useCanvasStore((s) => s.toggleSelectId);
  const clearSelection = useCanvasStore((s) => s.clearSelection);
  const setOpenPackId = useCanvasStore((s) => s.setOpenPackId);

  const openViewer = useViewerStore((s) => s.open);
  const showToast = useToastStore((s) => s.showToast);

  const filters = useMemo(() => viewToCanvasFilter(view, search), [view, search]);
  const { data, isLoading, isError, refetch } = useCanvasGraphQuery(filters, active);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragMode | null>(null);
  const activePointersRef = useRef<CanvasPointerMap>(new Map());
  const saveLayoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPositionsRef = useRef<Record<string, { x: number; y: number }>>({});
  const pendingViewportRef = useRef<CanvasViewport | null>(null);
  const fitMode = useRef(true);
  const [safeArea, setSafeArea] = useState({ top: 0, bottom: 0 });
  const [hoverId, setHoverId] = useState<string | null>(null);

  const [viewport, setViewport] = useState<CanvasViewport>({ x: 0, y: 0, zoom: 1 });
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const [posOverrides, setPosOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const posOverridesRef = useRef(posOverrides);
  posOverridesRef.current = posOverrides;
  const [activeTasks, setActiveTasks] = useState<StudioTask[]>([]);
  const [taskPosOverrides, setTaskPosOverrides] = useState<Record<string, { x: number; y: number }>>({});
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [draggingNodeIdSet, setDraggingNodeIdSet] = useState<Set<string>>(() => new Set());

  const scope = data?.scope || 'all';
  const rawNodes = data?.nodes ?? [];
  const rawEdges = data?.edges ?? [];
  const groupFramesMeta = data?.group_frames ?? [];

  const positionedNodes = useMemo<CanvasNode[]>(() => {
    return rawNodes.map((n) => {
      const ov = posOverrides[n.id];
      return ov ? { ...n, x: ov.x, y: ov.y } : n;
    });
  }, [rawNodes, posOverrides]);
  const positionedNodesRef = useRef(positionedNodes);
  positionedNodesRef.current = positionedNodes;

  const nodeMap = useMemo(() => new Map(positionedNodes.map((n) => [n.id, n])), [positionedNodes]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const flushLayoutSave = useCallback((targetScope: string) => {
    if (saveLayoutTimerRef.current) {
      clearTimeout(saveLayoutTimerRef.current);
    }
    saveLayoutTimerRef.current = setTimeout(() => {
      const positions = { ...pendingPositionsRef.current };
      const vp = pendingViewportRef.current;
      pendingPositionsRef.current = {};
      pendingViewportRef.current = null;
      const hasPos = Object.keys(positions).length > 0;
      if (!hasPos && !vp) return;
      void apiFetch('/api/canvas/layout', {
        method: 'POST',
        body: JSON.stringify({
          scope: targetScope,
          ...(hasPos ? { positions } : {}),
          ...(vp ? { viewport: vp } : {}),
        }),
      }).catch(() => {
        // Silent fallback for transient layout save failures
      });
    }, 320);
  }, []);

  useEffect(() => {
    return () => {
      if (saveLayoutTimerRef.current) clearTimeout(saveLayoutTimerRef.current);
    };
  }, []);

  const fitView = useCallback(
    (nodesToFit?: CanvasNode[], persist = false, minZoom = 0) => {
      const stage = stageRef.current;
      const list = nodesToFit ?? positionedNodesRef.current;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const composer = stage.querySelector('[data-composer]')?.getBoundingClientRect();
      const hud = stage.querySelector('[data-hud]')?.getBoundingClientRect();
      if (!composer || !hud) return;
      const next = fitWorkspace(
        list,
        rect.width,
        hud.bottom - rect.top + 14,
        composer.top - rect.top - 16,
        minZoom,
      );
      fitMode.current = true;
      setViewport(next);
      if (persist) {
        pendingViewportRef.current = next;
        flushLayoutSave(scope);
      }
    },
    [scope, flushLayoutSave],
  );

  // Sync active tasks & viewport when graph data loads
  useEffect(() => {
    if (!data) return;
    setActiveTasks((prev) => {
      const byId = new Map<string, StudioTask>();
      for (const t of data.active_tasks || []) {
        if (t.status === 'queued' || t.status === 'running') byId.set(t.task_id, t);
      }
      for (const t of prev) {
        if ((t.status === 'queued' || t.status === 'running') && !byId.has(t.task_id)) {
          byId.set(t.task_id, t);
        }
      }
      return Array.from(byId.values());
    });
  }, [data]);

  const lastFilters = useRef(filters);
  useLayoutEffect(() => {
    if (lastFilters.current === filters) return;
    lastFilters.current = filters;
    fitMode.current = true;
    setPosOverrides({});
  }, [filters]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage || !data) return;
    let width = stage.clientWidth;
    const resize = () => {
      const hud = stage.querySelector<HTMLElement>('[data-hud]');
      const composer = stage.querySelector<HTMLElement>('[data-composer]');
      if (hud && composer) {
        const nextTop = hud.offsetTop + hud.offsetHeight + 4;
        const nextBottom = composer.offsetTop - 4;
        setSafeArea((prev) =>
          prev.top === nextTop && prev.bottom === nextBottom ? prev : { top: nextTop, bottom: nextBottom },
        );
      }
      // First paint on narrow stages keeps a readable zoom instead of shrinking the board to dots.
      if (fitMode.current || width !== stage.clientWidth) {
        fitView(undefined, false, stage.clientWidth < 640 ? 0.2 : 0);
      }
      width = stage.clientWidth;
    };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(stage);
    for (const el of stage.querySelectorAll('[data-composer],[data-hud]')) observer.observe(el);
    return () => observer.disconnect();
  }, [data, fitView]);

  // Poll /api/tasks every 3.5s while activeTasks exist
  useEffect(() => {
    if (!active || activeTasks.length === 0) return;
    const timer = setInterval(async () => {
      try {
        const res = await apiFetch<{ tasks: StudioTask[] }>('/api/tasks');
        const allTasks = res.tasks || [];
        const byId = new Map(allTasks.map((t) => [t.task_id, t]));
        let finishedCount = 0;
        let failedMsg = '';

        setActiveTasks((prev) => {
          const next: StudioTask[] = [];
          for (const cur of prev) {
            const fresh = byId.get(cur.task_id);
            if (!fresh) {
              finishedCount++;
              continue;
            }
            if (fresh.status === 'queued' || fresh.status === 'running') {
              next.push(fresh);
            } else {
              finishedCount++;
              if (fresh.status === 'failed') failedMsg = fresh.error || fresh.message || '生成失败';
            }
          }
          for (const t of allTasks) {
            if (
              (t.status === 'queued' || t.status === 'running') &&
              !next.some((item) => item.task_id === t.task_id)
            ) {
              next.push(t);
            }
          }
          return next;
        });

        if (finishedCount > 0) {
          if (failedMsg) showToast(`生成失败：${failedMsg}`);
          else showToast('生成任务已完成，画布已更新');
          void qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
          void qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 3500);
    return () => clearInterval(timer);
  }, [active, activeTasks.length, qc, showToast]);

  // Cursor-anchored wheel zoom
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !active) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as Element).closest('[data-composer]')) return;
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const cur = viewportRef.current;
      const factor = Math.exp(-e.deltaY * 0.0014);
      const nextZoom = clampZoom(cur.zoom * factor);
      if (nextZoom === cur.zoom) return;
      const worldX = (mx - cur.x) / cur.zoom;
      const worldY = (my - cur.y) / cur.zoom;
      const next: CanvasViewport = {
        zoom: nextZoom,
        x: mx - worldX * nextZoom,
        y: my - worldY * nextZoom,
      };
      fitMode.current = false;
      setViewport(next);
      pendingViewportRef.current = next;
      flushLayoutSave(scope);
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [active, scope, flushLayoutSave]);

  const zoomBy = useCallback(
    (deltaFactor: number) => {
      const stage = stageRef.current;
      const cur = viewportRef.current;
      const nextZoom = clampZoom(cur.zoom * deltaFactor);
      if (!stage) {
        setViewport({ ...cur, zoom: nextZoom });
        return;
      }
      const rect = stage.getBoundingClientRect();
      const cx = rect.width / 2;
      const cy = rect.height / 2;
      const worldX = (cx - cur.x) / cur.zoom;
      const worldY = (cy - cur.y) / cur.zoom;
      const next: CanvasViewport = {
        zoom: nextZoom,
        x: cx - worldX * nextZoom,
        y: cy - worldY * nextZoom,
      };
      fitMode.current = false;
      setViewport(next);
      pendingViewportRef.current = next;
      flushLayoutSave(scope);
    },
    [scope, flushLayoutSave],
  );

  const resetZoom100 = useCallback(() => {
    const stage = stageRef.current;
    const cur = viewportRef.current;
    if (!stage) {
      setViewport({ ...cur, zoom: 1 });
      return;
    }
    const rect = stage.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    const worldX = (cx - cur.x) / cur.zoom;
    const worldY = (cy - cur.y) / cur.zoom;
    const next: CanvasViewport = {
      zoom: 1,
      x: cx - worldX,
      y: cy - worldY,
    };
    fitMode.current = false;
    setViewport(next);
    pendingViewportRef.current = next;
    flushLayoutSave(scope);
  }, [scope, flushLayoutSave]);

  const handleResetLayout = useCallback(async () => {
    try {
      if (saveLayoutTimerRef.current) clearTimeout(saveLayoutTimerRef.current);
      pendingPositionsRef.current = {};
      pendingViewportRef.current = null;
      await apiFetch('/api/canvas/layout', {
        method: 'POST',
        body: JSON.stringify({ scope, reset: true }),
      });
      setPosOverrides({});
      const res = await refetch();
      if (res.data) {
        requestAnimationFrame(() => fitView(res.data.nodes, true));
      }
      showToast('已重新自动整理画布');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '自动整理失败');
    }
  }, [scope, refetch, fitView, showToast]);

  const openCanvasGallery = useCallback(
    (targetNodeId: string) => {
      const galleryNodes = positionedNodes.filter(
        (n): n is CanvasNode & { path: string } => !isPackNode(n) && Boolean(n.path),
      );
      if (!galleryNodes.length) return;
      const idx = Math.max(
        0,
        galleryNodes.findIndex((n) => n.id === targetNodeId),
      );
      const slides: ViewerSlide[] = galleryNodes.map((n) => {
        const isAnim = n.kind === 'animation_gif' || n.kind === 'animation_webp';
        const src = fileUrl(n.run_id, n.path, n.version || '', cacheBust);
        return {
          src,
          thumbSrc: isAnim ? src : thumbUrl(n.run_id, n.path, 220, n.version || '', cacheBust),
          title: n.title,
          runId: n.run_id,
          runTitle: n.run_title || n.title,
          mode: n.mode,
          artifactId: n.artifact_id,
          width: n.img_width,
          height: n.img_height,
          reviewStatus: n.review_status,
          isTransparent: isTransparentMode(n.mode, n.kind),
          kind: n.kind,
          nodeId: n.id,
          group: n.group,
          relPath: n.path,
          version: n.version,
        };
      });
      openViewer(slides, idx, { source: 'canvas' });
    },
    [positionedNodes, cacheBust, openViewer],
  );

  const handleUnpinNode = useCallback(
    async (node: CanvasNode) => {
      try {
        await apiFetch('/api/canvas/pin', {
          method: 'POST',
          body: JSON.stringify({ scope, node_id: node.id, pinned: false }),
        });
        showToast('已收回至素材包');
        void qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
      } catch (err) {
        showToast(err instanceof Error ? err.message : '收回失败');
      }
    },
    [scope, qc, showToast],
  );

  const beginCanvasPinch = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length < 2) return;
    const prev = dragRef.current;
    if (prev?.kind === 'nodes' && prev.moved) {
      let flushed = false;
      for (const id of prev.ids) {
        const ov = posOverridesRef.current[id];
        if (ov) {
          pendingPositionsRef.current[id] = { x: ov.x, y: ov.y };
          flushed = true;
        }
      }
      if (flushed) flushLayoutSave(scope);
    }
    const rect = stage.getBoundingClientRect();
    const startMid = {
      x: (pts[0].x + pts[1].x) / 2 - rect.left,
      y: (pts[0].y + pts[1].y) / 2 - rect.top,
    };
    const startDist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
    dragRef.current = {
      kind: 'pinch',
      startMid,
      startDist,
      startViewport: { ...viewportRef.current },
    };
    setDraggingNodeIdSet(new Set());
    setMarquee(null);
    setIsPanning(true);
  }, [scope, flushLayoutSave]);

  const handleNodePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, node: CanvasNode) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointersRef.current.size >= 2) {
        beginCanvasPinch();
        return;
      }
      const curSelected = useCanvasStore.getState().selectedIds;
      let nextDragIds: string[];
      if (e.shiftKey) {
        toggleSelectId(node.id);
        nextDragIds = curSelected.includes(node.id)
          ? curSelected.filter((id) => id !== node.id)
          : [...curSelected, node.id];
      } else if (curSelected.includes(node.id)) {
        nextDragIds = curSelected;
      } else {
        setSelectedIds([node.id]);
        nextDragIds = [node.id];
      }

      if (!nextDragIds.includes(node.id)) return;

      const initialPositions: Record<string, { x: number; y: number }> = {};
      for (const id of nextDragIds) {
        const target = nodeMap.get(id);
        if (target) initialPositions[id] = { x: target.x, y: target.y };
      }
      dragRef.current = {
        kind: 'nodes',
        pointerId: e.pointerId,
        ids: nextDragIds,
        startClientX: e.clientX,
        startClientY: e.clientY,
        initialPositions,
        moved: false,
        pointerType: e.pointerType,
      };
      setDraggingNodeIdSet(new Set(nextDragIds));
    },
    [nodeMap, setSelectedIds, toggleSelectId, beginCanvasPinch],
  );

  const handleStagePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      const stage = stageRef.current;
      if (!stage) return;
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointersRef.current.size >= 2) {
        beginCanvasPinch();
        return;
      }
      if (e.shiftKey) {
        const rect = stage.getBoundingClientRect();
        const lx = e.clientX - rect.left;
        const ly = e.clientY - rect.top;
        dragRef.current = {
          kind: 'marquee',
          pointerId: e.pointerId,
          startLocalX: lx,
          startLocalY: ly,
          curLocalX: lx,
          curLocalY: ly,
        };
        setMarquee({ x: lx, y: ly, w: 0, h: 0 });
        return;
      }
      const cur = viewportRef.current;
      dragRef.current = {
        kind: 'pan',
        pointerId: e.pointerId,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: cur.x,
        origY: cur.y,
      };
      setIsPanning(true);
    },
    [beginCanvasPinch],
  );

  const getTaskPos = useCallback(
    (task: StudioTask, idx: number): { x: number; y: number } => {
      const ov = taskPosOverrides[task.task_id];
      if (ov) return ov;
      if (task.target_pos) return task.target_pos;
      const firstParent = task.parent_node_ids
        .map((id) => nodeMap.get(id))
        .find((n): n is CanvasNode => Boolean(n));
      if (firstParent) {
        return { x: firstParent.x + firstParent.width + 72, y: firstParent.y + idx * 170 };
      }
      return { x: 120 + idx * 40, y: 120 + idx * 40 };
    },
    [taskPosOverrides, nodeMap],
  );

  const handleTaskPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, task: StudioTask, pos: { x: number; y: number }) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.stopPropagation();
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (activePointersRef.current.size >= 2) {
        beginCanvasPinch();
        return;
      }
      dragRef.current = {
        kind: 'task',
        pointerId: e.pointerId,
        taskId: task.task_id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: pos.x,
        origY: pos.y,
        moved: false,
        pointerType: e.pointerType,
      };
    },
    [beginCanvasPinch],
  );

  // Global pointermove / pointerup / pointercancel for active drag & pinch operations
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (activePointersRef.current.has(e.pointerId)) {
        activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === 'pinch') {
        const stage = stageRef.current;
        const pts = Array.from(activePointersRef.current.values());
        if (!stage || pts.length < 2) return;
        const rect = stage.getBoundingClientRect();
        const curMid = {
          x: (pts[0].x + pts[1].x) / 2 - rect.left,
          y: (pts[0].y + pts[1].y) / 2 - rect.top,
        };
        const curDist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
        const next = computeCanvasPinchViewport(
          d.startViewport,
          d.startMid,
          d.startDist,
          curMid,
          curDist,
          MIN_ZOOM,
          MAX_ZOOM,
        );
        fitMode.current = false;
        setViewport(next);
        return;
      }
      if (d.pointerId !== e.pointerId) return;
      if (d.kind === 'pan') {
        const dx = e.clientX - d.startClientX;
        const dy = e.clientY - d.startClientY;
        fitMode.current = false;
        setViewport((prev) => ({ ...prev, x: d.origX + dx, y: d.origY + dy }));
        return;
      }
      if (d.kind === 'marquee') {
        const stage = stageRef.current;
        if (!stage) return;
        const rect = stage.getBoundingClientRect();
        d.curLocalX = e.clientX - rect.left;
        d.curLocalY = e.clientY - rect.top;
        const x = Math.min(d.startLocalX, d.curLocalX);
        const y = Math.min(d.startLocalY, d.curLocalY);
        const w = Math.abs(d.curLocalX - d.startLocalX);
        const h = Math.abs(d.curLocalY - d.startLocalY);
        setMarquee({ x, y, w, h });
        return;
      }
      if (d.kind === 'nodes') {
        const slop = d.pointerType === 'touch' ? 8 : 2;
        const screenDist = Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY);
        if (!d.moved && screenDist < slop) return;
        d.moved = true;
        const zoom = viewportRef.current.zoom || 1;
        const dx = (e.clientX - d.startClientX) / zoom;
        const dy = (e.clientY - d.startClientY) / zoom;
        fitMode.current = false;
        setPosOverrides((prev) => {
          const next = { ...prev };
          for (const id of d.ids) {
            const init = d.initialPositions[id];
            if (init) next[id] = { x: Math.round(init.x + dx), y: Math.round(init.y + dy) };
          }
          return next;
        });
        return;
      }
      if (d.kind === 'task') {
        const slop = d.pointerType === 'touch' ? 8 : 2;
        const screenDist = Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY);
        if (!d.moved && screenDist < slop) return;
        d.moved = true;
        const zoom = viewportRef.current.zoom || 1;
        const dx = (e.clientX - d.startClientX) / zoom;
        const dy = (e.clientY - d.startClientY) / zoom;
        setTaskPosOverrides((prev) => ({
          ...prev,
          [d.taskId]: { x: Math.round(d.origX + dx), y: Math.round(d.origY + dy) },
        }));
      }
    };

    const finishPointer = (e: PointerEvent, cancelled: boolean) => {
      activePointersRef.current.delete(e.pointerId);
      const d = dragRef.current;
      if (!d) return;

      if (d.kind === 'pinch') {
        if (!cancelled && activePointersRef.current.size >= 2) {
          beginCanvasPinch();
          return;
        }
        if (!cancelled && activePointersRef.current.size === 1) {
          const [remainingId, remaining] = Array.from(activePointersRef.current.entries())[0];
          const cur = viewportRef.current;
          dragRef.current = {
            kind: 'pan',
            pointerId: remainingId,
            startClientX: remaining.x,
            startClientY: remaining.y,
            origX: cur.x,
            origY: cur.y,
            fromPinch: true,
          };
          return;
        }
        if (activePointersRef.current.size > 0) return;
        dragRef.current = null;
        setIsPanning(false);
        pendingViewportRef.current = viewportRef.current;
        flushLayoutSave(scope);
        return;
      }

      if (d.pointerId !== e.pointerId) return;
      dragRef.current = null;

      if (cancelled) {
        setIsPanning(false);
        setMarquee(null);
        setDraggingNodeIdSet(new Set());
        return;
      }

      if (d.kind === 'pan') {
        setIsPanning(false);
        const moved = Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) > 3;
        if (moved || d.fromPinch) {
          pendingViewportRef.current = viewportRef.current;
          flushLayoutSave(scope);
        } else {
          clearSelection();
        }
        return;
      }

      if (d.kind === 'marquee') {
        setMarquee(null);
        const vp = viewportRef.current;
        const minScreenX = Math.min(d.startLocalX, d.curLocalX);
        const maxScreenX = Math.max(d.startLocalX, d.curLocalX);
        const minScreenY = Math.min(d.startLocalY, d.curLocalY);
        const maxScreenY = Math.max(d.startLocalY, d.curLocalY);
        const wx1 = (minScreenX - vp.x) / vp.zoom;
        const wy1 = (minScreenY - vp.y) / vp.zoom;
        const wx2 = (maxScreenX - vp.x) / vp.zoom;
        const wy2 = (maxScreenY - vp.y) / vp.zoom;
        const matched = positionedNodesRef.current
          .filter((n) => n.x + n.width >= wx1 && n.x <= wx2 && n.y + n.height >= wy1 && n.y <= wy2)
          .map((n) => n.id);
        setSelectedIds(matched);
        return;
      }

      if (d.kind === 'nodes') {
        setDraggingNodeIdSet(new Set());
        if (d.moved) {
          const zoom = viewportRef.current.zoom || 1;
          const dx = (e.clientX - d.startClientX) / zoom;
          const dy = (e.clientY - d.startClientY) / zoom;
          for (const id of d.ids) {
            const init = d.initialPositions[id];
            if (init) {
              pendingPositionsRef.current[id] = {
                x: Math.round(init.x + dx),
                y: Math.round(init.y + dy),
              };
            }
          }
          flushLayoutSave(scope);
        }
        return;
      }

      if (d.kind === 'task' && d.moved) {
        const zoom = viewportRef.current.zoom || 1;
        const nx = Math.round(d.origX + (e.clientX - d.startClientX) / zoom);
        const ny = Math.round(d.origY + (e.clientY - d.startClientY) / zoom);
        void apiFetch(`/api/tasks/${encodeURIComponent(d.taskId)}`, {
          method: 'PATCH',
          body: JSON.stringify({ x: nx, y: ny }),
        }).catch(() => {
          // Ignore transient task position patch error
        });
      }
    };

    const onPointerUp = (e: PointerEvent) => finishPointer(e, false);
    const onPointerCancel = (e: PointerEvent) => finishPointer(e, true);

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [scope, beginCanvasPinch, flushLayoutSave, clearSelection, setSelectedIds]);

  // Keyboard shortcuts
  useKeyScope('canvas', active && !detailRunId && !compareRunIds && !openPackId, (e) => {
    if (e.key === 'f' || e.key === 'F') {
      e.preventDefault();
      fitView(undefined, true);
    } else if (e.key === '0') {
      e.preventDefault();
      resetZoom100();
    } else if (e.key === ' ') {
      if (selectedIds.length > 0) {
        e.preventDefault();
        const first = nodeMap.get(selectedIds[0]);
        if (first) {
          if (isPackNode(first)) setOpenPackId(first.id);
          else openCanvasGallery(first.id);
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      const openMenu = stageRef.current?.querySelector<HTMLDetailsElement>('details[data-menu][open]');
      if (openMenu) {
        openMenu.open = false;
        return;
      }
      clearSelection();
    }
  });

  // Dynamically recompute group frames from current node coordinates
  const computedGroupFrames = useMemo(() => {
    const colorMap = new Map(groupFramesMeta.map((g) => [g.name, g.color]));
    const buckets = new Map<string, CanvasNode[]>();
    for (const n of positionedNodes) {
      if (!n.group) continue;
      const arr = buckets.get(n.group) ?? [];
      arr.push(n);
      buckets.set(n.group, arr);
    }
    const frames: Array<{
      name: string;
      color: string;
      x: number;
      y: number;
      w: number;
      h: number;
      count: number;
    }> = [];
    for (const [name, list] of buckets.entries()) {
      frames.push({ name, color: colorMap.get(name) || '#6366f1', ...frameBounds(list), count: list.length });
    }
    return frames;
  }, [positionedNodes, groupFramesMeta]);

  const handleNodeDoubleClick = useCallback(
    (node: CanvasNode) => {
      if (isPackNode(node)) {
        setOpenPackId(node.id);
      } else {
        openCanvasGallery(node.id);
      }
    },
    [setOpenPackId, openCanvasGallery],
  );

  const handleToggleRef = useCallback(
    (node: CanvasNode) => {
      toggleSelectId(node.id);
    },
    [toggleSelectId],
  );

  const openPack = useMemo(
    () => (openPackId ? (positionedNodes.find((n) => n.id === openPackId) ?? null) : null),
    [openPackId, positionedNodes],
  );

  const viewportCenter = useMemo(() => {
    const stage = stageRef.current;
    const w = stage?.clientWidth ?? 1200;
    const h = stage?.clientHeight ?? 760;
    return {
      x: Math.round((w / 2 - viewport.x) / (viewport.zoom || 1)),
      y: Math.round((h / 2 - viewport.y) / (viewport.zoom || 1)),
    };
  }, [viewport]);

  const actionNode = nodeMap.get(hoverId ?? selectedIds.at(-1) ?? '');
  const actionBarW = 236;
  const actionBarH = 40;
  const stageW = stageRef.current?.clientWidth ?? 1200;
  const actNodeLeft = viewport.x + (actionNode?.x ?? 0) * viewport.zoom;
  const actNodeRight = viewport.x + ((actionNode?.x ?? 0) + (actionNode?.width ?? 0)) * viewport.zoom;
  const nodeTop = viewport.y + (actionNode?.y ?? 0) * viewport.zoom;
  const nodeBottom = nodeTop + (actionNode?.height ?? 0) * viewport.zoom;
  const actionBarLeft = Math.max(
    8,
    Math.min(stageW - actionBarW - 8, Math.round((actNodeLeft + actNodeRight) / 2 - actionBarW / 2)),
  );
  const preferredBarTop =
    nodeTop - actionBarH - 6 >= safeArea.top ? nodeTop - actionBarH - 6 : nodeBottom + 6;
  const actionBarTop = Math.max(safeArea.top, Math.min(preferredBarTop, safeArea.bottom - actionBarH));
  const barBtn =
    'flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 text-[12px] font-medium whitespace-nowrap text-[var(--text-2)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]';
  const activeGroup = filters.group;
  const dotSize = Math.max(12, 24 * viewport.zoom);

  if (!active) return null;

  return (
    <div
      ref={stageRef}
      onPointerLeave={() => setHoverId(null)}
      onPointerMove={(e) => {
        if (!(e.target as Element).closest('[data-node-id],[data-node-actions]')) setHoverId(null);
      }}
      onPointerDown={handleStagePointerDown}
      style={{
        backgroundSize: `${dotSize}px ${dotSize}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
      className={`canvas-dots relative h-full w-full touch-none overscroll-none overflow-hidden bg-[var(--bg)] select-none ${
        viewport.zoom < 0.85 ? 'canvas-zoom-low' : ''
      } ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* Active generation tasks pill (kept clear of the HUD on narrow screens) */}
      {activeTasks.length > 0 && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute left-3 top-3.5 z-30 max-md:top-16"
        >
          <div className="inline-flex items-center gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--panel)]/95 px-3 py-1.5 text-[12px] font-medium text-[var(--accent)] shadow-[var(--shadow-md)] backdrop-blur-md">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--accent)] opacity-50" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--accent)]" />
            </span>
            <span>{activeTasks.length} 个生成任务进行中</span>
          </div>
        </div>
      )}

      {/* Top-right HUD */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        data-hud
        className="pointer-events-auto absolute top-3.5 right-3.5 z-30 flex items-center gap-0.5 rounded-xl border border-[var(--border)] bg-[var(--panel)]/95 p-1 shadow-[var(--shadow-md)] backdrop-blur-md"
      >
        <button
          type="button"
          title="缩小"
          aria-label="缩小"
          onClick={() => zoomBy(0.84)}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          title="重置为 100% (0)"
          onClick={resetZoom100}
          className="h-8 min-w-[50px] cursor-pointer rounded-lg px-1.5 text-center text-[12px] font-semibold tabular-nums text-[var(--text)] transition-colors hover:bg-[var(--panel-3)]"
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button
          type="button"
          title="放大"
          aria-label="放大"
          onClick={() => zoomBy(1.19)}
          className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <div className="mx-1 h-4 w-px bg-[var(--border)]" />
        <button
          type="button"
          title="适应画布 (F)"
          aria-label="适应画布"
          onClick={() => fitView(undefined, true)}
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
        >
          <Maximize2 className="h-3.5 w-3.5 sm:hidden" />
          <span className="max-sm:hidden">适应</span>
        </button>
        <button
          type="button"
          title="重置节点坐标并自动整理"
          aria-label="自动整理画布"
          onClick={() => void handleResetLayout()}
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-[12px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
        >
          <Layers className="h-3.5 w-3.5 sm:hidden" />
          <span className="max-sm:hidden">自动整理</span>
        </button>
        <div className="mx-1 hidden h-4 w-px bg-[var(--border)] md:block" />
        <div className="hidden md:block">
          <Menu
            title="画布操作提示"
            align="right"
            widthClass="w-64"
            triggerClassName="h-8 w-8 border-0 bg-transparent shadow-none"
            trigger={<HelpCircle className="h-4 w-4" />}
          >
            <div className="space-y-1.5 p-1.5 text-[12px] text-[var(--text-2)]">
              <div className="pb-1 text-[11px] font-semibold tracking-wider text-[var(--muted)]">
                画布操作
              </div>
              {[
                ['滚轮', '缩放画布'],
                ['拖拽空白', '平移画布'],
                ['Shift + 拖拽', '框选多个节点'],
                ['双击节点', '看图 / 进入子画布'],
                ['单击节点', '设为风格参考'],
                ['空格', '打开选中节点'],
                ['F / 0', '适应画布 / 重置 100%'],
                ['Esc', '取消选择'],
              ].map(([key, desc]) => (
                <div key={key} className="flex items-center justify-between gap-3">
                  <kbd className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-sans text-[11px] text-[var(--text-2)]">
                    {key}
                  </kbd>
                  <span className="text-right text-[var(--text-2)]">{desc}</span>
                </div>
              ))}
            </div>
          </Menu>
        </div>
      </div>

      {/* Loading / Error / Empty states */}
      {isLoading && !data && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-[var(--muted)]">
          <Loader2 className="h-4 w-4 animate-spin" />
          正在加载画布…
        </div>
      )}
      {isError && (
        <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-[13px] text-[var(--danger)]">
          <AlertCircle className="h-5 w-5" />
          <span>画布加载失败</span>
          <Button variant="ghost" onClick={() => void refetch()} className="px-3 py-1.5 text-xs">
            重试
          </Button>
        </div>
      )}
      {!isLoading && !isError && positionedNodes.length === 0 && activeTasks.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center px-6">
          <div className="flex max-w-xs flex-col items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)]/92 px-6 py-5 text-center shadow-[var(--shadow-sm)]">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--panel-3)] text-[var(--muted)]">
              <Layers className="h-4 w-4" />
            </span>
            <span className="text-[13px] font-semibold text-[var(--text)]">当前筛选下暂无画布节点</span>
            <span className="text-[12px] leading-relaxed text-[var(--muted)]">
              在下方输入提示词，即可在画布中生成新的节点
            </span>
          </div>
        </div>
      )}

      {/* World transform layer */}
      <div
        style={{
          transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`,
          transformOrigin: '0 0',
        }}
        onPointerOver={(e) => {
          if (e.pointerType !== 'mouse') return;
          const id = (e.target as Element).closest<HTMLElement>('[data-node-id]')?.dataset.nodeId;
          if (id) setHoverId(id);
        }}
        className="absolute left-0 top-0"
      >
        {/* Group frames */}
        {computedGroupFrames.map((frame) => (
          <div
            key={frame.name}
            style={{
              transform: `translate3d(${frame.x}px, ${frame.y}px, 0)`,
              width: frame.w,
              height: frame.h,
              borderColor: `${frame.color}66`,
              backgroundColor: `${frame.color}0e`,
            }}
            className="pointer-events-none absolute top-0 left-0 rounded-2xl border border-dashed"
          >
            <div
              className="cframe-head inline-flex items-center gap-1.5 px-3 py-2"
              style={
                viewport.zoom < 0.5
                  ? {
                      transform: `scale(${1 / viewport.zoom}) translateY(-65%)`,
                      maxWidth: frame.w * viewport.zoom,
                      padding: 0,
                      whiteSpace: 'nowrap',
                    }
                  : undefined
              }
            >
              <span className="truncate rounded-lg border border-[var(--border)] bg-[var(--panel)]/92 px-2 py-0.5 text-[12px] font-semibold text-[var(--text)] shadow-[var(--shadow-sm)] backdrop-blur-sm">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: frame.color }} />
                  {frame.name}
                  <span className="font-normal text-[var(--muted)]">{frame.count}</span>
                </span>
              </span>
            </div>
          </div>
        ))}

        {/* SVG edges layer */}
        <svg className="pointer-events-none absolute left-0 top-0 h-px w-px overflow-visible">
          {rawEdges.map((edge) => {
            const from = nodeMap.get(edge.from);
            const to = nodeMap.get(edge.to);
            if (!from || !to) return null;
            const x1 = from.x + from.width;
            const y1 = from.y + from.height / 2;
            const x2 = to.x;
            const y2 = to.y + to.height / 2;
            const { d, mx, my } = bezierPath(x1, y1, x2, y2);
            const isEdgeActive = selectedSet.has(edge.from) || selectedSet.has(edge.to);
            return (
              <g key={edge.id}>
                <path
                  d={d}
                  className={`cedge ${edgeRelationClass(edge.relation)} ${isEdgeActive ? 'active' : ''}`}
                />
                {edge.label && (
                  <text
                    x={mx}
                    y={my - 6}
                    textAnchor="middle"
                    className={`cedge-label ${isEdgeActive ? 'active' : ''}`}
                  >
                    {edge.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Pending task lineage edges */}
          {activeTasks.map((task, idx) => {
            const pos = getTaskPos(task, idx);
            const tx = pos.x;
            const ty = pos.y + TASK_CARD_H / 2;
            return (task.parent_node_ids || []).map((pid) => {
              const parent = nodeMap.get(pid);
              if (!parent) return null;
              const x1 = parent.x + parent.width;
              const y1 = parent.y + parent.height / 2;
              const { d } = bezierPath(x1, y1, tx, ty);
              return <path key={`${task.task_id}-${pid}`} d={d} className="cedge cedge-pending" />;
            });
          })}
        </svg>

        {/* Canvas nodes */}
        {positionedNodes.map((node) => (
          <CanvasNodeCard
            key={node.id}
            node={node}
            x={node.x}
            y={node.y}
            selected={selectedSet.has(node.id)}
            isDragging={draggingNodeIdSet.has(node.id)}
            onPointerDown={handleNodePointerDown}
            onDoubleClick={handleNodeDoubleClick}
            onOpenPack={setOpenPackId}
            onToggleRef={handleToggleRef}
            onOpenDetail={openDetail}
            onUnpin={node.from_pack ? handleUnpinNode : undefined}
          />
        ))}

        {/* Active pending task cards */}
        {activeTasks.map((task, idx) => {
          const pos = getTaskPos(task, idx);
          return (
            <div
              key={task.task_id}
              onPointerDown={(e) => handleTaskPointerDown(e, task, pos)}
              style={{
                transform: `translate3d(${pos.x}px, ${pos.y}px, 0)`,
                width: TASK_CARD_W,
                minHeight: TASK_CARD_H,
              }}
              className="absolute top-0 left-0 z-20 flex cursor-grab flex-col justify-between rounded-2xl border border-dashed border-[var(--accent-border)] bg-[var(--panel)]/95 p-3 shadow-[0_14px_36px_-12px_rgba(79,70,229,0.35)] active:cursor-grabbing"
            >
              <div className="flex items-center justify-between gap-2">
                <ModeBadge mode={task.mode} />
                <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[var(--accent)]">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[var(--accent)]" />
                  {task.status === 'queued' ? '排队中' : '生成中'}
                </span>
              </div>
              <p className="my-2 line-clamp-3 text-[12px] leading-relaxed text-[var(--text)]">
                {task.prompt}
              </p>
              <div className="truncate text-[11px] text-[var(--muted)]">
                {task.message || '拖拽可调整落点位置'}
              </div>
            </div>
          );
        })}
      </div>

      {/* Screen-space node action bar: fixed pixel size regardless of canvas zoom (F-08) */}
      {actionNode &&
        !draggingNodeIdSet.size &&
        !isPanning &&
        nodeBottom > safeArea.top &&
        nodeTop < safeArea.bottom && (
          <div
            data-node-actions
            title={`${actionNode.group ? `${actionNode.group} · ` : ''}${actionNode.title}`}
            onPointerDown={(e) => e.stopPropagation()}
            style={{ left: actionBarLeft, top: actionBarTop, width: actionBarW, height: actionBarH }}
            className="ui-pop absolute z-30 flex items-center gap-0.5 rounded-xl border border-[var(--border-strong)] bg-[var(--panel)]/97 p-1 shadow-[var(--shadow-lg)] backdrop-blur-md"
          >
            <button type="button" onClick={() => handleNodeDoubleClick(actionNode)} className={barBtn}>
              {isPackNode(actionNode) ? (
                <Layers className="h-3.5 w-3.5" />
              ) : (
                <Maximize2 className="h-3.5 w-3.5" />
              )}
              {isPackNode(actionNode) ? '子画布' : '看图'}
            </button>
            <button
              type="button"
              onClick={() => handleToggleRef(actionNode)}
              className={`${barBtn} ${
                selectedSet.has(actionNode.id)
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]'
                  : ''
              }`}
            >
              <Star className={`h-3.5 w-3.5 ${selectedSet.has(actionNode.id) ? 'fill-current' : ''}`} />
              {selectedSet.has(actionNode.id) ? '取消参考' : '设为参考'}
            </button>
            <button type="button" onClick={() => openDetail(actionNode.run_id)} className={barBtn}>
              <Info className="h-3.5 w-3.5" />
              详情
            </button>
          </div>
        )}
      {/* Shift+drag marquee box */}
      {marquee && (
        <div
          style={{
            left: marquee.x,
            top: marquee.y,
            width: marquee.w,
            height: marquee.h,
          }}
          className="pointer-events-none absolute z-30 rounded-md border border-[var(--accent)] bg-[var(--accent)]/10"
        />
      )}

      {/* Bottom floating composer */}
      <CanvasComposer
        scope={scope}
        nodes={positionedNodes}
        activeGroup={activeGroup}
        viewportCenter={viewportCenter}
        onSubmitted={(task) => {
          setActiveTasks((prev) => (prev.some((t) => t.task_id === task.task_id) ? prev : [...prev, task]));
        }}
      />

      {/* Pack Sub-Canvas Modal */}
      <PackSubCanvasModal
        pack={openPack}
        scope={scope}
        onRefreshCanvas={() => {
          void qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
        }}
      />
    </div>
  );
}
