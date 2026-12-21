import { ImageOff, RefreshCw } from 'lucide-react';
import { type ImgHTMLAttributes, type Ref, useCallback, useLayoutEffect, useRef, useState } from 'react';

const MAX_CACHE_SIZE = 400;
const loadedUrlCache = new Set<string>();

export function markImageLoaded(url: string): void {
  if (!url) return;
  if (loadedUrlCache.size >= MAX_CACHE_SIZE) {
    const first = loadedUrlCache.values().next().value;
    if (first) loadedUrlCache.delete(first);
  }
  loadedUrlCache.add(url);
}

export function isImageCached(url?: string): boolean {
  return Boolean(url && loadedUrlCache.has(url));
}

export function clearImageLoadedCache(): void {
  loadedUrlCache.clear();
}

export interface SmartImageProps extends Omit<ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
  /** Wrapper fills its parent container so shimmer has stable dimensions before image loads. Defaults to true. */
  fill?: boolean;
  /** Extra classes on the outer wrapper element. */
  wrapperClassName?: string;
  /** Extra classes on the loading shimmer overlay. */
  shimmerClassName?: string;
  /** Show a compact retry button on load error. Defaults to true. */
  retryable?: boolean;
  /** Ref forwarded to the underlying <img> element. */
  imgRef?: Ref<HTMLImageElement>;
}

function assignRef<T>(ref: Ref<T> | undefined, value: T | null): void {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(value);
  } else {
    (ref as { current: T | null }).current = value;
  }
}

export function SmartImage({
  src,
  alt = '',
  fill = true,
  className = '',
  wrapperClassName = '',
  shimmerClassName = '',
  retryable = true,
  loading = 'lazy',
  decoding = 'async',
  imgRef,
  onLoad,
  onError,
  ...rest
}: SmartImageProps) {
  const internalRef = useRef<HTMLImageElement | null>(null);
  const [retryState, setRetryState] = useState<{ src: string; count: number }>({ src, count: 0 });
  const retryCount = retryState.src === src ? retryState.count : 0;
  const effectiveSrc = retryCount > 0 ? `${src}${src.includes('?') ? '&' : '?'}r=${retryCount}` : src;

  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>(() =>
    isImageCached(effectiveSrc) ? 'loaded' : 'loading',
  );
  const [skipFade, setSkipFade] = useState(() => isImageCached(effectiveSrc));

  useLayoutEffect(() => {
    const el = internalRef.current;
    if (isImageCached(effectiveSrc) || (el?.complete && el.naturalWidth > 0)) {
      markImageLoaded(effectiveSrc);
      setStatus('loaded');
      setSkipFade(true);
    } else {
      setStatus('loading');
      setSkipFade(false);
    }
  }, [effectiveSrc]);

  const setMergedRef = useCallback(
    (node: HTMLImageElement | null) => {
      internalRef.current = node;
      assignRef(imgRef, node);
    },
    [imgRef],
  );

  const handleLoad = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      markImageLoaded(effectiveSrc);
      setStatus('loaded');
      onLoad?.(e);
    },
    [effectiveSrc, onLoad],
  );

  const handleError = useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      setStatus('error');
      onError?.(e);
    },
    [onError],
  );

  const handleRetry = useCallback(
    (e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      setStatus('loading');
      setSkipFade(false);
      setRetryState((prev) => ({ src, count: prev.src === src ? prev.count + 1 : 1 }));
    },
    [src],
  );

  const baseWrapper = fill
    ? 'relative flex h-full w-full items-center justify-center'
    : 'relative inline-flex max-h-full max-w-full items-center justify-center';

  return (
    <span className={`${baseWrapper} ${wrapperClassName}`}>
      {status === 'loading' && (
        <span
          aria-hidden="true"
          className={`img-shimmer pointer-events-none absolute inset-0 rounded-[inherit] bg-[var(--panel-3)]/75 ${shimmerClassName}`}
        />
      )}

      {status === 'error' ? (
        <span className="flex flex-col items-center justify-center gap-1.5 px-2 py-3 text-center text-[11px] text-[var(--muted)]">
          <ImageOff className="h-4 w-4 opacity-70" />
          <span>加载失败</span>
          {retryable && (
            <button
              type="button"
              onClick={handleRetry}
              className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
            >
              <RefreshCw className="h-3 w-3" />
              重试
            </button>
          )}
        </span>
      ) : (
        <img
          {...rest}
          ref={setMergedRef}
          src={effectiveSrc}
          alt={alt}
          loading={loading}
          decoding={decoding}
          onLoad={handleLoad}
          onError={handleError}
          className={`${className} ${
            skipFade ? 'opacity-100' : 'transition-opacity duration-200 ease-out'
          } ${status === 'loaded' ? 'opacity-100' : 'opacity-0'}`}
        />
      )}
    </span>
  );
}
