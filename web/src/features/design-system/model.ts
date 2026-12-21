import type {
  BuildPath,
  ColorStrategy,
  ConceptWorld,
  CreativeRegister,
  DesignSystemSpec,
  PlatformType,
  SurfaceMode,
  VisualBinding,
  VisualBindingPayload,
  VisualContract,
  VisualGrammar,
  VisualRegion,
  VisualRegionKind,
  VisualRole,
  VisualScope,
} from '@/shared/api/types';

export const VIEWPORT_RE = /^[1-9]\d{2,4}x[1-9]\d{2,4}$/;

export function defaultBuildPathForMode(mode: SurfaceMode): BuildPath {
  return mode === 'operate' || mode === 'read' ? 'code-led' : 'comp-led';
}

export const SURFACE_MODE_OPTIONS: Array<{
  value: SurfaceMode;
  label: string;
  buildPath: BuildPath;
  hint: string;
}> = [
  { value: 'operate', label: 'Operate · 工作台', buildPath: 'code-led', hint: '高频工具、编辑器、仪表盘' },
  { value: 'read', label: 'Read · 阅读文档', buildPath: 'code-led', hint: '文档、知识库、编辑专栏' },
  {
    value: 'persuade',
    label: 'Persuade · 品牌展示',
    buildPath: 'comp-led',
    hint: '落地页、营销叙事、品牌首屏',
  },
  {
    value: 'experience',
    label: 'Experience · 沉浸体验',
    buildPath: 'comp-led',
    hint: '互动展陈、视觉叙事、创意实验',
  },
];

export const PLATFORM_OPTIONS: Array<{ value: PlatformType; label: string }> = [
  { value: 'web', label: 'Web' },
  { value: 'adaptive', label: 'Adaptive (全端)' },
  { value: 'desktop', label: 'Desktop' },
  { value: 'ios', label: 'iOS' },
  { value: 'android', label: 'Android' },
];

export const COLOR_STRATEGY_OPTIONS: Array<{ value: ColorStrategy; label: string; hint: string }> = [
  { value: 'restrained', label: 'Restrained · 克制中性', hint: '中性底色 + 单强调色' },
  { value: 'committed', label: 'Committed · 主题色锚定', hint: '品牌主色主导氛围' },
  { value: 'full_palette', label: 'Full Palette · 完整多色', hint: '多语义色板与强对比' },
];

export const CREATIVE_REGISTER_OPTIONS: Array<{
  value: CreativeRegister;
  label: string;
  hint: string;
}> = [
  { value: 'grounded', label: '稳健 (Grounded)', hint: '高可用、经典克制、低风险落地' },
  { value: 'wide-spectrum', label: '跨界 (Wide-Spectrum)', hint: '跨媒介与跨谱系混搭，打破模板感' },
  { value: 'moonshot', label: '破界 10x (Moonshot)', hint: '高实验性、非标准拓扑与强概念张力' },
];

export const GRAMMAR_FIELDS: Array<{
  key: keyof VisualGrammar;
  label: string;
  placeholder: string;
}> = [
  {
    key: 'palette_material',
    label: '1. 色板与材质 (Palette / Material)',
    placeholder: '如：Warm Obsidian 暗底、1px 细线边框、低饱和暖灰层级',
  },
  {
    key: 'type_composition',
    label: '2. 字体与排印 (Type / Composition)',
    placeholder: '如：无衬线标题 + tabular-nums 数据对齐、紧凑信息密度',
  },
  {
    key: 'topology_navigation',
    label: '3. 拓扑与导航 (Topology / Navigation)',
    placeholder: '如：固定窄侧栏 + 单行工具顶栏 + 右侧滑出检查抽屉',
  },
  {
    key: 'controls_state',
    label: '4. 控件与状态 (Controls / State)',
    placeholder: '如：分段切换、克制微按钮、清晰 hover/focus/disabled 反馈',
  },
  {
    key: 'responsive_motion',
    label: '5. 响应与动效 (Responsive / Motion)',
    placeholder: '如：1440px 与 390px 自适应、150ms 轻量过渡、遵循 reduced-motion',
  },
];

export const VISUAL_ROLE_META: Record<
  VisualRole,
  { label: string; shortLabel: string; description: string; badgeClass: string }
> = {
  baseline: {
    label: '视觉基准 (Baseline)',
    shortLabel: '视觉基准',
    description: '经明确批准的区域视觉基准，参与 Visual Diff 保真度校验（approved ≠ baseline）。',
    badgeClass:
      'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  },
  asset: {
    label: '生产素材 (Asset)',
    shortLabel: '生产素材',
    description: '用于页面切片、插画、图标或纹理的直接生产资产，不作为整页布局基准。',
    badgeClass: 'border-[var(--tone-blue-border)] bg-[var(--tone-blue-bg)] text-[var(--tone-blue-text)]',
  },
  inspiration: {
    label: '风格灵感 (Inspiration)',
    shortLabel: '风格灵感',
    description: '情绪板与视觉方向探索参考，不参与保真度对照。',
    badgeClass: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  },
};

export function parseListText(text: string): string[] {
  const out: string[] = [];
  for (const part of text.split(/[\n,，]/)) {
    const trimmed = part.trim();
    if (trimmed && !out.includes(trimmed)) {
      out.push(trimmed);
    }
  }
  return out;
}

export function formatListText(items: string[] | undefined): string {
  return (items ?? []).join('\n');
}

export function parseTokenMapText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const sep = trimmed.indexOf(':');
    if (sep <= 0) continue;
    const key = trimmed.slice(0, sep).trim();
    const val = trimmed.slice(sep + 1).trim();
    if (key && val) {
      out[key] = val;
    }
  }
  return out;
}

export function formatTokenMapText(map: Record<string, string> | undefined): string {
  if (!map) return '';
  return Object.entries(map)
    .map(([k, v]) => `${k}: ${v}`)
    .join('\n');
}

export function worldToDesignSystemSpec(
  group: string,
  world: ConceptWorld,
  existing?: DesignSystemSpec,
): DesignSystemSpec {
  return {
    group,
    world_id: world.id,
    world_name: world.name,
    color_strategy: world.color_strategy,
    grammar: { ...world.grammar },
    tokens: {
      colors: { ...world.tokens.colors },
      fonts: { ...world.tokens.fonts },
      font_sizes: { ...world.tokens.font_sizes },
      radii: { ...world.tokens.radii },
      spacing: { ...world.tokens.spacing },
    },
    anchor_refs: existing?.anchor_refs ? [...existing.anchor_refs] : [],
    notes: existing?.notes ? existing.notes : world.form,
  };
}

function sanitizeSlugPart(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

export function buildVisualBindingId(
  role: VisualRole,
  runId: string,
  artifactId: string,
  scope?: VisualScope,
): string {
  if (role === 'baseline' && scope) {
    const parts = [role, scope.scene, scope.region, scope.viewport, scope.variant]
      .map(sanitizeSlugPart)
      .filter(Boolean);
    return parts.join('-');
  }
  const runSlug = sanitizeSlugPart(runId) || 'run';
  const artSlug = sanitizeSlugPart(artifactId) || 'art';
  return `${role}-${runSlug}-${artSlug}`;
}

const VALID_REGION_KINDS = new Set<VisualRegionKind>([
  'plate',
  'image',
  'texture',
  'text',
  'control',
  'chrome',
]);

export function parseRegionsText(
  text: string,
): { ok: true; regions: VisualRegion[] } | { ok: false; error: string } {
  const regions: VisualRegion[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    const parts = line.split(':');
    if (parts.length < 3) {
      return { ok: false, error: `区域格式须为 id:kind:x,y,w,h（收到：${line}）` };
    }
    const id = parts[0].trim();
    const kind = parts[1].trim().toLowerCase() as VisualRegionKind;
    const coords = parts[2]
      .trim()
      .split(',')
      .map((n) => Number(n.trim()));
    if (!id) return { ok: false, error: `区域缺少 id（${line}）` };
    if (!VALID_REGION_KINDS.has(kind)) {
      return {
        ok: false,
        error: `区域 kind 仅支持 plate/image/texture/text/control/chrome（收到：${kind}）`,
      };
    }
    if (coords.length !== 4 || coords.some((n) => Number.isNaN(n))) {
      return { ok: false, error: `区域坐标须为 4 个 0..1 浮点数（收到：${line}）` };
    }
    const [x, y, w, h] = coords;
    if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.001 || y + h > 1.001) {
      return { ok: false, error: `区域坐标越界 [0..1]（收到：${line}）` };
    }
    regions.push({ id, kind, bbox: [x, y, w, h] });
  }
  return { ok: true, regions };
}

export interface VisualRoleDraft {
  group: string;
  role: VisualRole;
  runId: string;
  artifactId: string;
  path?: string;
  label?: string;
  scene: string;
  region: string;
  viewport: string;
  variant: string;
  decisionRef: string;
  criteriaText: string;
  regionsText?: string;
  notes: string;
}

export function validateVisualRoleDraft(
  draft: VisualRoleDraft,
): { ok: true; group: string; payload: VisualBindingPayload } | { ok: false; error: string } {
  const group = draft.group.trim();
  if (!group) {
    return { ok: false, error: '请选择或输入所属项目分组' };
  }
  if (!draft.runId.trim() || !draft.artifactId.trim()) {
    if (!draft.path?.trim()) {
      return { ok: false, error: '缺少资产引用（run_id + artifact_id 或 path）' };
    }
  }

  const label = (draft.label || draft.artifactId || 'artifact').trim();
  const notes = draft.notes.trim();

  if (draft.role !== 'baseline') {
    return {
      ok: true,
      group,
      payload: {
        binding_id: buildVisualBindingId(draft.role, draft.runId, draft.artifactId),
        role: draft.role,
        run_id: draft.runId,
        artifact_id: draft.artifactId,
        path: draft.path,
        label,
        ...(notes ? { notes } : {}),
      },
    };
  }

  const scene = draft.scene.trim();
  const region = draft.region.trim();
  const viewport = draft.viewport.trim();
  const variant = draft.variant.trim() || 'default';
  const decisionRef = draft.decisionRef.trim();
  const criteria = parseListText(draft.criteriaText);

  if (!scene) return { ok: false, error: '视觉基准必须填写 scene（场景 ID）' };
  if (!region) return { ok: false, error: '视觉基准必须填写 region（区域 ID）' };
  if (!VIEWPORT_RE.test(viewport)) {
    return { ok: false, error: 'viewport 格式须为 WxH（例如 1440x900 或 390x844）' };
  }
  if (!decisionRef) {
    return { ok: false, error: '视觉基准必须填写 decision_ref（批准决策依据，确保 approved ≠ baseline）' };
  }
  if (criteria.length === 0) {
    return { ok: false, error: '视觉基准必须填写至少一条 criteria 验收条件' };
  }

  const regionsParsed = parseRegionsText(draft.regionsText ?? '');
  if (!regionsParsed.ok) {
    return { ok: false, error: regionsParsed.error };
  }

  const scope: VisualScope = { scene, region, viewport, variant };
  return {
    ok: true,
    group,
    payload: {
      binding_id: buildVisualBindingId('baseline', draft.runId, draft.artifactId, scope),
      role: 'baseline',
      run_id: draft.runId,
      artifact_id: draft.artifactId,
      path: draft.path,
      label,
      scope,
      decision_ref: decisionRef,
      criteria,
      ...(regionsParsed.regions.length > 0 ? { regions: regionsParsed.regions } : {}),
      ...(notes ? { notes } : {}),
    },
  };
}

export function groupBindingsByRole(bindings: VisualBinding[]): Record<VisualRole, VisualBinding[]> {
  const grouped: Record<VisualRole, VisualBinding[]> = {
    baseline: [],
    asset: [],
    inspiration: [],
  };
  for (const b of bindings) {
    if (b.role === 'baseline') grouped.baseline.push(b);
    else if (b.role === 'asset') grouped.asset.push(b);
    else grouped.inspiration.push(b);
  }
  return grouped;
}

export function buildVisualContractDownloadJson(contract: VisualContract): string {
  return `${JSON.stringify(contract, null, 2)}\n`;
}

export function inferDefaultViewport(width?: number, height?: number): string {
  if (width && height) {
    const candidate = `${Math.round(width)}x${Math.round(height)}`;
    if (VIEWPORT_RE.test(candidate)) return candidate;
  }
  return '1440x900';
}
