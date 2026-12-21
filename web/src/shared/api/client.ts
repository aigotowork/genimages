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
  ConceptWorld,
  DesignSystemSpec,
  DesignTokensExport,
  GroupDesignBundle,
  ProductPRD,
  ProductProfile,
  ProductWorkspaceSnapshot,
  RunAnnotateResponse,
  ScreenRevisionMutationResult,
  SuiteConsistencyReport,
  SuitePlan,
  SuitePlanPayload,
  TagGovernanceResponse,
  TokenExportFormat,
  VisualBindingPayload,
  VisualContract,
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
