import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiFetch } from '@/shared/api/client';
import type {
  BoardRecord,
  CanvasFilterParams,
  CanvasGraphResponse,
  GeneratePayload,
  GroupRecord,
  MediaStreamResponse,
  OverviewResponse,
  ReprocessPayload,
  ResolvedBoardDetail,
  ReviewStatus,
  RunManifestDetail,
  StudioTask,
} from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';

export function buildFilterParams(view: string, search: string): URLSearchParams {
  const p = new URLSearchParams();
  if (view === 'starred') p.set('starred', '1');
  else if (view === 'archived') p.set('archived', '1');
  else if (view.startsWith('mode:')) p.set('mode', view.slice(5));
  else if (view.startsWith('group:')) p.set('group', view.slice(6));
  else if (view.startsWith('status:')) p.set('status', view.slice(7));
  if (search.trim()) p.set('q', search.trim());
  return p;
}

export function viewToCanvasFilter(view: string, search: string): CanvasFilterParams {
  return {
    group: view.startsWith('group:') ? view.slice(6) : '',
    mode: view.startsWith('mode:') ? view.slice(5) : '',
    status: view.startsWith('status:') ? view.slice(7) : '',
    starred: view === 'starred',
    archived: view === 'archived',
    q: search.trim(),
  };
}

export const queryKeys = {
  overview: (view: string, search: string, limit: number) => ['overview', view, search, limit] as const,
  overviewAll: ['overview'] as const,
  media: (view: string, search: string) => ['media', view, search] as const,
  run: (runId: string) => ['run', runId] as const,
  runsAll: ['run'] as const,
  board: (boardId: string) => ['board', boardId] as const,
  boardsAll: ['board'] as const,
  canvas: (filters: CanvasFilterParams) => ['canvas', filters] as const,
  canvasAll: ['canvas'] as const,
  tasks: ['tasks'] as const,
};

export function useOverviewQuery(view: string, search: string, limit = 60) {
  return useQuery({
    queryKey: queryKeys.overview(view, search, limit),
    queryFn: () => {
      const p = buildFilterParams(view, search);
      p.set('page', '1');
      p.set('limit', String(limit));
      return apiFetch<OverviewResponse>(`/api/overview?${p.toString()}`);
    },
    placeholderData: (prev) => prev,
  });
}

export function useRunDetailQuery(runId: string | null) {
  return useQuery({
    queryKey: queryKeys.run(runId ?? ''),
    queryFn: () => apiFetch<RunManifestDetail>(`/api/runs/${encodeURIComponent(runId!)}`),
    enabled: Boolean(runId),
  });
}

export function useBoardDetailQuery(boardId: string | null) {
  return useQuery({
    queryKey: queryKeys.board(boardId ?? ''),
    queryFn: () => apiFetch<ResolvedBoardDetail>(`/api/boards/${encodeURIComponent(boardId!)}`),
    enabled: Boolean(boardId),
  });
}

export function useCanvasGraphQuery(filters: CanvasFilterParams, enabled: boolean) {
  return useQuery({
    queryKey: queryKeys.canvas(filters),
    queryFn: () => {
      const qs = new URLSearchParams();
      if (filters.group) qs.set('group', filters.group);
      if (filters.mode) qs.set('mode', filters.mode);
      if (filters.status) qs.set('status', filters.status);
      if (filters.starred) qs.set('starred', '1');
      if (filters.archived) qs.set('archived', '1');
      if (filters.q) qs.set('q', filters.q);
      return apiFetch<CanvasGraphResponse>(`/api/canvas?${qs.toString()}`);
    },
    enabled,
  });
}

export async function fetchMediaStream(view: string, search: string): Promise<MediaStreamResponse> {
  const p = buildFilterParams(view, search);
  return apiFetch<MediaStreamResponse>(`/api/media?${p.toString()}`);
}

export function usePatchRunMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, patch }: { runId: string; patch: Record<string, unknown> }) =>
      apiFetch<RunManifestDetail>(`/api/runs/${encodeURIComponent(runId)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: (updated, { runId }) => {
      qc.setQueryData(queryKeys.run(runId), updated);
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
    },
  });
}

export function useDeleteRunMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (runId: string) =>
      apiFetch<{ deleted: string }>(`/api/runs/${encodeURIComponent(runId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
      qc.invalidateQueries({ queryKey: queryKeys.boardsAll });
    },
  });
}

export function usePatchArtifactMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      runId,
      artifactId,
      reviewStatus,
    }: {
      runId: string;
      artifactId: string;
      reviewStatus: ReviewStatus;
    }) =>
      apiFetch<RunManifestDetail>(
        `/api/runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(artifactId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ review_status: reviewStatus }),
        },
      ),
    onSuccess: (updated, { runId }) => {
      qc.setQueryData(queryKeys.run(runId), updated);
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
      qc.invalidateQueries({ queryKey: queryKeys.boardsAll });
    },
  });
}

export function useReprocessRunMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, payload }: { runId: string; payload: ReprocessPayload }) =>
      apiFetch<RunManifestDetail>(`/api/runs/${encodeURIComponent(runId)}/reprocess`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    onSuccess: (updated, { runId }) => {
      useUiStore.getState().bumpCacheBust();
      qc.setQueryData(queryKeys.run(runId), updated);
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
    },
  });
}

export function useBatchGroupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ runIds, group }: { runIds: string[]; group: string }) =>
      apiFetch<{ updated: string[]; group: string }>('/api/runs/batch-group', {
        method: 'POST',
        body: JSON.stringify({ run_ids: runIds, group }),
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
    },
  });
}

export function useCreateGroupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; description: string; color: string }) =>
      apiFetch<GroupRecord>('/api/groups', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
    },
  });
}

export function useCreateBoardMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { name: string; description?: string; color?: string }) =>
      apiFetch<BoardRecord>('/api/boards', { method: 'POST', body: JSON.stringify(payload) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
    },
  });
}

export function useDeleteBoardMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (boardId: string) =>
      apiFetch<{ deleted: string }>(`/api/boards/${encodeURIComponent(boardId)}`, { method: 'DELETE' }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.boardsAll });
    },
  });
}

export function useAddBoardItemMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ boardId, runId, artifactId }: { boardId: string; runId: string; artifactId: string }) =>
      apiFetch<BoardRecord>(`/api/boards/${encodeURIComponent(boardId)}/items`, {
        method: 'POST',
        body: JSON.stringify({ run_id: runId, artifact_id: artifactId }),
      }),
    onSuccess: (_data, { boardId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.board(boardId) });
    },
  });
}

export function useRemoveBoardItemMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ boardId, runId, artifactId }: { boardId: string; runId: string; artifactId: string }) =>
      apiFetch<BoardRecord>(
        `/api/boards/${encodeURIComponent(boardId)}/items/${encodeURIComponent(runId)}/${encodeURIComponent(artifactId)}`,
        { method: 'DELETE' },
      ),
    onSuccess: (_data, { boardId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.board(boardId) });
    },
  });
}

export function useGenerateMutation() {
  return useMutation({
    mutationFn: (payload: GeneratePayload) =>
      apiFetch<StudioTask>('/api/generate', { method: 'POST', body: JSON.stringify(payload) }),
  });
}
