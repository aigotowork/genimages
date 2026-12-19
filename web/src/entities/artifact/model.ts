import { fileUrl, thumbUrl } from '@/shared/api/client';
import type {
  ArtifactRecord,
  MediaStreamItem,
  ReviewStatus,
  RunCardSummary,
  RunManifestDetail,
  ViewerSlide,
} from '@/shared/api/types';

export const MODE_LABEL: Record<string, string> = {
  'app-proto': 'App 原型',
  'spirits-assets': '精灵素材',
  'spirits-gif': 'GIF 动效',
  standard: '标准生图',
};

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  approved: '已通过',
  rejected: '已驳回',
  pending: '待审阅',
};

export function isTransparentMode(mode?: string, kind?: string): boolean {
  return (
    mode === 'spirits-assets' ||
    mode === 'spirits-gif' ||
    kind === 'sprite_asset' ||
    kind === 'gif_frame' ||
    kind === 'animation_gif' ||
    kind === 'animation_webp'
  );
}

export function artifactSummary(run: RunCardSummary): string {
  const c = run.artifact_counts || {};
  if (run.mode === 'app-proto') {
    const parts: string[] = [];
    if (c.proto_frame) parts.push(`${c.proto_frame} Frames`);
    if (c.design_system) parts.push('Design System');
    return parts.join(' · ') || `${run.artifact_count || 0} 文件`;
  }
  if (run.mode === 'spirits-assets') return `${c.sprite_asset || 0} 精灵素材`;
  if (run.mode === 'spirits-gif') {
    const d = (run.mode_config?.delay as string) || `${(run.mode_config?.delay_ms as number) || 50}ms`;
    return `${c.gif_frame || 0} 帧 · ${d}`;
  }
  return `${c.raw || run.artifact_count || 0} 张图片`;
}

export function toViewerSlideFromArtifact(
  run: Pick<RunManifestDetail, 'run_id' | 'title' | 'mode' | 'run_dir' | 'version'>,
  art: ArtifactRecord,
  cacheBust?: number,
): ViewerSlide {
  const ver = run.version || '';
  const isAnim = art.kind === 'animation_webp' || art.kind === 'animation_gif';
  const src = fileUrl(run.run_id, art.path, ver, cacheBust);
  return {
    src,
    thumbSrc: isAnim ? src : thumbUrl(run.run_id, art.path, 220, ver, cacheBust),
    title: art.label || art.id,
    runId: run.run_id,
    runTitle: run.title,
    mode: run.mode,
    artifactId: art.id,
    absPath: run.run_dir ? `${run.run_dir}/${art.path}` : art.abs_path || '',
    width: art.width,
    height: art.height,
    reviewStatus: art.review_status || 'pending',
    isTransparent: isTransparentMode(run.mode, art.kind),
    kind: art.kind,
  };
}

export function toViewerSlideFromMedia(it: MediaStreamItem, cacheBust?: number): ViewerSlide {
  const isAnim = it.kind === 'animation_webp' || it.kind === 'animation_gif';
  const src = fileUrl(it.run_id, it.path, it.version || '', cacheBust);
  return {
    src,
    thumbSrc: isAnim ? src : thumbUrl(it.run_id, it.path, 220, it.version || '', cacheBust),
    title: it.label || it.artifact_id,
    runId: it.run_id,
    runTitle: it.run_title,
    mode: it.mode,
    artifactId: it.artifact_id,
    absPath: it.abs_path,
    width: it.width,
    height: it.height,
    reviewStatus: it.review_status || 'pending',
    isTransparent: isTransparentMode(it.mode, it.kind),
    kind: it.kind,
  };
}
