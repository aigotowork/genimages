import { useQueryClient } from '@tanstack/react-query';
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { isTransparentMode } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { apiFetch, fileUrl, thumbUrl } from '@/shared/api/client';
import { queryKeys, useCanvasGraphQuery, viewToCanvasFilter } from '@/shared/api/queries';
import type { CanvasNode, CanvasViewport, StudioTask, ViewerSlide } from '@/shared/api/types';
import { useKeyScope } from '@/shared/hooks/useKeyScope';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { CanvasComposer } from './CanvasComposer';
import { CanvasNodeCard, isPackNode } from './CanvasNodeCard';
import { PackSubCanvasModal } from './PackSubCanvasModal';
import { useCanvasStore } from './canvasStore';

const MIN_ZOOM = 0.2;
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

type DragMode =
  | {
      kind: 'pan';
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
    }
  | {
      kind: 'marquee';
      startLocalX: number;
      startLocalY: number;
      curLocalX: number;
      curLocalY: number;
    }
  | {
      kind: 'nodes';
      ids: string[];
      startClientX: number;
      startClientY: number;
      initialPositions: Record<string, { x: number; y: number }>;
      moved: boolean;
    }
  | {
      kind: 'task';
      taskId: string;
      startClientX: number;
      startClientY: number;
      origX: number;
      origY: number;
      moved: boolean;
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
  const saveLayoutTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingPositionsRef = useRef<Record<string, { x: number; y: number }>>({});
  const pendingViewportRef = useRef<CanvasViewport | null>(null);
  const initializedScopeRef = useRef<string | null>(null);

  const [viewport, setViewport] = useState<CanvasViewport>({ x: 0, y: 0, zoom: 1 });
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const [posOverrides, setPosOverrides] = useState<Record<string, { x: number; y: number }>>({});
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

  const nodeMap = useMemo(() => new Map(positionedNodes.map((n) => [n.id, n])), [positionedNodes]);
  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const flushLayoutSave = useCallback(
    (targetScope: string) => {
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
    },
    [],
  );

  useEffect(() => {
    return () => {
      if (saveLayoutTimerRef.current) clearTimeout(saveLayoutTimerRef.current);
    };
  }, []);

  const fitView = useCallback(
    (nodesToFit?: CanvasNode[], persist = false) => {
      const stage = stageRef.current;
      const list = nodesToFit ?? positionedNodes;
      if (!stage) return;
      const rect = stage.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      if (!list.length) {
        const next = { x: 0, y: 0, zoom: 1 };
        setViewport(next);
        if (persist) {
          pendingViewportRef.current = next;
          flushLayoutSave(scope);
        }
        return;
      }
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const n of list) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
      }
      const padTop = 72;
      const padBottom = 170;
      const padX = 72;
      const contentW = Math.max(1, maxX - minX);
      const contentH = Math.max(1, maxY - minY);
      const availW = Math.max(120, rect.width - padX * 2);
      const availH = Math.max(120, rect.height - padTop - padBottom);
      const zoom = clampZoom(Math.min(1.05, availW / contentW, availH / contentH));
      const x = Math.round(padX + (availW - contentW * zoom) / 2 - minX * zoom);
      const y = Math.round(padTop + (availH - contentH * zoom) / 2 - minY * zoom);
      const next = { x, y, zoom };
      setViewport(next);
      if (persist) {
        pendingViewportRef.current = next;
        flushLayoutSave(scope);
      }
    },
    [positionedNodes, scope, flushLayoutSave],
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

  useEffect(() => {
    if (!active || !data) return;
    if (initializedScopeRef.current === data.scope) return;
    initializedScopeRef.current = data.scope;
    setPosOverrides({});
    if (data.viewport) {
      setViewport({
        x: data.viewport.x,
        y: data.viewport.y,
        zoom: clampZoom(data.viewport.zoom || 1),
      });
    } else {
      requestAnimationFrame(() => fitView(data.nodes, false));
    }
  }, [active, data, fitView]);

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
    setViewport(next);
    pendingViewportRef.current = next;
    flushLayoutSave(scope);
  }, [scope, flushLayoutSave]);

  const handleResetLayout = useCallback(async () => {
    try {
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
      const galleryNodes = positionedNodes.filter((n) => !isPackNode(n) && Boolean(n.path));
      if (!galleryNodes.length) return;
      const idx = Math.max(
        0,
        galleryNodes.findIndex((n) => n.id === targetNodeId),
      );
      const slides: ViewerSlide[] = galleryNodes.map((n) => {
        const isAnim = n.kind === 'animation_gif' || n.kind === 'animation_webp';
        const src = fileUrl(n.run_id, n.path!, n.version || '', cacheBust);
        return {
          src,
          thumbSrc: isAnim ? src : thumbUrl(n.run_id, n.path!, 220, n.version || '', cacheBust),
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
        };
      });
      openViewer(slides, idx);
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

  const handleNodePointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, node: CanvasNode) => {
      if (e.button !== 0) return;
      e.stopPropagation();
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
        ids: nextDragIds,
        startClientX: e.clientX,
        startClientY: e.clientY,
        initialPositions,
        moved: false,
      };
      setDraggingNodeIdSet(new Set(nextDragIds));
    },
    [nodeMap, setSelectedIds, toggleSelectId],
  );

  const handleStagePointerDown = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const stage = stageRef.current;
    if (!stage) return;
    if (e.shiftKey) {
      const rect = stage.getBoundingClientRect();
      const lx = e.clientX - rect.left;
      const ly = e.clientY - rect.top;
      dragRef.current = {
        kind: 'marquee',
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
      startClientX: e.clientX,
      startClientY: e.clientY,
      origX: cur.x,
      origY: cur.y,
    };
    setIsPanning(true);
  }, []);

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
      if (e.button !== 0) return;
      e.stopPropagation();
      dragRef.current = {
        kind: 'task',
        taskId: task.task_id,
        startClientX: e.clientX,
        startClientY: e.clientY,
        origX: pos.x,
        origY: pos.y,
        moved: false,
      };
    },
    [],
  );

  // Global pointermove / pointerup for active drag operations
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      if (d.kind === 'pan') {
        const dx = e.clientX - d.startClientX;
        const dy = e.clientY - d.startClientY;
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
        const zoom = viewportRef.current.zoom || 1;
        const dx = (e.clientX - d.startClientX) / zoom;
        const dy = (e.clientY - d.startClientY) / zoom;
        if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) d.moved = true;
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
        const zoom = viewportRef.current.zoom || 1;
        const dx = (e.clientX - d.startClientX) / zoom;
        const dy = (e.clientY - d.startClientY) / zoom;
        if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) d.moved = true;
        setTaskPosOverrides((prev) => ({
          ...prev,
          [d.taskId]: { x: Math.round(d.origX + dx), y: Math.round(d.origY + dy) },
        }));
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d) return;
      dragRef.current = null;

      if (d.kind === 'pan') {
        setIsPanning(false);
        const moved = Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) > 3;
        if (moved) {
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
        const matched = positionedNodes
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

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [scope, positionedNodes, flushLayoutSave, clearSelection, setSelectedIds]);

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
      let minX = Number.POSITIVE_INFINITY;
      let minY = Number.POSITIVE_INFINITY;
      let maxX = Number.NEGATIVE_INFINITY;
      let maxY = Number.NEGATIVE_INFINITY;
      for (const n of list) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + n.width);
        maxY = Math.max(maxY, n.y + n.height);
      }
      frames.push({
        name,
        color: colorMap.get(name) || '#6366f1',
        x: minX - 28,
        y: minY - 46,
        w: maxX - minX + 56,
        h: maxY - minY + 72,
        count: list.length,
      });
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
    () => (openPackId ? positionedNodes.find((n) => n.id === openPackId) ?? null : null),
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

  const activeGroup = filters.group;
  const dotSize = Math.max(12, 24 * viewport.zoom);

  if (!active) return null;

  return (
    <div
      ref={stageRef}
      onPointerDown={handleStagePointerDown}
      style={{
        backgroundSize: `${dotSize}px ${dotSize}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
      className={`canvas-dots relative h-full w-full overflow-hidden bg-[var(--bg)] select-none ${
        viewport.zoom < 0.55 ? 'canvas-zoom-low' : ''
      } ${isPanning ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* Top-left hint + active tasks pill */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto absolute left-3.5 top-3.5 z-30 flex flex-wrap items-center gap-2"
      >
        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/88 px-2.5 py-1.5 text-[11px] text-[var(--muted)] backdrop-blur-md">
          滚轮缩放 · 拖拽平移 · Shift 框选 · 双击预览/进入子画布
        </div>
        {activeTasks.length > 0 && (
          <div className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-400/45 bg-indigo-500/20 px-2.5 py-1.5 text-[11px] font-medium text-indigo-100 backdrop-blur-md">
            <span className="h-2 w-2 animate-pulse rounded-full bg-indigo-400" />
            <span>{activeTasks.length} 个生成任务进行中</span>
          </div>
        )}
      </div>

      {/* Top-right HUD */}
      <div
        onPointerDown={(e) => e.stopPropagation()}
        className="pointer-events-auto absolute right-3.5 top-3.5 z-30 flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--panel)]/90 p-1 shadow-lg backdrop-blur-md"
      >
        <button
          type="button"
          title="缩小"
          onClick={() => zoomBy(0.84)}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-sm text-[var(--text)] transition hover:bg-white/8"
        >
          −
        </button>
        <button
          type="button"
          title="重置为 100% (0)"
          onClick={resetZoom100}
          className="min-w-[50px] cursor-pointer rounded-lg px-1.5 py-1 text-center text-[12px] font-medium text-[var(--text)] transition hover:bg-white/8"
        >
          {Math.round(viewport.zoom * 100)}%
        </button>
        <button
          type="button"
          title="放大"
          onClick={() => zoomBy(1.19)}
          className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-sm text-[var(--text)] transition hover:bg-white/8"
        >
          +
        </button>
        <div className="mx-0.5 h-4 w-px bg-[var(--border)]" />
        <button
          type="button"
          title="适应画布 (F)"
          onClick={() => fitView(undefined, true)}
          className="cursor-pointer rounded-lg px-2 py-1 text-[12px] text-[var(--text)] transition hover:bg-white/8"
        >
          适应
        </button>
        <button
          type="button"
          title="重置节点坐标并自动整理"
          onClick={() => void handleResetLayout()}
          className="cursor-pointer rounded-lg px-2 py-1 text-[12px] text-[var(--text)] transition hover:bg-white/8"
        >
          自动整理
        </button>
      </div>

      {/* Loading / Error / Empty states */}
      {isLoading && !data && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-[var(--muted)]">
          正在加载画布…
        </div>
      )}
      {isError && (
        <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-red-300">
          <span>画布加载失败</span>
          <button
            type="button"
            onClick={() => void refetch()}
            className="cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 py-1.5 text-xs text-[var(--text)]"
          >
            重试
          </button>
        </div>
      )}
      {!isLoading && !isError && positionedNodes.length === 0 && activeTasks.length === 0 && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-[var(--muted)]">
          当前筛选下暂无画布节点，可在下方直接输入提示词生成
        </div>
      )}

      {/* World transform layer */}
      <div
        style={{
          transform: `translate3d(${viewport.x}px, ${viewport.y}px, 0) scale(${viewport.zoom})`,
          transformOrigin: '0 0',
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
              borderColor: `${frame.color}44`,
              backgroundColor: `${frame.color}0d`,
            }}
            className="pointer-events-none absolute left-0 top-0 rounded-2xl border border-dashed"
          >
            <div className="cframe-head inline-flex items-center gap-1.5 px-3 py-2">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: frame.color }}
              />
              <span className="text-[12px] font-semibold text-[var(--text)]/90">{frame.name}</span>
              <span className="text-[11px] text-[var(--muted)]">{frame.count}</span>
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
            onOpenGallery={openCanvasGallery}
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
              className="absolute left-0 top-0 z-20 flex cursor-grab flex-col justify-between rounded-xl border border-dashed border-indigo-400/70 bg-[var(--panel)]/95 p-3 shadow-[0_12px_32px_rgba(99,102,241,0.22)] active:cursor-grabbing"
            >
              <div className="flex items-center justify-between gap-2">
                <ModeBadge mode={task.mode} />
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-200">
                  <span className="h-1.5 w-1.5 animate-ping rounded-full bg-indigo-400" />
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

      {/* Shift+drag marquee box */}
      {marquee && (
        <div
          style={{
            left: marquee.x,
            top: marquee.y,
            width: marquee.w,
            height: marquee.h,
          }}
          className="pointer-events-none absolute z-30 rounded border border-indigo-400 bg-indigo-500/15"
        />
      )}

      {/* Bottom floating composer */}
      <CanvasComposer
        scope={scope}
        nodes={positionedNodes}
        activeGroup={activeGroup}
        viewportCenter={viewportCenter}
        onSubmitted={(task) => {
          setActiveTasks((prev) =>
            prev.some((t) => t.task_id === task.task_id) ? prev : [...prev, task],
          );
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
