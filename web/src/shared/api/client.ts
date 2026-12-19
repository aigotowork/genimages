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

export function thumbUrl(runId: string, relPath: string, width = 480, ver = '', cacheBust?: number): string {
  return `/thumb/${encodeURIComponent(runId)}/${encodePath(relPath)}?w=${width}&v=${encodeURIComponent(verTag(ver, cacheBust))}`;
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

export async function copyToClipboard(text: string, okMsg = '已复制'): Promise<void> {
  const showToast = useToastStore.getState().showToast;
  try {
    await navigator.clipboard.writeText(text);
    showToast(okMsg);
  } catch {
    showToast(text);
  }
}
