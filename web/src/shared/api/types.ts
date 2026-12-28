export type GenerationMode = 'app-proto' | 'spirits-assets' | 'spirits-gif' | 'standard';
export type ReviewStatus = 'pending' | 'approved' | 'rejected';
export type ArtifactKind =
  | 'raw'
  | 'proto_frame'
  | 'design_system'
  | 'sprite_asset'
  | 'gif_frame'
  | 'animation_gif'
  | 'animation_webp';

export type PreviewBg = 'bg-checker' | 'bg-dark' | 'bg-light' | 'bg-green';
export type LayoutMode = 'grid' | 'canvas';
export type GroupByMode = 'none' | 'group' | 'mode' | 'status' | 'date';

export interface ArtifactSummary {
  id: string;
  kind: ArtifactKind | string;
  path: string;
  label: string;
  width: number;
  height: number;
  review_status: ReviewStatus;
  metadata?: Record<string, unknown>;
}

export interface ObservedPalette {
  dominant_hex: string[];
  mean_luminance: number;
  warmth: number;
  saturation: number;
  observed_polarity: string;
}

export type AnnotationSource = 'auto-pixel' | 'vision-llm' | 'agent-reviewed' | 'human-edited';

export interface AnnotationProvenance {
  source: AnnotationSource | string;
  annotated_at: string;
  schema_version: string;
  model_or_actor: string;
}

export type ReuseHint = 'baseline' | 'inspiration' | 'element' | 'plate' | 'palette' | 'layout';

export interface ArtifactAnnotation {
  visual_summary: string;
  tags: string[];
  facets: Record<string, unknown>;
  palette?: ObservedPalette;
  reuse_hints: string[];
  provenance: AnnotationProvenance;
}

export interface ArtifactAnnotationPatch {
  visual_summary?: string;
  tags?: string[];
  add_tags?: string[];
  remove_tags?: string[];
  reuse_hints?: string[];
  source?: AnnotationSource | string;
}

export type ReviewDecision = 'adopt' | 'revise' | 'reject';
export type CommentSeverity = 'issue' | 'suggestion' | 'praise';

export interface ReviewScores {
  aesthetics?: number | null;
  creativity?: number | null;
  usability?: number | null;
  fidelity?: number | null;
}

export interface PinnedComment {
  id: string;
  text: string;
  bbox?: [number, number, number, number] | null;
  point?: [number, number] | null;
  severity: CommentSeverity;
  resolved?: boolean;
  author?: string;
  created_at?: string;
  location_text?: string;
}

export interface ArtifactReview {
  score?: number | null;
  dimensions?: ReviewScores;
  decision?: ReviewDecision | null;
  reason_tags?: string[];
  summary?: string;
  comments?: PinnedComment[];
  world_id?: string;
  updated_at?: string;
}

export interface RunReview {
  score?: number | null;
  decision?: ReviewDecision | null;
  reason_tags?: string[];
  summary?: string;
  comments?: PinnedComment[];
  updated_at?: string;
}

export interface ArtifactReviewPatchPayload {
  score?: number | null;
  clear_score?: boolean;
  dimensions?: {
    aesthetics?: number | null;
    creativity?: number | null;
    usability?: number | null;
    fidelity?: number | null;
  };
  decision?: ReviewDecision | null;
  clear_decision?: boolean;
  reason_tags?: string[];
  add_reasons?: string[];
  summary?: string;
  world_id?: string;
  add_comment?: {
    text: string;
    bbox?: [number, number, number, number];
    point?: [number, number];
    severity?: CommentSeverity;
  };
  toggle_comment_id?: string;
  delete_comment_id?: string;
}

export interface RunReviewPatchPayload {
  score?: number | null;
  clear_score?: boolean;
  decision?: ReviewDecision | null;
  clear_decision?: boolean;
  reason_tags?: string[];
  add_reasons?: string[];
  summary?: string;
  add_comment?: {
    text: string;
    bbox?: [number, number, number, number];
    point?: [number, number];
    severity?: CommentSeverity;
  };
  toggle_comment_id?: string;
  delete_comment_id?: string;
}

export interface AgentFeedbackPacket {
  schema_version: string;
  run_id: string;
  title: string;
  group: string;
  artifact_id: string;
  artifact_label: string;
  abs_path: string;
  dimensions?: { width: number; height: number } | null;
  world_id?: string;
  review: {
    decision: string;
    score: number | null;
    dimensions: Record<string, number>;
    reason_tags: string[];
    summary: string;
    comments: Array<PinnedComment & { location_text?: string }>;
  };
  annotation_summary?: string;
  annotation_tags?: string[];
  prompt_excerpt?: string;
  suggested_commands?: string[];
  markdown: string;
}

export interface ArtifactRecord extends ArtifactSummary {
  source_raw?: string;
  frame_index?: number;
  starred?: boolean;
  disabled?: boolean;
  notes?: string;
  abs_path?: string;
  annotation?: ArtifactAnnotation;
  review?: ArtifactReview | null;
}

export interface RunCardSummary {
  run_id: string;
  mode: GenerationMode | string;
  title: string;
  group: string;
  tags: string[];
  starred: boolean;
  review_status: ReviewStatus;
  archived: boolean;
  created_at: string;
  mode_config: Record<string, unknown>;
  artifact_count: number;
  artifact_counts: Record<string, number>;
  previews: ArtifactSummary[];
  matched_artifact_id?: string;
  parent_run_ids: string[];
  version: string;
}

export interface RunJobRecord {
  job_key: string;
  role: string;
  task_id?: string;
  prompt?: string;
  status?: string;
  metadata?: {
    grid?: { cols?: number; rows?: number };
    [key: string]: unknown;
  };
}

export interface RunManifestDetail {
  run_id: string;
  run_dir: string;
  image_size?: string;
  aspect_ratio?: string;
  model?: string;
  version: string;
  mode: GenerationMode | string;
  title: string;
  prompt: string;
  context: string;
  group: string;
  tags: string[];
  starred: boolean;
  review_status: ReviewStatus;
  archived: boolean;
  notes?: string;
  created_at: string;
  cli_command?: string;
  mode_config: Record<string, unknown>;
  processing_policy: {
    tolerance?: number;
    slice_tolerance?: number;
    padding?: number;
    align?: 'cell' | 'center' | 'bottom-center' | string;
    remove_holes?: boolean;
    ping_pong?: boolean;
    disabled_frames?: number[];
    grid?: { cols?: number; rows?: number };
    [key: string]: unknown;
  };
  jobs?: RunJobRecord[];
  artifacts: ArtifactRecord[];
  review?: RunReview | null;
}

export type RunDetail = RunManifestDetail;

export interface GroupRecord {
  id: string;
  name: string;
  description?: string;
  color: string;
}

export interface BoardItemRef {
  run_id: string;
  artifact_id: string;
  note?: string;
}

export interface BoardRecord {
  id: string;
  name: string;
  description?: string;
  color: string;
  items: BoardItemRef[];
}

export interface ResolvedBoardItem {
  run_id: string;
  run_title: string;
  abs_path: string;
  note?: string;
  artifact: ArtifactRecord;
}

export interface ResolvedBoardDetail extends BoardRecord {
  resolved_items: ResolvedBoardItem[];
}

export interface OverviewStats {
  total_runs: number;
  archived: number;
  total_artifacts: number;
  by_mode: Record<string, number>;
  by_group: Record<string, number>;
  by_status: Record<string, number>;
  starred: number;
}

export interface OverviewResponse {
  root_dir: string;
  runs: RunCardSummary[];
  total_filtered: number;
  page: number;
  limit: number;
  has_more: boolean;
  groups: GroupRecord[];
  boards: BoardRecord[];
  stats: OverviewStats;
}

export interface MediaStreamItem {
  run_id: string;
  run_title: string;
  mode: GenerationMode | string;
  group: string;
  artifact_id: string;
  kind: ArtifactKind | string;
  label: string;
  path: string;
  abs_path: string;
  width: number;
  height: number;
  review_status: ReviewStatus;
  version: string;
}

export interface MediaStreamResponse {
  total: number;
  items: MediaStreamItem[];
}

export interface CanvasPackItem {
  node_id: string;
  run_id: string;
  artifact_id: string;
  kind: string;
  title: string;
  path: string;
  img_width: number;
  img_height: number;
  review_status: ReviewStatus;
  pinned: boolean;
  version?: string;
}

export interface CanvasNode {
  id: string;
  node_type: 'artifact' | 'sprite_pack' | 'states_pack' | string;
  run_id: string;
  run_title?: string;
  artifact_id?: string;
  mode: GenerationMode | string;
  group?: string;
  role?: string;
  kind?: string;
  title: string;
  path?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  img_width: number;
  img_height: number;
  review_status: ReviewStatus;
  from_pack?: string;
  item_count?: number;
  previews?: CanvasPackItem[];
  items?: CanvasPackItem[];
  version?: string;
}

export interface CanvasEdge {
  id: string;
  from: string;
  to: string;
  relation: string;
  label?: string;
}

export interface CanvasGroupFrame {
  name: string;
  color: string;
}

export interface CanvasViewport {
  x: number;
  y: number;
  zoom: number;
}

export interface StudioTask {
  task_id: string;
  mode: GenerationMode | string;
  prompt: string;
  group: string;
  scope: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed';
  message: string;
  parent_node_ids: string[];
  target_pos: { x: number; y: number } | null;
  run_id: string;
  error: string;
  created_at: string;
  updated_at: string;
}

export interface CanvasGraphResponse {
  scope: string;
  nodes: CanvasNode[];
  edges: CanvasEdge[];
  group_frames: CanvasGroupFrame[];
  viewport: CanvasViewport | null;
  active_tasks: StudioTask[];
}

export interface CanvasFilterParams {
  group: string;
  mode: string;
  status: string;
  starred: boolean;
  archived: boolean;
  q: string;
}

export interface ViewerSlide {
  src: string;
  thumbSrc: string;
  title: string;
  runId?: string;
  runTitle?: string;
  subtitle?: string;
  mode?: string;
  artifactId?: string;
  absPath?: string;
  width?: number;
  height?: number;
  reviewStatus?: ReviewStatus;
  isTransparent?: boolean;
  kind?: string;
  nodeId?: string;
  relPath?: string;
  version?: string;
  group?: string;
}

export interface ReprocessPayload {
  tolerance?: number;
  padding?: number;
  bg_color?: string;
  align?: string;
  remove_holes?: boolean;
  ping_pong?: boolean;
  disabled_frames?: number[];
  delay_ms?: number;
}

export interface GeneratePayload {
  mode: GenerationMode | string;
  prompt: string;
  group?: string;
  scope?: string;
  target_pos?: { x: number; y: number };
  aspect_ratio?: string | null;
  image_size?: string;
  model?: string;
  count?: number;
  ref_nodes?: Array<{
    node_id: string;
    run_id: string;
    artifact_id?: string;
    path?: string;
  }>;
  options?: Record<string, unknown>;
}

export interface LabeledOption {
  value: string;
  label: string;
}

export interface ServerProviderConfig {
  base_url: string;
  api_key: string;
  has_api_key: boolean;
  default_model: string;
  default_image_size: string;
  poll_interval: number;
  timeout: number;
}

export interface ServerGalleryConfig {
  host: string;
  port: number;
  lan_ip: string;
  configured_lan_ip: string;
  max_workers: number;
}

export interface StandardModeDefaults {
  aspect_ratio: string;
  count: number;
}

export interface AppProtoModeDefaults {
  aesthetic: string;
  one_image_per_screen: boolean;
  with_block_states: boolean;
  design_system: boolean;
  frame_width: number;
  slice_tolerance: number;
}

export interface SpiritsAssetsModeDefaults {
  count: number;
  bg_color: string;
  tolerance: number;
  feather: number;
  padding: number;
  remove_holes: boolean;
}

export interface SpiritsGifModeDefaults {
  frames: number;
  delay_ms: number;
  same_first_last: boolean;
  align: string;
  ping_pong: boolean;
  loop: number;
  tolerance: number;
  remove_holes: boolean;
}

export interface ServerModeDefaults {
  standard: StandardModeDefaults;
  app_proto: AppProtoModeDefaults;
  spirits_assets: SpiritsAssetsModeDefaults;
  spirits_gif: SpiritsGifModeDefaults;
}

export interface ServerConfigPayload {
  config_path: string;
  exists: boolean;
  provider: ServerProviderConfig;
  gallery: ServerGalleryConfig;
  defaults: ServerModeDefaults;
}

export interface ServerConfigSchema {
  models: string[];
  default_model: string;
  image_sizes: string[];
  default_image_size: string;
  aspect_ratios: LabeledOption[];
  aesthetics: LabeledOption[];
  aligns: LabeledOption[];
  bg_colors: LabeledOption[];
  limits: Record<string, { min: number; max: number }>;
}

export interface ServerConfigResponse {
  config: ServerConfigPayload;
  schema: ServerConfigSchema;
  runtime: {
    lan_url: string;
    local_url: string;
    root_dir: string;
    active_max_workers: number;
  };
  restart_required: boolean;
}

export interface ServerConfigPatch {
  provider?: Partial<Omit<ServerProviderConfig, 'has_api_key'>> & { clear_api_key?: boolean };
  gallery?: Partial<Pick<ServerGalleryConfig, 'host' | 'port' | 'lan_ip' | 'max_workers'>>;
  defaults?: {
    standard?: Partial<StandardModeDefaults>;
    app_proto?: Partial<AppProtoModeDefaults>;
    spirits_assets?: Partial<SpiritsAssetsModeDefaults>;
    spirits_gif?: Partial<SpiritsGifModeDefaults>;
  };
}

export interface ConnectionTestResult {
  ok: boolean;
  warning?: boolean;
  latency_ms: number;
  status_code: number | null;
  message: string;
}

export type SurfaceMode = 'persuade' | 'experience' | 'operate' | 'read';
export type BuildPath = 'comp-led' | 'code-led';
export type PlatformType = 'web' | 'ios' | 'android' | 'adaptive' | 'desktop';
export type ColorStrategy = 'restrained' | 'committed' | 'full_palette';
export type VisualRole = 'inspiration' | 'asset' | 'baseline';
export type ConceptWorldTier = 'graphic' | 'interaction' | 'atmosphere';
export type CreativeRegister = 'grounded' | 'wide-spectrum' | 'moonshot';
export type WorldLifecycle = 'candidate' | 'verified' | 'canonical' | 'deprecated';
export type CatalogSaveScope = 'global' | 'local';

export interface StyleFacets {
  lineage: string;
  medium: string[];
  emotion: string[];
  polarity: string;
  topology: string;
}

export interface WorldSpecimens {
  mood_card: string;
  hero_sample: string;
  allow_as_explore_ref: boolean;
}

export interface WorldGovernance {
  lifecycle: WorldLifecycle;
  use_count: number;
  win_count: number;
  last_used_at: string;
  derived_from: string[];
}

export interface CatalogTaxonomy {
  axes: Record<string, string[]>;
  standard_saas_topologies: string[];
}

export interface CatalogFilterParams {
  lineage?: string;
  emotion?: string;
  polarity?: string;
  topology?: string;
  lifecycle?: WorldLifecycle | '';
  q?: string;
}

export interface ProductProfile {
  group: string;
  title: string;
  surface_mode: SurfaceMode;
  default_build_path?: BuildPath;
  platform: PlatformType;
  audience: string;
  core_jobs: string[];
  constraints: string[];
  non_goals: string[];
  updated_at?: string;
}

export interface VisualGrammar {
  palette_material: string;
  type_composition: string;
  topology_navigation: string;
  controls_state: string;
  responsive_motion: string;
}

export interface DesignTokens {
  colors: Record<string, string>;
  fonts: Record<string, string>;
  font_sizes: Record<string, string>;
  radii: Record<string, string>;
  spacing: Record<string, string>;
}

export interface DesignSystemSpec {
  group: string;
  world_id: string;
  world_name: string;
  color_strategy: ColorStrategy;
  grammar: VisualGrammar;
  tokens: DesignTokens;
  anchor_refs: string[];
  notes: string;
  updated_at?: string;
}

export interface VisualScope {
  scene: string;
  region: string;
  viewport: string;
  variant: string;
}

export interface VisualBindingSource {
  run_id?: string;
  artifact_id?: string;
  path?: string;
}

export type VisualRegionKind = 'plate' | 'image' | 'texture' | 'text' | 'control' | 'chrome';

export interface VisualRegion {
  id: string;
  kind: VisualRegionKind;
  bbox: [number, number, number, number];
  note?: string;
}

export interface VisualBinding {
  binding_id: string;
  role: VisualRole;
  source: VisualBindingSource;
  label: string;
  scope?: VisualScope;
  decision_ref?: string;
  criteria?: string[];
  regions?: VisualRegion[];
  notes?: string;
  created_at?: string;
}

export interface VisualBindingPayload {
  binding_id: string;
  role: VisualRole;
  run_id?: string;
  artifact_id?: string;
  path?: string;
  source?: VisualBindingSource;
  label?: string;
  scope?: VisualScope;
  decision_ref?: string;
  criteria?: string[];
  regions?: VisualRegion[];
  notes?: string;
}

export interface VisualContract {
  schema_version: string;
  group: string;
  updated_at: string;
  bindings: VisualBinding[];
}

export interface GroupDesignBundle {
  schema_version: string;
  group: string;
  ssot_product_id?: string | null;
  product: ProductProfile;
  design_system: DesignSystemSpec;
  visual_contract: VisualContract;
  prd?: ProductPRD | null;
  brief?: ProductBrief | null;
}

export type DesignBundleResponse = GroupDesignBundle;

export type ScreenRole = 'anchor' | 'companion' | 'modal' | 'edge-state';

export interface PrdEntity {
  name: string;
  fields: string[];
  invariants: string[];
}

export interface PrdScreenSpec {
  screen_id: string;
  title: string;
  route: string;
  role: ScreenRole;
  ux_scene_id: string;
  platforms: string[];
  states: string[];
  summary: string;
  key_blocks: string[];
  required_assets: string[];
  transitions_to?: string[];
  binding_ids: Record<string, string>;
  wireframe_blocks?: WireframeBlock[];
}

export interface ProductPRD {
  group: string;
  version: string;
  summary: string;
  entities: PrdEntity[];
  journeys: string[];
  screens: PrdScreenSpec[];
  ux_scene_graph_path: string;
  brief?: ProductBrief | null;
  updated_at: string;
}

export interface SuiteConsistencyItem {
  screen_id: string;
  cell_key: string;
  binding_id: string;
  path: string;
  observed_polarity: string;
  delta_luminance: number;
  delta_warmth: number;
  polarity_match: boolean;
  drift_warning: boolean;
  reason: string;
}

export interface SuiteConsistencyReport {
  group: string;
  anchor_path: string;
  anchor_polarity: string;
  anchor_luminance: number;
  anchor_warmth: number;
  checked_count: number;
  drift_count: number;
  missing_cells: string[];
  items: SuiteConsistencyItem[];
}

export interface SuitePlanPayload {
  only_missing?: boolean;
  platform?: string;
  screens?: string[];
}

export interface SuiteJob {
  screen_id: string;
  title: string;
  route: string;
  role: ScreenRole | string;
  platform: string;
  state: string;
  aspect_ratio: string;
  prompt: string;
  status: string;
}

export interface SuitePlan {
  group: string;
  anchor_refs: string[];
  total_jobs: number;
  skipped_bound: number;
  warnings: string[];
  jobs: SuiteJob[];
}

export type TokenExportFormat = 'css' | 'tailwind' | 'w3c-json';

export interface DesignTokensExport {
  group: string;
  format: TokenExportFormat | string;
  content: string;
}

export interface CodeRecipeVerificationEvidence {
  probe_hard_defects?: number;
  visual_diff_overall?: number;
  palette_match?: number;
  source_project?: string;
}

export interface CodeRecipe {
  id: string;
  title: string;
  family_id: string;
  world_id: string;
  framework: string;
  token_snippet: string;
  layout_pattern: string;
  motion_rules: string[];
  verification_evidence: CodeRecipeVerificationEvidence;
  verified_at: string;
}

export interface CatalogRecipesResponse {
  total: number;
  recipes: CodeRecipe[];
}

export interface ConceptWorld {
  id: string;
  name: string;
  tier: ConceptWorldTier;
  modes: SurfaceMode[];
  form: string;
  color_strategy: ColorStrategy;
  grammar: VisualGrammar;
  tokens: DesignTokens;
  tags: string[];
  reference_image: string;
  hero_image?: string;
  reference_image_url?: string;
  hero_image_url?: string;
  spark?: string;
  source?: string;
  standing_exit: boolean;
  facets?: StyleFacets;
  specimens?: WorldSpecimens;
  governance?: WorldGovernance;
}

export interface CompositionPattern {
  id: string;
  name: string;
  surface: SurfaceMode;
  form: string;
  grammar: string[];
  spark: string;
  tags: string[];
}

export interface CatalogWorldsResponse {
  worlds: ConceptWorld[];
  compositions: CompositionPattern[];
  taxonomy?: CatalogTaxonomy;
}

export type CatalogRollSource = 'hybrid' | 'local' | 'upstream';

export interface CatalogRollPayload {
  mode: SurfaceMode;
  seed?: string | null;
  challengers?: number;
  source?: CatalogRollSource;
  register?: CreativeRegister;
  emotions?: string[];
  group?: string;
}

export interface CatalogRollResult {
  mode: SurfaceMode;
  build_path: BuildPath | string;
  seed_ref: string;
  source_used?: string;
  register?: CreativeRegister;
  lead: ConceptWorld;
  challengers: ConceptWorld[];
  upstream_challengers?: ConceptWorld[];
  standing_exit: ConceptWorld | null;
  composition: CompositionPattern | null;
  style_variant_prompts: string[];
}

export interface CatalogSynthesizePayload {
  mode: SurfaceMode;
  count?: number;
  register?: CreativeRegister;
  emotions?: string[];
  seed?: string | null;
}

export interface CatalogSynthesizeResult {
  mode: SurfaceMode;
  register: CreativeRegister;
  worlds: ConceptWorld[];
}

export interface StyleFamilyNode {
  id: string;
  name: string;
  lineage: string;
  manifesto: string;
  core_materials: string[];
  typography_dna: string;
  color_dna: string;
  anti_patterns: string[];
  signature_elements: string[];
  emotions: string[];
  hero_specimen: string;
  hero_specimen_url?: string;
  source: string;
  world_count: number;
  scene_coverage: string[];
  worlds: ConceptWorld[];
}

export interface CatalogFamiliesResponse {
  families: StyleFamilyNode[];
}

export interface AssetSearchParams {
  q?: string;
  tag?: string;
  namespace?: string;
  polarity?: string;
  group?: string;
  limit?: number;
}

export interface IndexedAssetHit {
  run_id: string;
  run_title?: string;
  group?: string;
  mode?: string;
  artifact_id: string;
  kind?: string;
  label?: string;
  path?: string;
  abs_path?: string;
  width?: number;
  height?: number;
  review_status?: ReviewStatus;
  visual_summary?: string;
  tags?: string[];
  reuse_hints?: string[];
  palette?: ObservedPalette;
  provenance?: AnnotationProvenance;
  score?: number;
}

export interface AssetSearchFacets {
  namespaces: Record<string, number>;
  top_tags: Array<{ tag: string; count: number }>;
}

export interface AssetSearchResponse {
  items: IndexedAssetHit[];
  total: number;
  facets: AssetSearchFacets;
}

export interface RunAnnotateResponse {
  run_id: string;
  updated_count: number;
  manifest: RunManifestDetail;
}

export interface CatalogGapsCell {
  count: number;
  world_ids: string[];
}

export interface CatalogGapsMatrixRow {
  family_id: string;
  family_name: string;
  lineage: string;
  has_specimen: boolean;
  hero_specimen_url?: string;
  world_count: number;
  cells: Record<string, CatalogGapsCell>;
}

export interface CatalogGapsResponse {
  summary: {
    total_families: number;
    families_with_specimen: number;
    families_without_specimen_count: number;
    total_worlds: number;
    pending_review_artifacts: number;
  };
  scenes: string[];
  families_without_specimen: Array<{
    id: string;
    name: string;
    lineage: string;
    world_count: number;
  }>;
  matrix: CatalogGapsMatrixRow[];
  recommended_actions: Array<{
    type: string;
    family_id?: string;
    scene?: string;
    command: string;
    reason: string;
  }>;
}

export interface PendingAnnotationItem {
  run_id: string;
  artifact_id: string;
  group: string;
  mode: string;
  label: string;
  title: string;
  width: number;
  height: number;
  path: string;
  abs_path: string;
  current_source: string;
  visual_summary: string;
  tags: string[];
}

export interface PendingAnnotationsResponse {
  total_pending: number;
  returned: number;
  max_source: string;
  known_namespaces: string[];
  items: PendingAnnotationItem[];
}

export type RevisionStatus = 'exploring' | 'candidate' | 'adopted' | 'superseded';

export interface HydratedRevision {
  revision_id: string;
  version: number;
  status: RevisionStatus;
  run_id?: string;
  artifact_id?: string;
  path?: string;
  thumb_url?: string;
  file_url?: string;
  abs_path?: string;
  prd_screen_hash?: string;
  design_system_hash?: string;
  binding_id?: string;
  notes?: string;
  created_at: string;
  review_score?: number | null;
  review_decision?: string;
  review_comments_count?: number;
  review_summary?: string;
}

export interface WorkspaceSlot {
  cell_key: string;
  platform: string;
  state: string;
  status: 'adopted' | 'candidate' | 'missing';
  stale: boolean;
  stale_reasons: string[];
  needs_revise?: boolean;
  active_revision: HydratedRevision | null;
  revisions: HydratedRevision[];
}

export type RepresentationKind =
  | 'spec'
  | 'wireframe'
  | 'visual_comp'
  | 'live_component'
  | 'external_ref'
  | 'audit_report';

export interface ResourceRef {
  resource_id: string;
  provider: string;
  kind: RepresentationKind;
  role: string;
  uri?: string;
  title?: string;
  version?: string;
  source_hash?: string;
  metadata?: Record<string, unknown>;
}

export interface Persona {
  persona_id: string;
  name: string;
  role: string;
  goals: string[];
  pain_points: string[];
  context: string;
}

export interface ProductBrief {
  vision: string;
  value_proposition: string;
  experience_principles: string[];
  personas: Persona[];
  anti_goals: string[];
  updated_at?: string;
}

export type WireframeBlockKind =
  | 'nav'
  | 'hero'
  | 'media'
  | 'form'
  | 'list'
  | 'grid'
  | 'panel'
  | 'rail'
  | 'player'
  | 'cta'
  | 'footer';

export interface WireframeBlock {
  id: string;
  label: string;
  kind: WireframeBlockKind;
  span: number;
  note?: string;
}

export type ExternalReferenceKind = 'image' | 'website' | 'snippet';
export type ExternalReferencePatternType = 'visual' | 'flow' | 'component' | 'copy';

export interface ReferenceAnnotation {
  id: string;
  bbox: [number, number, number, number];
  label: string;
  takeaway: string;
}

export interface ExternalReference {
  ref_id: string;
  kind: ExternalReferenceKind;
  title: string;
  url: string;
  image_url: string;
  notes: string;
  tags: string[];
  product_groups: string[];
  created_at: string;
  pattern_type?: ExternalReferencePatternType;
  annotations?: ReferenceAnnotation[];
}

export interface ExternalReferencePatchPayload {
  title?: string;
  url?: string;
  image_url?: string;
  notes?: string;
  tags?: string[];
  product_groups?: string[];
  kind?: ExternalReferenceKind;
  pattern_type?: ExternalReferencePatternType;
  annotations?: ReferenceAnnotation[];
}

export interface CropReferencePayload {
  bbox: [number, number, number, number];
  label?: string;
  takeaway?: string;
  save_as_reference?: boolean;
  save_as_new?: boolean;
  pattern_type?: ExternalReferencePatternType;
  tags?: string[];
  pin_to_product_id?: string;
  pin_to_screen_id?: string;
}

export interface CropReferenceResponse {
  crop_url?: string;
  image_url?: string;
  abs_path?: string;
  reference?: ExternalReference;
  source_reference?: ExternalReference;
  annotation?: ReferenceAnnotation;
  [key: string]: unknown;
}

export interface ExternalReferenceListResponse {
  total: number;
  references: ExternalReference[];
}

export interface WalkthroughAdvisoryGroup {
  rule: string;
  severity: string;
  category: string;
  count: number;
  sample_message: string;
}

export interface WalkthroughAdvisoryItem {
  rule: string;
  severity: string;
  category: string;
  message: string;
  viewport: string;
}

export interface WalkthroughProbeSummary {
  file: string;
  path: string;
  target: string;
  mode?: string;
  generated_at?: string;
  coverage_gaps?: string[];
  hard_defect_count: number;
  advisory_count: number;
  p0: number;
  p1: number;
  p2: number;
  stress_summary?: {
    enabled?: boolean;
    cls_score?: number;
    long_text_overflows?: number;
    reduced_motion_violations?: number;
    large_list_overflows?: number;
    empty_collapses?: number;
    scenarios_run?: string[];
  } | null;
  advisory_groups?: WalkthroughAdvisoryGroup[];
  top_advisories?: WalkthroughAdvisoryItem[];
}

export interface WalkthroughVisualDiffItem {
  binding_id: string;
  label: string;
  overall_similarity?: number | null;
  structure_similarity?: number | null;
  palette_similarity?: number | null;
  regions_count: number;
}

export interface WalkthroughVisualDiffSummary {
  file: string;
  path: string;
  run_id: string;
  comparable: number;
  unassessed: number;
  out_of_scope: number;
  comparisons: WalkthroughVisualDiffItem[];
}

export interface WalkthroughProjectSummary {
  project_id: string;
  group: string;
  project_dir: string;
  has_ontology: boolean;
  probes: WalkthroughProbeSummary[];
  visual_diffs: WalkthroughVisualDiffSummary[];
  latest_probe: WalkthroughProbeSummary | null;
  total_hard_defects: number;
  total_advisory?: number;
  coverage_gaps?: string[];
}

export interface WalkthroughOverviewResponse {
  atlas_url: string;
  total_projects: number;
  projects: WalkthroughProjectSummary[];
}

export interface WorkspaceScreen {
  screen_id: string;
  title: string;
  route: string;
  role: ScreenRole;
  ux_scene_id: string;
  platforms?: string[];
  states?: string[];
  summary: string;
  key_blocks: string[];
  required_assets: string[];
  transitions_to: string[];
  current_screen_hash: string;
  wireframe_authored?: boolean;
  wireframe_blocks?: WireframeBlock[];
  representations?: ResourceRef[];
  slots: WorkspaceSlot[];
}

export interface WorkspaceFlowEdge {
  from: string;
  to: string;
  target_exists: boolean;
}

export interface WorkspaceAssetItem {
  asset_id: string;
  status: 'bound' | 'missing';
  used_by_screens: string[];
  label?: string;
  thumb_url?: string;
  binding?: VisualBinding | null;
}

export interface ProductWorkspaceSnapshot {
  group: string;
  has_prd: boolean;
  product: ProductProfile;
  design_system?: DesignSystemSpec;
  brief?: ProductBrief;
  design_system_hash: string;
  anchor_revision_id: string;
  prd: ProductPRD | null;
  readiness: {
    total_slots: number;
    adopted_slots: number;
    candidate_slots: number;
    missing_slots: number;
    stale_slots: number;
    revise_slots: number;
    total_assets: number;
    bound_assets: number;
    missing_assets: number;
    readiness_pct: number;
  };
  screens: WorkspaceScreen[];
  flow_edges: WorkspaceFlowEdge[];
  assets: WorkspaceAssetItem[];
  references?: ExternalReference[];
  audit_summary?: WalkthroughProjectSummary | null;
  todos: {
    missing_slots: Array<{ screen_id: string; cell_key: string; route: string }>;
    stale_slots: Array<{ screen_id: string; cell_key: string; reasons: string[] }>;
    revise_requested: Array<{
      screen_id: string;
      cell_key: string;
      run_id?: string;
      artifact_id?: string;
      summary?: string;
    }>;
    missing_assets: Array<{ asset_id: string; used_by_screens: string[] }>;
  };
  next_actions: string[];
}

export interface AdoptScreenRevisionPayload {
  platform: string;
  state: string;
  revision_id: string;
}

export interface AddScreenRevisionPayload {
  platform: string;
  state: string;
  run_id?: string;
  artifact_id?: string;
  adopt?: boolean;
  notes?: string;
}

export interface ScreenRevisionMutationResult {
  revision: HydratedRevision;
  workspace: ProductWorkspaceSnapshot;
}

export type TaxonomyAxis = 'lineage' | 'medium' | 'emotion' | 'polarity' | 'topology';

export interface TagGovernancePromotionCandidate {
  tag: string;
  namespace: string;
  value: string;
  target_axis: TaxonomyAxis | string;
  count: number;
  suggested_command: string;
}

export interface TagGovernanceAliasSuggestion {
  namespace: string;
  from: string;
  to: string;
  from_count: number;
  to_count: number;
  reason: string;
  suggested_command: string;
}

export interface TagGovernanceReport {
  min_count: number;
  total_unique_tags: number;
  singleton_tags_count: number;
  promotion_candidates: TagGovernancePromotionCandidate[];
  alias_suggestions: TagGovernanceAliasSuggestion[];
}

export interface TagGovernanceResponse {
  namespaces: Record<string, Array<{ tag: string; count: number }>>;
  aliases: Record<string, string>;
  governance?: TagGovernanceReport;
}

export interface AddTaxonomyTermPayload {
  axis: string;
  term: string;
  scope?: CatalogSaveScope;
}

export interface AddTaxonomyTermResponse {
  axes: Record<string, string[]>;
}

export interface AddTagAliasPayload {
  alias: string;
  canonical: string;
  scope?: CatalogSaveScope;
}

export interface AddTagAliasResponse {
  aliases?: Record<string, string>;
  alias?: string;
  canonical?: string;
  scope?: CatalogSaveScope;
  saved_path?: string;
}

export interface CatalogIngestResponse {
  saved_to: string;
  card_path: string;
  world: ConceptWorld;
  similar_worlds?: Array<Record<string, unknown>>;
  observed_palette?: ObservedPalette;
}

export type MoodboardProvider = 'references' | 'genimages' | 'catalog' | 'components' | 'external';

export interface MoodboardItem {
  item_id: string;
  provider: MoodboardProvider | string;
  resource_id: string;
  title: string;
  url: string;
  image_url: string;
  note: string;
  tags: string[];
}

export type LifecycleStatus = 'draft' | 'proposed' | 'approved' | 'archived';

export interface ActorRef {
  kind: 'human' | 'agent';
  name: string;
}

export interface ThreadMessage {
  message_id: string;
  author: ActorRef;
  body_md: string;
  created_at: string;
}

export type CollabThreadKind = 'question' | 'issue' | 'note';
export type CollabThreadStatus = 'open' | 'resolved';

export interface CollabThread {
  thread_id: string;
  target_ref: string;
  kind: CollabThreadKind;
  status: CollabThreadStatus;
  title: string;
  messages: ThreadMessage[];
  created_at: string;
  updated_at: string;
}

export type DesignDecisionStatus = 'proposed' | 'accepted' | 'superseded';

export interface DesignDecision {
  decision_id: string;
  title: string;
  status: DesignDecisionStatus;
  rationale_md: string;
  affected_refs: string[];
  created_by: ActorRef;
  created_at: string;
}

export type AgentProposalStage = 'concept' | 'features' | 'architecture' | 'flow' | 'system' | 'verify';
export type AgentProposalPatchType =
  | 'concept'
  | 'features'
  | 'architecture'
  | 'flow'
  | 'screen'
  | 'meta'
  | 'changeset';
export type AgentProposalStatus = 'pending' | 'applied' | 'rejected';

export interface AgentProposal {
  proposal_id: string;
  title: string;
  rationale_md: string;
  author: ActorRef;
  target_stage: AgentProposalStage;
  patch_type: AgentProposalPatchType;
  patch_payload: Record<string, unknown>;
  status: AgentProposalStatus;
  created_at: string;
  resolved_at?: string;
}

export interface NextAction {
  id: string;
  stage: AgentProposalStage | string;
  priority?: string;
  title: string;
  reason: string;
  owner: 'human' | 'agent';
  cli_command?: string;
  prompt_hint?: string;
}

export type PrdJourney =
  | string
  | {
      id?: string;
      title?: string;
      name?: string;
      summary?: string;
      steps?: string[];
    };

export interface BaselineRegionBinding {
  binding_id: string;
  label?: string;
  screen_id?: string;
  viewport?: string;
  decision_ref?: string;
  criteria?: string[];
  bbox?: [number, number, number, number];
  regions?: VisualRegion[];
}

export interface ScreenAuditFinding {
  rule: string;
  severity: string;
  message: string;
  engine?: string;
  viewport?: string;
}

export interface ConceptSpace {
  vision: string;
  value_proposition: string;
  audience: string;
  experience_principles: string[];
  anti_goals: string[];
  personas: Persona[];
  moodboard: MoodboardItem[];
  body_md?: string;
  status?: LifecycleStatus;
  rev?: number;
  content_hash?: string;
  updated_at?: string;
}

export type FlowEdgeKind = 'primary' | 'branch' | 'modal' | 'error';

export interface FlowEdge {
  edge_id: string;
  from_screen: string;
  to_screen: string;
  trigger: string;
  kind: FlowEdgeKind;
}

export interface ComponentSpec {
  component_id: string;
  name: string;
  purpose: string;
  states: string[];
  recipe_id: string;
  used_by_screens: string[];
  props_ts?: string;
  a11y_rules?: string[];
  visual_crop_url?: string;
  region_bindings?: string[];
  code_snippet?: string;
  preview_html?: string;
}

export interface CreateProductComponentPayload {
  component_id?: string;
  name: string;
  purpose?: string;
  states?: string[];
  recipe_id?: string;
  used_by_screens?: string[];
  props_ts?: string;
  a11y_rules?: string[];
  visual_crop_url?: string;
  region_bindings?: string[];
  code_snippet?: string;
  preview_html?: string;
  expected_rev?: number;
}

export type PatchProductComponentPayload = Partial<Omit<ComponentSpec, 'component_id'>> & {
  expected_rev?: number;
};

export interface ScreenRegionOverlay {
  region_id: string;
  label?: string;
  bbox: [number, number, number, number];
  role?: string;
  notes?: string;
}

export interface ScreenNode {
  screen_id: string;
  title: string;
  route: string;
  role: ScreenRole;
  x: number;
  y: number;
  summary: string;
  user_goal: string;
  spec_md?: string;
  status?: LifecycleStatus;
  rev?: number;
  content_hash?: string;
  ux_scene_id: string;
  platforms: string[];
  states: string[];
  key_blocks: string[];
  wireframe: WireframeBlock[];
  wireframe_authored?: boolean;
  wireframe_blocks: WireframeBlock[];
  prototype_html?: string;
  has_prototype?: boolean;
  live_path: string;
  live_url?: string;
  bound_assets: ResourceRef[];
  bound_components: ResourceRef[];
  required_assets?: string[];
  implements_features?: string[];
  touches_entities?: string[];
  regions?: ScreenRegionOverlay[];
  effective_components?: ComponentSpec[];
  slots: WorkspaceSlot[];
  screen_audit?: {
    audited?: boolean;
    coverage_gaps?: string[];
    stale?: boolean;
    stale_reason?: string;
    probe_file?: string;
    target?: string;
    generated_at?: string;
    prototype_sha256?: string;
    visual_diffs: WalkthroughVisualDiffItem[];
    hard_defects: number;
    advisory_count: number;
    findings?: ScreenAuditFinding[];
  };
  representation_flags?: {
    spec: boolean;
    wireframe: boolean;
    visual_comp: boolean;
    live: boolean;
    audit: boolean;
  };
}

export interface ProductProjectSummary {
  id: string;
  title: string;
  tagline: string;
  visual_group: string;
  live_base_url: string;
  screens_count: number;
  edges_count: number;
  moodboard_count: number;
  updated_at: string;
}

export interface ProductProjectListResponse {
  total: number;
  products: ProductProjectSummary[];
}

export interface ProductCollabState {
  threads: CollabThread[];
  decisions: DesignDecision[];
  proposals: AgentProposal[];
}

export type IterationStatus = 'planned' | 'active' | 'shipped' | 'archived';

export interface Iteration {
  iteration_id: string;
  title: string;
  status: IterationStatus;
  goal_md: string;
  scope_notes_md: string;
  rev?: number;
  created_at?: string;
  updated_at?: string;
}

export type FeedbackSource =
  | 'human-review'
  | 'user-interview'
  | 'ux-probe'
  | 'visual-diff'
  | 'analytics'
  | 'agent';
export type FeedbackSeverity = 'p0' | 'p1' | 'p2' | 'insight';
export type FeedbackStatus =
  | 'new'
  | 'triaged'
  | 'exploring'
  | 'planned'
  | 'resolved'
  | 'verified'
  | 'wontfix';

export interface FeedbackItem {
  feedback_id: string;
  title: string;
  body_md: string;
  source: FeedbackSource | string;
  severity: FeedbackSeverity;
  status: FeedbackStatus;
  target_ref: string;
  iteration_id: string;
  evidence_refs: ResourceRef[];
  promoted_to: string[];
  rev?: number;
  created_at?: string;
  updated_at?: string;
}

export type ExplorationTopicStatus = 'exploring' | 'decided' | 'parked';
export type FeatureScope = 'mvp' | 'v2' | 'later' | 'out';
export type FeaturePriority = 'p0' | 'p1' | 'p2';

export interface ExplorationOption {
  option_id: string;
  title: string;
  summary: string;
  pros: string[];
  cons: string[];
  rationale_md: string;
  attachments: ResourceRef[];
}

export interface ExplorationTopic {
  topic_id: string;
  title: string;
  problem_md: string;
  status: ExplorationTopicStatus;
  iteration_id: string;
  source_feedback_ids: string[];
  options: ExplorationOption[];
  chosen_option_id: string;
  decision_id: string;
  affected_refs?: string[];
  rev?: number;
  updated_at?: string;
}

export interface FeatureSpec {
  feature_id: string;
  title: string;
  category: string;
  scope: FeatureScope;
  priority: FeaturePriority;
  status: LifecycleStatus;
  iteration_id: string;
  summary: string;
  description_md: string;
  persona_ids: string[];
  topic_id: string;
  source_feedback_ids: string[];
  acceptance_criteria: string[];
  rev?: number;
  content_hash?: string;
}

export interface FeatureSpace {
  overview_md: string;
  topics: ExplorationTopic[];
  features: FeatureSpec[];
}

export type EntityRelationKind = '1:1' | '1:N' | 'N:M' | 'owns' | 'references';
export type BusinessRuleSeverity = 'must' | 'should';

export interface EntityAttribute {
  name: string;
  type: string;
  required: boolean;
  note: string;
}

export interface EntityRelation {
  target_entity: string;
  kind: EntityRelationKind | string;
  label: string;
}

export interface StateTransition {
  from_state: string;
  to_state: string;
  trigger: string;
  guard: string;
}

export interface EntityStateMachine {
  initial: string;
  states: string[];
  transitions: StateTransition[];
}

export interface DomainCommandContract {
  name: string;
  method?: string;
  endpoint?: string;
  summary?: string;
}

export interface DomainEntity {
  entity_id: string;
  name: string;
  summary: string;
  notes_md: string;
  attributes: EntityAttribute[];
  invariants: string[];
  relations: EntityRelation[];
  state_machine: EntityStateMachine | null;
  commands?: DomainCommandContract[];
  rev?: number;
}

export interface BusinessRule {
  rule_id: string;
  title: string;
  scope: string;
  severity: BusinessRuleSeverity;
  rule_md: string;
  linked_refs: string[];
}

export interface JourneyStep {
  screen_id: string;
  action: string;
  outcome: string;
  edge_case: string;
}

export interface UserJourney {
  journey_id: string;
  title: string;
  persona_id: string;
  goal: string;
  narrative_md: string;
  linked_feature_ids: string[];
  steps: JourneyStep[];
}

export interface DomainArchitecture {
  overview_md: string;
  entities: DomainEntity[];
  rules: BusinessRule[];
  journeys: UserJourney[];
}

export interface LintIssue {
  rule_id: string;
  severity: 'error' | 'warning';
  target_ref: string;
  message: string;
  hint: string;
}

export interface ProductLintReport {
  valid: boolean;
  score: number;
  error_count: number;
  warning_count: number;
  issues: LintIssue[];
}

export interface ImpactNode {
  ref: string;
  label: string;
  relation: string;
}

export interface ImpactAnalysis {
  ref: string;
  kind: string;
  exists: boolean;
  upstream: ImpactNode[];
  downstream: ImpactNode[];
  summary: string;
}

export interface DesignLink {
  from_ref: string;
  to_ref: string;
  relation: string;
  label?: string;
}

export interface ChangeSetOp {
  op: string;
  [k: string]: unknown;
}

export type VerifyGateStatus = 'ready' | 'needs_attention' | 'blocked';

export interface VerifyFinding {
  layer: 'structural' | 'visual' | 'runtime' | string;
  code: string;
  target_ref: string;
  message: string;
}

export interface ProductVerifyReport {
  project_id: string;
  rev: number;
  passed: boolean;
  gate_status: VerifyGateStatus;
  structural: {
    valid: boolean;
    score: number;
    error_count: number;
    warning_count: number;
  };
  visual: {
    total_slots: number;
    adopted_slots: number;
    stale_slots: number;
    missing_slots: number;
    readiness_pct: number;
  };
  runtime: {
    total_screens: number;
    audited_screens: number;
    hard_defect_count: number;
    advisory_count: number;
    live_base_url: string;
    probe_required_screens?: number;
    missing_screens?: string[];
    stale_screens?: string[];
    incomplete_screens?: string[];
  };
  evidence?: {
    required_screens: string[];
    audited_screens: number;
    missing_screens: string[];
    stale_screens: string[];
    incomplete_screens: string[];
    complete: boolean;
  };
  blockers: VerifyFinding[];
  warnings: VerifyFinding[];
}

export interface FocusedContextPayload {
  project_id?: string;
  rev?: number;
  focus?: string;
  active_iteration?: {
    iteration_id: string;
    title: string;
    status: string;
    goal_md: string;
  } | null;
  locked_decisions?: Array<{
    decision_id: string;
    title: string;
    rationale_md: string;
    affected_refs: string[];
  }>;
  lint?: {
    valid: boolean;
    score: number;
    error_count: number;
    warning_count: number;
  };
  blockers?: Array<{
    source: string;
    code: string;
    target_ref: string;
    message: string;
  }>;
  top_actions?: Array<{
    id: string;
    priority: string;
    stage: string;
    title: string;
    owner: string;
    cli_command?: string;
  }>;
  focus_data?: Record<string, unknown>;
  links?: DesignLink[];
  [k: string]: unknown;
}

export interface ProductProjectSnapshot {
  id: string;
  title: string;
  tagline: string;
  visual_group: string;
  live_base_url: string;
  ux_scene_graph_path: string;
  rev?: number;
  active_iteration_id?: string;
  iterations?: Iteration[];
  feedbacks?: FeedbackItem[];
  feature_space?: FeatureSpace;
  architecture?: DomainArchitecture;
  links?: DesignLink[];
  lint?: ProductLintReport;
  concept: ConceptSpace;
  entities?: PrdEntity[];
  journeys?: PrdJourney[];
  baseline_regions?: BaselineRegionBinding[];
  flow: {
    nodes: ScreenNode[];
    edges: FlowEdge[];
  };
  components: ComponentSpec[];
  design_system: DesignSystemSpec | null;
  assets: WorkspaceAssetItem[];
  recipes: CodeRecipe[];
  audit_summary: WalkthroughProjectSummary | null;
  collab?: ProductCollabState;
  stage_progress: {
    concept: boolean;
    explore?: boolean;
    features?: boolean;
    architecture?: boolean;
    flow: boolean;
    system: boolean;
    verify: boolean;
  };
  stats: {
    screens_count: number;
    edges_count: number;
    moodboard_count: number;
    adopted_slots: number;
    total_slots: number;
    assets_count: number;
  };
  next_actions: Array<NextAction | string>;
  updated_at: string;
}

export interface ResourceCatalogItem {
  provider: string;
  kind: string;
  resource_id: string;
  title: string;
  subtitle: string;
  url: string;
  image_url: string;
  tags: string[];
  note: string;
}

export interface ResourceCatalogResponse {
  total: number;
  items: ResourceCatalogItem[];
}

export interface FlowPatchPayload {
  nodes?: Array<Partial<ScreenNode>>;
  edges?: FlowEdge[];
  node_positions?: Record<string, { x: number; y: number }>;
  add_node?: Partial<ScreenNode> & { title: string };
  remove_node_id?: string;
  add_edge?: Partial<FlowEdge> & { from_screen: string; to_screen: string };
  remove_edge_id?: string;
  expected_rev?: number;
}

export interface ScreenNodePatchPayload {
  title?: string;
  route?: string;
  role?: ScreenRole;
  summary?: string;
  user_goal?: string;
  spec_md?: string;
  status?: LifecycleStatus;
  live_path?: string;
  states?: string[];
  key_blocks?: string[];
  wireframe?: WireframeBlock[];
  prototype_html?: string;
  bound_assets?: ResourceRef[];
  bound_components?: ResourceRef[];
  implements_features?: string[];
  touches_entities?: string[];
  expected_rev?: number;
}

export interface CreateIterationPayload {
  iteration_id?: string;
  title: string;
  status?: IterationStatus;
  goal_md?: string;
  scope_notes_md?: string;
  set_active?: boolean;
  expected_rev?: number;
}

export interface UpdateIterationPayload {
  title?: string;
  status?: IterationStatus;
  goal_md?: string;
  scope_notes_md?: string;
  set_active?: boolean;
  expected_rev?: number;
}

export interface CreateFeedbackPayload {
  feedback_id?: string;
  title: string;
  body_md?: string;
  source?: FeedbackSource | string;
  severity?: FeedbackSeverity;
  status?: FeedbackStatus;
  target_ref?: string;
  iteration_id?: string;
  evidence_refs?: ResourceRef[];
  expected_rev?: number;
}

export interface UpdateFeedbackPayload {
  title?: string;
  body_md?: string;
  source?: FeedbackSource | string;
  severity?: FeedbackSeverity;
  status?: FeedbackStatus;
  target_ref?: string;
  iteration_id?: string;
  evidence_refs?: ResourceRef[];
  expected_rev?: number;
}

export interface PromoteFeedbackPayload {
  target: 'topic' | 'feature';
  title?: string;
  scope?: FeatureScope;
  iteration_id?: string;
  expected_rev?: number;
}

export interface PromoteFeedbackResponse {
  product: ProductProjectSnapshot;
  created_ref: string;
}

export interface CreateExplorationPayload {
  topic_id?: string;
  title: string;
  problem_md?: string;
  status?: ExplorationTopicStatus;
  iteration_id?: string;
  source_feedback_ids?: string[];
  options?: Array<Partial<ExplorationOption> & { title: string }>;
  expected_rev?: number;
}

export interface UpdateExplorationPayload {
  title?: string;
  problem_md?: string;
  status?: ExplorationTopicStatus;
  iteration_id?: string;
  source_feedback_ids?: string[];
  options?: ExplorationOption[];
  chosen_option_id?: string;
  expected_rev?: number;
}

export interface DecideExplorationPayload {
  option_id: string;
  rationale_md?: string;
  actor_name?: string;
  promote_to_screen_id?: string;
  expected_rev?: number;
}

export interface DecideExplorationResponse {
  product: ProductProjectSnapshot;
  decision: DesignDecision;
}

export interface CreateFeaturePayload {
  feature_id?: string;
  title: string;
  category?: string;
  scope?: FeatureScope;
  priority?: FeaturePriority;
  status?: LifecycleStatus;
  iteration_id?: string;
  summary?: string;
  description_md?: string;
  persona_ids?: string[];
  topic_id?: string;
  source_feedback_ids?: string[];
  acceptance_criteria?: string[];
  expected_rev?: number;
}

export interface UpdateFeaturePayload {
  title?: string;
  category?: string;
  scope?: FeatureScope;
  priority?: FeaturePriority;
  status?: LifecycleStatus;
  iteration_id?: string;
  summary?: string;
  description_md?: string;
  persona_ids?: string[];
  topic_id?: string;
  source_feedback_ids?: string[];
  acceptance_criteria?: string[];
  expected_rev?: number;
}

export interface CreateEntityPayload {
  entity_id?: string;
  name: string;
  summary?: string;
  notes_md?: string;
  attributes?: EntityAttribute[];
  invariants?: string[];
  relations?: EntityRelation[];
  state_machine?: EntityStateMachine | null;
  expected_rev?: number;
}

export interface UpdateEntityPayload {
  name?: string;
  summary?: string;
  notes_md?: string;
  attributes?: EntityAttribute[];
  invariants?: string[];
  relations?: EntityRelation[];
  state_machine?: EntityStateMachine | null;
  expected_rev?: number;
}

export interface UpdateArchitecturePayload {
  overview_md?: string;
  entities?: DomainEntity[];
  rules?: BusinessRule[];
  journeys?: UserJourney[];
  expected_rev?: number;
}

export interface CreateProductThreadPayload {
  target_ref: string;
  kind?: CollabThreadKind;
  title: string;
  body_md?: string;
  author?: ActorRef;
  expected_rev?: number;
}

export interface ReplyProductThreadPayload {
  body_md: string;
  author?: ActorRef;
  expected_rev?: number;
}

export interface ToggleProductThreadPayload {
  status: CollabThreadStatus;
  expected_rev?: number;
}

export interface CreateProductDecisionPayload {
  title: string;
  status?: DesignDecisionStatus;
  rationale_md: string;
  affected_refs?: string[];
  created_by?: ActorRef;
  expected_rev?: number;
}

export interface CreateProductProposalPayload {
  title: string;
  rationale_md: string;
  target_stage: AgentProposalStage;
  patch_type: AgentProposalPatchType;
  patch_payload: Record<string, unknown>;
  author?: ActorRef;
  expected_rev?: number;
}
