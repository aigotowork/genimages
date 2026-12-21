import type {
  AddScreenRevisionPayload,
  AddTagAliasPayload,
  AddTagAliasResponse,
  AddTaxonomyTermPayload,
  AddTaxonomyTermResponse,
  AdoptScreenRevisionPayload,
  ArtifactAnnotationPatch,
  ArtifactRecord,
  AssetSearchParams,
  AssetSearchResponse,
  CatalogFamiliesResponse,
  CatalogFilterParams,
  CatalogIngestResponse,
  CatalogRecipesResponse,
  CatalogRollPayload,
  CatalogRollResult,
  CatalogSaveScope,
  CatalogSynthesizePayload,
  CatalogSynthesizeResult,
  CatalogWorldsResponse,
  ConceptSpace,
  ConceptWorld,
  CreateProductDecisionPayload,
  CreateProductProposalPayload,
  CreateProductThreadPayload,
  DesignSystemSpec,
  DesignTokensExport,
  ExternalReference,
  ExternalReferenceListResponse,
  FlowPatchPayload,
  GroupDesignBundle,
  ProductBrief,
  ProductPRD,
  ProductProfile,
  ProductProjectListResponse,
  ProductProjectSnapshot,
  ProductWorkspaceSnapshot,
  ReplyProductThreadPayload,
  ResourceCatalogResponse,
  RunAnnotateResponse,
  ScreenNodePatchPayload,
  ScreenRevisionMutationResult,
  SuiteConsistencyReport,
  SuitePlan,
  SuitePlanPayload,
  TagGovernanceResponse,
  ToggleProductThreadPayload,
  TokenExportFormat,
  VisualBindingPayload,
  VisualContract,
  WalkthroughOverviewResponse,
  WireframeBlock,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

export async function apiFetchText(url: string, init?: RequestInit): Promise<string> {
  const res = await fetch(url, init);
  const text = await res.text();
  if (!res.ok) {
    try {
      const parsed = JSON.parse(text) as { error?: string };
      throw new Error(parsed.error || `HTTP ${res.status}`);
    } catch (err) {
      if (err instanceof Error && err.message && !err.message.startsWith('Unexpected')) {
        throw err;
      }
      throw new Error(`HTTP ${res.status}`);
    }
  }
  return text;
}

function verTag(ver = '', cacheBust?: number): string {
  const bust = cacheBust ?? useUiStore.getState().cacheBust;
  return ver ? `${ver}_${bust}` : String(bust);
}

function encodePath(relPath: string): string {
  return relPath.split('/').map(encodeURIComponent).join('/');
}

export function fileUrl(runId: string, relPath: string, ver = '', cacheBust?: number): string {
  return `/files/${encodeURIComponent(runId)}/${encodePath(relPath)}?v=${encodeURIComponent(verTag(ver, cacheBust))}`;
}

const THUMB_WIDTH_BUCKETS = [160, 320, 480, 720, 1200] as const;

export function quantizeThumbWidth(width: number): number {
  const clamped = Math.max(96, Math.min(1200, Math.round(width)));
  for (const bucket of THUMB_WIDTH_BUCKETS) {
    if (clamped <= bucket) return bucket;
  }
  return THUMB_WIDTH_BUCKETS[THUMB_WIDTH_BUCKETS.length - 1];
}

export function thumbUrl(runId: string, relPath: string, width = 480, ver = '', cacheBust?: number): string {
  const bucket = quantizeThumbWidth(width);
  return `/thumb/${encodeURIComponent(runId)}/${encodePath(relPath)}?w=${bucket}&v=${encodeURIComponent(verTag(ver, cacheBust))}`;
}

export function runZipUrl(runId: string, kinds?: string[]): string {
  const qs = kinds?.length ? `?kinds=${encodeURIComponent(kinds.join(','))}` : '';
  return `/api/runs/${encodeURIComponent(runId)}/download.zip${qs}`;
}

export function groupZipUrl(groupName: string): string {
  return `/api/groups/${encodeURIComponent(groupName)}/download.zip`;
}

export function boardZipUrl(boardId: string): string {
  return `/api/boards/${encodeURIComponent(boardId)}/download.zip`;
}

export function fetchDesignBundles(): Promise<{ groups: GroupDesignBundle[] }> {
  return apiFetch<{ groups: GroupDesignBundle[] }>('/api/design');
}

export function fetchGroupDesign(group: string): Promise<GroupDesignBundle> {
  return apiFetch<GroupDesignBundle>(`/api/design/${encodeURIComponent(group)}`);
}

export function fetchGroupDesignMd(group: string): Promise<string> {
  return apiFetchText(`/api/design/${encodeURIComponent(group)}/design.md`);
}

export function fetchGroupPrdMd(group: string): Promise<string> {
  return apiFetchText(`/api/design/${encodeURIComponent(group)}/prd.md`);
}

export function patchGroupPrd(group: string, payload: ProductPRD): Promise<GroupDesignBundle> {
  return apiFetch<GroupDesignBundle>(`/api/design/${encodeURIComponent(group)}/prd`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function fetchSuiteAudit(group: string): Promise<SuiteConsistencyReport> {
  return apiFetch<SuiteConsistencyReport>(`/api/design/${encodeURIComponent(group)}/suite/audit`);
}

export function planGroupSuite(group: string, body: SuitePlanPayload = {}): Promise<SuitePlan> {
  return apiFetch<SuitePlan>(`/api/design/${encodeURIComponent(group)}/suite/plan`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
}

export function fetchGroupTokens(group: string, format: TokenExportFormat): Promise<DesignTokensExport> {
  return apiFetch<DesignTokensExport>(
    `/api/design/${encodeURIComponent(group)}/tokens?format=${encodeURIComponent(format)}`,
  );
}

export function fetchProductWorkspace(group: string): Promise<ProductWorkspaceSnapshot> {
  return apiFetch<ProductWorkspaceSnapshot>(`/api/design/${encodeURIComponent(group)}/workspace`);
}

export function adoptScreenRevision(
  group: string,
  screenId: string,
  payload: AdoptScreenRevisionPayload,
): Promise<ScreenRevisionMutationResult> {
  return apiFetch<ScreenRevisionMutationResult>(
    `/api/design/${encodeURIComponent(group)}/screens/${encodeURIComponent(screenId)}/adopt`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function addScreenRevision(
  group: string,
  screenId: string,
  payload: AddScreenRevisionPayload,
): Promise<ScreenRevisionMutationResult> {
  return apiFetch<ScreenRevisionMutationResult>(
    `/api/design/${encodeURIComponent(group)}/screens/${encodeURIComponent(screenId)}/revisions`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function fetchCatalogRecipes(family?: string): Promise<CatalogRecipesResponse> {
  const qs = family?.trim() ? `?family=${encodeURIComponent(family.trim())}` : '';
  return apiFetch<CatalogRecipesResponse>(`/api/catalog/recipes${qs}`);
}

export function patchGroupProduct(
  group: string,
  payload: Partial<ProductProfile>,
): Promise<GroupDesignBundle> {
  return apiFetch<GroupDesignBundle>(`/api/design/${encodeURIComponent(group)}/product`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function patchGroupDesignSystem(
  group: string,
  payload: Partial<DesignSystemSpec>,
): Promise<GroupDesignBundle> {
  return apiFetch<GroupDesignBundle>(`/api/design/${encodeURIComponent(group)}/system`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function upsertGroupBinding(group: string, payload: VisualBindingPayload): Promise<VisualContract> {
  return apiFetch<VisualContract>(`/api/design/${encodeURIComponent(group)}/bindings`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteGroupBinding(
  group: string,
  bindingId: string,
): Promise<{ removed: boolean; visual_contract: VisualContract }> {
  return apiFetch<{ removed: boolean; visual_contract: VisualContract }>(
    `/api/design/${encodeURIComponent(group)}/bindings/${encodeURIComponent(bindingId)}`,
    { method: 'DELETE' },
  );
}

export function fetchCatalogWorlds(params?: CatalogFilterParams): Promise<CatalogWorldsResponse> {
  const qs = new URLSearchParams();
  if (params?.lineage) qs.set('lineage', params.lineage);
  if (params?.emotion) qs.set('emotion', params.emotion);
  if (params?.polarity) qs.set('polarity', params.polarity);
  if (params?.topology) qs.set('topology', params.topology);
  if (params?.lifecycle) qs.set('lifecycle', params.lifecycle);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<CatalogWorldsResponse>(`/api/catalog/worlds${suffix}`);
}

export function fetchCatalogFamilies(): Promise<CatalogFamiliesResponse> {
  return apiFetch<CatalogFamiliesResponse>('/api/catalog/families');
}

export function fetchTagGovernance(): Promise<TagGovernanceResponse> {
  return apiFetch<TagGovernanceResponse>('/api/assets/tags?governance=1');
}

export function addTaxonomyTerm(payload: AddTaxonomyTermPayload): Promise<AddTaxonomyTermResponse> {
  return apiFetch<AddTaxonomyTermResponse>('/api/catalog/taxonomy', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function addTagAlias(payload: AddTagAliasPayload): Promise<AddTagAliasResponse> {
  return apiFetch<AddTagAliasResponse>('/api/catalog/tags/alias', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function ingestCatalogReference(payload: Record<string, unknown>): Promise<CatalogIngestResponse> {
  return apiFetch<CatalogIngestResponse>('/api/catalog/ingest', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function catalogExportUrl(): string {
  return '/api/catalog/export';
}

export function searchIndexedAssets(params?: AssetSearchParams): Promise<AssetSearchResponse> {
  const qs = new URLSearchParams();
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  if (params?.tag?.trim()) qs.set('tag', params.tag.trim());
  if (params?.namespace?.trim()) qs.set('namespace', params.namespace.trim());
  if (params?.polarity?.trim()) qs.set('polarity', params.polarity.trim());
  if (params?.group?.trim()) qs.set('group', params.group.trim());
  if (params?.limit != null) qs.set('limit', String(params.limit));
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<AssetSearchResponse>(`/api/assets/search${suffix}`);
}

export function patchArtifactAnnotation(
  runId: string,
  artifactId: string,
  patch: ArtifactAnnotationPatch,
): Promise<{ artifact: ArtifactRecord }> {
  return apiFetch<{ artifact: ArtifactRecord }>(
    `/api/runs/${encodeURIComponent(runId)}/artifacts/${encodeURIComponent(artifactId)}/annotation`,
    {
      method: 'PATCH',
      body: JSON.stringify(patch),
    },
  );
}

export function triggerRunAnnotate(runId: string, force = false): Promise<RunAnnotateResponse> {
  return apiFetch<RunAnnotateResponse>(`/api/runs/${encodeURIComponent(runId)}/annotate`, {
    method: 'POST',
    body: JSON.stringify({ force }),
  });
}

export function rollCatalogDirections(payload: CatalogRollPayload): Promise<CatalogRollResult> {
  return apiFetch<CatalogRollResult>('/api/catalog/roll', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function synthesizeCatalogWorlds(payload: CatalogSynthesizePayload): Promise<CatalogSynthesizeResult> {
  return apiFetch<CatalogSynthesizeResult>('/api/catalog/synthesize', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function saveCatalogWorld(
  world: ConceptWorld,
  scope: CatalogSaveScope = 'global',
): Promise<{ saved_path: string; world: ConceptWorld; scope?: CatalogSaveScope }> {
  return apiFetch<{ saved_path: string; world: ConceptWorld; scope?: CatalogSaveScope }>(
    '/api/catalog/worlds',
    {
      method: 'POST',
      body: JSON.stringify({ ...world, scope }),
    },
  );
}

export function triggerDesignExplore(
  group: string,
  payload: { worlds: ConceptWorld[]; prompt?: string; aspect_ratio?: string },
): Promise<{ task_id: string; status: string }> {
  return apiFetch<{ task_id: string; status: string }>(`/api/design/${encodeURIComponent(group)}/explore`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function patchProductBrief(
  group: string,
  payload: Partial<ProductBrief>,
): Promise<ProductWorkspaceSnapshot> {
  return apiFetch<ProductWorkspaceSnapshot>(`/api/design/${encodeURIComponent(group)}/brief`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function patchScreenWireframe(
  group: string,
  screenId: string,
  blocks: WireframeBlock[],
): Promise<ProductWorkspaceSnapshot> {
  return apiFetch<ProductWorkspaceSnapshot>(
    `/api/design/${encodeURIComponent(group)}/screens/${encodeURIComponent(screenId)}/wireframe`,
    {
      method: 'PATCH',
      body: JSON.stringify({ blocks }),
    },
  );
}

export function fetchExternalReferences(params?: {
  group?: string;
  kind?: string;
}): Promise<ExternalReferenceListResponse> {
  const qs = new URLSearchParams();
  if (params?.group?.trim()) qs.set('group', params.group.trim());
  if (params?.kind?.trim()) qs.set('kind', params.kind.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<ExternalReferenceListResponse>(`/api/references${suffix}`);
}

export function upsertExternalReference(
  payload: Partial<ExternalReference> & { title: string },
): Promise<ExternalReference> {
  return apiFetch<ExternalReference>('/api/references', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function deleteExternalReference(refId: string): Promise<{ deleted: string }> {
  return apiFetch<{ deleted: string }>(`/api/references/${encodeURIComponent(refId)}`, {
    method: 'DELETE',
  });
}

export function fetchWalkthroughOverview(): Promise<WalkthroughOverviewResponse> {
  return apiFetch<WalkthroughOverviewResponse>('/api/walkthrough/overview');
}

export function fetchProductProjects(): Promise<ProductProjectListResponse> {
  return apiFetch<ProductProjectListResponse>('/api/products');
}

export function createProductProject(payload: {
  title: string;
  tagline?: string;
  concept_md?: string;
  id?: string;
  visual_group?: string;
  live_base_url?: string;
}): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>('/api/products', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function fetchProductProject(projectId: string): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(`/api/products/${encodeURIComponent(projectId)}`);
}

export function patchProductMeta(
  projectId: string,
  payload: Partial<
    Pick<
      ProductProjectSnapshot,
      'title' | 'tagline' | 'visual_group' | 'live_base_url' | 'ux_scene_graph_path' | 'components'
    >
  >,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(`/api/products/${encodeURIComponent(projectId)}/meta`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function patchProductConcept(
  projectId: string,
  payload: Partial<ConceptSpace>,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(`/api/products/${encodeURIComponent(projectId)}/concept`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function patchProductFlow(
  projectId: string,
  payload: FlowPatchPayload,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(`/api/products/${encodeURIComponent(projectId)}/flow`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export function patchProductScreen(
  projectId: string,
  screenId: string,
  payload: ScreenNodePatchPayload,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(
    `/api/products/${encodeURIComponent(projectId)}/screens/${encodeURIComponent(screenId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export function createProductThread(
  projectId: string,
  payload: CreateProductThreadPayload,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(`/api/products/${encodeURIComponent(projectId)}/threads`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function replyProductThread(
  projectId: string,
  threadId: string,
  payload: ReplyProductThreadPayload,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(
    `/api/products/${encodeURIComponent(projectId)}/threads/${encodeURIComponent(threadId)}/messages`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function toggleProductThread(
  projectId: string,
  threadId: string,
  payload: ToggleProductThreadPayload,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(
    `/api/products/${encodeURIComponent(projectId)}/threads/${encodeURIComponent(threadId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export function createProductDecision(
  projectId: string,
  payload: CreateProductDecisionPayload,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(`/api/products/${encodeURIComponent(projectId)}/decisions`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function createProductProposal(
  projectId: string,
  payload: CreateProductProposalPayload,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(`/api/products/${encodeURIComponent(projectId)}/proposals`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function applyProductProposal(projectId: string, proposalId: string): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(
    `/api/products/${encodeURIComponent(projectId)}/proposals/${encodeURIComponent(proposalId)}/apply`,
    { method: 'POST' },
  );
}

export function rejectProductProposal(
  projectId: string,
  proposalId: string,
): Promise<ProductProjectSnapshot> {
  return apiFetch<ProductProjectSnapshot>(
    `/api/products/${encodeURIComponent(projectId)}/proposals/${encodeURIComponent(proposalId)}/reject`,
    { method: 'POST' },
  );
}

export function fetchResourceCatalog(params?: {
  provider?: string;
  q?: string;
}): Promise<ResourceCatalogResponse> {
  const qs = new URLSearchParams();
  if (params?.provider) qs.set('provider', params.provider);
  if (params?.q?.trim()) qs.set('q', params.q.trim());
  const suffix = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<ResourceCatalogResponse>(`/api/resources/catalog${suffix}`);
}

export async function copyToClipboard(text: string, okMsg = '已复制'): Promise<void> {
  const showToast = useToastStore.getState().showToast;
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg);
  } catch {
    // Clipboard API requires a secure context; LAN HTTP still supports selection copy.
    const previous = document.activeElement as HTMLElement | null;
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;left:0;top:0;opacity:0';
    (previous?.closest('[role="dialog"]') ?? document.body).append(area);
    try {
      area.select();
      showToast(document.execCommand('copy') ? okMsg : '复制失败，请手动选择文本');
    } finally {
      area.remove();
      previous?.focus({ preventScroll: true });
    }
  }
}
