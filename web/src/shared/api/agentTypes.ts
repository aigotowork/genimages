export type AgentTaskKind =
  | 'shape-product'
  | 'design-slice'
  | 'explore-visuals'
  | 'generate-assets'
  | 'craft-prototype'
  | 'craft-component'
  | 'review-audit';

export type AgentRunStatus = 'queued' | 'running' | 'completed' | 'failed' | 'interrupted' | string;

export interface OpenCodeStatus {
  connected: boolean;
  version?: string;
  url?: string;
  directory?: string;
  error?: string;
}

export interface OpenCodeAgentInfo {
  id: string;
  name: string;
  description: string;
  mode?: string;
  color?: string;
  is_project_agent: boolean;
}

export interface AgentToolCall {
  name: string;
  status?: string;
  title?: string;
}

export interface AgentRunMessage {
  id: string;
  role: 'user' | 'assistant' | 'system' | string;
  text: string;
  tools?: Array<AgentToolCall | string>;
  created_at?: string;
}

export interface AgentRunRecord {
  run_id: string;
  opencode_session_id: string;
  agent_id: string;
  task_kind: AgentTaskKind | string;
  product_id: string;
  screen_id?: string;
  brief_id?: string;
  title: string;
  status: AgentRunStatus;
  prompt_preview: string;
  latest_reply: string;
  error?: string;
  created_at: string;
  updated_at: string;
  messages?: AgentRunMessage[];
}

export interface AssetProvenance {
  source_reference_ids?: string[];
  source_brief_id?: string;
  agent_run_id?: string;
  opencode_session_id?: string;
  gen_run_id?: string;
  artifact_id?: string;
  notes?: string;
}

export type AssetBriefKind =
  | 'exploration'
  | 'comp'
  | 'texture'
  | 'icons'
  | 'prototype'
  | 'component'
  | string;

export type AssetBriefStatus = 'open' | 'in_progress' | 'ready' | 'adopted' | 'archived' | string;

export interface AssetBrief {
  brief_id: string;
  product_id: string;
  screen_id?: string;
  topic_id?: string;
  kind: AssetBriefKind;
  title: string;
  prompt: string;
  status: AssetBriefStatus;
  target_platform?: string;
  source_refs: string[];
  provenance?: AssetProvenance;
  created_at: string;
  updated_at: string;
}

export interface ReferenceUploadPayload {
  image_base64: string;
  filename?: string;
  title?: string;
  group?: string;
  pattern_type?: string;
  notes?: string;
  tags?: string[];
  pin_to_product_id?: string;
  pin_to_screen_id?: string;
}

export interface DispatchAgentPayload {
  agent_id?: string;
  task_kind: AgentTaskKind;
  product_id: string;
  screen_id?: string;
  brief_id?: string;
  note?: string;
  title?: string;
}

export interface ReplyAgentRunPayload {
  text: string;
}

export interface CreateProductBriefPayload {
  screen_id?: string;
  topic_id?: string;
  kind: AssetBriefKind;
  title: string;
  prompt: string;
  status?: AssetBriefStatus;
  target_platform?: string;
  source_refs?: string[];
  provenance?: AssetProvenance;
}

export interface PatchProductBriefPayload {
  screen_id?: string;
  topic_id?: string;
  kind?: AssetBriefKind;
  title?: string;
  prompt?: string;
  status?: AssetBriefStatus;
  target_platform?: string;
  source_refs?: string[];
  provenance?: AssetProvenance;
}
