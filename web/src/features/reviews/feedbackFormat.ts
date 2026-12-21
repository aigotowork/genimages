import type { ArtifactReview, PinnedComment, ReviewScores } from '@/shared/api/types';

export interface ReasonOption {
  slug: string;
  label: string;
  sentiment: 'negative' | 'positive';
}

export const DEFAULT_REASON_OPTIONS: readonly ReasonOption[] = [
  { slug: 'layout-drift', label: '布局漂移', sentiment: 'negative' },
  { slug: 'marketing-hero-leak', label: '营销首屏泄露', sentiment: 'negative' },
  { slug: 'text-garble', label: '文字乱码', sentiment: 'negative' },
  { slug: 'low-contrast', label: '对比度不足', sentiment: 'negative' },
  { slug: 'off-brand-style', label: '风格偏离', sentiment: 'negative' },
  { slug: 'cluttered-hierarchy', label: '层级拥挤', sentiment: 'negative' },
  { slug: 'weak-creativity', label: '创意平庸', sentiment: 'negative' },
  { slug: 'great-composition', label: '构图出色', sentiment: 'positive' },
  { slug: 'great-palette', label: '配色高级', sentiment: 'positive' },
  { slug: 'shippable-primitive', label: '可直接复用', sentiment: 'positive' },
] as const;

export function normalizeReasonSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-zA-Z0-9\u4e00-\u9fff_-]+/g, '-')
    .replace(/^[-_]+|[-_]+$/g, '')
    .slice(0, 48);
}

export function clampUnit(value: number): number {
  const safe = Number.isFinite(value) ? value : 0;
  return Math.round(Math.min(1, Math.max(0, safe)) * 1000) / 1000;
}

export function formatPinLocation(
  comment: Pick<PinnedComment, 'bbox' | 'point'>,
  width = 0,
  height = 0,
): string {
  const hasDims = width > 0 && height > 0;
  if (comment.bbox && comment.bbox.length === 4) {
    const [x, y, w, h] = comment.bbox;
    const norm = `bbox=[${x.toFixed(3)}, ${y.toFixed(3)}, ${w.toFixed(3)}, ${h.toFixed(3)}]`;
    if (hasDims) {
      const px = Math.round(x * width);
      const py = Math.round(y * height);
      const pw = Math.round(w * width);
      const ph = Math.round(h * height);
      return `${norm} (px: ${px},${py} ${pw}×${ph})`;
    }
    return norm;
  }
  if (comment.point && comment.point.length === 2) {
    const [x, y] = comment.point;
    const norm = `point=(${x.toFixed(3)}, ${y.toFixed(3)})`;
    if (hasDims) {
      const px = Math.round(x * width);
      const py = Math.round(y * height);
      return `${norm} (px: ${px},${py})`;
    }
    return norm;
  }
  return 'whole-image';
}

export interface LocalAgentMarkdownInput {
  runId: string;
  title?: string;
  group?: string;
  artifactId?: string;
  artifactLabel?: string;
  absPath?: string;
  width?: number;
  height?: number;
  review?: ArtifactReview | null;
  annotationSummary?: string;
  workspaceDir?: string;
}

const SUBSCORE_KEYS: Array<keyof ReviewScores> = ['aesthetics', 'creativity', 'usability', 'fidelity'];

export function buildLocalAgentMarkdown(input: LocalAgentMarkdownInput): string {
  const {
    runId,
    title = '',
    group = '',
    artifactId = '',
    artifactLabel = '',
    absPath = '',
    width = 0,
    height = 0,
    review,
    annotationSummary = '',
    workspaceDir = 'output',
  } = input;

  const heading = artifactLabel || title || runId;
  const lines: string[] = [`### Agent Feedback — ${heading}`];

  const metaParts: string[] = [`\`run_id\`: \`${runId}\``];
  if (artifactId) metaParts.push(`\`artifact_id\`: \`${artifactId}\``);
  if (group) metaParts.push(`\`group\`: \`${group}\``);
  if (review?.world_id) metaParts.push(`\`world_id\`: \`${review.world_id}\``);
  lines.push(`- ${metaParts.join(' | ')}`);

  if (absPath) {
    const dimStr = width > 0 && height > 0 ? ` (${width}×${height})` : '';
    lines.push(`- \`image_path\`: \`${absPath}\`${dimStr}`);
  }

  const decision = review?.decision || 'unreviewed';
  const verdictParts: string[] = [`**Decision**: \`${decision}\``];
  if (review?.score != null) {
    verdictParts.push(`**Score**: \`${review.score}/5\``);
  }
  const subParts: string[] = [];
  if (review?.dimensions) {
    for (const k of SUBSCORE_KEYS) {
      const val = review.dimensions[k];
      if (val != null) subParts.push(`${k}=${val}/5`);
    }
  }
  if (subParts.length > 0) {
    verdictParts.push(`**Sub-scores**: ${subParts.join(', ')}`);
  }
  lines.push(`- ${verdictParts.join(' | ')}`);

  if (review?.reason_tags && review.reason_tags.length > 0) {
    lines.push(`- **Reasons**: ${review.reason_tags.map((t) => `\`${t}\``).join(', ')}`);
  }
  if (review?.summary?.trim()) {
    lines.push(`- **Verdict / Direction**: ${review.summary.trim()}`);
  }

  const comments = review?.comments ?? [];
  if (comments.length > 0) {
    lines.push('\n#### Pinned Comments');
    comments.forEach((c, idx) => {
      const status = c.resolved ? '[resolved] ' : '';
      const sev = c.severity || 'issue';
      const loc = c.location_text || formatPinLocation(c, width, height);
      lines.push(`${idx + 1}. ${status}[${sev}] \`${loc}\` — ${c.text}`);
    });
  }

  if (annotationSummary.trim()) {
    lines.push(`\n- **Observed Visual**: ${annotationSummary.trim()}`);
  }

  const suggested: string[] = [];
  if (absPath) {
    suggested.push(`# 1. Inspect image directly: read('${absPath}')`);
  }
  if (decision === 'revise' && group) {
    suggested.push(
      `genimages gen --mode app-proto --group ${group} --ref '${absPath || runId}' --image-size 4K --dir ${workspaceDir}`,
    );
  } else if (decision === 'reject' && group) {
    suggested.push(
      `genimages design explore --group ${group} --no-refs --image-size 4K --dir ${workspaceDir}`,
    );
  } else if (decision === 'adopt' && group && artifactId) {
    suggested.push(
      `genimages contract add --group ${group} --id <binding-id> --role baseline --run-id ${runId} --artifact-id ${artifactId} --dir ${workspaceDir}`,
    );
  }
  if (suggested.length > 0) {
    lines.push('\n#### Next Step', '```bash', ...suggested, '```');
  }

  return `${lines.join('\n')}\n`;
}
