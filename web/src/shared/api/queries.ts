import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import {
  addTagAlias,
  addTaxonomyTerm,
  adoptScreenRevision,
  apiFetch,
  applyProductProposal,
  createProductDecision,
  createProductProject,
  createProductProposal,
  createProductThread,
  deleteExternalReference,
  deleteGroupBinding,
  fetchCatalogFamilies,
  fetchCatalogRecipes,
  fetchCatalogWorlds,
  fetchDesignBundles,
  fetchExternalReferences,
  fetchGroupDesign,
  fetchProductProject,
  fetchProductProjects,
  fetchProductWorkspace,
  fetchResourceCatalog,
  fetchSuiteAudit,
  fetchTagGovernance,
  fetchWalkthroughOverview,
  ingestCatalogReference,
  patchArtifactAnnotation,
  patchGroupDesignSystem,
  patchGroupPrd,
  patchGroupProduct,
  patchProductBrief,
  patchProductConcept,
  patchProductFlow,
  patchProductMeta,
  patchProductScreen,
  patchScreenWireframe,
  rejectProductProposal,
  replyProductThread,
  rollCatalogDirections,
  saveCatalogWorld,
  searchIndexedAssets,
  synthesizeCatalogWorlds,
  toggleProductThread,
  triggerDesignExplore,
  triggerRunAnnotate,
  upsertExternalReference,
  upsertGroupBinding,
} from '@/shared/api/client';
import type {
  AddTagAliasPayload,
  AddTaxonomyTermPayload,
  AdoptScreenRevisionPayload,
  AgentFeedbackPacket,
  ArtifactAnnotationPatch,
  ArtifactRecord,
  ArtifactReviewPatchPayload,
  AssetSearchParams,
  BoardRecord,
  CanvasFilterParams,
  CanvasGraphResponse,
  CatalogFilterParams,
  CatalogGapsResponse,
  CatalogRollPayload,
  CatalogSaveScope,
  CatalogSynthesizePayload,
  ConceptSpace,
  ConceptWorld,
  ConnectionTestResult,
  CreateProductDecisionPayload,
  CreateProductProposalPayload,
  CreateProductThreadPayload,
  DesignSystemSpec,
  ExternalReference,
  FlowPatchPayload,
  GeneratePayload,
  GroupDesignBundle,
  GroupRecord,
  MediaStreamResponse,
  OverviewResponse,
  PendingAnnotationsResponse,
  ProductBrief,
  ProductPRD,
  ProductProfile,
  ProductProjectListResponse,
  ProductProjectSnapshot,
  ReplyProductThreadPayload,
  ReprocessPayload,
  ResolvedBoardDetail,
  ReviewStatus,
  RunManifestDetail,
  RunReviewPatchPayload,
  ScreenNodePatchPayload,
  ServerConfigPatch,
  ServerConfigResponse,
  StudioTask,
  ToggleProductThreadPayload,
  VisualBindingPayload,
  WireframeBlock,
} from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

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
  serverConfig: ['serverConfig'] as const,
  designAll: ['design'] as const,
  designGroup: (group: string) => ['design', group] as const,
  productWorkspace: (group: string) => ['design', group, 'workspace'] as const,
  suiteAudit: (group: string) => ['design', group, 'suite-audit'] as const,
  catalogWorldsAll: ['catalog', 'worlds'] as const,
  catalogWorlds: (params?: CatalogFilterParams) => ['catalog', 'worlds', params ?? {}] as const,
  catalogFamilies: ['catalog', 'families'] as const,
  catalogRecipesAll: ['catalog', 'recipes'] as const,
  catalogRecipes: (family?: string) => ['catalog', 'recipes', family ?? ''] as const,
  catalogGaps: ['catalog', 'gaps'] as const,
  tagGovernance: ['assets', 'tags', 'governance'] as const,
  assetSearchAll: ['assets', 'search'] as const,
  assetSearch: (params?: AssetSearchParams) => ['assets', 'search', params ?? {}] as const,
  pendingAnnotationsAll: ['assets', 'pending'] as const,
  pendingAnnotations: (limit: number) => ['assets', 'pending', limit] as const,
  referencesAll: ['references'] as const,
  references: (group?: string, kind?: string) => ['references', group ?? '', kind ?? ''] as const,
  walkthroughOverview: ['walkthrough', 'overview'] as const,
  productsAll: ['products'] as const,
  product: (id: string) => ['products', id] as const,
  resourceCatalog: (provider?: string, q?: string) =>
    ['resources', 'catalog', provider ?? 'all', q ?? ''] as const,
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
    queryFn: () => apiFetch<RunManifestDetail>(`/api/runs/${encodeURIComponent(runId ?? '')}`),
    enabled: Boolean(runId),
  });
}

export function useBoardDetailQuery(boardId: string | null) {
  return useQuery({
    queryKey: queryKeys.board(boardId ?? ''),
    queryFn: () => apiFetch<ResolvedBoardDetail>(`/api/boards/${encodeURIComponent(boardId ?? '')}`),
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
      useViewerStore.getState().syncRun(updated);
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
      useViewerStore.getState().syncRun(updated);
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
      useViewerStore.getState().syncRun(updated);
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
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
    },
  });
}

export function useUpdateGroupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      groupId,
      oldName,
      payload,
    }: {
      groupId: string;
      oldName?: string;
      payload: { name?: string; description?: string; color?: string };
    }) =>
      apiFetch<GroupRecord>(`/api/groups/${encodeURIComponent(groupId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }).then((updated) => ({ updated, oldName })),
    onSuccess: ({ updated, oldName }) => {
      const ui = useUiStore.getState();
      if (oldName && ui.view === `group:${oldName}` && updated.name !== oldName) {
        ui.setView(`group:${updated.name}`);
      }
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
      qc.invalidateQueries({ queryKey: queryKeys.runsAll });
    },
  });
}

export function useDeleteGroupMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ groupId, groupName }: { groupId: string; groupName?: string }) =>
      apiFetch<{ deleted: string }>(`/api/groups/${encodeURIComponent(groupId)}`, {
        method: 'DELETE',
      }).then((res) => ({ res, groupName })),
    onSuccess: ({ groupName }) => {
      const ui = useUiStore.getState();
      if (groupName && ui.view === `group:${groupName}`) {
        ui.setView('all');
      }
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
      qc.invalidateQueries({ queryKey: queryKeys.runsAll });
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

export function useUpdateBoardMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      boardId,
      payload,
    }: {
      boardId: string;
      payload: { name?: string; description?: string; color?: string };
    }) =>
      apiFetch<BoardRecord>(`/api/boards/${encodeURIComponent(boardId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    onSuccess: (_updated, { boardId }) => {
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      return qc.invalidateQueries({ queryKey: queryKeys.board(boardId) });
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
      return Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.overviewAll }),
        qc.invalidateQueries({ queryKey: queryKeys.board(boardId) }),
      ]);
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
      return Promise.all([
        qc.invalidateQueries({ queryKey: queryKeys.overviewAll }),
        qc.invalidateQueries({ queryKey: queryKeys.board(boardId) }),
      ]);
    },
  });
}

export function useGenerateMutation() {
  return useMutation({
    mutationFn: (payload: GeneratePayload) =>
      apiFetch<StudioTask>('/api/generate', { method: 'POST', body: JSON.stringify(payload) }),
  });
}

export function useServerConfigQuery() {
  return useQuery({
    queryKey: queryKeys.serverConfig,
    queryFn: () => apiFetch<ServerConfigResponse>('/api/config'),
    staleTime: 30_000,
  });
}

export function useUpdateServerConfigMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (patch: ServerConfigPatch) =>
      apiFetch<ServerConfigResponse>('/api/config', {
        method: 'PATCH',
        body: JSON.stringify(patch),
      }),
    onSuccess: (updated) => {
      qc.setQueryData(queryKeys.serverConfig, updated);
    },
  });
}

export function useTestConnectionMutation() {
  return useMutation({
    mutationFn: (payload: { base_url?: string; api_key?: string }) =>
      apiFetch<ConnectionTestResult>('/api/config/test', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  });
}

export function useDesignBundlesQuery() {
  return useQuery({
    queryKey: queryKeys.designAll,
    queryFn: fetchDesignBundles,
  });
}

export function useGroupDesignQuery(group: string | null) {
  return useQuery({
    queryKey: queryKeys.designGroup(group ?? ''),
    queryFn: () => fetchGroupDesign(group ?? ''),
    enabled: Boolean(group),
  });
}

export function usePatchGroupProductMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ group, payload }: { group: string; payload: Partial<ProductProfile> }) =>
      patchGroupProduct(group, payload),
    onSuccess: (updated, { group }) => {
      qc.setQueryData(queryKeys.designGroup(group), updated);
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function usePatchGroupDesignSystemMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ group, payload }: { group: string; payload: Partial<DesignSystemSpec> }) =>
      patchGroupDesignSystem(group, payload),
    onSuccess: (updated, { group }) => {
      qc.setQueryData(queryKeys.designGroup(group), updated);
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function useSaveGroupPrdMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ group, payload }: { group: string; payload: ProductPRD }) => patchGroupPrd(group, payload),
    onSuccess: (updated, { group }) => {
      qc.setQueryData(queryKeys.designGroup(group), updated);
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
      qc.invalidateQueries({ queryKey: queryKeys.productWorkspace(group) });
      qc.invalidateQueries({ queryKey: queryKeys.suiteAudit(group) });
    },
  });
}

export function useProductWorkspaceQuery(group: string | null) {
  return useQuery({
    queryKey: queryKeys.productWorkspace(group ?? ''),
    queryFn: () => fetchProductWorkspace(group ?? ''),
    enabled: Boolean(group),
  });
}

export function useAdoptScreenRevisionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      group,
      screenId,
      payload,
    }: {
      group: string;
      screenId: string;
      payload: AdoptScreenRevisionPayload;
    }) => adoptScreenRevision(group, screenId, payload),
    onSuccess: (res, { group }) => {
      if (res.workspace) {
        qc.setQueryData(queryKeys.productWorkspace(group), res.workspace);
      } else {
        qc.invalidateQueries({ queryKey: queryKeys.productWorkspace(group) });
      }
      qc.invalidateQueries({ queryKey: queryKeys.designGroup(group) });
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function usePatchProductBriefMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ group, payload }: { group: string; payload: Partial<ProductBrief> }) =>
      patchProductBrief(group, payload),
    onSuccess: (workspace, { group }) => {
      qc.setQueryData(queryKeys.productWorkspace(group), workspace);
      qc.invalidateQueries({ queryKey: queryKeys.designGroup(group) });
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function usePatchScreenWireframeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      group,
      screenId,
      blocks,
    }: {
      group: string;
      screenId: string;
      blocks: WireframeBlock[];
    }) => patchScreenWireframe(group, screenId, blocks),
    onSuccess: (workspace, { group }) => {
      qc.setQueryData(queryKeys.productWorkspace(group), workspace);
      qc.invalidateQueries({ queryKey: queryKeys.designGroup(group) });
    },
  });
}

export function useExternalReferencesQuery(params?: { group?: string; kind?: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.references(params?.group, params?.kind),
    queryFn: () => fetchExternalReferences(params),
    staleTime: 30_000,
    enabled,
  });
}

export function useUpsertExternalReferenceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: Partial<ExternalReference> & { title: string }) => upsertExternalReference(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.referencesAll });
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function useDeleteExternalReferenceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (refId: string) => deleteExternalReference(refId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.referencesAll });
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function useWalkthroughOverviewQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.walkthroughOverview,
    queryFn: fetchWalkthroughOverview,
    staleTime: 20_000,
    enabled,
  });
}

export function useProductProjectsQuery() {
  return useQuery({
    queryKey: queryKeys.productsAll,
    queryFn: fetchProductProjects,
    staleTime: 20_000,
  });
}

export function useProductProjectQuery(projectId: string | null) {
  return useQuery({
    queryKey: queryKeys.product(projectId ?? ''),
    queryFn: () => fetchProductProject(projectId ?? ''),
    enabled: Boolean(projectId),
    staleTime: 15_000,
  });
}

export function useCreateProductProjectMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      title: string;
      tagline?: string;
      concept_md?: string;
      id?: string;
      visual_group?: string;
      live_base_url?: string;
    }) => createProductProject(payload),
    onSuccess: (created) => {
      qc.setQueryData(queryKeys.product(created.id), created);
      const summary = {
        id: created.id,
        title: created.title,
        tagline: created.tagline,
        visual_group: created.visual_group,
        live_base_url: created.live_base_url,
        screens_count: created.stats?.screens_count ?? created.flow?.nodes?.length ?? 0,
        edges_count: created.stats?.edges_count ?? created.flow?.edges?.length ?? 0,
        moodboard_count: created.stats?.moodboard_count ?? created.concept?.moodboard?.length ?? 0,
        updated_at: created.updated_at || new Date().toISOString(),
      };
      qc.setQueryData<ProductProjectListResponse | undefined>(queryKeys.productsAll, (prev) => {
        if (!prev) return { total: 1, products: [summary] };
        const rest = prev.products.filter((p) => p.id !== created.id);
        return { total: rest.length + 1, products: [summary, ...rest] };
      });
      qc.invalidateQueries({ queryKey: queryKeys.productsAll });
    },
  });
}

export function usePatchProductMetaMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      payload,
    }: {
      projectId: string;
      payload: Partial<
        Pick<
          ProductProjectSnapshot,
          'title' | 'tagline' | 'visual_group' | 'live_base_url' | 'ux_scene_graph_path' | 'components'
        >
      >;
    }) => patchProductMeta(projectId, payload),
    onSuccess: (updated, { projectId }) => {
      qc.setQueryData(queryKeys.product(projectId), updated);
      qc.invalidateQueries({ queryKey: queryKeys.productsAll });
    },
  });
}

export function usePatchProductConceptMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      payload,
    }: {
      projectId: string;
      payload: Partial<ConceptSpace>;
    }) => patchProductConcept(projectId, payload),
    onSuccess: (updated, { projectId }) => {
      qc.setQueryData(queryKeys.product(projectId), updated);
      qc.invalidateQueries({ queryKey: queryKeys.productsAll });
    },
  });
}

export function usePatchProductFlowMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      payload,
    }: {
      projectId: string;
      payload: FlowPatchPayload;
    }) => patchProductFlow(projectId, payload),
    onSuccess: (updated, { projectId }) => {
      qc.setQueryData(queryKeys.product(projectId), updated);
      qc.invalidateQueries({ queryKey: queryKeys.productsAll });
    },
  });
}

export function usePatchProductScreenMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      screenId,
      payload,
    }: {
      projectId: string;
      screenId: string;
      payload: ScreenNodePatchPayload;
    }) => patchProductScreen(projectId, screenId, payload),
    onSuccess: (updated, { projectId }) => {
      qc.setQueryData(queryKeys.product(projectId), updated);
      qc.invalidateQueries({ queryKey: queryKeys.productsAll });
    },
  });
}

export function useCreateProductThreadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      payload,
    }: {
      projectId: string;
      payload: CreateProductThreadPayload;
    }) => createProductThread(projectId, payload),
    onSuccess: (updated, { projectId }) => {
      if (updated?.id) qc.setQueryData(queryKeys.product(projectId), updated);
      else qc.invalidateQueries({ queryKey: queryKeys.product(projectId) });
    },
  });
}

export function useReplyProductThreadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      threadId,
      payload,
    }: {
      projectId: string;
      threadId: string;
      payload: ReplyProductThreadPayload;
    }) => replyProductThread(projectId, threadId, payload),
    onSuccess: (updated, { projectId }) => {
      if (updated?.id) qc.setQueryData(queryKeys.product(projectId), updated);
      else qc.invalidateQueries({ queryKey: queryKeys.product(projectId) });
    },
  });
}

export function useToggleProductThreadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      threadId,
      payload,
    }: {
      projectId: string;
      threadId: string;
      payload: ToggleProductThreadPayload;
    }) => toggleProductThread(projectId, threadId, payload),
    onSuccess: (updated, { projectId }) => {
      if (updated?.id) qc.setQueryData(queryKeys.product(projectId), updated);
      else qc.invalidateQueries({ queryKey: queryKeys.product(projectId) });
    },
  });
}

export function useCreateProductDecisionMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      payload,
    }: {
      projectId: string;
      payload: CreateProductDecisionPayload;
    }) => createProductDecision(projectId, payload),
    onSuccess: (updated, { projectId }) => {
      if (updated?.id) qc.setQueryData(queryKeys.product(projectId), updated);
      else qc.invalidateQueries({ queryKey: queryKeys.product(projectId) });
    },
  });
}

export function useCreateProductProposalMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      projectId,
      payload,
    }: {
      projectId: string;
      payload: CreateProductProposalPayload;
    }) => createProductProposal(projectId, payload),
    onSuccess: (updated, { projectId }) => {
      if (updated?.id) qc.setQueryData(queryKeys.product(projectId), updated);
      else qc.invalidateQueries({ queryKey: queryKeys.product(projectId) });
    },
  });
}

export function useApplyProductProposalMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, proposalId }: { projectId: string; proposalId: string }) =>
      applyProductProposal(projectId, proposalId),
    onSuccess: (updated, { projectId }) => {
      if (updated?.id) qc.setQueryData(queryKeys.product(projectId), updated);
      else qc.invalidateQueries({ queryKey: queryKeys.product(projectId) });
      qc.invalidateQueries({ queryKey: queryKeys.productsAll });
    },
  });
}

export function useRejectProductProposalMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ projectId, proposalId }: { projectId: string; proposalId: string }) =>
      rejectProductProposal(projectId, proposalId),
    onSuccess: (updated, { projectId }) => {
      if (updated?.id) qc.setQueryData(queryKeys.product(projectId), updated);
      else qc.invalidateQueries({ queryKey: queryKeys.product(projectId) });
    },
  });
}

export function useResourceCatalogQuery(params?: { provider?: string; q?: string }, enabled = true) {
  return useQuery({
    queryKey: queryKeys.resourceCatalog(params?.provider, params?.q),
    queryFn: () => fetchResourceCatalog(params),
    staleTime: 20_000,
    enabled,
  });
}

export function useSuiteAuditQuery(group: string | null, enabled = false) {
  return useQuery({
    queryKey: queryKeys.suiteAudit(group ?? ''),
    queryFn: () => fetchSuiteAudit(group ?? ''),
    enabled: Boolean(group) && enabled,
  });
}

export function useCatalogRecipesQuery(family?: string, enabled = true) {
  return useQuery({
    queryKey: queryKeys.catalogRecipes(family),
    queryFn: () => fetchCatalogRecipes(family),
    staleTime: 60_000,
    enabled,
  });
}

export function useUpsertGroupBindingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ group, payload }: { group: string; payload: VisualBindingPayload }) =>
      upsertGroupBinding(group, payload),
    onSuccess: (visualContract, { group }) => {
      qc.setQueryData<GroupDesignBundle | undefined>(queryKeys.designGroup(group), (prev) =>
        prev ? { ...prev, visual_contract: visualContract } : prev,
      );
      qc.invalidateQueries({ queryKey: queryKeys.designGroup(group) });
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function useDeleteGroupBindingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ group, bindingId }: { group: string; bindingId: string }) =>
      deleteGroupBinding(group, bindingId),
    onSuccess: (res, { group }) => {
      qc.setQueryData<GroupDesignBundle | undefined>(queryKeys.designGroup(group), (prev) =>
        prev ? { ...prev, visual_contract: res.visual_contract } : prev,
      );
      qc.invalidateQueries({ queryKey: queryKeys.designGroup(group) });
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function useCatalogWorldsQuery(params?: CatalogFilterParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.catalogWorlds(params),
    queryFn: () => fetchCatalogWorlds(params),
    staleTime: 60_000,
    placeholderData: (prev) => prev,
    enabled,
  });
}

export function useCatalogRollMutation() {
  return useMutation({
    mutationFn: (payload: CatalogRollPayload) => rollCatalogDirections(payload),
  });
}

export function useCatalogSynthesizeMutation() {
  return useMutation({
    mutationFn: (payload: CatalogSynthesizePayload) => synthesizeCatalogWorlds(payload),
  });
}

export function useSaveCatalogWorldMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ConceptWorld | { world: ConceptWorld; scope?: CatalogSaveScope }) => {
      if ('world' in input) {
        return saveCatalogWorld(input.world, input.scope ?? 'global');
      }
      return saveCatalogWorld(input, 'global');
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.catalogWorldsAll });
    },
  });
}

export function useTriggerDesignExploreMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      group,
      payload,
    }: {
      group: string;
      payload: { worlds: ConceptWorld[]; prompt?: string; aspect_ratio?: string };
    }) => triggerDesignExplore(group, payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.tasks });
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
    },
  });
}

export function useCatalogFamiliesQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.catalogFamilies,
    queryFn: fetchCatalogFamilies,
    staleTime: 60_000,
    enabled,
  });
}

export function useCatalogGapsQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.catalogGaps,
    queryFn: () => apiFetch<CatalogGapsResponse>('/api/catalog/gaps'),
    staleTime: 30_000,
    enabled,
  });
}

export function useTagGovernanceQuery(enabled = true) {
  return useQuery({
    queryKey: queryKeys.tagGovernance,
    queryFn: fetchTagGovernance,
    staleTime: 30_000,
    enabled,
  });
}

export function useAddTaxonomyTermMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: AddTaxonomyTermPayload) => addTaxonomyTerm(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.tagGovernance });
      qc.invalidateQueries({ queryKey: queryKeys.catalogWorldsAll });
      qc.invalidateQueries({ queryKey: queryKeys.catalogFamilies });
    },
  });
}

export function useAddTagAliasMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: AddTagAliasPayload) => addTagAlias(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.tagGovernance });
      qc.invalidateQueries({ queryKey: queryKeys.assetSearchAll });
    },
  });
}

export function useIngestCatalogReferenceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: Record<string, unknown>) => ingestCatalogReference(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: queryKeys.catalogWorldsAll });
      qc.invalidateQueries({ queryKey: queryKeys.catalogFamilies });
      qc.invalidateQueries({ queryKey: queryKeys.catalogGaps });
    },
  });
}

export function usePendingAnnotationsQuery(limit = 30, enabled = true) {
  return useQuery({
    queryKey: queryKeys.pendingAnnotations(limit),
    queryFn: () => {
      const qs = new URLSearchParams({
        limit: String(limit),
        max_source: 'auto-pixel',
      });
      return apiFetch<PendingAnnotationsResponse>(`/api/assets/pending?${qs.toString()}`);
    },
    staleTime: 30_000,
    enabled,
  });
}

export function useAssetSearchQuery(params?: AssetSearchParams, enabled = true) {
  return useQuery({
    queryKey: queryKeys.assetSearch(params),
    queryFn: () => searchIndexedAssets(params),
    staleTime: 30_000,
    placeholderData: (prev) => prev,
    enabled,
  });
}

export function usePatchArtifactAnnotationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      runId,
      artifactId,
      patch,
    }: {
      runId: string;
      artifactId: string;
      patch: ArtifactAnnotationPatch;
    }) => patchArtifactAnnotation(runId, artifactId, patch),
    onSuccess: (res, { runId, artifactId }) => {
      qc.setQueryData<RunManifestDetail | undefined>(queryKeys.run(runId), (prev) =>
        prev
          ? {
              ...prev,
              artifacts: prev.artifacts.map((art) => (art.id === artifactId ? res.artifact : art)),
            }
          : prev,
      );
      qc.invalidateQueries({ queryKey: queryKeys.run(runId) });
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.assetSearchAll });
    },
  });
}

export function useTriggerRunAnnotateMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, force = false }: { runId: string; force?: boolean }) =>
      triggerRunAnnotate(runId, force),
    onSuccess: (res, { runId }) => {
      if (res.manifest) {
        useViewerStore.getState().syncRun(res.manifest);
        qc.setQueryData(queryKeys.run(runId), res.manifest);
      } else {
        qc.invalidateQueries({ queryKey: queryKeys.run(runId) });
      }
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.assetSearchAll });
    },
  });
}

export async function fetchRunFeedback(runId: string, artifactId?: string): Promise<AgentFeedbackPacket> {
  const qs = artifactId ? `?artifact_id=${encodeURIComponent(artifactId)}` : '';
  return apiFetch<AgentFeedbackPacket>(`/api/runs/${encodeURIComponent(runId)}/feedback${qs}`);
}

export function usePatchArtifactReviewMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      runId,
      artifactId,
      patch,
    }: {
      runId: string;
      artifactId: string;
      patch: ArtifactReviewPatchPayload;
    }) =>
      apiFetch<{ run_id: string; artifact: ArtifactRecord; feedback: AgentFeedbackPacket }>(
        `/api/runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(artifactId)}/review`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        },
      ),
    onSuccess: (res, { runId, artifactId }) => {
      if (res.artifact?.review_status) {
        useViewerStore.getState().updateItemReview(runId, artifactId, res.artifact.review_status);
      }
      qc.setQueryData<RunManifestDetail | undefined>(queryKeys.run(runId), (prev) =>
        prev
          ? {
              ...prev,
              artifacts: prev.artifacts.map((art) => (art.id === artifactId ? res.artifact : art)),
            }
          : prev,
      );
      qc.invalidateQueries({ queryKey: queryKeys.run(runId) });
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
      qc.invalidateQueries({ queryKey: queryKeys.boardsAll });
      qc.invalidateQueries({ queryKey: queryKeys.assetSearchAll });
      qc.invalidateQueries({ queryKey: queryKeys.designAll });
    },
  });
}

export function usePatchRunReviewMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ runId, patch }: { runId: string; patch: RunReviewPatchPayload }) =>
      apiFetch<{ run: RunManifestDetail; feedback: AgentFeedbackPacket }>(
        `/api/runs/${encodeURIComponent(runId)}/review`,
        {
          method: 'PATCH',
          body: JSON.stringify(patch),
        },
      ),
    onSuccess: (res, { runId }) => {
      if (res.run) {
        useViewerStore.getState().syncRun(res.run);
        qc.setQueryData(queryKeys.run(runId), res.run);
      } else {
        qc.invalidateQueries({ queryKey: queryKeys.run(runId) });
      }
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
    },
  });
}
