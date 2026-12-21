import {
  clampNormalized,
  formatRegionsText,
  nextRegionId,
  normalizeDragBox,
} from '@/features/design-system/RegionBoxEditor';
import {
  buildVisualBindingId,
  buildVisualContractDownloadJson,
  defaultBuildPathForMode,
  formatListText,
  formatTokenMapText,
  groupBindingsByRole,
  inferDefaultViewport,
  parseListText,
  parseRegionsText,
  parseTokenMapText,
  validateVisualRoleDraft,
  worldToDesignSystemSpec,
} from '@/features/design-system/model';
import type { ConceptWorld, VisualBinding, VisualContract, VisualRegion } from '@/shared/api/types';
import { describe, expect, it } from 'vitest';

describe('design-system model helpers', () => {
  it('maps surface_mode to correct default build path', () => {
    expect(defaultBuildPathForMode('operate')).toBe('code-led');
    expect(defaultBuildPathForMode('read')).toBe('code-led');
    expect(defaultBuildPathForMode('persuade')).toBe('comp-led');
    expect(defaultBuildPathForMode('experience')).toBe('comp-led');
  });

  it('parses and formats newline/comma separated lists with dedup', () => {
    const parsed = parseListText('快速审阅, 批量分组，导出契约\n快速审阅\n  ');
    expect(parsed).toEqual(['快速审阅', '批量分组', '导出契约']);
    expect(formatListText(parsed)).toBe('快速审阅\n批量分组\n导出契约');
  });

  it('parses and formats key:value token maps cleanly', () => {
    const map = parseTokenMapText('bg: #121210\naccent: #818cf8\ninvalid-line\n  : empty');
    expect(map).toEqual({ bg: '#121210', accent: '#818cf8' });
    expect(formatTokenMapText(map)).toBe('bg: #121210\naccent: #818cf8');
  });

  it('converts a rolled ConceptWorld into a DesignSystemSpec preserving anchor_refs', () => {
    const world: ConceptWorld = {
      id: 'warm-obsidian',
      name: 'Warm Obsidian',
      tier: 'graphic',
      modes: ['operate'],
      form: 'High-density dark craft studio',
      color_strategy: 'restrained',
      grammar: {
        palette_material: 'Warm charcoal surfaces',
        type_composition: 'Inter + tabular-nums',
        topology_navigation: 'Fixed rail + drawer',
        controls_state: 'Hairline buttons',
        responsive_motion: '150ms crisp transitions',
      },
      tokens: {
        colors: { bg: '#121210', accent: '#818cf8' },
        fonts: { sans: 'Inter' },
        font_sizes: { base: '14px' },
        radii: { md: '10px' },
        spacing: { sm: '8px' },
      },
      tags: ['dark', 'studio'],
      reference_image: '',
      standing_exit: false,
    };

    const spec = worldToDesignSystemSpec('studio', world, {
      group: 'studio',
      world_id: 'old',
      world_name: 'Old',
      color_strategy: 'committed',
      grammar: {
        palette_material: '',
        type_composition: '',
        topology_navigation: '',
        controls_state: '',
        responsive_motion: '',
      },
      tokens: { colors: {}, fonts: {}, font_sizes: {}, radii: {}, spacing: {} },
      anchor_refs: ['run_1/art_1'],
      notes: 'Keep contrast >= 4.5',
    });

    expect(spec.group).toBe('studio');
    expect(spec.world_id).toBe('warm-obsidian');
    expect(spec.tokens.colors.bg).toBe('#121210');
    expect(spec.anchor_refs).toEqual(['run_1/art_1']);
    expect(spec.notes).toBe('Keep contrast >= 4.5');
  });

  it('enforces baseline invariants (approved != baseline)', () => {
    const baseDraft = {
      group: 'studio',
      role: 'baseline' as const,
      runId: 'run-01',
      artifactId: 'art-01',
      path: 'frames/hero.png',
      label: 'Hero Desktop',
      scene: 'home',
      region: 'hero',
      viewport: '1440x900',
      variant: 'default',
      decisionRef: 'ADR-12',
      criteriaText: '对齐网格, 对比度达标',
      notes: '',
    };

    expect(validateVisualRoleDraft({ ...baseDraft, decisionRef: '' }).ok).toBe(false);
    expect(validateVisualRoleDraft({ ...baseDraft, criteriaText: '   ' }).ok).toBe(false);
    expect(validateVisualRoleDraft({ ...baseDraft, viewport: 'desktop' }).ok).toBe(false);
    expect(validateVisualRoleDraft({ ...baseDraft, scene: '' }).ok).toBe(false);

    const valid = validateVisualRoleDraft(baseDraft);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.payload.binding_id).toBe('baseline-home-hero-1440x900-default');
      expect(valid.payload.scope).toEqual({
        scene: 'home',
        region: 'hero',
        viewport: '1440x900',
        variant: 'default',
      });
      expect(valid.payload.criteria).toEqual(['对齐网格', '对比度达标']);
    }
  });

  it('allows 1-click inspiration and asset bindings without baseline fields', () => {
    const res = validateVisualRoleDraft({
      group: 'studio',
      role: 'inspiration',
      runId: 'run-02',
      artifactId: 'art-09',
      label: 'Mood Ref',
      scene: '',
      region: '',
      viewport: '',
      variant: 'default',
      decisionRef: '',
      criteriaText: '',
      notes: '',
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.payload.binding_id).toBe(buildVisualBindingId('inspiration', 'run-02', 'art-09'));
      expect(res.payload.scope).toBeUndefined();
    }
  });

  it('groups bindings by role and formats downloadable visual-contract.json', () => {
    const bindings: VisualBinding[] = [
      { binding_id: 'b1', role: 'inspiration', source: { run_id: 'r1', artifact_id: 'a1' }, label: 'Mood' },
      {
        binding_id: 'b2',
        role: 'baseline',
        source: { run_id: 'r2', artifact_id: 'a2' },
        label: 'Hero',
        scope: { scene: 'home', region: 'hero', viewport: '1440x900', variant: 'default' },
        decision_ref: 'ADR-1',
        criteria: ['Layout aligned'],
      },
      { binding_id: 'b3', role: 'asset', source: { run_id: 'r3', artifact_id: 'a3' }, label: 'Icon' },
    ];
    const grouped = groupBindingsByRole(bindings);
    expect(grouped.baseline).toHaveLength(1);
    expect(grouped.asset).toHaveLength(1);
    expect(grouped.inspiration).toHaveLength(1);

    const contract: VisualContract = {
      schema_version: '1.0',
      group: 'studio',
      updated_at: '2026-12-20T00:00:00+00:00',
      bindings,
    };
    const json = buildVisualContractDownloadJson(contract);
    expect(JSON.parse(json)).toEqual(contract);
    expect(inferDefaultViewport(1440, 900)).toBe('1440x900');
    expect(inferDefaultViewport(0, 0)).toBe('1440x900');
  });

  it('clamps normalized coordinates and ignores tiny accidental drags', () => {
    expect(clampNormalized(-0.25)).toBe(0);
    expect(clampNormalized(1.42)).toBe(1);
    expect(clampNormalized(0.123456)).toBe(0.123);
    expect(clampNormalized(Number.NaN)).toBe(0);

    expect(normalizeDragBox(0.5, 0.5, 0.51, 0.51)).toBeNull();
    expect(normalizeDragBox(0.2, 0.2, 0.215, 0.4)).toBeNull();

    expect(normalizeDragBox(0.85, 0.72, 0.1234, 0.0567)).toEqual([0.123, 0.057, 0.727, 0.663]);
    expect(normalizeDragBox(-0.2, 0.8, 1.3, 1.2)).toEqual([0, 0.8, 1, 0.2]);
  });

  it('round-trips VisualRegion list through formatRegionsText and parseRegionsText', () => {
    const regions: VisualRegion[] = [
      { id: 'hero_title', kind: 'text', bbox: [0.04, 0.12, 0.42, 0.44] },
      { id: 'hero_plate', kind: 'plate', bbox: [0.5, 0.08, 0.46, 0.58] },
      { id: 'nav_chrome', kind: 'chrome', bbox: [0.04, 0.7, 0.92, 0.24] },
    ];
    const serialized = formatRegionsText(regions);
    const parsed = parseRegionsText(serialized);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.regions).toEqual(regions);
    }

    expect(nextRegionId('plate', regions)).toBe('plate_1');
    expect(
      nextRegionId('plate', [...regions, { id: 'plate_1', kind: 'plate', bbox: [0.1, 0.1, 0.2, 0.2] }]),
    ).toBe('plate_2');
  });
});
