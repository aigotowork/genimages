import { getActiveTopScope, registerKeyScope } from '@/shared/hooks/useKeyScope';
import { describe, expect, it } from 'vitest';

describe('useKeyScope priority stack', () => {
  it('gives precedence to higher priority scopes (viewer > pack > detail > canvas)', () => {
    const unsubCanvas = registerKeyScope('canvas', () => {});
    expect(getActiveTopScope()).toBe('canvas');

    const unsubDetail = registerKeyScope('detail', () => {});
    expect(getActiveTopScope()).toBe('detail');

    const unsubViewer = registerKeyScope('viewer', () => {});
    expect(getActiveTopScope()).toBe('viewer');

    unsubViewer();
    expect(getActiveTopScope()).toBe('detail');

    unsubDetail();
    expect(getActiveTopScope()).toBe('canvas');

    unsubCanvas();
    expect(getActiveTopScope()).toBeNull();
  });
});
