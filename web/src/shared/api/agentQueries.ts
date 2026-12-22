import type {
  AgentRunRecord,
  AssetBrief,
  CreateProductBriefPayload,
  DispatchAgentPayload,
  OpenCodeAgentInfo,
  OpenCodeStatus,
  PatchProductBriefPayload,
  ReferenceUploadPayload,
  ReplyAgentRunPayload,
} from '@/shared/api/agentTypes';
import { apiFetch } from '@/shared/api/client';
import type { ExternalReference } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

export const agentQueryKeys = {
  status: ['agent', 'status'] as const,
  agents: ['agent', 'agents'] as const,
  runs: (productId?: string, screenId?: string) =>
    ['agent', 'runs', productId ?? '', screenId ?? ''] as const,
  runDetail: (runId: string) => ['agent', 'run', runId] as const,
  productBriefs: (productId: string) => ['product', productId, 'briefs'] as const,
};

export function getBuildPackDownloadUrl(productId: string, sliceId?: string): string {
  return `/api/products/${encodeURIComponent(productId)}/export/build-pack.zip${sliceId ? `?slice=${encodeURIComponent(sliceId)}` : ''}`;
}

function unwrapRun(res: AgentRunRecord | { run: AgentRunRecord }): AgentRunRecord {
  return 'run' in res ? res.run : res;
}

export function useAgentStatusQuery() {
  return useQuery<OpenCodeStatus>({
    queryKey: agentQueryKeys.status,
    queryFn: () => apiFetch<OpenCodeStatus>('/api/agent/status'),
    staleTime: 10_000,
    retry: false,
  });
}

export function useOpenCodeAgentsQuery() {
  return useQuery<OpenCodeAgentInfo[]>({
    queryKey: agentQueryKeys.agents,
    queryFn: async () => {
      const res = await apiFetch<OpenCodeAgentInfo[] | { agents: OpenCodeAgentInfo[] }>('/api/agent/agents');
      return Array.isArray(res) ? res : (res.agents ?? []);
    },
    staleTime: 30_000,
    retry: false,
  });
}

export function useAgentRunsQuery(productId?: string, screenId?: string) {
  return useQuery<AgentRunRecord[]>({
    queryKey: agentQueryKeys.runs(productId, screenId),
    queryFn: async () => {
      const params = new URLSearchParams();
      if (productId) params.set('product_id', productId);
      if (screenId) params.set('screen_id', screenId);
      const qs = params.toString() ? `?${params.toString()}` : '';
      const res = await apiFetch<AgentRunRecord[] | { runs: AgentRunRecord[] }>(`/api/agent/runs${qs}`);
      return Array.isArray(res) ? res : (res.runs ?? []);
    },
    refetchInterval: (query) => {
      const rows = query.state.data;
      if (rows?.some((r) => r.status === 'running' || r.status === 'queued')) {
        return 4_000;
      }
      return false;
    },
  });
}

export function useAgentRunDetailQuery(runId?: string | null) {
  return useQuery<AgentRunRecord>({
    queryKey: agentQueryKeys.runDetail(runId ?? ''),
    enabled: Boolean(runId),
    queryFn: async () => {
      const res = await apiFetch<AgentRunRecord | { run: AgentRunRecord }>(
        `/api/agent/runs/${encodeURIComponent(runId ?? '')}`,
      );
      return unwrapRun(res);
    },
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (status === 'running' || status === 'queued') {
        return 2_500;
      }
      return false;
    },
  });
}

export function useDispatchAgentMutation() {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: async (payload: DispatchAgentPayload): Promise<AgentRunRecord> => {
      const res = await apiFetch<AgentRunRecord | { run: AgentRunRecord }>('/api/agent/dispatch', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      return unwrapRun(res);
    },
    onSuccess: (run) => {
      void qc.invalidateQueries({ queryKey: ['agent', 'runs'] });
      qc.setQueryData(agentQueryKeys.runDetail(run.run_id), run);
      showToast(`已派发 ${run.agent_id}（${run.title || run.task_kind}）`);
    },
    onError: (err: Error) => {
      showToast(`派发失败：${err.message}`);
    },
  });
}

export function useReplyAgentRunMutation() {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: async ({
      runId,
      payload,
    }: {
      runId: string;
      payload: ReplyAgentRunPayload;
    }): Promise<AgentRunRecord> => {
      const res = await apiFetch<AgentRunRecord | { run: AgentRunRecord }>(
        `/api/agent/runs/${encodeURIComponent(runId)}/reply`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      return unwrapRun(res);
    },
    onSuccess: (run) => {
      qc.setQueryData(agentQueryKeys.runDetail(run.run_id), run);
      void qc.invalidateQueries({ queryKey: ['agent', 'runs'] });
      showToast('已发送追问指令');
    },
    onError: (err: Error) => {
      showToast(`发送失败：${err.message}`);
    },
  });
}

export function useInterruptAgentRunMutation() {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: async (runId: string): Promise<AgentRunRecord> => {
      const res = await apiFetch<AgentRunRecord | { run: AgentRunRecord }>(
        `/api/agent/runs/${encodeURIComponent(runId)}/interrupt`,
        {
          method: 'POST',
        },
      );
      return unwrapRun(res);
    },
    onSuccess: (run) => {
      qc.setQueryData(agentQueryKeys.runDetail(run.run_id), run);
      void qc.invalidateQueries({ queryKey: ['agent', 'runs'] });
      showToast('已发送中断指令');
    },
    onError: (err: Error) => {
      showToast(`中断失败：${err.message}`);
    },
  });
}

export function useProductBriefsQuery(productId?: string) {
  return useQuery<AssetBrief[]>({
    queryKey: agentQueryKeys.productBriefs(productId ?? ''),
    enabled: Boolean(productId),
    queryFn: async () => {
      const res = await apiFetch<AssetBrief[] | { briefs: AssetBrief[] }>(
        `/api/products/${encodeURIComponent(productId ?? '')}/briefs`,
      );
      return Array.isArray(res) ? res : (res.briefs ?? []);
    },
  });
}

export function useCreateProductBriefMutation() {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: async ({
      productId,
      payload,
    }: {
      productId: string;
      payload: CreateProductBriefPayload;
    }): Promise<AssetBrief> => {
      const res = await apiFetch<AssetBrief | { brief: AssetBrief }>(
        `/api/products/${encodeURIComponent(productId)}/briefs`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      return 'brief' in res ? res.brief : res;
    },
    onSuccess: (_brief, vars) => {
      void qc.invalidateQueries({ queryKey: agentQueryKeys.productBriefs(vars.productId) });
      showToast('已创建资产需求单');
    },
    onError: (err: Error) => {
      showToast(`创建需求单失败：${err.message}`);
    },
  });
}

export function usePatchProductBriefMutation() {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: async ({
      productId,
      briefId,
      payload,
    }: {
      productId: string;
      briefId: string;
      payload: PatchProductBriefPayload;
    }): Promise<AssetBrief> => {
      const res = await apiFetch<AssetBrief | { brief: AssetBrief }>(
        `/api/products/${encodeURIComponent(productId)}/briefs/${encodeURIComponent(briefId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      );
      return 'brief' in res ? res.brief : res;
    },
    onSuccess: (_brief, vars) => {
      void qc.invalidateQueries({ queryKey: agentQueryKeys.productBriefs(vars.productId) });
      showToast('已更新资产需求单');
    },
    onError: (err: Error) => {
      showToast(`更新需求单失败：${err.message}`);
    },
  });
}

export function useDeleteProductBriefMutation() {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: async ({
      productId,
      briefId,
    }: {
      productId: string;
      briefId: string;
    }): Promise<{ deleted: string }> => {
      return apiFetch<{ deleted: string }>(
        `/api/products/${encodeURIComponent(productId)}/briefs/${encodeURIComponent(briefId)}`,
        { method: 'DELETE' },
      );
    },
    onSuccess: (_res, vars) => {
      void qc.invalidateQueries({ queryKey: agentQueryKeys.productBriefs(vars.productId) });
      showToast('已删除资产需求单');
    },
    onError: (err: Error) => {
      showToast(`删除需求单失败：${err.message}`);
    },
  });
}

export function useUploadReferenceMutation() {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  return useMutation({
    mutationFn: async (payload: ReferenceUploadPayload): Promise<ExternalReference> => {
      const res = await apiFetch<ExternalReference | { reference: ExternalReference }>(
        '/api/references/upload',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      return 'reference' in res ? res.reference : res;
    },
    onSuccess: (_ref, vars) => {
      void qc.invalidateQueries({ queryKey: ['references'] });
      if (vars.pin_to_product_id) {
        void qc.invalidateQueries({ queryKey: ['product', vars.pin_to_product_id] });
        void qc.invalidateQueries({ queryKey: ['product-project', vars.pin_to_product_id] });
      }
      showToast(vars.pin_to_screen_id ? '已上传灵感并钉到当前切片' : '已上传灵感素材');
    },
    onError: (err: Error) => {
      showToast(`上传灵感失败：${err.message}`);
    },
  });
}
