import { quantizeThumbWidth, thumbUrl } from '@/shared/api/client';
import { clearImageLoadedCache, isImageCached, markImageLoaded } from '@/shared/ui/SmartImage';
import { describe, expect, it } from 'vitest';

describe('quantizeThumbWidth & thumbUrl', () => {
  it('snaps arbitrary widths into standard server cache buckets', () => {
    expect(quantizeThumbWidth(64)).toBe(160);
    expect(quantizeThumbWidth(160)).toBe(160);
    expect(quantizeThumbWidth(220)).toBe(320);
    expect(quantizeThumbWidth(360)).toBe(480);
    expect(quantizeThumbWidth(480)).toBe(480);
    expect(quantizeThumbWidth(640)).toBe(720);
    expect(quantizeThumbWidth(980)).toBe(1200);
    expect(quantizeThumbWidth(2400)).toBe(1200);
  });

  it('builds bucketed thumb URLs', () => {
    expect(thumbUrl('run-1', 'raw/a.png', 220, 'v1', 2)).toBe('/thumb/run-1/raw/a.png?w=320&v=v1_2');
    expect(thumbUrl('run-1', 'raw/a.png', 640, 'v1', 2)).toBe('/thumb/run-1/raw/a.png?w=720&v=v1_2');
  });
});

describe('SmartImage loaded URL cache', () => {
  it('tracks loaded URLs and clears cleanly', () => {
    clearImageLoadedCache();
    expect(isImageCached('/files/r1/a.png')).toBe(false);
    markImageLoaded('/files/r1/a.png');
    expect(isImageCached('/files/r1/a.png')).toBe(true);
    clearImageLoadedCache();
    expect(isImageCached('/files/r1/a.png')).toBe(false);
  });
});
