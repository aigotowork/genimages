/**
 * Primitive: anchored-magnetic-feedback
 * Pattern ID: anchored-magnetic-feedback
 *
 * Keeps the clickable hit-box (<a|button>) 100% stationary while translating
 * only its inner visual child (<span>) by <= 3.5px on fine pointers.
 * Automatically disabled on touch devices and prefers-reduced-motion.
 */

export function bindAnchoredMagnetic(
  root: ParentNode,
  selector = '.magnetic',
  maxOffsetPx = 3.5,
): () => void {
  const finePointer = window.matchMedia('(pointer: fine)');
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!finePointer.matches || reducedMotion.matches) return () => {};

  const cleanups: Array<() => void> = [];

  for (const host of root.querySelectorAll<HTMLElement>(selector)) {
    const inner = host.querySelector<HTMLElement>(':scope > span, :scope > .magnetic-inner');
    if (!inner) continue;

    inner.style.display = 'inline-flex';
    inner.style.alignItems = 'center';
    inner.style.transition = 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)';

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      const rect = host.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const dx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      const dy = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
      const tx = Math.max(-maxOffsetPx, Math.min(maxOffsetPx, dx * maxOffsetPx));
      const ty = Math.max(-maxOffsetPx, Math.min(maxOffsetPx, dy * maxOffsetPx));
      inner.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0)`;
    };

    const reset = () => {
      inner.style.transform = 'translate3d(0, 0, 0)';
    };

    host.addEventListener('pointermove', onMove, { passive: true });
    host.addEventListener('pointerleave', reset);
    host.addEventListener('blur', reset);
    cleanups.push(() => {
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', reset);
      host.removeEventListener('blur', reset);
      reset();
    });
  }

  return () => cleanups.forEach((fn) => fn());
}
