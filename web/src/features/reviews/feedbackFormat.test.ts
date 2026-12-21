import { describe, expect, it } from 'vitest';
import {
  DEFAULT_REASON_OPTIONS,
  buildLocalAgentMarkdown,
  formatPinLocation,
  normalizeReasonSlug,
} from './feedbackFormat';

describe('DEFAULT_REASON_OPTIONS', () => {
  it('exposes all required reason slugs with Chinese labels', () => {
    const slugs = DEFAULT_REASON_OPTIONS.map((opt) => opt.slug);
    expect(slugs).toEqual(
      expect.arrayContaining([
        'layout-drift',
        'marketing-hero-leak',
        'text-garble',
        'low-contrast',
        'off-brand-style',
        'cluttered-hierarchy',
        'weak-creativity',
        'great-composition',
        'great-palette',
        'shippable-primitive',
      ]),
    );
    for (const opt of DEFAULT_REASON_OPTIONS) {
      expect(opt.label.length).toBeGreaterThan(0);
    }
  });
});

describe('normalizeReasonSlug', () => {
  it('normalizes whitespace, case, and punctuation while preserving CJK', () => {
    expect(normalizeReasonSlug('  Low Contrast!! ')).toBe('low-contrast');
    expect(normalizeReasonSlug('阴影太重')).toBe('阴影太重');
    expect(normalizeReasonSlug('---')).toBe('');
  });
});

describe('formatPinLocation', () => {
  it('formats bbox with normalized and pixel coordinates when dimensions are known', () => {
    expect(formatPinLocation({ bbox: [0.1, 0.25, 0.5, 0.2] }, 1000, 800)).toBe(
      'bbox=[0.100, 0.250, 0.500, 0.200] (px: 100,200 500×160)',
    );
  });

  it('formats bbox without pixel suffix when dimensions are missing', () => {
    expect(formatPinLocation({ bbox: [0.1, 0.25, 0.5, 0.2] })).toBe('bbox=[0.100, 0.250, 0.500, 0.200]');
  });

  it('formats point with normalized and pixel coordinates', () => {
    expect(formatPinLocation({ point: [0.5, 0.75] }, 1200, 800)).toBe('point=(0.500, 0.750) (px: 600,600)');
    expect(formatPinLocation({ point: [0.5, 0.75] })).toBe('point=(0.500, 0.750)');
  });

  it('falls back to whole-image when neither bbox nor point is provided', () => {
    expect(formatPinLocation({})).toBe('whole-image');
  });
});

describe('buildLocalAgentMarkdown', () => {
  it('renders full structured feedback packet markdown', () => {
    const md = buildLocalAgentMarkdown({
      runId: 'run_42',
      title: 'Workspace Shell',
      group: 'acme-studio',
      artifactId: 'art_1',
      artifactLabel: 'Main Dashboard',
      absPath: '/tmp/output/run_42/main.png',
      width: 1600,
      height: 1000,
      annotationSummary: 'Clean split workspace with muted slate chrome.',
      review: {
        decision: 'revise',
        score: 4,
        dimensions: { aesthetics: 5, usability: 3 },
        reason_tags: ['low-contrast', 'great-composition'],
        summary: 'Boost header title contrast and tighten sidebar padding.',
        world_id: 'editorial-ink',
        comments: [
          {
            id: 'cmt_1',
            text: 'Top-left title is too faint',
            bbox: [0.05, 0.04, 0.25, 0.08],
            severity: 'issue',
            resolved: false,
          },
          {
            id: 'cmt_2',
            text: 'Nice focal icon balance',
            point: [0.5, 0.5],
            severity: 'praise',
            resolved: true,
          },
        ],
      },
    });

    expect(md).toContain('### Agent Feedback — Main Dashboard');
    expect(md).toContain(
      '`run_id`: `run_42` | `artifact_id`: `art_1` | `group`: `acme-studio` | `world_id`: `editorial-ink`',
    );
    expect(md).toContain('`image_path`: `/tmp/output/run_42/main.png` (1600×1000)');
    expect(md).toContain(
      '**Decision**: `revise` | **Score**: `4/5` | **Sub-scores**: aesthetics=5/5, usability=3/5',
    );
    expect(md).toContain('**Reasons**: `low-contrast`, `great-composition`');
    expect(md).toContain('**Verdict / Direction**: Boost header title contrast and tighten sidebar padding.');
    expect(md).toContain(
      '1. [issue] `bbox=[0.050, 0.040, 0.250, 0.080] (px: 80,40 400×80)` — Top-left title is too faint',
    );
    expect(md).toContain(
      '2. [resolved] [praise] `point=(0.500, 0.500) (px: 800,500)` — Nice focal icon balance',
    );
    expect(md).toContain('**Observed Visual**: Clean split workspace with muted slate chrome.');
    expect(md).toContain('genimages gen --mode app-proto --group acme-studio');
  });

  it('handles unreviewed artifacts cleanly', () => {
    const md = buildLocalAgentMarkdown({ runId: 'run_empty', artifactId: 'art_0' });
    expect(md).toContain('### Agent Feedback — run_empty');
    expect(md).toContain('**Decision**: `unreviewed`');
    expect(md).not.toContain('#### Pinned Comments');
    expect(md).not.toContain('undefined');
  });
});
