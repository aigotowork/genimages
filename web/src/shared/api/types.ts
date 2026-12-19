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

export interface ArtifactRecord extends ArtifactSummary {
  source_raw?: string;
  frame_index?: number;
  starred?: boolean;
  disabled?: boolean;
  notes?: string;
  abs_path?: string;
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
}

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
  ref_nodes?: Array<{
    node_id: string;
    run_id: string;
    artifact_id?: string;
    path?: string;
  }>;
  options?: Record<string, unknown>;
}
